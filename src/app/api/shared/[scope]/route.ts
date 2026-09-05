import {cookies} from "next/headers";
import {getSharedDocument,listAllUsers,saveSharedDocument,sessionUser} from "@/server/house-store";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {isAllowedSharedScope,mergeAuthorizedHouseState,projectHouseState,scopePermission} from "@/server/shared-state-policy";
import {appendAuditLedger,changedTopLevelKeys} from "@/server/audit-ledger";
import {preserveCanonicalPeopleIdentity} from "@/domain/people-identity-guard";
import {mirrorLateCheckoutApprovals} from "@/server/late-checkout-approval";
export const runtime="nodejs";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function authorize(scope:string,mode:"READ"|"WRITE"){
  const user=await actor();
  if(!user)return{user:null,profile:null,response:Response.json({error:"Unauthorized"},{status:401})};
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,profile:null,response:Response.json({error:"Property access required."},{status:403})};
  const permission=scopePermission(scope,mode);
  if(permission&&!hasPermission(profile,permission))return{user:null,profile:null,response:permissionDenied(permission)};
  return{user,profile,response:null};
}
const project=(scope:string,state:unknown,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>scope==="house"?projectHouseState(state,profile):state;
const projectedDocument=(scope:string,document:Awaited<ReturnType<typeof getSharedDocument>>,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>document?{...document,state:project(scope,document.state,profile)}:{scope,revision:0,state:null,updatedAt:null,updatedBy:null};

export async function GET(_request:Request,{params}:{params:Promise<{scope:string}>}){
  const {scope}=await params;
  if(!isAllowedSharedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});
  const access=await authorize(scope,"READ");
  if(access.response||!access.profile)return access.response!;
  const document=await getSharedDocument(scope);
  return Response.json(projectedDocument(scope,document,access.profile),{headers:{"cache-control":"no-store"}});
}

export async function PUT(request:Request,{params}:{params:Promise<{scope:string}>}){
  const {scope}=await params;
  if(!isAllowedSharedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});
  const access=await authorize(scope,"WRITE");
  if(access.response||!access.user||!access.profile)return access.response!;
  const body=await request.json() as {state?:unknown;expectedRevision?:number};
  if(typeof body.expectedRevision!=="number"||body.state===undefined)return Response.json({error:"state and expectedRevision are required."},{status:400});
  const current=await getSharedDocument(scope);
  const currentRevision=current?.revision||0;
  if(currentRevision!==body.expectedRevision)return Response.json({error:"Shared state changed on another device.",current:projectedDocument(scope,current,access.profile)},{status:409});
  let nextState:unknown=body.state;
  if(scope==="tools"){
    const authCodes=(await listAllUsers()).map(user=>user.userCode);
    nextState=preserveCanonicalPeopleIdentity(current?.state,body.state,{reservedUserCodes:authCodes});
  }
  let changed=changedTopLevelKeys(current?.state,nextState);
  let ignored:string[]=[];
  if(scope==="house"){
    const merged=mergeAuthorizedHouseState(current?.state,body.state,access.profile);
    nextState=merged.state;
    changed=merged.changedKeys;
    ignored=merged.deniedKeys;
    if(!changed.length&&ignored.length)return Response.json({error:"No authorized House OS fields were changed.",ignoredFields:ignored},{status:403});
  }
  if(!changed.length)return Response.json(projectedDocument(scope,current,access.profile),{headers:{"cache-control":"no-store"}});
  const result=await saveSharedDocument(scope,nextState,currentRevision,access.user.displayName);
  if(!result.ok)return Response.json({error:"Shared state changed on another device.",current:projectedDocument(scope,result.current,access.profile)},{status:409});
  let auditWarning:string|undefined;let approvalWarning:string|undefined;let approvalIds:string[]=[];
  try{
    approvalIds=await mirrorLateCheckoutApprovals(scope,current?.state,nextState,access.user);
  }catch(error){approvalWarning=error instanceof Error?error.message:"Approval ledger update failed";}
  try{
    await appendAuditLedger({actor:access.user.displayName,action:"UPDATE_SHARED_STATE",scope,target:scope,changedKeys:changed,source:"HOUSE_OS",beforeRevision:currentRevision,afterRevision:result.document.revision,note:ignored.length?`Preserved unauthorized fields: ${ignored.join(", ")}`:undefined});
  }catch(error){auditWarning=error instanceof Error?error.message:"Audit append failed";}
  return Response.json({...projectedDocument(scope,result.document,access.profile),ignoredFields:ignored,auditWarning,approvalWarning,approvalIds},{headers:{"cache-control":"no-store"}});
}
