import {getSharedDocument,saveSharedDocument,type StoredUser} from "@/server/house-store";
import type {ControlItem,ControlStatus,ControlSource} from "@/domain/control-item";
import type {ControlAcknowledgement} from "@/domain/escalation";
import {appendAuditLedger} from "@/server/audit-ledger";
import {evaluateRequirementEscalation,getRequirementQueue} from "@/server/requirement-engine";
import {activeRequirement,type Requirement,type RequirementStatus} from "@/domain/requirement";
import {applyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {appendOperationalEvent,listRequirements} from "@/server/binding-store";
import {refreshGuestDataCompletenessControl} from "@/server/guest-data-completeness-control";
import {refreshBirthdayPreparationControls} from "@/server/guest-birthday-preparation-control";
import {reconcileRequirementLifecycleControls} from "@/server/requirement-lifecycle-reconciler";

const PROPERTY_ID="8335835769864192";
type ControlState={acknowledgements:Record<string,ControlAcknowledgement>};
const normalizeControl=(value:unknown):ControlState=>{if(!value||typeof value!=="object"||Array.isArray(value))return{acknowledgements:{}};const row=value as Record<string,unknown>;const raw=row.acknowledgements&&typeof row.acknowledgements==="object"&&!Array.isArray(row.acknowledgements)?row.acknowledgements as Record<string,ControlAcknowledgement>:{};return{acknowledgements:raw};};

const source=(value:Requirement["source"]):ControlSource=>value==="CLOUDBEDS"?"HOUSEKEEPING":value as ControlSource;
const status=(value:RequirementStatus):ControlStatus=>value==="VERIFIED"?"VERIFIED":value==="REJECTED"?"REJECTED":value==="WAITING_VERIFICATION"?"WAITING_VERIFICATION":value==="IN_PROGRESS"||value==="WAITING_EVIDENCE"?"IN_PROGRESS":"OPEN";
const controlFromRequirement=(requirement:Requirement):ControlItem=>({id:requirement.id,source:source(requirement.source),sourceRef:requirement.sourceRef,observation:requirement.observation,owner:requirement.assignedPersonId||requirement.ownerFunction,requiredOutcome:requirement.requiredOutcome,deadline:requirement.deadline||"Not configured",priority:requirement.priority,status:status(requirement.status),verification:requirement.policy.verificationPolicy,propertyId:requirement.propertyId,roomId:requirement.roomId,guestFacing:requirement.source==="GUEST",createdAt:requirement.createdAt});

export type ControlQueueItem=ControlItem&{requirementId:string;standardId?:string;standardVersion?:number;policySource:Requirement["policy"]["source"];escalation:ReturnType<typeof evaluateRequirementEscalation>};
export type ControlQueue={ok:true;asOf:string;houseRevision:number;controlRevision:number;items:ControlQueueItem[];counts:{open:number;critical:number;high:number;escalated:number;unacknowledged:number}};
const escalationRank=(level:ControlQueueItem["escalation"]["level"])=>({OWNER:5,GM:4,MANAGER:3,ATTENTION:2,NONE:1}[level]);

export function controlQueueFromRequirements(requirements:Requirement[],input:{houseRevision?:number;controlRevision?:number;acknowledgements?:Record<string,ControlAcknowledgement>}={}):ControlQueue{
  const acknowledgements=input.acknowledgements||{};
  const items=requirements.map(requirement=>{const ack=acknowledgements[requirement.id];return{...controlFromRequirement(requirement),requirementId:requirement.id,standardId:requirement.policy.standardId,standardVersion:requirement.policy.standardVersion,policySource:requirement.policy.source,escalation:evaluateRequirementEscalation(requirement,Boolean(ack))};}).sort((a,b)=>escalationRank(b.escalation.level)-escalationRank(a.escalation.level)||({CRITICAL:4,HIGH:3,NORMAL:2,LOW:1}[b.priority]-({CRITICAL:4,HIGH:3,NORMAL:2,LOW:1}[a.priority]))||(a.deadline||"").localeCompare(b.deadline||""));
  return{ok:true,asOf:new Date().toISOString(),houseRevision:input.houseRevision||0,controlRevision:input.controlRevision||0,items,counts:{open:items.length,critical:items.filter(x=>x.priority==="CRITICAL").length,high:items.filter(x=>x.priority==="HIGH").length,escalated:items.filter(x=>x.escalation.level!=="NONE").length,unacknowledged:items.filter(x=>x.escalation.level!=="NONE"&&!x.escalation.acknowledged).length}};
}

export async function getRetainedControlQueue():Promise<ControlQueue>{
  const [houseDoc,controlDoc,requirements]=await Promise.all([getSharedDocument("house"),getSharedDocument("control"),listRequirements({propertyId:PROPERTY_ID,activeOnly:true,limit:1000})]);
  const control=normalizeControl(controlDoc?.state);
  return controlQueueFromRequirements(requirements,{houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,acknowledgements:control.acknowledgements});
}

export async function getControlQueue():Promise<ControlQueue>{
  await Promise.allSettled([refreshGuestDataCompletenessControl(),refreshBirthdayPreparationControls()]);
  const [houseDoc,controlDoc,requirements]=await Promise.all([getSharedDocument("house"),getSharedDocument("control"),getRequirementQueue()]);
  const lifecycle=await reconcileRequirementLifecycleControls(requirements);
  const effective=requirements.map(requirement=>applyRequirementLifecycle(requirement,lifecycle.controls[requirement.id])).filter(activeRequirement);
  const control=normalizeControl(controlDoc?.state);
  return controlQueueFromRequirements(effective,{houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,acknowledgements:control.acknowledgements});
}

export async function acknowledgeControl(controlId:string,user:StoredUser,note?:string){
  if(!controlId.trim())throw new Error("controlId is required.");
  for(let attempt=0;attempt<3;attempt++){
    const current=await getSharedDocument("control");const state=normalizeControl(current?.state);const ack:ControlAcknowledgement={controlId,acknowledgedAt:new Date().toISOString(),acknowledgedBy:user.displayName,note:note?.trim()||undefined};
    const next={acknowledgements:{...state.acknowledgements,[controlId]:ack}};const saved=await saveSharedDocument("control",next,current?.revision||0,user.displayName);if(saved.ok){await Promise.allSettled([appendAuditLedger({actor:user.displayName,action:"ACKNOWLEDGE_ESCALATION",scope:"control",target:controlId,changedKeys:["acknowledgement"],source:"HOUSE_OS",beforeRevision:current?.revision||0,afterRevision:saved.document.revision,note:ack.note}),appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"REQUIREMENT_ESCALATION_ACKNOWLEDGED",source:"HOUSE_OS",entityType:"REQUIREMENT",entityId:controlId,requirementId:controlId,personId:user.id,actor:user.displayName,payload:{note:ack.note||null}})]);return ack;}
  }
  throw new Error("Control acknowledgement changed on another device. Try again.");
}
