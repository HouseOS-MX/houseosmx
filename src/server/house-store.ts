import {clockIdentity,clockLabel,DEVICE,RESERVATION} from '@/domain/time-clock';
import {ownerSettings,mailReady,pendingCredential,sendPasswordLink,matchesIdentity,validSetupLink,newCredential,validPassword,checkPassword,emailOnly,emailSessionAllowed} from './owner-email';
import {scheduleWriteKeys} from '@/domain/schedule-write';
import {staffPatch,exactPatchReceipt,staffPatchInstalled} from './staff-save-patch';
import {rememberSaveSource,takeSaveSource} from './save-source';
import {operationalHouseState} from "@/domain/house-transport";
import {operatingDateFor} from "@/domain/operating-day";
import {measureActionPhase,measureAuthProviderPhase,recordAuthProviderAttempt} from "@/server/action-timing";
import {createSharedSaveTrace,measureSharedSavePhase,type SharedSaveContext} from "@/server/shared-save-timing";
import {createHash,randomBytes,randomUUID,scryptSync} from "node:crypto";
import * as sqlite from "@/server/house-db";
import {transientHttpError,withRetry} from "@/server/retry";
import {withApapachoLivePolicy} from "@/config/properties/apapacho-live-policy";
import {withRuntimeStateCollections} from "@/domain/runtime-state-compat";
import {isProviderUnavailableError,ProviderUnavailableError} from "@/server/provider-errors";
import {SessionIssuanceError,createSessionToken,matchesVerifiedCredential,recordVerifiedCredential,sessionTokenMatchesCredential} from './session-token';
import {captureAuthenticatedActor,currentHumanAttribution,isSystemAuthor} from './human-attribution-context';
import {attributeHumanWrite,humanWriteScope,preserveHumanAttribution} from './human-attribution-writer';
import {nextAvailableUserCode} from '@/domain/user-code-policy';
import type {ToolsState} from '@/domain/tools';
import type {GuestCase,RuntimeState} from '@/domain/types';
import {UNKNOWN_LOGIN_SOURCE,loginAccount,loginPinMatches,loginSecurityEvent,loginStorageUnavailable} from './login-protection';
import {isDeepStrictEqual} from 'node:util';
import type {OperationalEvent} from './binding-store';
import {CALENDAR_OWNER_AUDIT,CalendarOwnerError,calendarOwnerView,prepareCalendarOwnerCorrection,type CalendarOwnerRequest} from './calendar-owner-correction';
import {retainedHouseAuditTransport,restoreRetainedHouseAudit} from './house-save-transport';

export type StoredUser=sqlite.StoredUser;
export type SharedDocument=sqlite.SharedDocument;
/** System producer only. The managed contract preserves canonical records under
 * the same House CAS/guards and returns a durable bounded operation receipt.
 * A timed-out write is never replayed: one read-only receipt lookup may establish
 * its committed outcome; otherwise the original unavailable result propagates. */
export async function saveFrontDeskHouseChanges(before:SharedDocument,next:unknown,requestId:string){
 const {frontDeskHouseDelta,validFrontDeskReceipt,FRONT_DESK_PROPERTY,FRONT_DESK_WRITER}=await import('@/domain/front-desk-house-write');
 if(before.scope!=='house'||!Number.isSafeInteger(before.revision)||before.revision<1||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId))throw Error('Invalid Front Desk operation identity.');
 (await import('./room-move-proof-protection')).assertRoomMoveProofPreserved(before.state,next);
 const state=preserveHumanAttribution(before.state,next),delta=frontDeskHouseDelta(before.state,state);
 if(!remoteConfig()){
  // Keep the existing synchronous SQLite CAS for non-hosted development. It has
  // no remote lost-response boundary; do not fabricate a managed receipt.
  const saved=await saveSharedDocument('house',state,before.revision,FRONT_DESK_WRITER);
  return saved.ok?{ok:true as const,receipt:null}:{ok:false as const};
 }
 const body=JSON.stringify({p_property:FRONT_DESK_PROPERTY,p_actor:FRONT_DESK_WRITER,p_request:requestId,p_revision:before.revision,p_delta:delta});
 class UnconfirmedReceipt extends Error{}
 try{
  const result=await remoteRequest<unknown>('rpc/houseos_commit_front_desk_house_delta',{method:'POST',body},{scopeClass:'HOUSE',expectedRevision:before.revision});
  if(validFrontDeskReceipt(result,requestId,before.revision))return{ok:true as const,receipt:result};
  const conflict=result as {ok?:unknown;conflict?:unknown;currentRevision?:unknown}|null;
  if(conflict?.ok===false&&conflict.conflict===true&&typeof conflict.currentRevision==='number'&&Number.isSafeInteger(conflict.currentRevision)&&conflict.currentRevision!==before.revision)return{ok:false as const};
  throw new UnconfirmedReceipt('Front Desk save outcome is unconfirmed.');
 }catch(error){
  if(!isProviderUnavailableError(error)&&!(error instanceof UnconfirmedReceipt))throw error;
  try{
   const receipt=await remoteRequest<unknown>('rpc/houseos_read_front_desk_house_receipt',{method:'POST',body});
   if(validFrontDeskReceipt(receipt,requestId,before.revision))return{ok:true as const,receipt};
  }catch{/* No receipt means unknown, never permission to replay the write. */}
  throw error;
 }
}
/** Accounting and its owning Bar purchase commit together; never a browser-selected write scope. */
export async function commitAccountingDocuments(propertyId:string,writes:import('./accounting-transaction').AccountingWrite[],audit:OperationalEvent){
 if(!(await import('./accounting-transaction')).validAccountingTransaction(propertyId,writes,audit))throw Error('Invalid Accounting transaction scope.');
 if(!remoteConfig()){await initializeLocalWorldBarAudit();return sqlite.saveRoomMoveDocuments(writes,audit,audit.actor);}
 return remoteRequest<{ok:boolean;documents?:SharedDocument[]}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:writes,p_events:[audit],p_updated_by:audit.actor})});
}
export type WorldBarEventRow={id:string;occurred_at:string;payload_json:Record<string,unknown>};
/** Fixed incident only. Reuses the existing atomic CAS+audit transaction, with
 * no generic attribution pass over historical records and no write retry. */
export async function commitMadrilenaAttributionRepair(reviewedHash:string){
 const {MADRILENA_REPAIR:r,prepareMadrilenaAttributionRepair}=await import('./madrilena-attribution-repair-proof');
 const actor=await currentHumanAttribution();
 if(!actor||actor.actorRole!=='Owner'||!actor.actorPersonId)throw Error('Authenticated Owner attribution is required.');
 const before=await getSharedDocumentRaw(r.scope);if(!before)throw Error('The incident document is unavailable.');
 const repair=prepareMadrilenaAttributionRepair(before,reviewedHash);
 const audit:OperationalEvent={id:r.id,occurredAt:new Date().toISOString(),propertyId:r.propertyId,eventType:r.eventType,source:'HOUSE_OS',entityType:r.entityType,entityId:r.caseId,actor:actor.actorName,correlationId:r.id,
  payload:{caseId:r.caseId,requestId:r.id,scope:r.scope,expectedRevision:r.revision,committedRevision:r.revision+1,beforeHash:repair.beforeHash,afterHash:repair.afterHash,fieldCount:27,paths:repair.paths,actor,confirmationAt:r.confirmedAt}};
 const writes=[{scope:r.scope,state:repair.state,expectedRevision:r.revision}];
 if(!remoteConfig()){await initializeLocalWorldBarAudit();return sqlite.saveRoomMoveDocuments(writes,audit,actor.actorName);}
 return remoteRequest<{ok:boolean;documents?:SharedDocument[]}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:writes,p_events:[audit],p_updated_by:actor.actorName})});
}
/** Keep the dated departure control, its audit ledger entry, and the original save receipt together. */
export async function commitDepartureControl(input:{
 scope:string; before:SharedDocument|null; next:unknown; actor:StoredUser; event:OperationalEvent;
 ledgerEntry:import('./audit-ledger').SystemAuditEntry;
}){
 const {scope,before,next,actor:user,event,ledgerEntry}=input;
 const actor=await currentHumanAttribution();
 if(!actor||actor.actorUserId!==user.id||!/^frontdesk-late-checkout-\d{4}-\d{2}-\d{2}$/.test(scope)||
   (before&&before.scope!==scope)||event.entityType!=='DEPARTURE_CONTROL_SAVE'||event.entityId!==event.id||
   event.sourceRef!==scope||event.actor!==user.displayName||event.payload.actorUserId!==user.id||
   event.propertyId!==(process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192')||event.source!=='HOUSE_OS'||
   !['LATE_CHECKOUT_APPROVED','LATE_CHECKOUT_REVERTED','DEPARTURE_CONTACT'].includes(event.eventType)||
   ledgerEntry.action!==event.eventType||ledgerEntry.scope!==scope||ledgerEntry.id!==event.id)
   throw Error('Invalid departure control transaction.');
 const ledger=await getSharedDocumentRaw('audit-ledger');
 const entries=(ledger?.state as {entries?:unknown[]}|undefined)?.entries;
 if(ledger&&!Array.isArray(entries))throw Error('Departure audit ledger is unavailable.');
 const writes=[
   {scope,expectedRevision:before?.revision||0,state:attributeHumanWrite(scope,before?.state,next,actor)},
   {scope:'audit-ledger',expectedRevision:ledger?.revision||0,state:{entries:[{...ledgerEntry,...actor},...(entries||[])].slice(0,2000)}},
 ];
 if(remoteConfig())return remoteRequest<{ok:boolean}>('rpc/houseos_commit_shared_documents',{method:'POST',
   body:JSON.stringify({p_writes:writes,p_events:[event],p_updated_by:user.displayName})});
 await(await import('./binding-store')).listOperationalEvents({entityType:event.entityType,entityId:event.id,limit:1});
 return sqlite.saveRoomMoveDocuments(writes,event,user.displayName);
}
/** Bar-only order/index + mandatory audit, reusing the existing transaction. */
export async function commitBarOrderDocuments(propertyId:string,writes:Array<{scope:string;state?:unknown;expectedRevision:number;assertOnly?:boolean}>,audit:OperationalEvent){
 if(!validBarTransaction(propertyId,writes,audit))throw Error('Invalid Bar order transaction scope.');
 if(!remoteConfig()){await initializeLocalWorldBarAudit();return sqlite.saveBarOrderDocuments(writes,audit);}
 return remoteRequest<{ok:boolean;documents?:SharedDocument[]}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:writes,p_events:[audit],p_updated_by:audit.actor})});
}
export function validBarTransaction(propertyId:string,writes:Array<{scope:string;assertOnly?:boolean}>,audit:OperationalEvent){
 const month=typeof audit.payload.purchaseDate==='string'?audit.payload.purchaseDate.slice(0,7):null,purchase=month&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month)?`bar-purchases:${propertyId}:${month}`:null;
 const mutable=writes.filter(w=>!w.assertOnly),assertions=writes.filter(w=>w.assertOnly),allowed=new Set([`bar-order-index:${propertyId}`,`bar-order:${propertyId}:${audit.entityId}`,...(purchase?[purchase]:[])]);
 return propertyId==='8335835769864192'&&audit.propertyId===propertyId&&audit.entityType==='BAR_REPLENISHMENT'&&/^\d{4}-\d{2}-\d{2}$/.test(audit.entityId)&&writes.length>=2&&writes.length<=4&&new Set(writes.map(w=>w.scope)).size===writes.length&&mutable.length>=2&&mutable[0].scope===`bar-order-index:${propertyId}`&&mutable.every(w=>allowed.has(w.scope))&&(assertions.length<=1&&assertions.every(w=>w.scope==='parrot-inventory-apapacho')||
  audit.eventType==='BAR_ORDER_ORDER'&&!purchase&&assertions.length===2&&assertions[0].scope==='parrot-inventory-apapacho'&&assertions[1].scope==='bar-inventory-standard:'+propertyId);
}
/** Only the governed producer can prepare one review draft. Existing Bar writes
 * and their validators remain unchanged; all three source revisions are asserted. */
export async function commitScheduledBarDraft(propertyId:string,writes:Array<{scope:string;state?:unknown;expectedRevision:number;assertOnly?:boolean}>,audit:OperationalEvent){
 const {liveSourceRefreshAllowed}=await import('./live-source-policy');
 const expected=new Set(['parrot-inventory-apapacho',`bar-inventory-standard:${propertyId}`,`bar-order-index:${propertyId}`]);
 if(!liveSourceRefreshAllowed('PARROT',propertyId)||propertyId!=='8335835769864192'||audit.propertyId!==propertyId||audit.entityType!=='BAR_REPLENISHMENT'||audit.eventType!=='BAR_ORDER_AUTO_GENERATE'||audit.actor!=='SYSTEM · Bar weekly draft'||!/^\d{4}-\d{2}-\d{2}$/.test(audit.entityId)||writes.length!==4||new Set(writes.map(w=>w.scope)).size!==4||writes[0].scope!==`bar-order:${propertyId}:${audit.entityId}`||writes[0].assertOnly||writes.slice(1).some(w=>w.assertOnly!==true||!expected.has(w.scope)))throw Error('Invalid scheduled Bar draft transaction.');
 if(!remoteConfig()){await initializeLocalWorldBarAudit();return sqlite.saveRoomMoveDocuments(writes,audit,audit.actor);}
 return remoteRequest<{ok:boolean;documents?:SharedDocument[]}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:writes,p_events:[audit],p_updated_by:audit.actor})});
}
async function initializeLocalWorldBarAudit(){await(await import('./binding-store')).listOperationalEvents({limit:1});}
/** Dedicated domain adapter: no new RPC, schema, grant, or generic browser write scope. */
export async function commitWorldBarDocument(propertyId:string,state:unknown,expectedRevision:number,audit:OperationalEvent){
 const scope=`world-at-bar:${propertyId}`;
 if(audit.propertyId!==propertyId||audit.entityType!=='WORLD_AT_BAR')throw new Error('Invalid game audit scope');
 if(!remoteConfig()){await initializeLocalWorldBarAudit();return sqlite.saveWorldBarDocument(scope,state,expectedRevision,audit);}
 return remoteRequest<{ok:boolean;documents?:SharedDocument[]}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:[{scope,state,expectedRevision}],p_events:[audit],p_updated_by:audit.actor})});
}
export type RoomMoveWrite={scope:string;state?:unknown;expectedRevision:number;assertOnly?:boolean};
/** One Owner-confirmed physical-hold batch plus its audit, atomically. No work/READY or Guest lifecycle writes. */
export async function commitRoomMoveHoldClearance(writes:RoomMoveWrite[],actorName:string,audit:OperationalEvent){
 const house=writes.find(w=>!w.assertOnly),actor=await currentHumanAttribution();
 if(writes.length!==2||!house||house.scope!=='house'||writes.filter(w=>!w.assertOnly).length!==1||!writes.some(w=>w.assertOnly&&w.scope==='canonical:8335835769864192:pms-today')||audit.eventType!=='ROOM_MOVE_PHYSICAL_HOLDS_CLEARED'||audit.entityType!=='ROOM_MOVE_HOLD_BATCH'||audit.propertyId!=='8335835769864192'||!actor||actor.actorName!==actorName)throw Error('Invalid authenticated physical-hold clearance transaction.');
 const before=await getSharedDocumentRaw('house');if((before?.revision||0)!==house.expectedRevision)return{ok:false as const};
 const {assertPhysicalHoldClearanceDelta}=await import('./room-move-hold-delta');
 assertPhysicalHoldClearanceDelta(before?.state,house.state,audit,actor);
 const prepared=writes.map(w=>w===house?{...w,state:attributeHumanWrite('house',before?.state,w.state,actor)}:w),event={...audit,payload:{...audit.payload,actor}};
 if(remoteConfig())return remoteRequest<{ok:boolean;documents?:SharedDocument[]}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:prepared,p_events:[event],p_updated_by:actorName})});
 await(await import('./binding-store')).listOperationalEvents({entityId:audit.entityId,limit:1});
 return sqlite.saveRoomMoveDocuments(prepared,event,actorName);
}
/** Existing transaction/ACL only: no new RPC, grant or schema. Never exposed as a generic API. */
export async function commitRoomMoveDocuments(writes:RoomMoveWrite[],actorName:string,audit?:OperationalEvent){
 const mutations=writes.filter(w=>!w.assertOnly),house=mutations.find(w=>w.scope==='house');
 // A room inspection may accompany exactly one dated work mutation, never
 // a house edit. The private day scope stays outside the generic shared API.
 const dorm=mutations.find(w=>/^dorm-inspections-8335835769864192-\d{4}-\d{2}-\d{2}$/.test(w.scope));
 if(dorm&&(house||audit||!Array.isArray(dorm.state)||mutations.length!==2))throw Error('Invalid shared inspection transaction.');
 if(writes.length>8||!mutations.length||mutations.some(w=>w!==dorm&&w.scope!=='house'&&!/^housekeeping-\d{4}-\d{2}-\d{2}$/.test(w.scope))
  ||mutations.filter(w=>w!==dorm&&w.scope!=='house').length!==1||house&&(!audit||audit.eventType!=='ROOM_MOVE_PHYSICAL_RECONCILED'||audit.propertyId!=='8335835769864192'||audit.entityType!=='GUEST_CASE'))throw Error('Invalid bounded physical reconciliation transaction.');
 const actor=await currentHumanAttribution();if(!actor||actor.actorName!==actorName)throw Error('Authenticated physical-work attribution is unavailable.');
 const prepared=await Promise.all(writes.map(async w=>{
  if(w.assertOnly)return w;
  const before=takeSaveSource(w.scope,w.expectedRevision)??await getSharedDocumentRaw(w.scope);if((before?.revision||0)!==w.expectedRevision)return null;
  return{...w,state:attributeHumanWrite(w.scope,before?.state,w.state,actor)};
 }));
 if(prepared.some(w=>!w))return{ok:false as const};
 const inputs=prepared as RoomMoveWrite[];
 let result:{ok:boolean;documents?:SharedDocument[]};
 if(remoteConfig())result=await remoteRequest('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:inputs,p_events:audit?[{...audit,payload:{...audit.payload,actor}}]:[],p_updated_by:actorName})});
 else{await (await import('./binding-store')).listOperationalEvents({entityId:audit?.entityId,limit:1});result=sqlite.saveRoomMoveDocuments(inputs,audit?{...audit,payload:{...audit.payload,actor}}:undefined,actorName);}
 if(result.ok)for(const w of mutations.filter(w=>w.scope.startsWith('housekeeping-'))){try{await(await import('./backend-revision-bus')).publishBackendRevision({scope:w.scope,fromRevision:w.expectedRevision,revision:w.expectedRevision+1,keys:null});}catch{/* Durable CAS remains authoritative; normal reconnect/reload reads it. */}}
 return result;
}
export type WorldBarHistoryQuery={id?:string;from?:string;to?:string;after?:string;limit:number;revision?:number;throughRevision?:number;afterRevision?:number;occurredFrom?:string;occurredBefore?:string;revisionOrder?:'asc'|'desc'};
export async function readWorldBarEventRows(propertyId:string,input:WorldBarHistoryQuery):Promise<WorldBarEventRow[]>{
 if(!Number.isSafeInteger(input.limit)||input.limit<1||input.limit>1000)throw new Error('Invalid game history bound');
 for(const n of [input.revision,input.throughRevision,input.afterRevision])if(n!==undefined&&(!Number.isSafeInteger(n)||n<0))throw new Error('Invalid game history revision');
 if(!remoteConfig()){await initializeLocalWorldBarAudit();return sqlite.readWorldBarEventRows(propertyId,input);}
 const q=new URLSearchParams({select:'id,occurred_at,payload_json',property_id:`eq.${propertyId}`,entity_type:'eq.WORLD_AT_BAR',order:'id.asc',limit:String(input.limit)});
 if(input.id)q.set('id',`eq.${input.id}`);
 if(input.after)q.set('id',`gt.${input.after}`);
 if(input.from)q.append('payload_json->>effectiveAt',`gte.${input.from}`);
 if(input.to)q.append('payload_json->>effectiveAt',`lt.${input.to}`);
 if(input.revision!==undefined)q.append('payload_json->revision',`eq.${input.revision}`);
 if(input.throughRevision!==undefined)q.append('payload_json->revision',`lte.${input.throughRevision}`);
 if(input.afterRevision!==undefined)q.append('payload_json->revision',`gt.${input.afterRevision}`);
 if(input.occurredFrom)q.append('occurred_at',`gte.${input.occurredFrom}`);
 if(input.occurredBefore)q.append('occurred_at',`lt.${input.occurredBefore}`);
 if(input.revisionOrder)q.set('order',`payload_json->revision.${input.revisionOrder},id.asc`);
 return remoteRequest<WorldBarEventRow[]>(`houseos_operational_events?${q}`);
}
export type SharedDocumentMetadata=Omit<SharedDocument,"state">;
export type DevelopmentArchivePage={revision:number;entryCount:number;entryIndex:number;operatingDate:string|null;archivedAt:string|null;taskCount:number;offset:number;tasks:unknown[]};
/** Read-only history, never an operating-day write/read barrier. Authorization belongs to the route. */
export async function getDevelopmentArchivePage(entry:number,offset:number,limit:number):Promise<DevelopmentArchivePage>{
 if(![entry,offset,limit].every(Number.isSafeInteger)||entry<0||offset<0||entry>2147483647||offset>2147483647||limit<1||limit>25)throw new Error('Invalid archive page');
 if(remoteConfig())return remoteRequest<DevelopmentArchivePage>('rpc/houseos_get_development_archive',{method:'POST',body:JSON.stringify({p_entry:entry,p_offset:offset,p_limit:limit})});
 const doc=sqlite.getSharedDocument('house'),archive=(doc?.state as {developmentTaskArchive?:Array<{operatingDate:string;archivedAt:string;tasks:unknown[]}>}|undefined)?.developmentTaskArchive??[],day=archive[entry];
 const page={revision:doc?.revision??0,entryCount:archive.length,entryIndex:entry,operatingDate:day?.operatingDate??null,archivedAt:day?.archivedAt??null,taskCount:day?.tasks.length??0,offset,tasks:day?.tasks.slice(offset,offset+limit)??[]};
 if(Buffer.byteLength(JSON.stringify(page))>262144)throw new Error('Archive page exceeds 256 KiB; request fewer tasks');
 return page;
}
type RemoteUserRow={id:string;user_code:string|null;display_name:string;role:string;pin_salt:string;pin_hash:string;active:boolean;created_at:string};
type RemoteSessionRow={user_id?:string;expires_at:string;user?:RemoteUserRow|null};
type RemoteDocumentRow={scope:string;revision:number;state_json:unknown;updated_at:string;updated_by:string};
type RemoteDocumentMetadataRow={scope:string;revision:number;updated_at:string;updated_by:string};
const sha256=(value:string)=>createHash("sha256").update(value).digest("hex");
const pinHash=(pin:string,salt:string)=>scryptSync(pin,salt,32).toString("hex");
const publicUser=(row:RemoteUserRow):StoredUser=>({id:row.id,userCode:row.user_code||"",displayName:row.display_name,role:row.role,active:Boolean(row.active),createdAt:row.created_at});
const validUserCode=(value:string)=>/^\d{2}$/.test(value)&&value!=="00";
const SUPABASE_REQUEST_TIMEOUT_MS=8_000;
const projectSharedDocument=(scope:string,document:SharedDocument|null):SharedDocument|null=>{
 if(!document)return null;
 if(scope==="tools")return{...document,state:withApapachoLivePolicy(document.state)};
 if(scope==="house")return{...document,state:operationalHouseState(withRuntimeStateCollections(document.state))};
 return document;
};
function remoteConfig(){const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();const requireManaged=process.env.HOUSEOS_REQUIRE_MANAGED_DB==="true"||Boolean(process.env.VERCEL);if(Boolean(url)!==Boolean(key))throw new Error("Supabase production storage is partially configured. Set SUPABASE_URL with SUPABASE_SECRET_KEY (preferred) or SUPABASE_SERVICE_ROLE_KEY (legacy).");if(!url&&!key&&requireManaged)throw new Error("Managed Supabase storage is required on this hosted House OS deployment.");return url&&key?{url,key,opaque:key.startsWith("sb_secret_")}:null;}
export function storageMode(){return remoteConfig()?"supabase":"sqlite" as const;}
async function remoteRequest<T>(path:string,init:RequestInit={},sharedSave?:SharedSaveContext){const config=remoteConfig();if(!config)throw new Error("Managed database is not configured.");const authHeaders:Record<string,string>={apikey:config.key};if(!config.opaque)authHeaders.Authorization=`Bearer ${config.key}`;const method=(init.method||"GET").toUpperCase(),resource=path.split("?")[0],requestId=randomUUID();const run=async()=>{const started=Date.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),SUPABASE_REQUEST_TIMEOUT_MS);const abort=()=>controller.abort();init.signal?.addEventListener("abort",abort,{once:true});let status:number|null=null,upstreamRequestId:string|undefined;const trace=createSharedSaveTrace(sharedSave,init.body,requestId);try{const response=await measureSharedSavePhase(trace,"headers",()=>measureAuthProviderPhase("auth_provider_headers",()=>fetch(`${config.url}/rest/v1/${path}`,{...init,cache:"no-store",signal:controller.signal,headers:{...authHeaders,"content-type":"application/json",...(init.headers||{})}})));status=response.status;try{upstreamRequestId=response.headers.get("sb-request-id")||undefined}catch{/* Optional correlation only. */}trace?.response(status,upstreamRequestId);const text=await measureSharedSavePhase(trace,"body",()=>measureAuthProviderPhase("auth_provider_body",()=>response.text()));trace?.body(text);let data:unknown=null;try{data=text?JSON.parse(text):null}catch{data=text;}if(!response.ok){const row=data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:null;const message=typeof row?.message==="string"?row.message:typeof row?.error_description==="string"?row.error_description:typeof row?.hint==="string"?row.hint:`Supabase request failed (${response.status}).`;if([502,503,504,520,521,522].includes(response.status))throw new ProviderUnavailableError({code:"SUPABASE_ORIGIN_UNAVAILABLE",message,status:response.status,requestId,durationMs:Date.now()-started});const error=new Error(message) as Error&{status?:number;data?:unknown};error.status=response.status;error.data=data;throw error;}trace?.receipt(data);return data as T;}catch(error){if(error instanceof ProviderUnavailableError)throw error;const durationMs=Date.now()-started;if(controller.signal.aborted&&!init.signal?.aborted)throw new ProviderUnavailableError({code:"SUPABASE_TIMEOUT",message:`Supabase ${resource} timed out.`,status:504,requestId,durationMs,cause:error});if(error instanceof TypeError)throw new ProviderUnavailableError({code:"SUPABASE_NETWORK_FAILURE",message:`Supabase ${resource} network request failed.`,requestId,durationMs,cause:error});throw error;}finally{clearTimeout(timer);init.signal?.removeEventListener("abort",abort);recordAuthProviderAttempt({requestId,resource,method,status,upstreamRequestId});trace?.finish();}};try{return await measureActionPhase(method==="GET"?"database_read":"database_write",()=>method==="GET"?withRetry(run,{attempts:3,baseDelayMs:120,maxDelayMs:900,shouldRetry:error=>!(error instanceof ProviderUnavailableError)&&transientHttpError(error)}):run());}catch(error){if(error instanceof ProviderUnavailableError)console.error(JSON.stringify({event:"provider_request_failed",provider:"supabase",code:error.code,status:error.status,requestId:error.requestId,durationMs:error.durationMs,method,resource}));throw error;}}
export async function countUsers(){if(!remoteConfig())return sqlite.countUsers();const rows=await remoteRequest<Array<{id:string}>>("houseos_users?select=id&active=eq.true");return rows.length;}
async function activeIdentities(){if(!remoteConfig())return sqlite.listUsers();const rows=await remoteRequest<RemoteUserRow[]>("houseos_users?select=*&active=eq.true&order=display_name.asc");return rows.map(publicUser);}
async function allIdentities(){if(!remoteConfig())return sqlite.listAllUsers();const rows=await remoteRequest<RemoteUserRow[]>("houseos_users?select=*&order=active.desc,display_name.asc");return rows.map(publicUser);}
export async function listUsers(){return (await activeIdentities()).filter(u=>!clockIdentity(u.role));}
export async function listAllUsers(){return (await allIdentities()).filter(u=>!clockIdentity(u.role));}
export async function clockAccounts(){
 if(!remoteConfig())return sqlite.listAllUsers();
 const rows=await remoteRequest<RemoteUserRow[]>("houseos_users?select=id,user_code,display_name,role,active,created_at");
 return rows.map(publicUser);
}
export async function reserveClockCode(personId?:string){
 const label=personId?clockLabel(personId):DEVICE,role=personId?RESERVATION:DEVICE;
 for(let attempt=0;attempt<4;attempt++){
  const existing=(await clockAccounts()).find(r=>r.displayName===label&&r.role===role);
  if(existing)return existing;
  const code=await nextUserCode(),id=randomUUID(),createdAt=new Date().toISOString();
  try{
   if(remoteConfig()){
    const row={id,user_code:code,display_name:label,role,active:false,created_at:createdAt,pin_salt:randomBytes(16).toString('hex'),pin_hash:'clock-disabled'};
    const created=await remoteRequest<Array<{id:string}>>('houseos_users?select=id',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
    if(created[0]?.id!==id)throw Error('Clock code reservation not confirmed.');
   }else sqlite.reserveClockIdentity(id,code,label,role);
   return {id,userCode:code,displayName:label,role,active:false,createdAt};
  }catch(e){
   if((e as {status?:number}).status!==409&&!(e instanceof Error&&e.message.includes('UNIQUE constraint')))throw e;
  }
 }
 throw Error('Unable to reserve a unique clock code.');
}
export async function nextUserCode(){if(!remoteConfig())return sqlite.nextUserCode();const [users,document]=await Promise.all([allIdentities(),getSharedDocumentRaw('tools')]);const state=(document?.state||{}) as Partial<ToolsState>;return nextAvailableUserCode({users,people:state.people||[],retiredUserCodes:state.retiredUserCodes,recyclableUserCodes:state.recyclableUserCodes,pendingUserCodeReleases:state.pendingUserCodeReleases});}
export async function createUser(displayName:string,role:string,pin:string,userCode?:string,active=true){
 if(!remoteConfig())return sqlite.createUser(displayName,role,pin,userCode,active);if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const clean=displayName.trim();if(clean.length<2)throw new Error("Display name is required.");const code=(userCode||await nextUserCode()).trim();if(!validUserCode(code))throw new Error("User code must be 01–99. Code 00 is reserved.");const row={id:randomUUID(),user_code:code,display_name:clean,role,pin_salt:randomBytes(16).toString("hex"),pin_hash:"",active,created_at:new Date().toISOString()};row.pin_hash=pinHash(pin,row.pin_salt);
 try{const rows=await remoteRequest<RemoteUserRow[]>("houseos_users",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify(row)});return publicUser(rows[0]);}catch(error){if((error as Error&{status?:number}).status===409)throw new Error("That user name or two-digit user code is already assigned.");throw error;}
}
// An invitation reserves one ordinary internal identity for auditing and the
// existing distributed limiter. No PIN is generated and no password is returned.
export async function stageOwnerInvitation(code:string){
 const config=ownerSettings();
 if(!config||!mailReady()||!remoteConfig()||!validUserCode(code))throw Error('Owner email setup is unavailable.');
 const row={id:config.id,user_code:code,display_name:'Owner 1',role:'Owner',active:false,
  pin_salt:randomBytes(32).toString('hex'),pin_hash:pendingCredential(config)+':staged',created_at:new Date().toISOString()};
 const saved=await remoteRequest<RemoteUserRow[]>('houseos_users',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(row)});
 if(saved[0]?.id!==config.id)throw Error('Owner invitation was not saved.');
 return publicUser(saved[0]);
}
async function ownerRecord(){
 const config=ownerSettings();
 if(!config||!remoteConfig())return null;
 const [row]=await remoteRequest<RemoteUserRow[]>('houseos_users?select=*&id=eq.'+config.id+'&limit=1');
 return row&&validUserCode(row.user_code||'')?{row,config}:null;
}
async function rotateOwner(row:RemoteUserRow,changes:Partial<RemoteUserRow>){
 // A single conditional update wins even when two tabs redeem the same link.
 const filters=new URLSearchParams({id:'eq.'+row.id,role:'eq.Owner',active:'eq.'+row.active,
  user_code:'eq.'+row.user_code,pin_salt:'eq.'+row.pin_salt});
 const [saved]=await remoteRequest<RemoteUserRow[]>('houseos_users?'+filters,{
  method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(changes)});
 return saved;
}
export async function finishOwnerInvitation(){
 const account=await ownerRecord();
 if(!account)throw Error('Owner invitation unavailable.');
 const {row,config}=account;
 if(row.active||row.pin_hash!==pendingCredential(config)+':staged')throw Error('Owner invitation changed.');
 const ready=await rotateOwner(row,{pin_hash:pendingCredential(config),pin_salt:randomBytes(32).toString('hex')});
 if(!ready)throw Error('Owner invitation changed.');
 await sendPasswordLink(ready,config);
}
export async function requestOwnerLink(email:string){
 if(!email||email.trim().toLowerCase()!==ownerSettings()?.email)return;
 const account=await ownerRecord();
 if(!account||email.trim().toLowerCase()!==account.config.email||!matchesIdentity(account.row,account.config))return;
 await sendPasswordLink(account.row,account.config);
}
export async function setOwnerPassword(token:string,password:string){
 const account=await ownerRecord();
 if(!account)return false;
 const {row,config}=account;
 if(!validSetupLink(row,config,token)||!validPassword(password,config))return false;
 const credential=await newCredential(password,config);
 if(!validSetupLink(row,config,token))return false;
 // Existing s1 cookies immediately fail their signature check on salt/hash rotation.
 const saved=await rotateOwner(row,{...credential,active:true});
 return !!saved&&saved.active&&saved.pin_hash===credential.pin_hash;
}
export async function authenticateOwnerEmail(email:string,password:string,source:string){
 const account=await ownerRecord();
 if(!account)return null;
 const {row,config}=account;
 const attemptId=randomUUID();
 const limit=async(success:boolean|null)=>{
  const result=await remoteRequest<{allowed:boolean}>('rpc/houseos_login_attempt',{method:'POST',
   body:JSON.stringify({p_user_code:row.user_code,p_source_key:source,p_attempt_id:attemptId,p_success:success})});
  if(typeof result?.allowed!=='boolean')throw loginStorageUnavailable(attemptId);
  return result.allowed;
 };
 if(!await limit(null)){loginSecurityEvent('limited','email',source,attemptId);return null;}
 const matches=await checkPassword(row,config,email,password);
 if(!await limit(matches))throw loginStorageUnavailable(attemptId);
 loginSecurityEvent(matches?'verified':'invalid','email',source,attemptId);
 return matches?recordVerifiedCredential(publicUser(row),row.pin_hash):null;
}
export async function authenticateUser(userCode:string,pin:string,source=UNKNOWN_LOGIN_SOURCE){
 const code=userCode.trim(),account=loginAccount(code),attemptId=randomUUID();
 try{
  if(!remoteConfig())return sqlite.authenticateUser(code,pin,source);
  const limit=async(success:boolean|null)=>{
   const result=await remoteRequest<{allowed:boolean}>('rpc/houseos_login_attempt',{method:'POST',body:JSON.stringify({p_user_code:account,p_source_key:source,p_attempt_id:attemptId,p_success:success})});
   if(!result||typeof result.allowed!=='boolean')throw loginStorageUnavailable(attemptId);
   return result.allowed;
  };
  if(!await limit(null)){loginSecurityEvent('limited',account,source,attemptId);return null;}
  const rows=account==='invalid'?[]:await remoteRequest<RemoteUserRow[]>(`houseos_users?select=*&user_code=eq.${encodeURIComponent(account)}&active=eq.true&limit=1`);
  const row=rows[0],matches=loginPinMatches(pin,row&&!emailOnly(row)?row:undefined);
  // Finalize only this reservation: a successful login cannot erase concurrent failures.
  if(!await limit(matches))throw loginStorageUnavailable(attemptId);
  loginSecurityEvent(matches?'verified':'invalid',account,source,attemptId);
  return matches&&row?recordVerifiedCredential(publicUser(row),row.pin_hash):null;
 }catch(error){
  loginSecurityEvent('unavailable',account,source,attemptId);
  throw loginStorageUnavailable(attemptId,error);
 }
}
/** Revocation is keyed exclusively by immutable Auth ID, including expired rows. */
export async function revokeUserSessions(userId:string){
 if(!userId.trim())throw new Error("Authentication user ID is required.");
 if(!remoteConfig()){sqlite.revokeUserSessions(userId);return;}
 await remoteRequest(`houseos_sessions?user_id=eq.${encodeURIComponent(userId)}`,{method:"DELETE"});
 const remaining=await remoteRequest<Array<{id:string}>>(`houseos_sessions?select=id&user_id=eq.${encodeURIComponent(userId)}&limit=1`);
 if(remaining.length)throw new Error("Session revocation could not be confirmed. Historical sessions still exist.");
}
export async function updateUserProfile(userId:string,input:{displayName?:string;role?:string;active?:boolean}){
 if(!remoteConfig())return sqlite.updateUserProfile(userId,input);
 const current=(await remoteRequest<RemoteUserRow[]>(`houseos_users?select=*&id=eq.${encodeURIComponent(userId)}&limit=1`))[0];if(!current)throw new Error("User not found.");
 if(emailOnly(current)&&(input.active===true&&!current.active||input.role!==undefined&&input.role!==current.role))throw Error('Use email setup for this account. Suspended email access requires owner review.');
 const body:Record<string,unknown>={};
 if(input.displayName!==undefined){const clean=input.displayName.trim();if(clean.length<2)throw new Error("Display name is required.");body.display_name=clean;}
 if(input.role!==undefined)body.role=input.role;
 if(input.active!==undefined)body.active=input.active;
 if(emailOnly(current)&&input.active===false&&!current.active){body.pin_salt=randomBytes(32).toString('hex');body.pin_hash='owner-email-v1:revoked';}
 if(!Object.keys(body).length)return publicUser(current);
 // Reactivation must never make surviving historical tokens usable again.
 if(input.active===true&&!current.user_code)throw new Error('Assign a current access code before reactivating this login.');
 if(input.active===true&&!current.active)await revokeUserSessions(userId);
 const rows=await remoteRequest<RemoteUserRow[]>(`houseos_users?id=eq.${encodeURIComponent(userId)}${input.active===true?`&user_code=eq.${encodeURIComponent(current.user_code!)}`:''}`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify(body)});
 if(!rows[0])throw new Error("User update was not persisted.");
 if(input.active===false){try{await revokeUserSessions(userId);}catch{throw new Error("Access is suspended, but session revocation failed. The user remains inactive. Retry suspension before reactivation.");}}
 return publicUser(rows[0]);
}
export async function resetUserPin(userId:string,pin:string){
 if(!remoteConfig()){sqlite.resetUserPin(userId,pin);return;}
 if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");
 const target=(await remoteRequest<RemoteUserRow[]>(`houseos_users?select=id,pin_hash&id=eq.${encodeURIComponent(userId)}&limit=1`))[0];
 if(target&&emailOnly(target))throw Error('Email accounts cannot use PINs.');
 // A failed DELETE leaves the credential unchanged; never report a successful reset.
 await revokeUserSessions(userId);
 const salt=randomBytes(16).toString("hex");
 const rows=await remoteRequest<RemoteUserRow[]>(`houseos_users?id=eq.${encodeURIComponent(userId)}`,{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({pin_salt:salt,pin_hash:pinHash(pin,salt)})});
 if(!rows[0])throw new Error("User not found. PIN was not reset.");
}
export async function changeInactiveUserCode(userId:string,expectedCode:string|null,code:string|null){
 if(code!==null&&!validUserCode(code))throw new Error('Access code must be 01–99.');
 if(!remoteConfig())return sqlite.changeInactiveUserCode(userId,expectedCode,code);
 const target=(await remoteRequest<RemoteUserRow[]>(`houseos_users?select=id,pin_hash&id=eq.${encodeURIComponent(userId)}&limit=1`))[0];
 if(target&&emailOnly(target))throw Error('Email accounts cannot change access codes.');
 const filter=expectedCode===null?'is.null':`eq.${encodeURIComponent(expectedCode)}`;
 const rows=await remoteRequest<RemoteUserRow[]>(`houseos_users?id=eq.${encodeURIComponent(userId)}&active=eq.false&user_code=${filter}`,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({user_code:code})});
 if(!rows[0])throw new Error('Current access changed. Refresh and retry.');return publicUser(rows[0]);
}
export async function createSession(userId:string,verifiedUser?:StoredUser){
 if(!remoteConfig())return sqlite.createSession(userId,verifiedUser);
 const active=()=>remoteRequest<Array<{id:string;pin_hash:string;user_code:string|null}>>(`houseos_users?select=id,pin_hash,user_code&id=eq.${encodeURIComponent(userId)}&active=eq.true&limit=1`);
 const initial=(await active())[0];if(!initial?.user_code)throw new SessionIssuanceError("Active login access is required to issue a session.");
 if(emailOnly(initial)&&!verifiedUser)throw new SessionIssuanceError('Email verification required.');
 if(verifiedUser&&(verifiedUser.id!==userId||!matchesVerifiedCredential(verifiedUser,initial.pin_hash)))throw new SessionIssuanceError('Credentials changed after authentication. Sign in again.');
 await remoteRequest("houseos_sessions?expires_at=lte."+encodeURIComponent(new Date().toISOString()),{method:"DELETE"});const token=createSessionToken(userId,initial.pin_hash),createdAt=new Date(),expiresAt=new Date(createdAt.getTime()+7*24*60*60*1000);
 await remoteRequest("houseos_sessions",{method:"POST",body:JSON.stringify({id:randomUUID(),token_hash:sha256(token),user_id:userId,expires_at:expiresAt.toISOString(),created_at:createdAt.toISOString()})});
 const current=(await active())[0];if(!current?.user_code||current.pin_hash!==initial.pin_hash||current.user_code!==initial.user_code){await destroySession(token);throw new SessionIssuanceError("Access or credentials changed while the session was being issued. Authenticate again.");}
 return{token,expiresAt};
}
export async function destroySession(token:string|undefined){if(!remoteConfig()){sqlite.destroySession(token);return;}if(!token)return;await remoteRequest(`houseos_sessions?token_hash=eq.${encodeURIComponent(sha256(token))}`,{method:"DELETE"});}
async function sessionUserUntimed(token:string|undefined){if(!remoteConfig())return sqlite.sessionUser(token);if(!token)return null;const tokenHash=sha256(token),now=new Date().toISOString();const select="expires_at,user:houseos_users!houseos_sessions_user_id_fkey(id,user_code,display_name,role,pin_salt,pin_hash,active,created_at)";const sessions=await remoteRequest<RemoteSessionRow[]>(`houseos_sessions?select=${encodeURIComponent(select)}&token_hash=eq.${encodeURIComponent(tokenHash)}&limit=1`);const session=sessions[0];if(!session)return null;if(session.expires_at<=now){await remoteRequest(`houseos_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`,{method:"DELETE"});return null;}return session.user?.active&&session.user.user_code&&emailSessionAllowed(session.user,token)&&sessionTokenMatchesCredential(token,session.user.id,session.user.pin_hash)?publicUser(session.user):null;}
const inFlightDocumentReads=new Map<string,Promise<SharedDocument|null>>();
async function readPhysicalDocument(scope:string):Promise<SharedDocument|null>{
 if(!remoteConfig())return sqlite.getSharedDocument(scope);
 if(scope==='house')return remoteRequest<SharedDocument|null>('rpc/houseos_get_operational_house');
 const rows=await remoteRequest<RemoteDocumentRow[]>(`houseos_shared_documents?select=*&scope=eq.${encodeURIComponent(scope)}&limit=1`);
 const row=rows[0];
 return row?{scope:row.scope,revision:Number(row.revision),state:row.state_json,updatedAt:row.updated_at,updatedBy:row.updated_by}:null;
}
// Discover retained single-night report keys only. No document bodies or guest records.
export async function savedAccommodationDates():Promise<string[]>{
 if(!remoteConfig())return [];
 const prefix='canonical:8335835769864192:accommodation-report-v2-';
 const rows=await remoteRequest<{scope:string}[]>('houseos_shared_documents?select=scope&scope=like.'+encodeURIComponent(prefix+'*')+'&order=scope.desc&limit=1000');
 return rows.flatMap(({scope})=>{
  const date=scope.slice(-10);
  return scope===prefix+date+'-'+date&&/^\d{4}-\d{2}-\d{2}$/.test(date)?[date]:[];
 });
}
export async function getSharedDocumentRaw(scope:string):Promise<SharedDocument|null>{
 const request=inFlightDocumentReads.get(scope)??readPhysicalDocument(scope);
 inFlightDocumentReads.set(scope,request);
 try{
  const doc=await request;
  if(doc?.scope===scope&&staffPatchInstalled()&&remoteConfig())rememberSaveSource(doc);
  return projectSharedDocument(scope,doc);
 }finally{if(inFlightDocumentReads.get(scope)===request)inFlightDocumentReads.delete(scope);}
}
export async function getSharedDocumentMetadata(scope:string):Promise<SharedDocumentMetadata|null>{
 if(scope==="house"){
  const current=await readCurrentHouseDayMetadata();
  if(!current)return null;
  const {revision,updatedAt,updatedBy}=current;
  return{scope,revision,updatedAt,updatedBy};
 }
 if(!remoteConfig()){
  const document=sqlite.getSharedDocument(scope);
  return document?{scope:document.scope,revision:document.revision,updatedAt:document.updatedAt,updatedBy:document.updatedBy}:null;
 }
 const rows=await remoteRequest<RemoteDocumentMetadataRow[]>(`houseos_shared_documents?select=scope,revision,updated_at,updated_by&scope=eq.${encodeURIComponent(scope)}&limit=1`),row=rows[0];
 return row?{scope:row.scope,revision:Number(row.revision),updatedAt:row.updated_at,updatedBy:row.updated_by}:null;
}
/** Read-only field projection. Partial documents must never enter a save or rollover path. */
export async function readSharedDocumentFields(scope:string,fields:readonly string[],options?:{overviewProjection?:boolean}):Promise<SharedDocument|null>{
 if(!fields.length||fields.some(field=>!/^[\w-]+(?:\.\w+)*$/.test(field)))throw new Error('Invalid document projection.');
 if(options?.overviewProjection&&(!['house','tools'].includes(scope)||fields.some(field=>field.includes('.'))))throw new Error('Invalid Overview document scope.');
 if(!remoteConfig())return sqlite.readSharedDocumentFields(scope,fields);
 if(options?.overviewProjection){
  // The private fixed projection detoasts each canonical JSON document once.
  // No completed-result cache or read/rollover/write barrier is introduced.
  const document=await remoteRequest<SharedDocument|null>(`rpc/houseos_get_overview_document?p_scope=${encodeURIComponent(scope)}`);
  if(!document)return null;
  const state=document.state&&typeof document.state==='object'&&!Array.isArray(document.state)?document.state as Record<string,unknown>:null;
  if(document.scope!==scope||!state||fields.some(field=>!Object.prototype.hasOwnProperty.call(state,field)))throw new Error('Overview document projection unavailable.');
  return{scope,revision:Number(document.revision),updatedAt:String(document.updatedAt),updatedBy:String(document.updatedBy),state:Object.fromEntries(fields.map(field=>[field,state[field]??null]))};
 }
 const select=['scope','revision','updated_at','updated_by',...fields.map((field,index)=>`field${index}:state_json->${field.split('.').join('->')}`)].join(',');
 const row=(await remoteRequest<Array<Record<string,unknown>>>(`houseos_shared_documents?select=${encodeURIComponent(select)}&scope=eq.${encodeURIComponent(scope)}&limit=1`))[0];
 return row?{scope,revision:Number(row.revision),updatedAt:String(row.updated_at),updatedBy:String(row.updated_by),state:Object.fromEntries(fields.map((field,index)=>[field,row[`field${index}`]??null]))}:null;
}
/** Bounded read-only projection; partial documents must never be saved. */
export async function readSharedDocumentFieldsMany(scopes:readonly string[],fields:readonly string[]):Promise<Map<string,SharedDocument>>{
 const unique=[...new Set(scopes)];
 if(!unique.length)return new Map();
 if(unique.length>80||unique.some(scope=>!scope||scope.length>160)||!fields.length||fields.some(field=>!/^[\w-]+(?:\.\w+)*$/.test(field)))throw new Error('Invalid document batch projection.');
 if(!remoteConfig())return new Map(unique.flatMap(scope=>{const row=sqlite.readSharedDocumentFields(scope,fields);return row?[[scope,row] as const]:[]}));
 const select=['scope','revision','updated_at',...fields.map((field,index)=>`field${index}:state_json->${field.split('.').join('->')}`)].join(',');
 const encoded=unique.map(scope=>`"${scope.replaceAll('"','\\"')}"`).join(',');
 const rows=await remoteRequest<Array<Record<string,unknown>>>(`houseos_shared_documents?select=${encodeURIComponent(select)}&scope=in.(${encodeURIComponent(encoded)})`),result=new Map<string,SharedDocument>();
 for(const row of rows){const scope=String(row.scope);if(!unique.includes(scope)||result.has(scope)||!Number.isInteger(Number(row.revision))||Number(row.revision)<1)throw new Error('Document batch projection unavailable.');result.set(scope,{scope,revision:Number(row.revision),updatedAt:String(row.updated_at),updatedBy:'',state:Object.fromEntries(fields.map((field,index)=>[field,row[`field${index}`]??null]))});}
 return result;
}
/** Use a date-only read on the normal path. Rollover always gets a full, fresh document. */
export async function readCurrentHouseDayMetadata(){
 const projected=await readSharedDocumentFields("house",["operatingDate"]);
 if(!projected)return null;
 const current=(projected.state as {operatingDate?:unknown})?.operatingDate===operatingDateFor()
  ?projected:await getSharedDocument("house");
 if(!current)return null;
 return{revision:current.revision,updatedAt:current.updatedAt,updatedBy:current.updatedBy,
  operatingDate:(current.state as {operatingDate?:unknown})?.operatingDate};
}
export async function getSharedDocumentsRaw(scopes:string[]):Promise<Map<string,SharedDocument>>{const unique=[...new Set(scopes.filter(Boolean))];if(!unique.length)return new Map();if(unique.length>80)throw new Error("Managed shared-document batch exceeds the 80-scope safety bound.");if(!remoteConfig()){const rows=await Promise.all(unique.map(scope=>getSharedDocumentRaw(scope)));return new Map(rows.filter((row):row is SharedDocument=>Boolean(row)).map(row=>[row.scope,row]));}if(unique.includes("house")){const [house,rest]=await Promise.all([getSharedDocumentRaw("house"),getSharedDocumentsRaw(unique.filter(scope=>scope!=="house"))]);if(house)rest.set("house",house);return rest;}const encoded=unique.map(scope=>`\"${scope.replaceAll("\"","\\\"")}\"`).join(","),rows=await remoteRequest<RemoteDocumentRow[]>(`houseos_shared_documents?select=*&scope=in.(${encodeURIComponent(encoded)})`);return new Map(rows.map(row=>{
 const doc={scope:row.scope,revision:Number(row.revision),state:row.state_json,updatedAt:row.updated_at,updatedBy:row.updated_by};
 if(staffPatchInstalled()&&unique.includes(row.scope)&&row.scope.startsWith('housekeeping-'))rememberSaveSource(doc);
 return [row.scope,projectSharedDocument(row.scope,doc)!];
}))}
/** Read-only display rows. Save, conflict and rollover readers always fetch full history. */
export async function readDashboardHouse(){
 const doc=remoteConfig()?await remoteRequest<SharedDocument|null>('rpc/houseos_front_desk_document_v1').catch(()=>getSharedDocument('house')):await getSharedDocumentRaw('house');
 if(!doc||!doc.state||(doc.state as {operatingDate?:string}).operatingDate!==operatingDateFor())return getSharedDocument('house');
 if(doc.scope!=='house'||!Number.isSafeInteger(doc.revision)||doc.revision<1)throw Error('Invalid dashboard document.');
 const state=doc.state as Record<string,unknown>;
 // A whole-array write on ambiguous IDs would lose omitted audit details.
 if(!Array.isArray(state.auditTrail)||state.auditTrail.some(row=>typeof row?.id!=='string'||!row.id.trim())
  ||new Set(state.auditTrail.map(row=>row.id)).size!==state.auditTrail.length)return getSharedDocument('house');
 // Keep stable IDs, attribution and narrative for quick-action retry and timeline.
 const auditTrail=state.auditTrail.map(({before:_,after:__,...row})=>row);
 return projectSharedDocument('house',{...doc,state:{...state,auditTrail}});
}

/** House reads must not expose a previous operating day while rollover is pending. */
export async function getSharedDocument(scope:string):Promise<SharedDocument|null>{
 const document=await getSharedDocumentRaw(scope);
 if(scope!=="house")return document;
 const {ensureCurrentOperatingDay}=await import("@/server/operating-day-store");
 return(await ensureCurrentOperatingDay(undefined,document)).document;
}
/** Server-only Event adapter. Read-only function; never a partial Tools save. */
export async function readManagedEventExecution(eventId:string,userId:string):Promise<unknown>{
 if(!remoteConfig())throw Error('Managed Event execution is required.');
 return remoteRequest(`rpc/houseos_get_event_execution?p_event_id=${encodeURIComponent(eventId)}&p_user_id=${encodeURIComponent(userId)}`);
}
/** One bounded atomic action command. Ambiguous writes are never replayed. */
export async function commitManagedEventAction(input:{eventId:string;userId:string;expected:unknown;expectedAction:unknown;patch:unknown;actor:unknown;attributedAction:unknown}):Promise<unknown>{
 if(!remoteConfig())throw Error('Managed Event execution is required.');
 return remoteRequest('rpc/houseos_commit_event_action',{method:'POST',body:JSON.stringify({p_event_id:input.eventId,p_user_id:input.userId,p_expected:input.expected,p_expected_action:input.expectedAction,p_patch:input.patch,p_actor:input.actor,p_attributed_action:input.attributedAction})});
}
/** Event checklist only: the server has just authorized and constructed this
 * action from the complete canonical Tools read. The existing database CAS is
 * the write barrier; rereading the same document cannot strengthen it. On a
 * conflict the route rereads and rechecks the original action before retrying.
 * No partial state, client-selected scope, completed-read cache or write replay. */
export async function saveEventExecutionAction(before:SharedDocument,planId:string,actionId:string,action:import('@/domain/tools').EventDepartmentWork,updatedBy:string){
 if(before.scope!=='tools'||!Number.isSafeInteger(before.revision)||before.revision<1)throw Error('Canonical Tools revision required.');
 const actor=await currentHumanAttribution();if(!actor||actor.actorName!==updatedBy)throw Error('Authenticated checklist attribution required.');
 const state=before.state as ToolsState,plans=state.eventPlans.filter(plan=>plan.id===planId);
 if(plans.length!==1||plans[0].departmentWork?.filter(row=>row.id===actionId).length!==1||action.id!==actionId)throw Error('A unique canonical checklist action is required.');
 const previous=plans[0].departmentWork!.find(row=>row.id===actionId)!;
 const immutable=(row:import('@/domain/tools').EventDepartmentWork)=>Object.fromEntries(Object.entries(row).filter(([key])=>!['status','observation','blockedReason','observedAt','observedBy'].includes(key)));
 if(!isDeepStrictEqual(immutable(previous),immutable(action)))throw Error('Only checklist execution fields may change.');
 const next={...state,eventPlans:state.eventPlans.map(plan=>plan.id===planId?{...plan,departmentWork:plan.departmentWork!.map(row=>row.id===actionId?action:row)}:plan)};
 const attributed=attributeHumanWrite('tools',state,next,actor,true);
 if(!remoteConfig())return sqlite.saveSharedDocument('tools',attributed,before.revision,updatedBy);
 const result=await remoteRequest<{ok:boolean;current?:SharedDocument|null;document?:SharedDocument}>('rpc/houseos_save_shared_document',{method:'POST',body:JSON.stringify({p_scope:'tools',p_state:attributed,p_expected_revision:before.revision,p_updated_by:updatedBy})});
 if(!result.ok)return{ok:false as const,current:result.current??null};
 if(!result.document||result.document.scope!=='tools'||result.document.revision!==before.revision+1)throw Error('Canonical checklist save receipt is unconfirmed.');
 return{ok:true as const,document:result.document};
}
// The warning can replace exactly one existing case in this server-read
// snapshot. The database still decides the CAS, including a concurrent change
// after this read. Never accept a client-supplied preimage or revision.
export async function readHouseForVerbalWarning(caseId:string){
 const document=await getSharedDocument('house');
 return {document,save:async(warning:GuestCase,actor:string)=>{
  const before=document?.state as RuntimeState|undefined;
  const matches=before?.guestCases?.filter(row=>row.id===caseId);
  if(document?.scope!=='house'||!before||!matches||matches.length!==1||warning.id!==caseId
   ||warning.category!=='Guest Conduct & Safety'||warning.conduct?.policyLevel!==1||warning.conduct.outcome!=='VERBAL_WARNING_RECORDED'){
   throw new Error('A unique saved Level 1 conduct case is required to record the warning.');
  }
  const next={...before,guestCases:before.guestCases.map(row=>row.id===caseId?warning:row)};
  const entry=warning.lifecycleHistory?.at(-1);
  if(entry?.action!=='RECORD_VERBAL_WARNING'||entry.actorName!==actor)throw Error('Missing saved warning action identity.');
  const {applyCaseTransition}=await import('@/domain/guest-case-lifecycle');
  const expected=applyCaseTransition(matches[0],{type:'RECORD_VERBAL_WARNING',note:entry.reason},
   {operationId:entry.operationId,expectedVersion:matches[0].lifecycleVersion??0},{id:entry.actorId,displayName:entry.actorName},entry.at);
  if(!isDeepStrictEqual(expected,warning))throw Error('Only the authorized verbal warning may change this case.');
  const result=await writeSharedDocument('house',next,document.revision,actor,undefined,false,false,document);
  if(!result.ok){
   if(result.current?.scope!=='house'||!Number.isSafeInteger(result.current.revision)||result.current.revision<=document.revision)throw Error('Warning save conflict is unconfirmed.');
   return result;
  }
  const saved=result.document,rows=(saved.state as Partial<RuntimeState>|null)?.guestCases;
  const cases=Array.isArray(rows)?rows.filter(row=>row.id===caseId):[],record=cases[0];
  const receipt=record?.lifecycleHistory?.filter(row=>row.operationId===entry.operationId);
  const response=record?.conduct?.actionsTaken?.at(-1),submitted=warning.conduct.actionsTaken.at(-1);
  if(saved.scope!=='house'||saved.revision!==document.revision+1||cases.length!==1||record.lifecycleVersion!==warning.lifecycleVersion
   ||record.conduct?.outcome!=='VERBAL_WARNING_RECORDED'||receipt?.length!==1||receipt[0].actorId!==entry.actorId
   ||receipt[0].actorName!==entry.actorName||receipt[0].action!==entry.action||receipt[0].request!==entry.request||receipt[0].at!==entry.at||receipt[0].reason!==entry.reason
   ||!receipt[0].warningAudit||receipt[0].warningAudit.occurredAt!==entry.warningAudit?.occurredAt
   ||receipt[0].warningAudit.reservationID!==entry.warningAudit.reservationID||receipt[0].warningAudit.blacklistReview!==entry.warningAudit.blacklistReview
   ||!response||!submitted||response.type!==submitted.type||response.actorId!==entry.actorId||response.at!==entry.at||response.note!==submitted.note){
   throw Error('The saved warning could not be verified against its database receipt.');
  }
  return result;
 }};
}
// No arbitrary partial document can enter a full writer. These are server
// snapshots with revision-bound patches. A failed write is never replayed.
async function commitStaffPatch(source:SharedDocument,patch:NonNullable<ReturnType<typeof staffPatch>>,actor:string){
 const response=await remoteRequest<{ok:boolean;conflict?:boolean}>('rpc/houseos_staff_patch_v1',{method:'POST',body:patch.body});
 if(response?.ok===false&&response.conflict===true){
  return {ok:false as const,current:await getSharedDocumentRaw(source.scope)};
 }
 const document=exactPatchReceipt(response,source,patch.next,actor);
 return {ok:true as const,document:projectSharedDocument(source.scope,document)!};
}

// Only a strict audit prepend can use this display projection. The database
// attaches the additions to the full locked history including before/after.
export async function beginDashboardAppend(){
 const document=await readDashboardHouse();
 if(!document||!remoteConfig()||!staffPatchInstalled())return null;
 const source=structuredClone(document);
 return {document,save:async(next:unknown,actor:string)=>{
  const identity=await currentHumanAttribution();
  if(!identity)throw Error('An authenticated audit actor is required.');
  const stamped=attributeHumanWrite('house',source.state,next,identity,true);
  const patch=staffPatch(source,stamped,actor);
  if(!patch||!patch.prefix.length||Object.keys(patch.changes).some(k=>k!=='humanAttribution'))throw Error('Expected only new audit entries.');
  return commitStaffPatch(source,patch,actor);
 }};
}
// A closing control and an ordinary complaint touch exactly one collection.
// Do not give a display projection to the full writer, even on a fallback.
export async function beginDeskCollection(field:'tasks'|'guestCases'){
 const [document,identity]=await Promise.all([readDashboardHouse(),field==='guestCases'?currentHumanAttribution():undefined]);
 if(!document||!remoteConfig()||!staffPatchInstalled())return null;
 const state=document.state as RuntimeState;
 if(!Array.isArray(state[field]))return null;
 const source=structuredClone(document);
 return {document,save:async(value:unknown,actor:string)=>{
  if(!Array.isArray(value))throw Error('Missing desk records.');
  const current=source.state as RuntimeState;
  const submitted={...current,[field]:value};
  if(field==='guestCases'&&!identity)throw Error('An authenticated guest case operator is required.');
  const next=identity?attributeHumanWrite('house',current,submitted,identity,true)
   :preserveHumanAttribution(current,submitted,true);
  (await import('./room-move-proof-protection')).assertRoomMoveProofPreserved(current,next);
  const patch=staffPatch(source,next,actor);
  if(!patch||patch.prefix.length||Object.keys(patch.changes).some(k=>k!==field&&k!=='humanAttribution'))return null;
  return commitStaffPatch(source,patch,actor);
 }};
}
export async function beginStaffSchedule(){
 const [source]=await Promise.all([remoteRequest<SharedDocument|null>('rpc/houseos_staff_schedule_v1'),currentHumanAttribution()]);
 if(!source||source.scope!=='tools'||!source.state||typeof source.state!=='object'||!Number.isSafeInteger(source.revision))
  throw Error('Schedule source unavailable.');
 const document=projectSharedDocument('tools',structuredClone(source))!;
 return {document,save:async(next:unknown,actor:string,preserve:PreserveCanonicalRecords)=>{
  const identity=await currentHumanAttribution();
  if(!identity)throw Error('An authenticated schedule operator is required.');
  const stamped=attributeHumanWrite('tools',source.state,next,identity,true);
  const state=preserve(source.state,next,stamped);
  const patch=staffPatch(source,state,actor);
  if(!patch)return null; // No request dispatched. Rebuild from full Tools before retrying.
  if(Object.keys(patch.changes).some(k=>!scheduleWriteKeys.some(key=>key===k)))
   throw Error('Schedule changes could not be isolated. Refresh and review.');
  return commitStaffPatch(source,patch,actor);
 }};
}
export async function appendStaffLedger(entry:{id:string}){
 const body=JSON.stringify({p_entry:entry});
 if(!remoteConfig()||Buffer.byteLength(body)>750000)return false;
 const receipt=await remoteRequest<{missing?:boolean;ok?:boolean;id?:string}>('rpc/houseos_staff_ledger_v1',{method:'POST',body});
 if(receipt?.missing===true)return false;
 if(receipt?.ok!==true||receipt.id!==entry.id)throw Error('Audit save is unconfirmed.');
 return true;
}
type PreserveCanonicalRecords=(before:unknown,submitted:unknown,attributed:unknown)=>unknown;
/** Request-local complete source for one trusted guest-domain mutation. Never
 * accepts a client preimage; final attribution, physical protection and CAS stay
 * in the ordinary writer. This avoids rereading the same giant House state. */
export async function readHouseForGuestCaseAction(caseId:string){
 const document=await getSharedDocument('house');
 return {document,save:async(caseRecord:GuestCase,actor:string)=>{
  const before=document?.state as RuntimeState|undefined;
  if(document?.scope!=='house'||!Array.isArray(before?.guestCases)||before.guestCases.filter(row=>row.id===caseId).length!==1||caseRecord.id!==caseId)throw Error('One canonical guest case is required.');
  let expected=caseRecord;
  const result=await writeSharedDocument('house',{...before,guestCases:before.guestCases.map(row=>row.id===caseId?caseRecord:row)},document.revision,actor,(_old,_submitted,attributed)=>{
   expected=(attributed as RuntimeState).guestCases.find(row=>row.id===caseId)!;return attributed;
  },false,false,document);
  if(result.ok){
   const rows=(result.document.state as RuntimeState)?.guestCases?.filter(row=>row.id===caseId);
   if(result.document.scope!=='house'||result.document.revision!==document.revision+1||rows?.length!==1
    ||!isDeepStrictEqual(JSON.parse(JSON.stringify(rows[0])),JSON.parse(JSON.stringify(expected))))throw Error('The saved guest action receipt is unconfirmed.');
  }
  return result;
 }};
}
export function saveSharedDocument(scope:string,state:unknown,expectedRevision:number,updatedBy:string,preserveCanonicalRecords?:PreserveCanonicalRecords,indexToolsRows=false,physicalTools=false){
 return writeSharedDocument(scope,state,expectedRevision,updatedBy,preserveCanonicalRecords,indexToolsRows,physicalTools);
}
async function writeSharedDocument(scope:string,state:unknown,expectedRevision:number,updatedBy:string,preserveCanonicalRecords?:PreserveCanonicalRecords,indexToolsRows=false,physicalTools=false,warningSource?:SharedDocument){
 let housekeepingBefore:unknown;
 let houseBefore:unknown;
 let patchSource:SharedDocument|undefined;
 if(humanWriteScope(scope)){
  if(physicalTools&&scope!=='tools')throw Error('Physical Tools preservation is scope-limited.');
  const prior=takeSaveSource(scope,expectedRevision);
  if(prior&&!warningSource&&staffPatchInstalled())patchSource=prior;
  const current=warningSource??(prior?(physicalTools?prior:projectSharedDocument(scope,prior)):physicalTools?await calendarOwnerDocument():await getSharedDocumentRaw(scope));
  if(/^housekeeping-\d{4}-\d{2}-\d{2}$/.test(scope))housekeepingBefore=current?.state;
  if((current?.revision||0)!==expectedRevision)return{ok:false as const,current};
  if(scope==='house')houseBefore=current?.state;
  if(scope==='house')(await import('./room-move-proof-protection')).assertRoomMoveProofPreserved(current?.state,state);
  const actor=isSystemAuthor(updatedBy)?undefined:await currentHumanAttribution();
  const submitted=state;
  const indexed=scope==='tools'||scope==='house';
  state=actor?attributeHumanWrite(scope,current?.state,state,actor,indexed):preserveHumanAttribution(current?.state,state,indexed);
  // A reviewed domain writer can retain untouched canonical records exactly,
  // after server-owned attribution and before the same revision-checked CAS.
  if(preserveCanonicalRecords)state=preserveCanonicalRecords(current?.state,submitted,state);
  if(scope.startsWith('housekeeping-')||scope.startsWith('frontdesk-closing-'))state=await(await import('./evidence-attribution')).hydrateEvidenceUploaders(scope,state);
 }
 const notify=async()=>{
  if(!/^housekeeping-\d{4}-\d{2}-\d{2}$/.test(scope))return;
  const row=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{},before=row(housekeepingBefore),after=row(state);
  const changed=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(key=>!isDeepStrictEqual(before[key],after[key]));
  let published=false;
  try{published=await(await import('./backend-revision-bus')).publishBackendRevision({scope,fromRevision:expectedRevision,revision:expectedRevision+1,keys:changed.length>32||changed.some(k=>k.length>200)?null:changed});}catch{/* The durable record is authoritative even if transport initialization fails. */}
  // A failed notification must never turn a durable write into a retryable write.
  if(!published)console.warn(JSON.stringify({event:'housekeeping_notification_unavailable',scope,revision:expectedRevision+1,recovery:'canonical reconnect read'}));
 };
 if(scope==="house")state=operationalHouseState(state);
 if(!remoteConfig()){
  const saved=sqlite.saveSharedDocument(scope,state,expectedRevision,updatedBy);
  if(saved.ok)await notify();
  if(scope!=="house")return saved;
  return saved.ok?{...saved,document:projectSharedDocument(scope,saved.document)!}:{...saved,current:projectSharedDocument(scope,saved.current)};
 }
 if(patchSource){
  const patch=staffPatch(patchSource,state,updatedBy);
  if(patch){
   const saved=await commitStaffPatch(patchSource,patch,updatedBy);
   // A staff photo records upload intent and then commits the reference.
   // Only a complete, exact Tools receipt can be a same-request CAS source.
   if(saved.ok&&scope==='tools')rememberSaveSource({...saved.document,state:patch.next});
   return saved;
  }
 }
 const retainedAudit=scope==='house'?retainedHouseAuditTransport(houseBefore,state,expectedRevision,updatedBy):null;
 const response=await remoteRequest<unknown>(retainedAudit?'rpc/houseos_save_house_retaining_audit':"rpc/houseos_save_shared_document",{method:"POST",body:retainedAudit?.body??JSON.stringify({p_scope:scope,p_state:state,p_expected_revision:expectedRevision,p_updated_by:updatedBy})},scope==="house"?{scopeClass:"HOUSE",expectedRevision}:scope==="frontdesk-assignment-history"?{scopeClass:"FRONT_DESK_ASSIGNMENTS",expectedRevision}:undefined);
 const result=(retainedAudit?restoreRetainedHouseAudit(response,retainedAudit.auditTrail,expectedRevision):response) as {ok:boolean;current?:SharedDocument|null;document?:SharedDocument};
 if(!result.ok)return{ok:false as const,current:scope==="house"?projectSharedDocument(scope,result.current??null):result.current??null};
 if(!result.document)throw new Error("Managed database returned no shared document.");
 await notify();return{ok:true as const,document:projectSharedDocument(scope,result.document)!};
}
export type StorageHealth={ok:boolean;mode:string;latencyMs:number;managed:boolean;error?:string;code?:import("@/server/provider-errors").ProviderErrorCode;requestId?:string};
export async function storageHealth():Promise<StorageHealth>{const mode=storageMode(),started=Date.now();try{await countUsers();return{ok:true,mode,latencyMs:Date.now()-started,managed:mode==="supabase"};}catch(error){return{ok:false,mode,latencyMs:Date.now()-started,managed:mode==="supabase",error:error instanceof Error?error.message:"Storage unavailable",...(isProviderUnavailableError(error)?{code:error.code,requestId:error.requestId}: {})};}}

/** Physical Tools state only: read-time policy projections must not become edits. */
async function calendarOwnerDocument():Promise<SharedDocument|null>{
 if(!remoteConfig())return sqlite.getSharedDocument('tools');
 const rows=await remoteRequest<RemoteDocumentRow[]>('houseos_shared_documents?scope=eq.tools&select=*');
 return rows[0]?{scope:rows[0].scope,revision:Number(rows[0].revision),state:rows[0].state_json,updatedAt:rows[0].updated_at,updatedBy:rows[0].updated_by}:null;
}
async function calendarOwnerAudit(eventId:string,id?:string):Promise<OperationalEvent|null>{
 if(!remoteConfig()){
  // Reuse the existing local binding schema; both writes use the same SQLite file.
  await (await import('./binding-store')).listOperationalEvents({entityId:eventId,limit:1});
  return sqlite.readCalendarOwnerAudit(eventId,id);
 }
 const rows=await remoteRequest<Array<{id:string;occurred_at:string;actor:string;payload_json:Record<string,unknown>}>>(`houseos_operational_events?property_id=eq.8335835769864192&event_type=eq.${CALENDAR_OWNER_AUDIT}&entity_type=eq.EVENT&entity_id=eq.${encodeURIComponent(eventId)}${id?`&id=eq.${encodeURIComponent(id)}`:''}&order=occurred_at.desc&limit=1`);
 const row=rows[0];return row?{id:row.id,occurredAt:row.occurred_at,actor:row.actor,payload:row.payload_json,eventType:CALENDAR_OWNER_AUDIT,entityType:'EVENT',entityId:eventId,propertyId:'8335835769864192',source:'HOUSE_OS'}:null;
}
export async function readPublishedCalendarOwner(eventId:string){return calendarOwnerView(await calendarOwnerDocument(),eventId,await calendarOwnerAudit(eventId));}

/** Read physical Tools truth; never persist read-time policy projections. */
export const readScheduleActivityDocument=calendarOwnerDocument;
export const readTrainingDocument=calendarOwnerDocument;
/** Named occurrence results/debrief writer only; existing Tools CAS and audit
 * uniqueness commit together on both storage backends. */
export async function commitEventSaveDocument(state:ToolsState,expectedRevision:number,user:StoredUser,preserve:((before:unknown,submitted:unknown,attributed:unknown)=>unknown)|undefined,receipt:(state:unknown)=>OperationalEvent){
 const current=await calendarOwnerDocument();
 if(!current||current.revision!==expectedRevision)return{ok:false as const};
 const actor=await currentHumanAttribution();
 if(!actor||actor.actorUserId!==user.id)throw Error('Authenticated save attribution is unavailable.');
 let next:unknown=attributeHumanWrite('tools',current.state,state,actor);
 if(preserve)next=preserve(current.state,state,next);
 const audit=receipt(next);
 if(audit.eventType!=='EVENT_SAVE_RECEIPT'||audit.entityType!=='EVENT_SAVE_REQUEST'||audit.propertyId!=='8335835769864192'||audit.actor!==user.displayName||audit.payload.actorUserId!==user.id||audit.id!==audit.entityId)throw Error('Invalid occurrence save receipt.');
 const writes=[{scope:'tools',state:next,expectedRevision}];
 let result:{ok:boolean;documents?:SharedDocument[]};
 if(remoteConfig())result=await remoteRequest('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:writes,p_events:[audit],p_updated_by:user.displayName})});
 else{await(await import('./binding-store')).listOperationalEvents({entityType:audit.entityType,entityId:audit.entityId,limit:1});result=sqlite.saveRoomMoveDocuments(writes,audit,user.displayName);}
 if(!result.ok)return{ok:false as const};
 const document=result.documents?.find(d=>d.scope==='tools');
 if(!document||document.revision!==expectedRevision+1)throw Error('Occurrence transaction confirmation is unavailable.');
 return{ok:true as const,document};
}
/** Reuse the existing Tools + operational audit transaction; no new schema or RPC. */
export async function commitScheduleActivityTime(state:ToolsState,expectedRevision:number,audit:OperationalEvent){
 if(audit.eventType!=='SCHEDULE_ACTIVITY_TIME_CORRECTED'||audit.entityType!=='ACTIVITY'||audit.propertyId!=='8335835769864192')throw Error('Invalid Activity correction audit scope.');
 return commitCalendarCorrection(state,expectedRevision,audit);
}
export async function commitCalendarTitle(state:ToolsState,expectedRevision:number,audit:OperationalEvent){
 if(audit.eventType!=='CALENDAR_TITLE_CORRECTED'||!['EVENT','ACTIVITY'].includes(audit.entityType)||audit.propertyId!=='8335835769864192')throw Error('Invalid Calendar title audit scope.');
 return commitCalendarCorrection(state,expectedRevision,audit);
}
async function commitCalendarCorrection(state:ToolsState,expectedRevision:number,audit:OperationalEvent){
 if(remoteConfig())return remoteRequest<{ok:boolean;documents?:SharedDocument[]}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:[{scope:'tools',state,expectedRevision}],p_events:[audit],p_updated_by:audit.actor})});
 await (await import('./binding-store')).listOperationalEvents({entityId:audit.entityId,limit:1});
 // This existing local adapter commits arbitrary Tools state and its audit atomically.
 return sqlite.savePublishedCalendarOwner(state,expectedRevision,audit.actor,audit);
}

/** One domain command, one existing database transaction, including mandatory audit. */
export async function correctPublishedCalendarOwner(eventId:string,input:CalendarOwnerRequest,user:StoredUser){
 const actor=await currentHumanAttribution();
 if(!actor||actor.actorUserId!==user.id)throw new CalendarOwnerError('Authenticated correction attribution is unavailable.',503);
 const document=await calendarOwnerDocument(),next=prepareCalendarOwnerCorrection(document,eventId,input,actor);
 let result:{ok:boolean;documents?:SharedDocument[]};
 try{
  if(remoteConfig())result=await remoteRequest('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:[{scope:'tools',state:next.state,expectedRevision:input.expectedRevision}],p_events:[next.audit],p_updated_by:actor.actorName})});
  else{
   await (await import('./binding-store')).listOperationalEvents({entityId:eventId,limit:1});
   result=sqlite.savePublishedCalendarOwner(next.state,input.expectedRevision,actor.actorName,next.audit);
  }
 }catch{throw new CalendarOwnerError('Save outcome is unconfirmed. Reload the saved Calendar Owner and audit before retrying.',503,'UNCONFIRMED');}
 if(!result.ok)throw new CalendarOwnerError('Calendar state changed elsewhere. Nothing from this correction was saved. Reload and review.');
 try{
  const fresh=await calendarOwnerDocument(),audit=await calendarOwnerAudit(eventId,next.audit.id);
  if(!fresh||fresh.revision!==input.expectedRevision+1||!isDeepStrictEqual(fresh.state,next.state)||!audit||audit.id!==next.audit.id||!isDeepStrictEqual(audit.payload,next.audit.payload))throw new Error('Canonical confirmation differs');
  return calendarOwnerView(fresh,eventId,audit);
 }catch{throw new CalendarOwnerError('The correction and audit committed, but fresh readback could not be confirmed. Reload and review; do not repeat the correction blindly.',503,'COMMITTED');}
}

const inFlightSessionReads=new Map<string,Promise<StoredUser|null>>();
async function sharedSessionUser(token:string|undefined){if(!token)return captureAuthenticatedActor(await measureActionPhase("session",()=>sessionUserUntimed(token)));const key=sha256(token),existing=inFlightSessionReads.get(key);if(existing)return captureAuthenticatedActor(await measureActionPhase("session_shared_wait",()=>existing));const request=measureActionPhase("session",()=>sessionUserUntimed(token));inFlightSessionReads.set(key,request);try{return captureAuthenticatedActor(await request);}finally{if(inFlightSessionReads.get(key)===request)inFlightSessionReads.delete(key);}}

/** A single revision check for the roster and private details. No private fields in tools or events. */
export function volunteerRoster(){return readPhysicalDocument('tools')}
export async function commitProfileDirectory(tools:SharedDocument,next:ToolsState,scope:string,revision:number,state:unknown,image?:{version:string;id:string;bytes:string},files:{version:string;id:string;bytes:string}[]=[]){
 const actor=await currentHumanAttribution();
 if(!actor||!['volunteer-directory-v1:8335835769864192','employee-directory-v1:8335835769864192'].includes(scope)||tools.scope!=='tools')throw Error('Missing profile writer');
 const roster=attributeHumanWrite('tools',tools.state,next,actor,true);
 const writes:RoomMoveWrite[]=[{scope:'tools',expectedRevision:tools.revision,state:roster},{scope,expectedRevision:revision,state}];
 for(const file of files){
  if(scope!=='employee-directory-v1:8335835769864192'||!/^[a-f0-9-]{36}$/.test(file.version))throw Error('Invalid attachment scope');
  writes.push({scope:scope+':file:'+file.version,expectedRevision:0,state:{id:file.id,bytes:file.bytes}});
 }
 if(image)writes.push({scope:scope+':image:'+image.version,expectedRevision:0,state:{id:image.id,bytes:image.bytes}});
 if(remoteConfig())return remoteRequest<{ok:boolean}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:writes,p_events:[],p_updated_by:actor.actorName})});
 return sqlite.saveRoomMoveDocuments(writes,undefined,actor.actorName);
}

export const commitVolunteer=commitProfileDirectory;
export async function clearSuspendedVolunteerLogin(id:string,code:string){
 if(!remoteConfig())return sqlite.clearSuspendedVolunteerLogin(id,code);
 const saved=await remoteRequest<{id:string}[]>('houseos_users?select=id&id=eq.'+encodeURIComponent(id)+'&active=eq.false&user_code=eq.'+encodeURIComponent(code),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({user_code:null,pin_salt:randomBytes(16).toString('hex'),pin_hash:'disabled:volunteer'})});
 if(saved.length!==1)throw Error('Login changed');
}

// Deny the kiosk session at the common boundary, including routes that require only a signed-in user.
export async function sessionUser(token:string|undefined,allowTimeClock=false){
 const u=await sharedSessionUser(token);
 return u&&clockIdentity(u.role)&&!(allowTimeClock===true&&u.role===DEVICE)?null:u;
}

/** One revision-checked operation for an occurrence and its dated checks. */
export async function commitEventBoard(writes:RoomMoveWrite[],audit:OperationalEvent){
 const actor=await currentHumanAttribution();
 if(!actor||actor.actorUserId!==audit.payload.actorUserId||audit.actor!==actor.actorName||
    !['EVENT_CALENDAR_MOVED','EVENT_BRIEF_RECORDED','EVENT_CALENDAR_CHANGED'].includes(audit.eventType)||audit.propertyId!=='8335835769864192'||
    writes.length>25||writes.filter(w=>w.scope==='tools').length!==1||
    writes.some(w=>w.scope!=='tools'&&!(w.scope==='house'&&w.assertOnly===true)&&!/^frontdesk-programming-\d{4}-\d{2}-\d{2}$/.test(w.scope)))throw Error('Invalid event operation.');
 if(!remoteConfig()){
  await (await import('./binding-store')).listOperationalEvents({entityId:audit.entityId,limit:1});
  return sqlite.saveRoomMoveDocuments(writes,audit,actor.actorName);
 }
 return remoteRequest<{ok:boolean}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:writes,p_events:[audit],p_updated_by:actor.actorName})});
}

/** One authenticated Guest Care change, including the private Ops alert in the same transaction. */
export async function commitGuestSafety(before:SharedDocument,state:unknown,safety:RoomMoveWrite,user:StoredUser){
 const actor=await currentHumanAttribution();
 if(before.scope!=='house'||safety.scope!=='ops-safety-'+(process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192')||
    !safety.state||safety.assertOnly||!actor||actor.actorUserId!==user.id||actor.actorName!==user.displayName)
  throw Error('Authenticated safety response unavailable. Call management directly.');
 (await import('./room-move-proof-protection')).assertRoomMoveProofPreserved(before.state,state);
 const next=operationalHouseState(attributeHumanWrite('house',before.state,state,actor,true));
 const writes=[{scope:'house',expectedRevision:before.revision,state:next},safety];
 if(!remoteConfig())return sqlite.saveRoomMoveDocuments(writes,undefined,user.displayName);
 return remoteRequest<{ok:boolean}>('rpc/houseos_commit_shared_documents',{method:'POST',
  body:JSON.stringify({p_writes:writes,p_events:[],p_updated_by:user.displayName})});
}

/** Keep the ID outside the register and every generic read model. Commit the
 * attachment and its access history together or neither. */
export async function commitScreeningEvidence(board:RoomMoveWrite,image:RoomMoveWrite,user:StoredUser){
 const actor=await currentHumanAttribution();
 if(!actor||actor.actorUserId!==user.id||board.assertOnly||image.assertOnly||
    board.scope!=='guest-screening-v1-8335835769864192'||!/^guest-id-v1-8335835769864192-[0-9a-f-]{36}$/.test(image.scope))
  throw Error('Invalid guest evidence transaction.');
 const writes=[board,image];
 if(!remoteConfig())return sqlite.saveRoomMoveDocuments(writes,undefined,user.displayName);
 return remoteRequest<{ok:boolean}>('rpc/houseos_commit_shared_documents',{method:'POST',
  body:JSON.stringify({p_writes:writes,p_events:[],p_updated_by:user.displayName})});
}

/** Private event documents never travel with Tools or the general shared API.
 * Commit the access index, immutable bytes and attribution in one transaction. */
export async function commitBriefDocument(index:RoomMoveWrite,content:RoomMoveWrite|undefined,toolsRevision:number|undefined,audit:OperationalEvent){
 const actor=await currentHumanAttribution();
 if(!actor||actor.actorUserId!==audit.payload.actorUserId||actor.actorName!==audit.actor||
    audit.propertyId!=='8335835769864192'||audit.entityType!=='EVENT_DOCUMENT'||
    !['BRIEF_UPLOAD','BRIEF_ATTACH'].includes(audit.eventType)||
    !/^brief-files-8335835769864192-(library|[0-9a-f]{64})$/.test(index.scope)||index.assertOnly||
    (!index.scope.endsWith('-library')&&toolsRevision===undefined)||
    (content&&(!/^brief-file-8335835769864192-[0-9a-f-]{36}$/.test(content.scope)||content.expectedRevision!==0||content.assertOnly)))
  throw Error('Invalid event file transaction.');
 const writes:RoomMoveWrite[]=[index];
 if(toolsRevision!==undefined)writes.push({scope:'tools',expectedRevision:toolsRevision,assertOnly:true});
 if(content)writes.push(content);
 if(!remoteConfig()){
  await initializeLocalWorldBarAudit();
  return sqlite.saveRoomMoveDocuments(writes,audit,actor.actorName);
 }
 return remoteRequest<{ok:boolean}>('rpc/houseos_commit_shared_documents',{method:'POST',body:JSON.stringify({p_writes:writes,p_events:[audit],p_updated_by:actor.actorName})});
}
