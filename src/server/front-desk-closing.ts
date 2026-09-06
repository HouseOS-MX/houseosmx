import {randomUUID} from "node:crypto";
import type {RuntimeState,TaskInstance} from "@/domain/types";
import {closingControlStatus,closingVariance,normalizeClosingReconciliationRecord,type ClosingReconciliationRecord} from "@/domain/front-desk-live-controls";

import {getCloudbedsFinancialPulse,type CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import {storeEvidence} from "@/server/evidence-store";
import {getSharedDocument,saveSharedDocuments} from "@/server/house-store";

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

function closingRuntimeTask(record:ClosingReconciliationRecord,actorId?:string):TaskInstance{
 const variance=closingVariance(record),evidence=(record.evidence||[]).map(item=>item.path||item.name);
 return{
  id:closingWorkId(record.date),startedById:actorId,startedAt:record.submittedAt,submittedById:variance.reconciled?actorId:undefined,submittedAt:variance.reconciled?record.submittedAt:undefined,evidenceRecords:actorId?(record.evidence||[]).map(item=>({id:item.id,kind:"PHOTO" as const,recordedById:actorId,recordedAt:record.submittedAt||"",path:item.path||undefined})):[],title:"Send cash count + closing report",role:"RECEPTION",desiredOutcome:"Card variance and cash variance are both zero, or an approved variance resolution is verified.",acceptanceCriteria:["Card close is compared with Cloudbeds card payments.","Counted cash is compared with expected cash.","Both variances equal zero before normal reconciliation; any non-zero variance remains governed until an approved resolution is verified."],evidencePolicy:"PHOTO",verificationPolicy:"FUNCTIONAL_LEAD",status:variance.reconciled?"SUBMITTED":"IN_PROGRESS",owner:"Front Desk",dueAt:`${record.date}T23:59:00-06:00`,source:"MANUAL",sourceRef:`frontdesk-closing:${record.date}`,scheduledDate:record.date,function:"Front Desk",evidence,
 };
}

export async function getFrontDeskClosingState(date?:string){
 const pulse=await getCloudbedsFinancialPulse(),source=closingSourceFromPulse(pulse),operatingDate=date||source.date;
 const doc=await getSharedDocument(closingScope(operatingDate));
 return{source,record:normalizeClosingReconciliationRecord(doc?.state),revision:doc?.revision||0};
}

export async function submitFrontDeskClosing(input:{terminalTotal:unknown;countedCash:unknown;file:File;actor:string;actorId?:string}){
 if(!input.actorId)throw new Error("Authenticated closing submitter identity is required.");
 const pulse=await getCloudbedsFinancialPulse(),source=closingSourceFromPulse(pulse);
 if(source.status!=="LIVE"||source.expectedCard===null||source.expectedCash===null)throw new Error("Cloudbeds Accounting source truth is not LIVE. Closing submission is blocked rather than guessing expected money totals.");
 if(!(input.file instanceof File)||!input.file.size)throw new Error("Closing photo evidence is required.");
 if(!input.file.type.startsWith("image/"))throw new Error("Closing evidence must be a photo/image.");
 const submittedAt=new Date().toISOString(),submissionId=randomUUID();
 const evidence=await storeEvidence({date:source.date,workId:closingWorkId(source.date),name:input.file.name||"closing-evidence",contentType:input.file.type,bytes:await input.file.arrayBuffer(),uploadedBy:input.actor,uploadedById:input.actorId});
 const record=buildClosingRecord({source,terminalTotal:input.terminalTotal,countedCash:input.countedCash,submittedBy:input.actor,submittedAt,evidence:[evidence],submissionId});
 const scope=closingScope(source.date);
 const historyScope=`frontdesk-closing-history-${source.date}`,variance=closingVariance(record);
 for(let attempt=0;attempt<4;attempt++){
  const [current,house,historyDoc]=await Promise.all([getSharedDocument(scope),getSharedDocument("house"),getSharedDocument(historyScope)]);
  const state=house?.state as RuntimeState|undefined;
  if(!house||!state||!Array.isArray(state.tasks))throw new Error("House state is unavailable for closing control.");
  const previousTask=state.tasks.find(row=>row.id===closingWorkId(source.date));
  if(previousTask&&["SUBMITTED","VERIFIED"].includes(previousTask.status))throw new Error("A submitted or verified closing cannot be overwritten. An authorized rejection is required before rework; verified history remains closed.");
  const task:TaskInstance={...previousTask,...closingRuntimeTask(record,input.actorId),verifier:undefined,verifiedById:undefined,verifiedAt:undefined,rejectionReason:undefined,acceptedCriteria:undefined};
  const tasks=previousTask?state.tasks.map(row=>row.id===task.id?task:row):[...state.tasks,task];
  const previousHistory=historyDoc?.state&&typeof historyDoc.state==="object"&&!Array.isArray(historyDoc.state)?historyDoc.state as {submissions?:Record<string,ClosingReconciliationRecord>}:{submissions:{}};
  const submissions={...previousHistory.submissions};
  const prior=normalizeClosingReconciliationRecord(current?.state);
  if(prior)submissions[prior.submissionId||`legacy-revision-${current!.revision}`]=prior;
  submissions[submissionId]=record;
  const saved=await saveSharedDocuments([{scope,state:record,expectedRevision:current?.revision||0},{scope:"house",state:{...state,tasks},expectedRevision:house.revision},{scope:historyScope,state:{submissions},expectedRevision:historyDoc?.revision||0}],input.actor,[{occurredAt:submittedAt,propertyId:PROPERTY_ID,eventType:record.controlStatus==="VARIANCE_OPEN"?"FRONT_DESK_CLOSING_VARIANCE":"FRONT_DESK_CLOSING_RECONCILED",source:"HOUSE_OS",sourceRef:`frontdesk-closing:${source.date}`,entityType:"HOUSE",entityId:`closing:${source.date}`,actor:input.actor,correlationId:submissionId,payload:{actorUserId:input.actorId,date:source.date,currency:record.currency||"MXN",cloudbedsCardTotal:record.cloudbedsCardTotal,terminalTotal:record.terminalTotal,expectedCash:record.expectedCash,countedCash:record.countedCash,cardVariance:variance.cardVariance,cashVariance:variance.cashVariance,controlStatus:record.controlStatus,evidenceIds:[evidence.id],sourceFetchedAt:source.fetchedAt,sourceStatus:source.status,taskId:task.id,taskStatus:task.status}}]);
  if(saved.ok)return{record,source,task};
 }
 throw new Error("Closing changed on another device. Refresh and submit again.");
}
