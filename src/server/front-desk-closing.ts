import {readPreviewFrontDeskSource} from "@/server/preview-frontdesk-source";
import {createHash,randomUUID} from "node:crypto";
import type {RuntimeState,TaskInstance} from "@/domain/types";
import {closingControlStatus,closingVariance,normalizeClosingReconciliationRecord,type ClosingReconciliationRecord} from "@/domain/front-desk-live-controls";
import {appendOperationalEventOnce} from "@/server/binding-store";
import {getCloudbedsFinancialPulse,type CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import {storeEvidence} from "@/server/evidence-store";
import {currentHumanAttribution} from './human-attribution-context';
import {staffPatchInstalled} from './staff-save-patch';
import {beginDeskCollection,getSharedDocument,saveSharedDocument} from "@/server/house-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export const closingScope=(date:string)=>`frontdesk-closing-${date}`;
export const closingWorkId=(date:string)=>`frontdesk-closing-${date}`;

const amount=(value:unknown,label:string)=>{const n=typeof value==="number"?value:Number(value);if(!Number.isFinite(n)||n<0)throw new Error(`${label} must be a valid non-negative amount.`);return Math.round((n+Number.EPSILON)*100)/100;};

export type ClosingSource={date:string;currency:string|null;status:"LIVE"|"AUTH_REQUIRED"|"UNAVAILABLE";fetchedAt:string;expectedCard:number|null;expectedCash:number|null;message:string;};

export function closingSourceFromPulse(pulse:CloudbedsFinancialPulse):ClosingSource{
 return{date:pulse.date,currency:pulse.financial?.currency||null,status:pulse.accounting.status,fetchedAt:pulse.asOf,expectedCard:pulse.accounting.status==="LIVE"&&pulse.financial?pulse.financial.cardCollected:null,expectedCash:pulse.accounting.status==="LIVE"&&pulse.financial?pulse.financial.cashCollected:null,message:pulse.accounting.message};
}

export function buildClosingRecord(input:{source:ClosingSource;terminalTotal:unknown;countedCash:unknown;submittedBy:string;submittedAt:string;evidence:ClosingReconciliationRecord["evidence"];submissionId?:string}):ClosingReconciliationRecord{
 if(input.source.status!=="LIVE"||input.source.expectedCard===null||input.source.expectedCash===null)throw new Error("Cloudbeds Accounting source truth is not LIVE. Closing cannot be reconciled until expected card and cash totals are authoritative.");
 if(!input.evidence?.length)throw new Error("Closing requires photo evidence before submission.");
 const terminalTotal=amount(input.terminalTotal,"Terminal close total"),countedCash=amount(input.countedCash,"Counted cash"),submittedBy=input.submittedBy.trim();
 if(!submittedBy)throw new Error("Closing submitter identity is required.");
 const base={date:input.source.date,cloudbedsCardTotal:input.source.expectedCard,terminalTotal,expectedCash:input.source.expectedCash,countedCash,submittedAt:input.submittedAt,submittedBy,currency:input.source.currency||"MXN",sourceStatus:input.source.status,sourceFetchedAt:input.source.fetchedAt,sourceMessage:input.source.message,evidence:input.evidence,submissionId:input.submissionId||randomUUID()};
 return{...base,controlStatus:closingControlStatus(base)};
}

function closingRuntimeTask(record:ClosingReconciliationRecord):TaskInstance{
 const variance=closingVariance(record),evidence=(record.evidence||[]).map(item=>item.path||item.name);
 return{
  id:closingWorkId(record.date),title:"Send cash count + closing report",role:"RECEPTION",desiredOutcome:"Card variance and cash variance are both zero, or an approved variance resolution is verified.",acceptanceCriteria:["Card close is compared with Cloudbeds card payments.","Counted cash is compared with expected cash.","Both variances equal zero before normal reconciliation; any non-zero variance remains governed until an approved resolution is verified."],evidencePolicy:"PHOTO",verificationPolicy:"FUNCTIONAL_LEAD",status:variance.reconciled?"SUBMITTED":"IN_PROGRESS",owner:"Front Desk",dueAt:`${record.date}T23:59:00-06:00`,source:"MANUAL",sourceRef:`frontdesk-closing:${record.date}`,scheduledDate:record.date,function:"Front Desk",evidence,
 };
}

async function projectClosingRuntimeTask(record:ClosingReconciliationRecord){
 for(let attempt=0;attempt<4;attempt++){
  const session=attempt===0&&staffPatchInstalled()?await beginDeskCollection('tasks'):null;
  const doc=session?.document??await getSharedDocument("house");if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))throw new Error("House state unavailable for closing control projection.");
  const latest=await getSharedDocument(closingScope(record.date));
  const currentRecord=normalizeClosingReconciliationRecord(latest?.state);
  if(!currentRecord)throw new Error("Saved closing unavailable for task update.");
  const state=doc.state as RuntimeState,task=closingRuntimeTask(currentRecord),index=state.tasks.findIndex(row=>row.id===task.id);const tasks=[...state.tasks];
  if(index>=0){const existing=tasks[index];tasks[index]={...existing,...task,id:existing.id,scheduledDate:existing.scheduledDate||task.scheduledDate,evidence:[...new Set([...(existing.evidence||[]),...(task.evidence||[])])]};}else tasks.push(task);
  if(index>=0 && JSON.stringify(tasks[index])===JSON.stringify(state.tasks[index]))return task;
  const actor="SYSTEM · Front Desk closing control";
  const saved=session?await session.save(tasks,actor):await saveSharedDocument("house",{...state,tasks},doc.revision,actor);
  if(saved?.ok)return task;
 }
 throw new Error("House state changed concurrently while projecting closing control.");
}

export async function getFrontDeskClosingState(date?:string){
 const preview=await readPreviewFrontDeskSource(),source=preview?.closing||closingSourceFromPulse(await getCloudbedsFinancialPulse()),operatingDate=date||source.date;
 const doc=await getSharedDocument(closingScope(operatingDate));
 return{source,record:normalizeClosingReconciliationRecord(doc?.state),revision:doc?.revision||0};
}

type ClosingReceipt={fingerprint:string;record:ClosingReconciliationRecord};
export async function submitFrontDeskClosing(input:{terminalTotal:unknown;countedCash:unknown;file:File;actor:string;actorId?:string;requestId?:string;expectedDate?:string}){
 const preview=await readPreviewFrontDeskSource(),source=preview?.closing||closingSourceFromPulse(await getCloudbedsFinancialPulse());
 if(source.status!=="LIVE"||source.expectedCard===null||source.expectedCash===null)throw new Error("Cloudbeds Accounting source truth is not LIVE. Closing submission is blocked rather than guessing expected money totals.");
 if(!(input.file instanceof File)||!input.file.size)throw new Error("Closing photo evidence is required.");
 if(!input.file.type.startsWith("image/"))throw new Error("Closing evidence must be a photo/image.");
 if(input.expectedDate && input.expectedDate!==source.date)throw Error("Operating day changed. Check the original day's closing before submitting.");
 if(input.requestId && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.requestId))throw Error("Invalid closing request ID.");
 if(input.file.size>15*1024*1024)throw Error("Closing photo exceeds 15 MB.");
 const bytes=await input.file.arrayBuffer();
 const fingerprint=createHash("sha256").update(JSON.stringify([PROPERTY_ID,source.date,input.actorId||input.actor,amount(input.terminalTotal,"Terminal total"),amount(input.countedCash,"Counted cash"),input.file.type])).update(Buffer.from(bytes)).digest("hex");
 const operation=input.requestId || fingerprint;
 const scope=closingScope(source.date);
 let record:ClosingReconciliationRecord|null=null,proposal:ClosingReconciliationRecord|null=null,currentSubmission=false;
 for(let attempt=0;attempt<4;attempt++){
  const [current]=await Promise.all([getSharedDocument(scope),staffPatchInstalled()?currentHumanAttribution():undefined]);
  const state=current?.state as {submissionId?:string;receipts?:Record<string,ClosingReceipt>}|null;
  const receipts=state?.receipts||{};
  const prior=receipts[operation];
  if(prior){
   if(prior.fingerprint!==fingerprint)throw Error("Closing request already used for different totals or evidence.");
   record=prior.record;currentSubmission=state?.submissionId===record.submissionId;break;
  }
  if(!proposal){
   const evidence=await storeEvidence({date:source.date,workId:closingWorkId(source.date),name:input.file.name||"closing-evidence",contentType:input.file.type,bytes,uploadedBy:input.actor,stableId:fingerprint});
   proposal=buildClosingRecord({source,terminalTotal:input.terminalTotal,countedCash:input.countedCash,submittedBy:input.actor,submittedAt:new Date().toISOString(),evidence:[evidence]});
  }
  const saved=await saveSharedDocument(scope,{...proposal,receipts:{...receipts,[operation]:{record:proposal,fingerprint}}},current?.revision||0,input.actor);
  if(saved.ok){record=proposal;currentSubmission=true;break;}
 }
 if(!record?.submissionId)throw new Error("Closing changed on another device. Refresh and submit again.");
 if(currentSubmission)await projectClosingRuntimeTask(record);
 const task=closingRuntimeTask(record),variance=closingVariance(record);
 await appendOperationalEventOnce({id:record.submissionId,propertyId:PROPERTY_ID,eventType:record.controlStatus==="VARIANCE_OPEN"?"FRONT_DESK_CLOSING_VARIANCE":"FRONT_DESK_CLOSING_RECONCILED",source:"HOUSE_OS",sourceRef:`frontdesk-closing:${source.date}`,entityType:"HOUSE",entityId:`closing:${source.date}`,actor:input.actor,correlationId:record.submissionId,payload:{operationId:operation,date:source.date,currency:record.currency||"MXN",cloudbedsCardTotal:record.cloudbedsCardTotal,terminalTotal:record.terminalTotal,expectedCash:record.expectedCash,countedCash:record.countedCash,cardVariance:variance.cardVariance,cashVariance:variance.cashVariance,controlStatus:record.controlStatus,evidenceIds:record.evidence?.map(item=>item.id),sourceFetchedAt:record.sourceFetchedAt,sourceStatus:record.sourceStatus,taskId:task.id,taskStatus:task.status}},record===proposal?'new-operation':'replayed-operation');
 return{record,source,task};
}
