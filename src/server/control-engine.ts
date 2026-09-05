import {getSharedDocument,saveSharedDocument,type StoredUser} from "@/server/house-store";
import type {ControlItem,ControlStatus,ControlSource} from "@/domain/control-item";
import type {ControlAcknowledgement} from "@/domain/escalation";
import {appendAuditLedger} from "@/server/audit-ledger";
import {evaluateRequirementEscalation,getRequirementQueue} from "@/server/requirement-engine";
import {activeRequirement,type Requirement,type RequirementStatus} from "@/domain/requirement";
import {applyRequirementLifecycle,type RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {requirementResponseIntervention,requirementResponseState,type RequirementResponseIntervention,type RequirementResponseState} from "@/domain/requirement-response";
import {appendOperationalEvent,listRequirements} from "@/server/binding-store";
import {refreshGuestDataCompletenessControl} from "@/server/guest-data-completeness-control";
import {refreshBirthdayPreparationControls} from "@/server/guest-birthday-preparation-control";
import {reconcileRequirementLifecycleControls} from "@/server/requirement-lifecycle-reconciler";
import {listRequirementLifecycleControls} from "@/server/requirement-lifecycle-store";

const PROPERTY_ID="8335835769864192";
type ControlState={acknowledgements:Record<string,ControlAcknowledgement>};
type ManagementLevel="NONE"|"ATTENTION"|"MANAGER"|"GM"|"OWNER";
const normalizeControl=(value:unknown):ControlState=>{if(!value||typeof value!=="object"||Array.isArray(value))return{acknowledgements:{}};const row=value as Record<string,unknown>;const raw=row.acknowledgements&&typeof row.acknowledgements==="object"&&!Array.isArray(row.acknowledgements)?row.acknowledgements as Record<string,ControlAcknowledgement>:{};return{acknowledgements:raw};};

const source=(value:Requirement["source"]):ControlSource=>value==="CLOUDBEDS"?"HOUSEKEEPING":value as ControlSource;
const status=(value:RequirementStatus):ControlStatus=>value==="VERIFIED"?"VERIFIED":value==="REJECTED"?"REJECTED":value==="WAITING_VERIFICATION"?"WAITING_VERIFICATION":value==="IN_PROGRESS"||value==="WAITING_EVIDENCE"?"IN_PROGRESS":"OPEN";
const controlFromRequirement=(requirement:Requirement):ControlItem=>({id:requirement.id,source:source(requirement.source),sourceRef:requirement.sourceRef,observation:requirement.observation,owner:requirement.assignedPersonId||requirement.ownerFunction,requiredOutcome:requirement.requiredOutcome,deadline:requirement.deadline||"Not configured",priority:requirement.priority,status:status(requirement.status),verification:requirement.policy.verificationPolicy,propertyId:requirement.propertyId,roomId:requirement.roomId,guestFacing:requirement.source==="GUEST",createdAt:requirement.createdAt});
const managementRank=(level:ManagementLevel)=>({OWNER:5,GM:4,MANAGER:3,ATTENTION:2,NONE:1}[level]);
const managementDecision=(deadline:ReturnType<typeof evaluateRequirementEscalation>,response:RequirementResponseIntervention)=>{const deadlineLevel=deadline.level as ManagementLevel,responseLevel=response.level as ManagementLevel;if(managementRank(responseLevel)>managementRank(deadlineLevel))return{level:responseLevel,reason:response.reason,source:"RESPONSE_SLA" as const};if(deadlineLevel!=="NONE")return{level:deadlineLevel,reason:deadline.reason,source:"DEADLINE_POLICY" as const};return{level:"NONE" as const,reason:"No management intervention required",source:"NONE" as const};};

export type ControlQueueItem=ControlItem&{requirementId:string;standardId?:string;standardVersion?:number;policySource:Requirement["policy"]["source"];escalation:ReturnType<typeof evaluateRequirementEscalation>;response:RequirementResponseState;responseIntervention:RequirementResponseIntervention;management:ReturnType<typeof managementDecision>};
export type ControlQueue={ok:true;asOf:string;houseRevision:number;controlRevision:number;items:ControlQueueItem[];counts:{open:number;critical:number;high:number;escalated:number;unacknowledged:number;responseBreached:number;managementIntervention:number}};

export function controlQueueFromRequirements(requirements:Requirement[],input:{houseRevision?:number;controlRevision?:number;acknowledgements?:Record<string,ControlAcknowledgement>;lifecycleControls?:Record<string,RequirementLifecycleControl>;asOf?:string}={}):ControlQueue{
  const acknowledgements=input.acknowledgements||{},lifecycle=input.lifecycleControls||{},asOf=input.asOf||new Date().toISOString();
  const items=requirements.map(requirement=>{const ack=acknowledgements[requirement.id],escalation=evaluateRequirementEscalation(requirement,Boolean(ack)),response=requirementResponseState(requirement,lifecycle[requirement.id],asOf),responseIntervention=requirementResponseIntervention(requirement,response),management=managementDecision(escalation,responseIntervention);return{...controlFromRequirement(requirement),requirementId:requirement.id,standardId:requirement.policy.standardId,standardVersion:requirement.policy.standardVersion,policySource:requirement.policy.source,escalation,response,responseIntervention,management};}).sort((a,b)=>managementRank(b.management.level)-managementRank(a.management.level)||({CRITICAL:4,HIGH:3,NORMAL:2,LOW:1}[b.priority]-({CRITICAL:4,HIGH:3,NORMAL:2,LOW:1}[a.priority]))||(a.deadline||"").localeCompare(b.deadline||""));
  return{ok:true,asOf,houseRevision:input.houseRevision||0,controlRevision:input.controlRevision||0,items,counts:{open:items.length,critical:items.filter(x=>x.priority==="CRITICAL").length,high:items.filter(x=>x.priority==="HIGH").length,escalated:items.filter(x=>x.escalation.level!=="NONE").length,unacknowledged:items.filter(x=>x.escalation.level!=="NONE"&&!x.escalation.acknowledged).length,responseBreached:items.filter(x=>!["NONE","CLOCK_UNAVAILABLE"].includes(x.response.breach)).length,managementIntervention:items.filter(x=>x.management.level!=="NONE").length}};
}

export async function getRetainedControlQueue():Promise<ControlQueue>{
  const [houseDoc,controlDoc,requirements,lifecycle]=await Promise.all([getSharedDocument("house"),getSharedDocument("control"),listRequirements({propertyId:PROPERTY_ID,activeOnly:true,limit:1000}),listRequirementLifecycleControls()]);
  const control=normalizeControl(controlDoc?.state),effective=requirements.map(requirement=>applyRequirementLifecycle(requirement,lifecycle[requirement.id])).filter(activeRequirement);
  return controlQueueFromRequirements(effective,{houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,acknowledgements:control.acknowledgements,lifecycleControls:lifecycle});
}

export async function getControlQueue():Promise<ControlQueue>{
  await Promise.allSettled([refreshGuestDataCompletenessControl(),refreshBirthdayPreparationControls()]);
  const [houseDoc,controlDoc,requirements]=await Promise.all([getSharedDocument("house"),getSharedDocument("control"),getRequirementQueue()]);
  const lifecycle=await reconcileRequirementLifecycleControls(requirements);
  const effective=requirements.map(requirement=>applyRequirementLifecycle(requirement,lifecycle.controls[requirement.id])).filter(activeRequirement);
  const control=normalizeControl(controlDoc?.state);
  return controlQueueFromRequirements(effective,{houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,acknowledgements:control.acknowledgements,lifecycleControls:lifecycle.controls});
}

export async function acknowledgeControl(controlId:string,user:StoredUser,note?:string){
  if(!controlId.trim())throw new Error("controlId is required.");
  for(let attempt=0;attempt<3;attempt++){
    const current=await getSharedDocument("control");const state=normalizeControl(current?.state);const ack:ControlAcknowledgement={controlId,acknowledgedAt:new Date().toISOString(),acknowledgedBy:user.displayName,note:note?.trim()||undefined};
    const next={acknowledgements:{...state.acknowledgements,[controlId]:ack}};const saved=await saveSharedDocument("control",next,current?.revision||0,user.displayName);if(saved.ok){await Promise.allSettled([appendAuditLedger({actor:user.displayName,action:"ACKNOWLEDGE_ESCALATION",scope:"control",target:controlId,changedKeys:["acknowledgement"],source:"HOUSE_OS",beforeRevision:current?.revision||0,afterRevision:saved.document.revision,note:ack.note}),appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"REQUIREMENT_ESCALATION_ACKNOWLEDGED",source:"HOUSE_OS",entityType:"REQUIREMENT",entityId:controlId,requirementId:controlId,personId:user.id,actor:user.displayName,payload:{note:ack.note||null}})]);return ack;}
  }
  throw new Error("Control acknowledgement changed on another device. Try again.");
}
