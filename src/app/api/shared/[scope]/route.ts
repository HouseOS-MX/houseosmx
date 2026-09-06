import {commitToolsCommand} from "@/server/tools-command-commit";
import {canReadOperationalTools,projectOperationalTools} from "@/server/operational-tools-projection";
import {canonicalPersonForUser} from "@/server/person-model";
import {cookies} from "next/headers";
import {sharedWriteBoundaryError} from "@/server/shared-write-boundary";
import {applyToolsAuthoritativeFields} from "@/server/tools-authoritative-fields";
import type {ToolsState} from "@/domain/tools";
import {authorizeToolsWrite} from "@/server/tools-write-policy";
import {getSharedDocument,listAllUsers,saveSharedDocument,sessionUser} from "@/server/house-store";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {canReadHousekeepingWork,isAllowedSharedScope,mergeAuthorizedHouseState,projectHouseState,scopePermission} from "@/server/shared-state-policy";
import {appendAuditLedger,changedTopLevelKeys} from "@/server/audit-ledger";
import {preserveCanonicalPeopleIdentity} from "@/domain/people-identity-guard";
export const runtime="nodejs";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const housekeepingScope=/^housekeeping-\d{4}-\d{2}-\d{2}$/;
const frontDeskLateCheckoutScope=/^frontdesk-late-checkout-\d{4}-\d{2}-\d{2}$/;
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function authorize(scope:string,mode:"READ"|"WRITE"){
  const user=await actor();if(!user)return{user:null,profile:null,response:Response.json({error:"Unauthorized"},{status:401})};
  const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,profile:null,response:Response.json({error:"Property access required."},{status:403})};
  if(scope==="tools"&&mode==="READ"&&canReadOperationalTools(profile))return{user,profile,response:null};
  if(mode==="READ"&&canReadHousekeepingWork(scope,profile))return{user,profile,response:null};
  const permission=scopePermission(scope,mode);if(permission&&!hasPermission(profile,permission))return{user:null,profile:null,response:permissionDenied(permission)};return{user,profile,response:null};
}
const project=(scope:string,state:unknown,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>scope==="house"?projectHouseState(state,profile):state;
const projectedDocument=(scope:string,document:Awaited<ReturnType<typeof getSharedDocument>>,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>document?{...document,state:project(scope,document.state,profile)}:{scope,revision:0,state:null,updatedAt:null,updatedBy:null};
const record=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;

export async function GET(_request:Request,{params}:{params:Promise<{scope:string}>}){const {scope}=await params;if(!isAllowedSharedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});const access=await authorize(scope,"READ");if(access.response||!access.profile)return access.response!;const document=await getSharedDocument(scope);if(scope==="tools"&&!hasPermission(access.profile,"TOOLS")){const person=await canonicalPersonForUser(access.user!.id);return Response.json({...projectedDocument(scope,document,access.profile),state:projectOperationalTools(document?.state,access.profile,person?.id||null),readOnly:true},{headers:{"cache-control":"no-store"}});}return Response.json(projectedDocument(scope,document,access.profile),{headers:{"cache-control":"no-store"}});}

export async function PUT(request:Request,{params}:{params:Promise<{scope:string}>}){
  const {scope}=await params;if(!isAllowedSharedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});const access=await authorize(scope,"WRITE");if(access.response||!access.user||!access.profile)return access.response!;
  const body=await request.json().catch(()=>null) as {state?:unknown;expectedRevision?:number}|null;if(!body||!Number.isInteger(body.expectedRevision)||Number(body.expectedRevision)<0||body.state===undefined||!record(body.state))return Response.json({error:"state and expectedRevision are required."},{status:400});
  const current=await getSharedDocument(scope),currentRevision=current?.revision||0;if(currentRevision!==body.expectedRevision)return Response.json({error:"Shared state changed on another device.",current:projectedDocument(scope,current,access.profile)},{status:409});
  const bypass=sharedWriteBoundaryError(scope,current?.state,body.state);if(bypass)return Response.json({error:bypass},{status:409});
  let nextState:unknown=body.state;if(scope==="tools"){const denied=authorizeToolsWrite(current?.state,body.state,access.profile);if(denied)return Response.json({error:denied},{status:403});nextState={...(record(current?.state)||{}),...record(body.state)};try{nextState=applyToolsAuthoritativeFields((record(current?.state)||{}) as Partial<ToolsState>,nextState as Partial<ToolsState>,access.user.id,access.user.displayName,new Date().toISOString());}catch(error){return Response.json({error:error instanceof Error?error.message:"Tools provenance conflict."},{status:409});}const authCodes=(await listAllUsers()).map(user=>user.userCode);nextState=preserveCanonicalPeopleIdentity(current?.state,nextState,{reservedUserCodes:authCodes});}
  if(scope==="guest-moments"&&JSON.stringify(current?.state??{})!==JSON.stringify(nextState??{}))return Response.json({error:"Guest Moment observations, plans, spend authority and final dispositions are server-owned. Use /api/guest-moments so privacy, approvals, Requirements and history cannot be bypassed."},{status:409});
  if(frontDeskLateCheckoutScope.test(scope)&&JSON.stringify(current?.state??{})!==JSON.stringify(nextState??{}))return Response.json({error:"Late-checkout approval, reversion and departure contact are server-owned. Use /api/front-desk/late-checkout so Cloudbeds truth, authority, Approval history and turnover release controls cannot be bypassed."},{status:409});
  let changed=changedTopLevelKeys(current?.state,nextState),ignored:string[]=[];if(scope==="house"){const merged=mergeAuthorizedHouseState(current?.state,body.state,access.profile);nextState=merged.state;changed=merged.changedKeys;ignored=merged.deniedKeys;if(!changed.length&&ignored.length)return Response.json({error:"No authorized House OS fields were changed.",ignoredFields:ignored},{status:403});}
  if(!changed.length)return Response.json(projectedDocument(scope,current,access.profile),{headers:{"cache-control":"no-store"}});const result=scope==="tools"?await commitToolsCommand(current,nextState,access.user,"UPDATE_SHARED_STATE",scope):await saveSharedDocument(scope,nextState,currentRevision,access.user.displayName);if(!result.ok)return Response.json({error:"Shared state changed on another device.",current:projectedDocument(scope,result.current,access.profile)},{status:409});
  let auditWarning:string|undefined;try{if(scope!=="tools")await appendAuditLedger({actor:access.user.displayName,action:"UPDATE_SHARED_STATE",scope,target:scope,changedKeys:changed,source:"HOUSE_OS",beforeRevision:currentRevision,afterRevision:result.document.revision,note:ignored.length?`Preserved unauthorized fields: ${ignored.join(", ")}`:undefined});}catch(error){auditWarning=error instanceof Error?error.message:"Audit append failed";}
  return Response.json({...projectedDocument(scope,result.document,access.profile),ignoredFields:ignored,auditWarning},{headers:{"cache-control":"no-store"}});
}
