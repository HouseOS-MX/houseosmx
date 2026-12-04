import type {HumanAttributed} from '@/domain/human-attribution';
import {verificationAttribution} from '@/domain/verification-attribution';
import {createHash,randomUUID} from "node:crypto";
import {capacityResolutionCoverage,validateCapacityResolution,type CapacityResolutionItem,type CapacitySignal} from "@/domain/capacity-exception";
import {requirementKey,type Requirement,type RequirementPolicySnapshot} from "@/domain/requirement";
import {isExecutablePublishedStandard} from "@/domain/standard-execution";
import type {StandardTemplateDefinition,ToolsState} from "@/domain/tools";
import {appendOperationalEvent,appendOperationalEventOnce,getRequirementByKey,upsertRequirement,listRequirementsBySourceRefs} from "@/server/binding-store";
import {getCloudbedsCapacitySnapshot,type CloudbedsCapacitySnapshot} from "@/server/cloudbeds-capacity";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {requirementJson} from "@/server/requirement-json";
import {liveSourceRefreshAllowed} from './live-source-policy';
import {listRequirementLifecycleControls} from './requirement-lifecycle-store';
import {capacityCommissioningHistory} from '@/domain/commissioning-capacity-history';
import type {RequirementLifecycleControl} from '@/domain/requirement-lifecycle';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const LEDGER_SCOPE="capacity-control-ledger-v1";
export type CapacityControlStatus="OPEN"|"WAITING_VERIFICATION"|"VERIFIED";
export type CapacityReservationUniverse={reservationID:string;guestName:string;maxResolvableUnits:number;};
export type CapacityControlRecord=HumanAttributed&{
 id:string;signalId:string;cycle:number;requirementSourceRef:string;status:CapacityControlStatus;
 createdAt:string;updatedAt:string;firstSignal:CapacitySignal;latestSignal:CapacitySignal;
 requiredResolutionUnits:number;reservationUniverse:CapacityReservationUniverse[];
 sourceActive:boolean;sourceClearedAt?:string;
 resolutionReceipts?:Record<string,{fingerprint:string;eventId:string;at:string;payload:Record<string,unknown>}>;
 resolutionItems:CapacityResolutionItem[];resolutionSubmittedAt?:string;resolutionSubmittedBy?:string;resolutionSubmittedById?:string;
 verifiedAt?:string;verifiedBy?:string;verifiedById?:string;
};
type CapacityControlLedger={version:1;records:CapacityControlRecord[];};

const emptyLedger=():CapacityControlLedger=>({version:1,records:[]});
const object=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
function normalizeLedger(value:unknown):CapacityControlLedger{const row=object(value);if(!row||row.version!==1||!Array.isArray(row.records))return emptyLedger();return{version:1,records:row.records.filter((item):item is CapacityControlRecord=>Boolean(object(item)&&typeof (item as CapacityControlRecord).id==="string"&&typeof (item as CapacityControlRecord).signalId==="string"&&typeof (item as CapacityControlRecord).cycle==="number"&&object((item as CapacityControlRecord).latestSignal))).slice(-500)};}
const latestRecord=(records:CapacityControlRecord[],signalId:string)=>records.filter(row=>row.signalId===signalId).sort((a,b)=>b.cycle-a.cycle)[0]||null;
const sourceRef=(signalId:string,cycle:number)=>`${signalId}:cycle:${cycle}`;
const controlId=(signalId:string,cycle:number)=>`${signalId}:control:${cycle}`;
const scopeUnitsByReservation=(signal:CapacitySignal)=>Object.fromEntries(signal.reservations.map(row=>[row.reservationID,row.scopeUnits]));
function mergeUniverse(current:CapacityReservationUniverse[],signal:CapacitySignal){const map=new Map(current.map(row=>[row.reservationID,{...row}]));for(const row of signal.reservations){const existing=map.get(row.reservationID);map.set(row.reservationID,{reservationID:row.reservationID,guestName:row.guestName,maxResolvableUnits:Math.max(existing?.maxResolvableUnits||0,row.scopeUnits)});}return[...map.values()].sort((a,b)=>a.guestName.localeCompare(b.guestName)||a.reservationID.localeCompare(b.reservationID));}
function newControl(signal:CapacitySignal,cycle:number,at:string):CapacityControlRecord{return{id:controlId(signal.id,cycle),signalId:signal.id,cycle,requirementSourceRef:sourceRef(signal.id,cycle),status:"OPEN",createdAt:at,updatedAt:at,firstSignal:signal,latestSignal:signal,requiredResolutionUnits:signal.excessUnits,reservationUniverse:mergeUniverse([],signal),sourceActive:true,resolutionItems:[]};}

async function capacityStandard(){const doc=await getSharedDocument("tools"),tools=doc?.state&&typeof doc.state==="object"&&!Array.isArray(doc.state)?doc.state as Partial<ToolsState>:{};const standard=(tools.standards||[]).find(row=>row.id==="std-capacity-exception"&&row.status==="PUBLISHED");const checklist=(tools.checklists||[]).find(row=>row.id==="cl-capacity-exception-resolution"&&row.status==="PUBLISHED");if(!standard||!checklist||!isExecutablePublishedStandard(standard)||standard.execution.trigger!=="CLOUDBEDS_CAPACITY"||standard.execution.checklistId!==checklist.id)throw new Error("Published W3.11 capacity Standard/checklist is unavailable.");return standard;}
function policyFromStandard(standard:StandardTemplateDefinition):RequirementPolicySnapshot{const execution=standard.execution!;return{source:"PUBLISHED_STANDARD",standardId:standard.id,standardVersion:standard.version,standardTitle:standard.title,checklistId:execution.checklistId,evidencePolicy:execution.evidencePolicy,verificationPolicy:execution.verificationPolicy,independentVerification:execution.independentVerification,deadlinePolicy:execution.deadline.source,escalationPolicy:execution.escalation};}
function observation(record:CapacityControlRecord){const signal=record.latestSignal,scope=signal.scope==="PROPERTY"?"PROPERTY":`${signal.roomTypeName||signal.roomTypeID||"ROOM TYPE"}`;return`CONFIRMED OVERBOOKING · ${signal.date} · ${scope} · demand ${signal.demandUnits} / capacity ${signal.capacity} · original governed excess ${record.requiredResolutionUnits}`;}
async function ensureRequirement(record:CapacityControlRecord,standard:StandardTemplateDefinition){
 const policy=policyFromStandard(standard),key=requirementKey({propertyId:PROPERTY_ID,source:"CLOUDBEDS",sourceRef:record.requirementSourceRef,subjectType:"HOUSE",subjectId:`capacity:${record.latestSignal.date}`,standardId:policy.standardId,standardVersion:policy.standardVersion}),existing=await getRequirementByKey(key),stamp=new Date().toISOString();
 const status:Requirement["status"]=record.status==="VERIFIED"?"VERIFIED":record.status==="WAITING_VERIFICATION"?"WAITING_VERIFICATION":"OPEN";
 const candidate:Requirement={id:existing?.id||randomUUID(),key,propertyId:PROPERTY_ID,source:"CLOUDBEDS",sourceRef:record.requirementSourceRef,subjectType:"HOUSE",subjectId:`capacity:${record.latestSignal.date}`,observation:observation(record),requiredOutcome:standard.execution!.requiredOutcome,priority:"HIGH",status,ownerFunction:standard.execution!.ownerFunction,policy,evidenceIds:[],verification:record.status==="VERIFIED"&&record.verifiedAt?{result:"VERIFIED",verifiedAt:record.verifiedAt,verifiedBy:record.verifiedBy,...verificationAttribution(record,record.verifiedById,'verifiedBy')}:undefined,createdAt:existing?.createdAt||record.createdAt,updatedAt:stamp,satisfiedAt:record.status==="VERIFIED"?record.verifiedAt:undefined};
 const changed=!existing||existing.status!==candidate.status||existing.observation!==candidate.observation||requirementJson(existing.policy)!==requirementJson(candidate.policy)||requirementJson(existing.verification)!==requirementJson(candidate.verification);if(!changed)return existing!;const saved=await upsertRequirement(candidate);await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:existing?existing.status!==saved.status?"REQUIREMENT_STATUS_CHANGED":"REQUIREMENT_UPDATED":"REQUIREMENT_CREATED",source:"CLOUDBEDS",sourceRef:record.signalId,entityType:"HOUSE",entityId:`capacity:${record.latestSignal.date}`,requirementId:saved.id,actor:"SYSTEM · Capacity control",correlationId:record.requirementSourceRef,payload:{status:saved.status,previousStatus:existing?.status||null,signalId:record.signalId,cycle:record.cycle,date:record.latestSignal.date,scope:record.latestSignal.scope,capacity:record.latestSignal.capacity,demandUnits:record.latestSignal.demandUnits,requiredResolutionUnits:record.requiredResolutionUnits,sourceActive:record.sourceActive}});return saved;
}

async function saveReconciled(snapshot:CloudbedsCapacitySnapshot,commissioning:Record<string,RequirementLifecycleControl>){
 const standard=await capacityStandard(),liveSource=snapshot.freshness==="LIVE",confirmed=liveSource?snapshot.signals.filter(signal=>signal.state==="CONFIRMED_OVERBOOKING"):[];
 for(let attempt=0;attempt<5;attempt++){
  const doc=await getSharedDocument(LEDGER_SCOPE),ledger=normalizeLedger(doc?.state),records=ledger.records.map(row=>({...row,reservationUniverse:row.reservationUniverse.map(item=>({...item})),resolutionItems:row.resolutionItems.map(item=>({...item}))})),at=new Date().toISOString();let changed=!doc&&liveSource;
  if(liveSource){
   const activeIds=new Set(confirmed.map(signal=>signal.id));
   for(const signal of confirmed){let latest=latestRecord(records,signal.id);if(!latest||latest.status==="VERIFIED"||capacityCommissioningHistory(latest,commissioning)){const cycle=(latest?.cycle||0)+1,created=newControl(signal,cycle,at);records.push(created);latest=created;changed=true;}else{const index=records.findIndex(row=>row.id===latest!.id),required=Math.max(latest.requiredResolutionUnits,signal.excessUnits),universe=mergeUniverse(latest.reservationUniverse,signal),covered=capacityResolutionCoverage(latest.resolutionItems),status=latest.status==="WAITING_VERIFICATION"&&covered<required?"OPEN":latest.status;const next={...latest,latestSignal:signal,requiredResolutionUnits:required,reservationUniverse:universe,sourceActive:true,sourceClearedAt:undefined,status};if(requirementJson(next)!==requirementJson(latest)){records[index]={...next,updatedAt:at};changed=true;}}
   }
   for(let index=0;index<records.length;index++){const row=records[index];if(row.status==="VERIFIED"||capacityCommissioningHistory(row,commissioning)||!row.sourceActive||activeIds.has(row.signalId))continue;records[index]={...row,sourceActive:false,sourceClearedAt:row.sourceClearedAt||at,updatedAt:at};changed=true;}
  }
  const nextLedger={version:1 as const,records:records.slice(-500)};if(changed){const saved=await saveSharedDocument(LEDGER_SCOPE,nextLedger,doc?.revision||0,"SYSTEM · Capacity control reconciliation");if(!saved.ok)continue;}
  const effective=changed?nextLedger:ledger;const requirements=new Map<string,Requirement>();for(const record of effective.records){if(capacityCommissioningHistory(record,commissioning))continue;const requirement=await ensureRequirement(record,standard);requirements.set(record.id,requirement);}return{ledger:effective,requirements};
 }
 throw new Error("Capacity control state changed concurrently and could not be reconciled.");
}

async function readSavedCapacityControls(snapshot:CloudbedsCapacitySnapshot,commissioning:Record<string,RequirementLifecycleControl>){
 const document=await getSharedDocument(LEDGER_SCOPE);
 if(!document||object(document.state)?.version!==1||!Array.isArray(object(document.state)?.records))throw Error('Saved capacity controls are unavailable; the scheduled refresh must establish them.');
 const ledger=normalizeLedger(document.state),active=ledger.records.filter(r=>r.status!=='VERIFIED'&&!capacityCommissioningHistory(r,commissioning)),rows:Requirement[]=[];
 for(let offset=0;offset<active.length;offset+=80)rows.push(...await listRequirementsBySourceRefs({propertyId:PROPERTY_ID,source:'CLOUDBEDS',sourceRefs:active.slice(offset,offset+80).map(r=>r.requirementSourceRef)}));
 const requirements=new Map<string,Requirement>();for(const record of active){const row=rows.find(r=>r.sourceRef===record.requirementSourceRef);if(!row)throw Error('Capacity Requirement linkage is pending the shared scheduled refresh.');requirements.set(record.id,row);}
 if(snapshot.signals.some(s=>s.state==='CONFIRMED_OVERBOOKING'&&!active.some(r=>r.signalId===s.id&&r.sourceActive)))throw Error('Current capacity control backing is pending the shared scheduled refresh.');
 return{ledger,requirements};
}
function visibleRecord(record:CapacityControlRecord){
 const {resolutionReceipts:internal,...visible}=record;
 return visible;
}
export async function getCapacityControlView(options:{force?:boolean}={}){const [snapshot,commissioning]=await Promise.all([getCloudbedsCapacitySnapshot(options),listRequirementLifecycleControls()]),result=await(liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID)?saveReconciled(snapshot,commissioning):readSavedCapacityControls(snapshot,commissioning)),activeControls=result.ledger.records.filter(record=>record.status!=="VERIFIED"&&!capacityCommissioningHistory(record,commissioning)),controls=activeControls.map(record=>({record:visibleRecord(record),requirement:result.requirements.get(record.id)||null}));const commissioningHistory=result.ledger.records.flatMap(record=>{const retired=capacityCommissioningHistory(record,commissioning);return retired?[{id:record.id,date:record.latestSignal.date,cycle:record.cycle,recordedAt:retired.recordedAt}]:[];});return{ok:true,snapshot,controls,signals:snapshot.signals.filter(signal=>signal.state==="CAPACITY_RISK"),history:result.ledger.records.filter(record=>record.status==="VERIFIED").slice(-50).reverse().map(visibleRecord),commissioningHistory};}

async function mutateControl(controlIdValue:string,actor:{id:string;name:string},mutator:(record:CapacityControlRecord)=>CapacityControlRecord,eventType:string,eventPayload:(record:CapacityControlRecord)=>Record<string,unknown>,submission?:{key:string;fingerprint:string}){
 const standard=await capacityStandard();
 for(let attempt=0;attempt<5;attempt++){
  const doc=await getSharedDocument(LEDGER_SCOPE),ledger=normalizeLedger(doc?.state);
  const index=ledger.records.findIndex(row=>row.id===controlIdValue);
  if(index<0)throw new Error("Capacity control is unavailable. Refresh before acting.");
  const previous=ledger.records[index];
  if(capacityCommissioningHistory(previous,await listRequirementLifecycleControls()))throw new Error('This control is retained commissioning history, not a current capacity-resolution action.');
  let record=previous;
  let receipt=submission?previous.resolutionReceipts?.[submission.key]:undefined;
  if(receipt&&receipt.fingerprint!==submission?.fingerprint)throw Error('This resolution submission already contains different outcomes.');
  if(!receipt){
   record=mutator(previous);
   if(submission){
    receipt={fingerprint:submission.fingerprint,eventId:randomUUID(),at:record.updatedAt,payload:eventPayload(record)};
    record={...record,resolutionReceipts:{...record.resolutionReceipts,[submission.key]:receipt}};
   }
   const records=[...ledger.records];records[index]=record;
   const saved=await saveSharedDocument(LEDGER_SCOPE,{version:1,records},doc?.revision||0,actor.name);
   if(!saved.ok)continue;
  }
  const requirement=await ensureRequirement(record,standard);
  const event={propertyId:PROPERTY_ID,eventType,source:"HOUSE_OS",sourceRef:record.signalId,entityType:"HOUSE",entityId:'capacity:'+record.latestSignal.date,requirementId:requirement.id,actor:actor.name,correlationId:record.requirementSourceRef,payload:{controlId:record.id,cycle:record.cycle,...(receipt?.payload??eventPayload(record))}} as const;
  if(receipt&&submission)await appendOperationalEventOnce({...event,id:receipt.eventId,occurredAt:receipt.at,payload:{...event.payload,operationId:submission.key}},'replayed-operation');
  else await appendOperationalEvent(event);
  return{record:visibleRecord(record),requirement};
 }
 throw new Error("Capacity control changed on another device. Refresh and try again.");
}

export async function submitCapacityResolution(controlIdValue:string,items:CapacityResolutionItem[],actor:{id:string;name:string},requestId?:string){
 if(requestId!==undefined&&!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId))throw Error('Invalid capacity resolution submission ID.');
 const fingerprint=createHash('sha256').update(JSON.stringify(items.map(i=>[i.reservationID,i.units,i.outcome,i.note.trim()]))).digest('hex');
 const submission={key:actor.id+':'+(requestId??'legacy-'+fingerprint),fingerprint};
 await getCapacityControlView();return mutateControl(controlIdValue,actor,record=>{if(record.status==="VERIFIED")throw new Error("This capacity cycle is already verified.");const allowed=Object.fromEntries(record.reservationUniverse.map(row=>[row.reservationID,row.maxResolvableUnits])),validation=validateCapacityResolution({items,requiredUnits:record.requiredResolutionUnits,allowedUnits:allowed});if(!validation.ok)throw new Error(validation.errors.join(" "));const at=new Date().toISOString();return{...record,status:"WAITING_VERIFICATION",resolutionItems:items.map(item=>({...item,note:item.note.trim()})),resolutionSubmittedAt:at,resolutionSubmittedBy:actor.name,resolutionSubmittedById:actor.id,verifiedAt:undefined,verifiedBy:undefined,verifiedById:undefined,updatedAt:at};},"CAPACITY_RESOLUTION_SUBMITTED",record=>({date:record.latestSignal.date,scope:record.latestSignal.scope,requiredResolutionUnits:record.requiredResolutionUnits,coveredUnits:capacityResolutionCoverage(record.resolutionItems),sourceActive:record.sourceActive,outcomes:record.resolutionItems}),submission);
}

export async function verifyCapacityResolution(controlIdValue:string,actor:{id:string;name:string}){
 const view=await getCapacityControlView({force:true});if(view.snapshot.freshness!=="LIVE")throw new Error("A fresh Cloudbeds capacity read is required before verification.");
 const liveRecord=view.controls.find(row=>row.record.id===controlIdValue)?.record||view.history.find(row=>row.id===controlIdValue);if(!liveRecord)throw new Error("Capacity control is unavailable. Refresh before verifying.");if(liveRecord.status!=="WAITING_VERIFICATION")throw new Error("Capacity resolution must be submitted before verification.");if(liveRecord.resolutionSubmittedById===actor.id)throw new Error("Independent verification is required; the resolution submitter cannot verify the same capacity cycle.");
 const confirmed=view.snapshot.signals.find(signal=>signal.state==="CONFIRMED_OVERBOOKING"&&signal.id===liveRecord.signalId);if(confirmed)throw new Error(`Cloudbeds still proves this capacity conflict: demand ${confirmed.demandUnits} / capacity ${confirmed.capacity}.`);
 const risk=view.snapshot.signals.find(signal=>signal.state==="CAPACITY_RISK"&&signal.date===liveRecord.latestSignal.date);if(risk)throw new Error("Capacity cannot be verified while a source uncertainty risk remains on the affected date.");
 const allowed=Object.fromEntries(liveRecord.reservationUniverse.map(row=>[row.reservationID,row.maxResolvableUnits])),validation=validateCapacityResolution({items:liveRecord.resolutionItems,requiredUnits:liveRecord.requiredResolutionUnits,allowedUnits:allowed});if(!validation.ok)throw new Error(validation.errors.join(" "));
 return mutateControl(controlIdValue,actor,record=>{if(record.status!=="WAITING_VERIFICATION")throw new Error("Capacity resolution is no longer waiting for verification.");const at=new Date().toISOString();return{...record,status:"VERIFIED",sourceActive:false,sourceClearedAt:record.sourceClearedAt||at,verifiedAt:at,verifiedBy:actor.name,verifiedById:actor.id,updatedAt:at};},"CAPACITY_RESOLUTION_VERIFIED",record=>({date:record.latestSignal.date,scope:record.latestSignal.scope,requiredResolutionUnits:record.requiredResolutionUnits,coveredUnits:capacityResolutionCoverage(record.resolutionItems),verifiedAt:record.verifiedAt,verifiedBy:record.verifiedBy}));
}

export const capacityControlLedgerScope=()=>LEDGER_SCOPE;
export const capacityScopeUnitsByReservation=scopeUnitsByReservation;
export {saveReconciled as prepareSyntheticCapacity};
