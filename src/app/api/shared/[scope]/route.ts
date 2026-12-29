import {applyToolsDelta} from '@/domain/tools-write';
import {createHash} from 'node:crypto';
import {withApapachoLivePolicy} from '@/config/properties/apapacho-live-policy';
import {applyHouseDelta} from '@/domain/house-write';
import {HOUSE_STALE_SAVE_HEADER,HOUSE_STALE_SAVE_CAPABILITY} from '@/domain/house-stale-save';
import {readSharedHouseResponse} from '@/server/house-shared-readback';
import {houseConflictDiagnostic} from '@/server/house-shared-conflict';
import {sharedDocumentResponse} from '@/server/shared-document-response';
import {applyActivityRecurrenceCommand} from '@/domain/activity-recurrence-command';
import type {ToolsState} from '@/domain/tools';
import {canonicalPersonForUser} from '@/server/person-model';
import {prepareAssignedTaskWrite} from '@/server/assigned-task-access';
import {canReadScopedTools,projectToolsState,prepareScopedToolsWrite,scopedToolsReadFields} from '@/server/scoped-tools-access';
import {readCurrentHouseFields,readToolsFields} from '@/server/operational-read-projections';
import {auditAppendOnly,staffPatchInstalled} from '@/server/staff-save-patch';
import {beginDashboardAppend,readDashboardHouse} from '@/server/house-store';
import {houseReadFields} from '@/server/shared-state-policy';
import {currentHumanAttribution,withHumanAttribution} from '@/server/human-attribution-context';
import {visibleProgramming,timedProgramming,reconcileDeskChecks,deskHoldError} from '@/domain/preflight-timing';
import {isProgrammingScope,programmingWriteError} from "@/domain/frontdesk-programming";
import {sharedVerificationDenial} from "@/server/shared-verification-authorization";
import {linkPublishedActivities} from '@/domain/activity-publication';
import {sharedToolsDenial} from "@/server/shared-tools-authorization";
import {sharedMoneyDenial} from "@/server/shared-money-authorization";
import {cookies} from "next/headers";
import {normalizeCloudbedsWorkRecord} from "@/domain/cloudbeds-work";
import {getSharedDocument,getSharedDocumentMetadata,listAllUsers,saveSharedDocument,sessionUser} from "@/server/house-store";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {isAllowedSharedScope,mergeAuthorizedHouseState,prepareHouseStateForWrite,projectHouseState,scopePermission} from "@/server/shared-state-policy";
import {appendAuditLedger,changedTopLevelKeys} from "@/server/audit-ledger";
import {preserveCanonicalPeopleIdentity} from "@/domain/people-identity-guard";
import {identityAuditFields} from "@/server/identity-audit";
import {providerUnavailableResponse} from "@/server/provider-errors";
import {after} from "next/server";
import {syncEventReadinessThreeSIfActivated} from "@/server/event-readiness-three-s";
import {preserveHumanAttribution} from '@/server/human-attribution-writer';
import {canReadHousekeepingWork} from '@/server/housekeeping-read-access';
export const runtime="nodejs";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
// Source-controlled live policy can change without a stored Tools revision.
const toolsPolicyIdentity=createHash('sha256').update(JSON.stringify(withApapachoLivePolicy({}))).digest('hex');
const housekeepingScope=/^housekeeping-\d{4}-\d{2}-\d{2}$/;
const frontDeskLateCheckoutScope=/^frontdesk-late-checkout-\d{4}-\d{2}-\d{2}$/;
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function authorize(scope:string,mode:"READ"|"WRITE",metadataOnly=false){
  const user=await actor();if(!user)return{user:null,profile:null,response:Response.json({error:"Unauthorized"},{status:401})};
  const profile=await resolvedAccessProfileForUser(user);if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,profile:null,response:Response.json({error:"Property access required."},{status:403})};
  if(isProgrammingScope(scope)&&mode==="WRITE"&&!hasPermission(profile,"FRONT_DESK_VIEW"))return{user:null,profile:null,response:permissionDenied("FRONT_DESK_VIEW")};
  const permission=scopePermission(scope,mode),verificationRead=mode==='READ'&&housekeepingScope.test(scope)&&await canReadHousekeepingWork(profile,scope.slice('housekeeping-'.length));if(scope==='tools'?!canReadScopedTools(profile):permission&&!hasPermission(profile,permission)&&!verificationRead)return{user:null,profile:null,response:permissionDenied(permission||'TOOLS')};
  const needPerson=!metadataOnly&&scope==="house"&&hasPermission(profile,"SHIFT_EXECUTION");
  const bound=needPerson&&mode==="WRITE"&&staffPatchInstalled()?await currentHumanAttribution():undefined;
  const personId=needPerson?(bound?bound.actorPersonId:(await canonicalPersonForUser(user.id))?.id):null;return{user,profile,personId,response:null};
}
const project=(scope:string,state:unknown,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>,actor?:{id:string;personId?:string|null;userCode?:string})=>isProgrammingScope(scope)?visibleProgramming(state):scope==="house"?projectHouseState(state,profile,actor):scope==='tools'&&actor?projectToolsState(state,profile,actor):state;
const projectedDocument=(scope:string,document:Awaited<ReturnType<typeof getSharedDocument>>,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>,actor?:{id:string;personId?:string|null;userCode?:string})=>document?{...document,state:project(scope,document.state,profile,actor)}:{scope,revision:0,state:null,updatedAt:null,updatedBy:null};
const record=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;

/** Human housekeeping state transitions are server-owned so lifecycle clocks,
 * permissions, verification independence and Requirement history cannot be bypassed
 * through the generic shared-state endpoint. VERIFIED -> OPEN remains allowed because
 * it is a conservative source-truth invalidation, never a READY release. */
function housekeepingTransitionBypass(scope:string,before:unknown,after:unknown){if(!housekeepingScope.test(scope))return null;const previous=normalizeCloudbedsWorkRecord(before),next=normalizeCloudbedsWorkRecord(after);for(const [id,state] of Object.entries(next)){const prior=previous[id]?.status??"OPEN";if(state.status===prior)continue;if(prior==="VERIFIED"&&state.status==="OPEN")continue;return `Housekeeping status transition ${prior} → ${state.status} for ${id} must use the canonical /api/housekeeping/work action path.`;}return null;}
function guestCaseMutationBypass(scope:string,before:unknown,after:unknown){if(scope!=="house")return null;const previous=record(before),submitted=record(after);if(!submitted||!("guestCases" in submitted))return null;if(JSON.stringify(previous?.guestCases??[])===JSON.stringify(submitted.guestCases??[]))return null;return"Guest case intake, operational restoration and guest recovery outcomes are server-owned. Use /api/guest-care so an operational fix or failed follow-up cannot be rewritten as verified guest recovery.";}

export async function GET(request:Request,{params}:{params:Promise<{scope:string}>}){
 try{
  const {scope}=await params;
  if(!isAllowedSharedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});
  const metadataOnly=new URL(request.url).searchParams.get('metadata')==='1';
  const access=await authorize(scope,'READ',metadataOnly);
  if(access.response||!access.profile)return access.response!;
  // An unchanged document is not an unchanged authorized projection. No new
  // authority is granted by this identity; it only binds a client's read cache.
  const sorted=(values:string[]|'ALL')=>values==='ALL'?'ALL':[...new Set(values)].sort();
  const readScope=scope==='tools'?{readScope:createHash('sha256').update(JSON.stringify([
   'TOOLS_PROJECTION_V1',toolsPolicyIdentity,
   access.user!.id,access.user!.userCode,access.user!.role,
   sorted(access.profile.properties),sorted(access.profile.permissions),
  ])).digest('hex')}:{};
  if(metadataOnly){
   const metadata=await getSharedDocumentMetadata(scope);
   return Response.json({...(metadata??{scope,revision:0,updatedAt:null,updatedBy:null}),...readScope},{headers:{'cache-control':'no-store'}});
  }
  const fields=scope==='tools'?scopedToolsReadFields(access.profile):scope==='house'?houseReadFields(access.profile):null;
  const dashboard=scope==='house'&&new URL(request.url).searchParams.get('view')==='dashboard';
  const document=dashboard?await readDashboardHouse():fields
   ?scope==='house'?await readCurrentHouseFields(fields):await readToolsFields(fields)
   :scope==='house'?(await readSharedHouseResponse()).document:await getSharedDocument(scope);
  return sharedDocumentResponse(scope,{...projectedDocument(scope,document,access.profile,{id:access.user!.id,personId:access.personId,userCode:access.user!.userCode}),...readScope});
 }catch(error){return providerUnavailableResponse(error);}
}

async function put(request:Request,{params}:{params:Promise<{scope:string}>}){
  const {scope}=await params;if(!isAllowedSharedScope(scope))return Response.json({error:"Unknown shared state scope."},{status:404});const access=await authorize(scope,"WRITE");if(access.response||!access.user||!access.profile)return access.response!;
  if(scope==="access")return Response.json({error:"Access assignments are server-owned. Use /api/auth/users so effective grants and administrator safety are checked."},{status:403});
  const command=request.method==='PATCH';
  if(command&&(scope!=='tools'||!hasPermission(access.profile,'EVENT_PUBLISH')))return Response.json({error:'Recurring Activity publication authority is required.'},{status:403});
  const text=command?await request.text():null;
  if(text!==null&&Buffer.byteLength(text)>16_384)return Response.json({error:'Recurring Activity command is too large. Nothing was saved.'},{status:413});
  let body:{state?:unknown;expectedRevision?:number;recurrence?:unknown;toolsDelta?:unknown;houseDelta?:unknown};
  try{body=text===null?await request.json():JSON.parse(text)}catch{return Response.json({error:'Invalid shared-state request.'},{status:400})}
  if(!body||typeof body!=='object'||command&&Object.keys(body).sort().join(',')!=='expectedRevision,recurrence')return Response.json({error:'Invalid recurring Activity command.'},{status:400});
  const delta=!command&&scope==='tools'&&body.toolsDelta!==undefined;
  const houseDelta=!command&&scope==='house'&&body.houseDelta!==undefined;
  if(body.houseDelta!==undefined&&(!houseDelta||Object.keys(body).sort().join(',')!=='expectedRevision,houseDelta'))return Response.json({error:'Invalid House write envelope.'},{status:400});
  if(body.toolsDelta!==undefined&&(!delta||Object.keys(body).sort().join(',')!=='expectedRevision,toolsDelta'))return Response.json({error:'Invalid Tools write envelope.'},{status:400});
  if(!Number.isSafeInteger(body.expectedRevision)||(!command&&!delta&&!houseDelta&&body.state===undefined))return Response.json({error:"state and expectedRevision are required."},{status:400});
  // All clients receive a fresh authorized precheck. Old clients retain their
  // complete projected current snapshot; new clients negotiate rejection proof
  // only. Response snapshots can reuse an exactly revalidated source version.
  // Valid writes still obtain the original full before-image and final CAS.
  if(scope==='house'){
    const metadata=await getSharedDocumentMetadata('house');
    if(metadata&&metadata.revision>Number(body.expectedRevision)){
      if(request.headers.get(HOUSE_STALE_SAVE_HEADER)===HOUSE_STALE_SAVE_CAPABILITY){
        houseConflictDiagnostic(request,body,'REVISION_PRECHECK','METADATA_ONLY');
        return Response.json({error:'Shared state changed on another device.',conflict:'HOUSE_METADATA_V1',expectedRevision:body.expectedRevision,currentMetadata:metadata},{status:409,headers:{'cache-control':'no-store'}});
      }
      const readback=await readSharedHouseResponse(metadata);
      houseConflictDiagnostic(request,body,'REVISION_PRECHECK',readback.readSource);
      return sharedDocumentResponse(scope,{error:'Shared state changed on another device.',current:projectedDocument(scope,readback.document,access.profile,{id:access.user.id,personId:access.personId,userCode:access.user.userCode})},409);
    }
  }
  const append=houseDelta&&staffPatchInstalled()&&request.headers.get('x-house-audit-view')==='dashboard'&&auditAppendOnly(body.houseDelta)
    ?await beginDashboardAppend():null;
  const current=append?.document??await getSharedDocument(scope),currentRevision=current?.revision||0;if(currentRevision!==body.expectedRevision){if(scope==='house')houseConflictDiagnostic(request,body,'READ_RACE','CANONICAL');return sharedDocumentResponse(scope,{error:"Shared state changed on another device.",current:projectedDocument(scope,current,access.profile,{id:access.user!.id,personId:access.personId,userCode:access.user!.userCode})},409);}
  if(delta){
    try{body.state=applyToolsDelta(project('tools',current?.state,access.profile,{id:access.user.id,userCode:access.user.userCode}),body.toolsDelta);}
    catch(error){return Response.json({error:error instanceof Error?error.message:'Invalid Tools changes.'},{status:400})}
  }
  if(houseDelta){
    if(!current?.state)return Response.json({error:'Canonical House source is unavailable. Nothing was saved.'},{status:503});
    try{body.state=applyHouseDelta(prepareHouseStateForWrite(current.state,access.profile),body.houseDelta);}
    catch(error){return Response.json({error:error instanceof Error?error.message:'Invalid House changes.'},{status:400})}
  }
  let recurrenceResult:{created:number;updated:number;archived:number}|undefined;
  if(command){
    if(!current?.state)return Response.json({error:'Canonical Tools source is unavailable. Nothing was saved.'},{status:503});
    try{const generated=applyActivityRecurrenceCommand(current.state as ToolsState,body.recurrence,access.user.displayName);body.state=generated.state;recurrenceResult={created:generated.created,updated:generated.updated,archived:generated.archived};}
    catch(error){return Response.json({error:error instanceof Error?error.message:'Invalid recurrence. Nothing was saved.'},{status:400})}
  }
  if(scope==="house"){const scoped=prepareAssignedTaskWrite(current?.state,body.state,access.profile,access.personId);if(scoped.denial)return Response.json({ok:false,error:scoped.denial},{status:403});body.state=scoped.state;}
  if(scope==='tools'){if(!current&&!hasPermission(access.profile,'TOOLS'))return Response.json({error:'Canonical Tools source is unavailable; scoped sessions cannot initialize it.'},{status:503});const scoped=prepareScopedToolsWrite(current?.state,body.state,access.profile,access.user);if(scoped.denial)return Response.json({error:scoped.denial},{status:403});body.state=scoped.state;}
  body.state=preserveHumanAttribution(current?.state,body.state,scope==='house'||scope==='tools');
  if(isProgrammingScope(scope)){
    const tools=await getSharedDocument("tools"),events=record(tools?.state)?.calendarEvents;
    const error=programmingWriteError(scope,visibleProgramming(current?.state),body.state,events);
    if(error)return Response.json({error},{status:400});
    body.state=timedProgramming(scope,current?.state,current?.updatedAt,body.state,events,new Date());
    if(!reconcileDeskChecks(current?.state,body.state as Record<string,unknown>))return Response.json({error:deskHoldError(current?.state,body.state as Record<string,unknown>)},{status:409});
  }
  if(scope==="house"){const denied=sharedMoneyDenial(current?.state,body.state,access.profile);if(denied)return Response.json({error:denied},{status:403});}
  if(scope==="tools" && current && !command){
    try{body.state=linkPublishedActivities(current.state as ToolsState,body.state as ToolsState);}
    catch(error){return Response.json({error:error instanceof Error?error.message:"Could not link the activity checklist. Nothing was saved."},{status:400});}
  }
  if(scope==="tools"){const denied=sharedToolsDenial(current?.state,body.state,access.profile,access.user,PROPERTY_ID);if(denied)return Response.json({error:denied},{status:403});}
  if(scope==="house"){const denied=sharedVerificationDenial(current?.state,body.state,access.profile);if(denied)return Response.json({error:denied},{status:403});}
  let nextState:unknown=body.state;if(scope==="tools"){const authCodes=(await listAllUsers()).map(user=>user.userCode);nextState=preserveCanonicalPeopleIdentity(current?.state,body.state,{reservedUserCodes:authCodes});}
  if(scope==="guest-moments"&&JSON.stringify(current?.state??{})!==JSON.stringify(nextState??{}))return Response.json({error:"Guest Moment observations, plans, spend authority and final dispositions are server-owned. Use /api/guest-moments so privacy, approvals, Requirements and history cannot be bypassed."},{status:409});
  if(frontDeskLateCheckoutScope.test(scope)&&JSON.stringify(current?.state??{})!==JSON.stringify(nextState??{}))return Response.json({error:"Late-checkout approval, reversion and departure contact are server-owned. Use /api/front-desk/late-checkout so Cloudbeds truth, authority, Approval history and turnover release controls cannot be bypassed."},{status:409});
  const guestBypass=guestCaseMutationBypass(scope,current?.state,nextState);if(guestBypass){houseConflictDiagnostic(request,body,'PROTECTED_GUEST_CASE','CANONICAL');return Response.json({error:guestBypass},{status:409});}
  const transitionBypass=housekeepingTransitionBypass(scope,current?.state,nextState);if(transitionBypass)return Response.json({error:transitionBypass},{status:409});
  let changed=changedTopLevelKeys(current?.state,nextState),ignored:string[]=[];if(scope==="house"){const merged=mergeAuthorizedHouseState(current?.state,body.state,access.profile);nextState=merged.state;
    const prior=(record(current?.state)?.tasks||[]) as Array<Record<string,unknown>>;
    const mergedRecord=record(merged.state);
    if(mergedRecord&&Array.isArray(mergedRecord.tasks))mergedRecord.tasks=mergedRecord.tasks.map((row:Record<string,unknown>)=>{
      const previous=prior.find(t=>t.id===row.id);
      if(JSON.stringify(previous)===JSON.stringify(row))return row;
      if(!["IN_PROGRESS","SUBMITTED"].includes(String(row.status)))return row;
      const performers=Array.isArray(previous?.performedByUserIds)?previous.performedByUserIds:[];
      return {...row,performedByUserIds:[...new Set([...performers,access.user!.id])],...(row.status==="SUBMITTED"?{submittedByUserId:access.user!.id}:{})};
    });changed=merged.changedKeys;ignored=merged.deniedKeys;if(!changed.length&&ignored.length)return Response.json({error:"No authorized House OS fields were changed.",ignoredFields:ignored},{status:403});}
  if(!changed.length)return sharedDocumentResponse(scope,{...projectedDocument(scope,current,access.profile,{id:access.user!.id,personId:access.personId,userCode:access.user!.userCode}),...(recurrenceResult?{recurrenceResult}:{})});const identity=(staffPatchInstalled()?await currentHumanAttribution():undefined)??await identityAuditFields(access.user);const result=append?await append.save(nextState,access.user.displayName):await saveSharedDocument(scope,nextState,currentRevision,access.user.displayName);if(!result.ok){if(scope==='house')houseConflictDiagnostic(request,body,'CAS_RACE','CANONICAL');return sharedDocumentResponse(scope,{error:"Shared state changed on another device.",current:projectedDocument(scope,result.current,access.profile,{id:access.user!.id,personId:access.personId,userCode:access.user!.userCode})},409);}
  let auditWarning:string|undefined;try{await appendAuditLedger({actor:access.user.displayName,...identity,action:"UPDATE_SHARED_STATE",scope,target:scope,changedKeys:changed,source:"HOUSE_OS",beforeRevision:currentRevision,afterRevision:result.document.revision,note:ignored.length?`Preserved unauthorized fields: ${ignored.join(", ")}`:undefined});}catch(error){auditWarning=error instanceof Error?error.message:"Audit append failed";}
  if(scope==="tools"&&(changed.includes("calendarEvents")||changed.includes("eventPlans")||changed.includes("standards")))after(async()=>{try{await syncEventReadinessThreeSIfActivated()}catch(error){console.error("Event Readiness Three-S background sync failed",error)}});
  return sharedDocumentResponse(scope,{...projectedDocument(scope,result.document,access.profile,{id:access.user!.id,personId:access.personId,userCode:access.user!.userCode}),ignoredFields:ignored,auditWarning,...(recurrenceResult?{recurrenceResult}:{})});
}
async function putHandler(request:Request,context:{params:Promise<{scope:string}>}){try{return await put(request,context);}catch(error){return providerUnavailableResponse(error);}}

export const PUT=withHumanAttribution(putHandler);

export const PATCH=withHumanAttribution(putHandler);
