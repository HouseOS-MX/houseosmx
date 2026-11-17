import {createHash} from 'node:crypto';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {canReadMoneyData,projectPayments} from '@/domain/money-data-access';
import {applyRequirementLifecycle} from '@/domain/requirement-lifecycle';
import {activeRequirement} from '@/domain/requirement';
import {activeBlockingConditionTickets} from '@/domain/w35-condition';
import {isBathroomReport,type BathroomPhoto,type BathroomRequest,type BathroomFollowup} from '@/domain/bathroom-followup';
import {operatingDateFor} from '@/domain/operating-day';
import type {ToolsState} from '@/domain/tools';
import type {PaymentRecord,CashRequest} from '@/domain/types';
import {getRequirementById,listAllRequirements,listOperationalEvents,appendOperationalEventOnce,type OperationalEvent} from './binding-store';
import {getSharedDocument,readSharedDocumentFields} from './house-store';
import {controlsFromLifecycleDocument} from './requirement-lifecycle-store';
import {storeEvidence,readEvidence,validEvidencePath} from './evidence-store';

const propertyId='8335835769864192';
const photoType='BATHROOM_CONDITION_PHOTO_ADDED',linkType='BATHROOM_REQUEST_LINKED';
const maxPhotoBytes=3*1024*1024;
const safeWorkId=(id:string)=>`bathroom-${id}`.replace(/[^a-zA-Z0-9._-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,120);
export class BathroomFollowupError extends Error{constructor(message:string,public status=409){super(message);}}
export function bathroomReadAccess(profile:AccessProfile){if(!hasPropertyAccess(profile,propertyId)||!hasPermission(profile,'HOUSEKEEPING_VIEW'))throw new BathroomFollowupError('Housekeeping and matching property access are required.',403);}
export const canReportBathroom=(profile:AccessProfile)=>hasPermission(profile,'CLEANING_UPDATE')||hasPermission(profile,'MAINTENANCE_CREATE')||hasPermission(profile,'GUEST_ISSUE_LOG');
const eventId=(key:string)=>{const h=createHash('sha256').update(key).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;};
async function report(id:string){const r=await getRequirementById(id);if(!r||r.propertyId!==propertyId||!isBathroomReport(r))throw new BathroomFollowupError('Bathroom condition report not found.',404);return r;}
function photoFromEvent(event:OperationalEvent,requirementId:string):BathroomPhoto|null{
 if(event.propertyId!==propertyId||event.requirementId!==requirementId||event.eventType!==photoType||event.entityType!=='BATHROOM_PHOTO')return null;
 const photo=event.payload.photo as BathroomPhoto|undefined;
 if(!photo||photo.uploadId!==event.entityId||typeof photo.id!=='string'||typeof photo.name!=='string'||typeof photo.path!=='string'||!validEvidencePath(photo.path)||photo.path.split('/').length!==3||!/^\d{4}-\d{2}-\d{2}$/.test(photo.path.split('/')[0])||photo.path.split('/')[1]!==safeWorkId(requirementId)||!['image/jpeg','image/png','image/webp'].includes(photo.contentType||''))return null;
 return photo;
}
async function photoReceipt(requirementId:string,uploadId:string){
 const rows=await listOperationalEvents({entityType:'BATHROOM_PHOTO',entityId:uploadId,limit:2});
 if(rows.length>1)throw new BathroomFollowupError('Photo receipt identity is inconsistent. No upload was retried.');
 if(!rows.length)return null;
 if(!photoFromEvent(rows[0],requirementId))throw new BathroomFollowupError('This photo save identifier belongs to another report.');
 return rows[0];
}
function validatePhoto(file:File,bytes:Uint8Array){
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255,png=Buffer.from(bytes.subarray(0,8)).equals(Buffer.from([137,80,78,71,13,10,26,10])),webp=Buffer.from(bytes.subarray(0,4)).toString()==='RIFF'&&Buffer.from(bytes.subarray(8,12)).toString()==='WEBP';
 if(file.size<1||file.size>maxPhotoBytes||!(file.type==='image/jpeg'&&jpeg||file.type==='image/png'&&png||file.type==='image/webp'&&webp))throw new BathroomFollowupError('Choose a JPEG, PNG or WebP photo up to 3 MB.',400);
}
export async function addBathroomPhoto(input:{requirementId:string;uploadId:string;file:File;profile:AccessProfile;actor:{id:string;name:string}}){
 bathroomReadAccess(input.profile);if(!canReportBathroom(input.profile))throw new BathroomFollowupError('Condition reporting authority is required to attach photos.',403);
 if(!/^[a-f0-9-]{36}$/i.test(input.uploadId))throw new BathroomFollowupError('A stable photo save identifier is required.',400);
 const requirement=await report(input.requirementId);
 if(input.file.size<1||input.file.size>maxPhotoBytes)throw new BathroomFollowupError('Choose a JPEG, PNG or WebP photo up to 3 MB.',400);
 const bytes=new Uint8Array(await input.file.arrayBuffer());validatePhoto(input.file,bytes);
 const digest=createHash('sha256').update(bytes).digest('hex');
 const matches=(event:OperationalEvent)=>{if(event.payload.sha256!==digest||event.payload.actorUserId!==input.actor.id||event.payload.fileName!==input.file.name||event.payload.contentType!==input.file.type)throw new BathroomFollowupError('This photo save identifier belongs to a different file or person.');const saved=photoFromEvent(event,requirement.id);if(!saved)throw new BathroomFollowupError('Photo attachment could not be confirmed.');return saved;};
 const prior=await photoReceipt(requirement.id,input.uploadId);if(prior)return{photo:matches(prior),replayed:true};
 const evidence=await storeEvidence({date:operatingDateFor(),workId:`bathroom-${requirement.id}`,name:input.file.name,contentType:input.file.type,bytes:bytes.buffer as ArrayBuffer,uploadedBy:input.actor.name});
 const photo:BathroomPhoto={...evidence,uploadId:input.uploadId};
 // Immutable Requirement-linked ledger evidence avoids overwriting concurrent repair, ownership or verification updates.
 const saved=await appendOperationalEventOnce({id:input.uploadId,propertyId,eventType:photoType,source:'HOUSE_OS',sourceRef:requirement.sourceRef,entityType:'BATHROOM_PHOTO',entityId:input.uploadId,requirementId:requirement.id,actor:input.actor.name,correlationId:requirement.key,payload:{photo,sha256:digest,actorUserId:input.actor.id,fileName:input.file.name,contentType:input.file.type}});
 return{photo:matches(saved),replayed:saved.payload.photo!==photo};
}
export async function readBathroomPhoto(requirementId:string,uploadId:string,profile:AccessProfile){
 bathroomReadAccess(profile);await report(requirementId);const event=await photoReceipt(requirementId,uploadId);if(!event)throw new BathroomFollowupError('Photo not found for this report.',404);
 const photo=photoFromEvent(event,requirementId)!;return{photo,...await readEvidence(photo.path!)};
}
async function requestSource(profile:AccessProfile,actorId:string){
 if(!canReadMoneyData(profile))return{state:'RESTRICTED' as const,items:[] as BathroomRequest[],references:new Map<string,string>()};
 try{const doc=await readSharedDocumentFields('house',hasPermission(profile,'MONEY_CONTROL')?['payments','cashRequests']:['payments']);const s=doc?.state as {payments?:PaymentRecord[];cashRequests?:CashRequest[]}|undefined;
  if(!Array.isArray(s?.payments)||hasPermission(profile,'MONEY_CONTROL')&&!Array.isArray(s?.cashRequests))throw Error('Unavailable');
  const visible=projectPayments(s.payments.filter(p=>(p.propertyId||propertyId)===propertyId),profile,actorId),payments=visible.map(p=>({id:p.id,kind:'PAYMENT' as const,status:p.status}));
  return{state:'AVAILABLE' as const,items:[...payments,...(hasPermission(profile,'MONEY_CONTROL')?s.cashRequests!.map(p=>({id:p.id,kind:'CASH' as const,status:p.status})):[])],references:new Map(visible.filter(p=>typeof p.related==='string').map(p=>[p.id,p.related!]))};
 }catch{return{state:'UNAVAILABLE' as const,items:[] as BathroomRequest[],references:new Map<string,string>()};}
}
export async function linkBathroomRequest(input:{requirementId:string;requestId:string;profile:AccessProfile;actor:{id:string;name:string}}){
 bathroomReadAccess(input.profile);if(!canReportBathroom(input.profile))throw new BathroomFollowupError('Condition reporting authority is required to link requests.',403);
 const requirement=await report(input.requirementId),requests=await requestSource(input.profile,input.actor.id);
 if(requests.state==='RESTRICTED')throw new BathroomFollowupError('Existing payment/request access is required.',403);
 if(requests.state==='UNAVAILABLE')throw new BathroomFollowupError('Saved requests are unavailable. No link was saved.',503);
 const request=requests.items.find(r=>r.id===input.requestId);if(!request)throw new BathroomFollowupError('An existing request visible to your account is required.',404);
 const identity=eventId(JSON.stringify([requirement.id,request.kind,request.id]));
 await appendOperationalEventOnce({id:identity,propertyId,eventType:linkType,source:'HOUSE_OS',sourceRef:requirement.sourceRef,entityType:'BATHROOM_REQUEST_LINK',entityId:identity,requirementId:requirement.id,actor:input.actor.name,correlationId:requirement.key,payload:{requestId:request.id,kind:request.kind,actorUserId:input.actor.id}});
 return{request};
}
/** Saved canonical records only: no Standard initialization, Requirement synchronization or provider reads. */
export async function readBathroomConditions(profile:AccessProfile,actorId:string,selectedId?:string){
 bathroomReadAccess(profile);
 const [rows,toolsDoc,controlsDoc,requests,selected]=await Promise.all([listAllRequirements({propertyId,source:'STANDARD',activeOnly:true}),readSharedDocumentFields('tools',['people','maintenanceTickets']),getSharedDocument('requirement-lifecycle-v1'),requestSource(profile,actorId),selectedId?report(selectedId):null]);
 const tools=toolsDoc?.state as Partial<ToolsState>|undefined;if(!Array.isArray(tools?.maintenanceTickets)||!Array.isArray(tools?.people))throw new BathroomFollowupError('Saved bathroom ownership/Maintenance evidence is unavailable.',503);
 if(controlsDoc&&(!controlsDoc.state||typeof controlsDoc.state!=='object'||Array.isArray(controlsDoc.state)||!('controls'in controlsDoc.state)||!controlsDoc.state.controls||typeof controlsDoc.state.controls!=='object'||Array.isArray(controlsDoc.state.controls)))throw new BathroomFollowupError('Saved bathroom progress/blocker evidence is unavailable.',503);
 const controls=controlsFromLifecycleDocument(controlsDoc);
 const requirements=[...new Map([...rows.filter(isBathroomReport),...(selected?[selected]:[])].map(r=>{const effective=applyRequirementLifecycle(r,controls[r.id]);return[r.id,effective] as const})).values()].filter(r=>activeRequirement(r)||r.id===selectedId).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
 const repairsVisible=hasPermission(profile,'MAINTENANCE_VIEW');
 const followups:BathroomFollowup[]=[];
 for(const requirement of requirements){
  const events=await listOperationalEvents({requirementId:requirement.id,limit:250}),control=controls[requirement.id],tickets=tools.maintenanceTickets.filter(t=>t.sourceRequirementId===requirement.id),blockers=activeBlockingConditionTickets(requirement.id,tickets);
  const related=repairsVisible?await Promise.all((requirement.relatedRequirementIds||[]).slice(0,30).map(getRequirementById)):[];
  const reporter=events.find(e=>e.eventType==='BATHROOM_CONDITION_FAILED'),photos=events.map(e=>photoFromEvent(e,requirement.id)).filter((p):p is BathroomPhoto=>!!p);
  const linked=new Set(events.filter(e=>e.eventType===linkType&&e.propertyId===propertyId).map(e=>String(e.payload.requestId||''))),references=new Set([requirement.id,...(requirement.relatedRequirementIds||[]),...tickets.map(t=>t.id)]);
  const start=events.find(e=>e.eventType==='REQUIREMENT_START_ACTION'),action=start?.payload.action as {action?:string}|undefined;
  followups.push({requirementId:requirement.id,owner:{function:requirement.ownerFunction,personId:requirement.assignedPersonId||null,name:tools.people.find(p=>p.id===requirement.assignedPersonId)?.name||null},reportedBy:reporter?.actor||null,reportedAt:reporter?.occurredAt||requirement.createdAt,progress:typeof action?.action==='string'?action.action:null,blocker:control?.block?.blocker||null,blockingRepairs:blockers.length,repairsVisible,
   repairs:repairsVisible?tickets.map(t=>{const linkedRequirement=related.find(r=>r?.propertyId===propertyId&&r.source==='MAINTENANCE'&&r.sourceRef===t.id);return{id:t.id,title:t.title,status:t.status,owner:t.owner,assignedTo:t.assignedPersonName||tools.people!.find(p=>p.id===t.assignedPersonId)?.name||null,outcome:t.requiredOutcome||null,due:t.assignmentDue||t.due||null,blocking:t.defectImpact==='BLOCKING',requirementId:linkedRequirement?.id||null,blocker:linkedRequirement?controls[linkedRequirement.id]?.block?.blocker||null:null}}):[],
   photos,requests:{state:requests.state,items:requests.items.filter(r=>linked.has(r.id)||references.has(requests.references.get(r.id)||''))},historyLimited:events.length===250,canAttachPhoto:canReportBathroom(profile),canLinkRequest:requests.state==='AVAILABLE'&&canReportBathroom(profile),canVerify:hasPermission(profile,'CLEANING_SUBMIT')&&activeRequirement(requirement)&&!['BLOCKED','WAITING_DEPENDENCY'].includes(requirement.status)&&!blockers.length,canOpenRequirement:hasPermission(profile,'OPERATIONS_VIEW'),canOpenMoney:hasPermission(profile,'MONEY_CONTROL')});
 }
 const readerKey=createHash('sha256').update(JSON.stringify([actorId,propertyId,profile.mode,[...profile.permissions].sort(),[...profile.properties].sort()])).digest('hex');
 return{ok:true as const,readerKey,requirements,followups,canReport:canReportBathroom(profile)};
}
