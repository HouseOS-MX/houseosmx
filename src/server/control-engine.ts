import {getSharedDocument,saveSharedDocument,type StoredUser} from "@/server/house-store";
import type {ControlItem,ControlStatus,ControlSource} from "@/domain/control-item";
import type {ControlAcknowledgement} from "@/domain/escalation";
import type {OperatingMode} from "@/domain/operating-mode";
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
import {readOperatingMode} from "@/server/operating-mode";

const PROPERTY_ID="8335835769864192";
type ControlState={acknowledgements:Record<string,ControlAcknowledgement>};
type ManagementLevel="NONE"|"ATTENTION"|"MANAGER"|"GM"|"OWNER";
const normalizeControl=(value:unknown):ControlState=>{if(!value||typeof value!=="object"||Array.isArray(value))return{acknowledgements:{}};const row=value as Record<string,unknown>;const raw=row.acknowledgements&&typeof row.acknowledgements==="object"&&!Array.isArray(row.acknowledgements)?row.acknowledgements as Record<string,ControlAcknowledgement>:{};return{acknowledgements:raw};};

const source=(value:Requirement["source"]):ControlSource=>value==="CLOUDBEDS"?"HOUSEKEEPING":value as ControlSource;
const status=(value:RequirementStatus):ControlStatus=>value==="VERIFIED"?"VERIFIED":value==="REJECTED"?"REJECTED":value==="WAITING_VERIFICATION"?"WAITING_VERIFICATION":value==="IN_PROGRESS"||value==="WAITING_EVIDENCE"?"IN_PROGRESS":"OPEN";
const controlFromRequirement=(requirement:Requirement):ControlItem=>({id:requirement.id,source:source(requirement.source),sourceRef:requirement.sourceRef,observation:requirement.observation,owner:requirement.assignedPersonId||requirement.ownerFunction,requiredOutcome:requirement.requiredOutcome,deadline:requirement.deadline||"Not configured",priority:requirement.priority,status:status(requirement.status),verification:requirement.policy.verificationPolicy,propertyId:requirement.propertyId,roomId:requirement.roomId,guestFacing:requirement.source==="GUEST",createdAt:requirement.createdAt});
const managementRank=(level:ManagementLevel)=>({OWNER:5,GM:4,MANAGER:3,ATTENTION:2,NONE:1}[level]);
const managementDecision=(mode:OperatingMode,deadline:ReturnType<typeof evaluateRequirementEscalation>,response:RequirementResponseIntervention)=>{if(mode!=="LIVE")return{level:"NONE" as const,reason:`${mode} mode · accountability clocks are observational only`,source:"OPERATING_MODE" as const};const deadlineLevel=deadline.level as ManagementLevel,responseLevel=response.level as ManagementLevel;if(managementRank(responseLevel)>managementRank(deadlineLevel))return{level:responseLevel,reason:response.reason,source:"RESPONSE_SLA" as const};if(deadlineLevel!=="NONE")return{level:deadlineLevel,reason:deadline.reason,source:"DEADLINE_POLICY" as const};return{level:"NONE" as const,reason:"No management intervention required",source:"NONE" as const};};
const mexicoDate=(value:string)=>{const parsed=Date.parse(value);if(!Number.isFinite(parsed))return /^\d{4}-\d{2}-\d{2}$/.test(value)?value:null;const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(parsed));return`${parts.find(p=>p.type==="year")?.value}-${parts.find(p=>p.type==="month")?.value}-${parts.find(p=>p.type==="day")?.value}`;};
const developmentActive=(requirements:Requirement[],mode:OperatingMode,operatingDate:string|null)=>mode==="DEVELOPMENT"&&operatingDate?requirements.filter(requirement=>mexicoDate(requirement.createdAt)===operatingDate):requirements;

export type ControlQueueItem=ControlItem&{requirementId:string;standardId?:string;standardVersion?:number;policySource:Requirement["policy"]["source"];escalation:ReturnType<typeof evaluateRequirementEscalation>;response:RequirementResponseState;responseIntervention:RequirementResponseIntervention;management:ReturnType<typeof managementDecision>;operatingMode:OperatingMode};
export type ControlQueue={ok:true;asOf:string;operatingMode:OperatingMode;houseRevision:number;controlRevision:number;items:ControlQueueItem[];counts:{open:number;critical:number;high:number;escalated:number;unacknowledged:number;responseBreached:number;managementIntervention:number;observedEscalated:number;observedResponseBreached:number}};

export function controlQueueFromRequirements(requirements:Requirement[],input:{houseRevision?:number;controlRevision?:number;acknowledgements?:Record<string,ControlAcknowledgement>;lifecycleControls?:Record<string,RequirementLifecycleControl>;asOf?:string;operatingMode?:OperatingMode}={}):ControlQueue{
  const acknowledgements=input.acknowledgements||{},lifecycle=input.lifecycleControls||{},asOf=input.asOf||new Date().toISOString(),operatingMode=input.operatingMode||"LIVE",enforced=operatingMode==="LIVE";
  const items=requirements.map(requirement=>{const ack=acknowledgements[requirement.id],escalation=evaluateRequirementEscalation(requirement,Boolean(ack)),response=requirementResponseState(requirement,lifecycle[requirement.id],asOf),responseIntervention=requirementResponseIntervention(requirement,response),management=managementDecision(operatingMode,escalation,responseIntervention);return{...controlFromRequirement(requirement),requirementId:requirement.id,standardId:requirement.policy.standardId,standardVersion:requirement.policy.standardVersion,policySource:requirement.policy.source,escalation,response,responseIntervention,management,operatingMode};}).sort((a,b)=>managementRank(b.management.level)-managementRank(a.management.level)||({CRITICAL:4,HIGH:3,NORMAL:2,LOW:1}[b.priority]-({CRITICAL:4,HIGH:3,NORMAL:2,LOW:1}[a.priority]))||(a.deadline||"").localeCompare(b.deadline||""));
  const observedEscalated=items.filter(x=>x.escalation.level!=="NONE").length,observedResponseBreached=items.filter(x=>!["NONE","CLOCK_UNAVAILABLE"].includes(x.response.breach)).length;
  return{ok:true,asOf,operatingMode,houseRevision:input.houseRevision||0,controlRevision:input.controlRevision||0,items,counts:{open:items.length,critical:items.filter(x=>x.priority==="CRITICAL").length,high:items.filter(x=>x.priority==="HIGH").length,escalated:enforced?observedEscalated:0,unacknowledged:enforced?items.filter(x=>x.escalation.level!=="NONE"&&!x.escalation.acknowledged).length:0,responseBreached:enforced?observedResponseBreached:0,managementIntervention:items.filter(x=>x.management.level!=="NONE").length,observedEscalated,observedResponseBreached}};
}

export async function getRetainedControlQueue():Promise<ControlQueue>{
  const [houseDoc,controlDoc,requirements,lifecycle,modeDoc]=await Promise.all([getSharedDocument("house"),getSharedDocument("control"),listRequirements({propertyId:PROPERTY_ID,activeOnly:true,limit:1000}),listRequirementLifecycleControls(),readOperatingMode()]);
  const control=normalizeControl(controlDoc?.state),operatingDate=houseDoc?.state&&typeof houseDoc.state==="object"&&!Array.isArray(houseDoc.state)&&typeof (houseDoc.state as Record<string,unknown>).operatingDate==="string"?(houseDoc.state as Record<string,unknown>).operatingDate as string:null,visible=developmentActive(requirements,modeDoc.state.mode,operatingDate),effective=visible.map(requirement=>applyRequirementLifecycle(requirement,lifecycle[requirement.id])).filter(activeRequirement);
  return controlQueueFromRequirements(effective,{houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,acknowledgements:control.acknowledgements,lifecycleControls:lifecycle,operatingMode:modeDoc.state.mode});
}

export async function getControlQueue():Promise<ControlQueue>{
  await Promise.allSettled([refreshGuestDataCompletenessControl(),refreshBirthdayPreparationControls()]);
  const [houseDoc,controlDoc,requirements,modeDoc]=await Promise.all([getSharedDocument("house"),getSharedDocument("control"),getRequirementQueue(),readOperatingMode()]);
  const operatingDate=houseDoc?.state&&typeof houseDoc.state==="object"&&!Array.isArray(houseDoc.state)&&typeof (houseDoc.state as Record<string,unknown>).operatingDate==="string"?(houseDoc.state as Record<string,unknown>).operatingDate as string:null,visible=developmentActive(requirements,modeDoc.state.mode,operatingDate),lifecycle=await reconcileRequirementLifecycleControls(visible),effective=visible.map(requirement=>applyRequirementLifecycle(requirement,lifecycle.controls[requirement.id])).filter(activeRequirement),control=normalizeControl(controlDoc?.state);
  return controlQueueFromRequirements(effective,{houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,acknowledgements:control.acknowledgements,lifecycleControls:lifecycle.controls,operatingMode:modeDoc.state.mode});
}

export async function acknowledgeControl(controlId:string,user:StoredUser,note?:string){
  if(!controlId.trim())throw new Error("controlId is required.");
  for(let attempt=0;attempt<3;attempt++){
    const current=await getSharedDocument("control");const state=normalizeControl(current?.state);const ack:ControlAcknowledgement={controlId,acknowledgedAt:new Date().toISOString(),acknowledgedBy:user.displayName,note:note?.trim()||undefined};
    const next={acknowledgements:{...state.acknowledgements,[controlId]:ack}};const saved=await saveSharedDocument("control",next,current?.revision||0,user.displayName);if(saved.ok){await Promise.allSettled([appendAuditLedger({actor:user.displayName,action:"ACKNOWLEDGE_ESCALATION",scope:"control",target:controlId,changedKeys:["acknowledgement"],source:"HOUSE_OS",beforeRevision:current?.revision||0,afterRevision:saved.document.revision,note:ack.note}),appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"REQUIREMENT_ESCALATION_ACKNOWLEDGED",source:"HOUSE_OS",entityType:"REQUIREMENT",entityId:controlId,requirementId:controlId,personId:user.id,actor:user.displayName,payload:{note:ack.note||null}})]);return ack;}
  }
  throw new Error("Control acknowledgement changed on another device. Try again.");
}
