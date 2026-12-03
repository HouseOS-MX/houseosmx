import {readCurrentDemandDocuments,type CurrentDemandDocuments} from './operational-read-projections';
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
import {isHousekeepingAlertPaused} from '@/domain/housekeeping-alerts';
import {requirementNeedsAttention} from '@/domain/requirement-current-demand';
import {getSharedDocument,saveSharedDocument,type StoredUser} from "@/server/house-store";
import type {ControlItem,ControlStatus,ControlSource} from "@/domain/control-item";
import {escalationRank,type ControlAcknowledgement} from "@/domain/escalation";
import type {OperatingMode} from "@/domain/operating-mode";
import {operatingDateFor} from "@/domain/operating-day";
import {deadlineMinutes,mexicoCityMinuteNow,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {turnoverArrivalAssessment,type TurnoverArrivalAssessment} from "@/domain/turnover-arrival-risk";
import {requirementCoverage,requirementCoverageIntervention,type RequirementCoverage,type RequirementCoverageIntervention} from "@/domain/requirement-coverage";
import {compareRequirementSequence,requirementSequence,type RequirementSequence} from "@/domain/requirement-priority";
import {managementInterventionDecision,type ManagementInterventionDecision} from "@/domain/management-intervention";
import type {ToolsState} from "@/domain/tools";
import {appendAuditLedger} from "@/server/audit-ledger";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {evaluateRequirementEscalation,getRequirementQueueWithReadiness} from "@/server/requirement-engine";
import {activeRequirement,type Requirement,type RequirementStatus} from "@/domain/requirement";
import {applyRequirementLifecycle,type RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {requirementResponseIntervention,requirementResponseState,type RequirementResponseIntervention,type RequirementResponseState} from "@/domain/requirement-response";
import {appendOperationalEvent,listAllRequirements} from "@/server/binding-store";
import {refreshGuestDataCompletenessControl} from "@/server/guest-data-completeness-control";
import {refreshBirthdayPreparationControls} from "@/server/guest-birthday-preparation-control";
import {reconcileRequirementLifecycleControls} from "@/server/requirement-lifecycle-reconciler";
import {listRequirementLifecycleControls} from "@/server/requirement-lifecycle-store";
import {readOperatingMode} from "@/server/operating-mode";

const PROPERTY_ID="8335835769864192";
type ControlState={acknowledgements:Record<string,ControlAcknowledgement>};
const normalizeControl=(value:unknown):ControlState=>{if(!value||typeof value!=="object"||Array.isArray(value))return{acknowledgements:{}};const row=value as Record<string,unknown>;const raw=row.acknowledgements&&typeof row.acknowledgements==="object"&&!Array.isArray(row.acknowledgements)?row.acknowledgements as Record<string,ControlAcknowledgement>:{};return{acknowledgements:raw};};
const normalizeTools=(value:unknown):Partial<ToolsState>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};

const source=(value:Requirement["source"]):ControlSource=>value==="CLOUDBEDS"?"HOUSEKEEPING":value as ControlSource;
const status=(value:RequirementStatus):ControlStatus=>value==="VERIFIED"?"VERIFIED":value==="REJECTED"?"REJECTED":value==="WAITING_VERIFICATION"?"WAITING_VERIFICATION":value==="IN_PROGRESS"||value==="WAITING_EVIDENCE"?"IN_PROGRESS":"OPEN";
const controlFromRequirement=(requirement:Requirement):ControlItem=>({id:requirement.id,source:source(requirement.source),sourceRef:requirement.sourceRef,observation:requirement.observation,owner:requirement.assignedPersonId||requirement.ownerFunction,requiredOutcome:requirement.requiredOutcome,deadline:requirement.deadline||"Not configured",priority:requirement.priority,status:status(requirement.status),verification:requirement.policy.verificationPolicy,propertyId:requirement.propertyId,roomId:requirement.roomId,guestFacing:requirement.source==="GUEST",createdAt:requirement.createdAt});
const currentActive=async(input:Requirement[],queue:CloudbedsWorkQueue|null,house:unknown,tools:Partial<ToolsState>,controls:Record<string,RequirementLifecycleControl>)=>{
  return getCurrentRequirementPopulation({requirements:input,queue,runtime:(house||{}) as Partial<import('@/domain/types').RuntimeState>,tools,controls});
};
const unconfirmedCoverage=(requirement:Requirement):RequirementCoverage=>({state:"COVERAGE_UNCONFIRMED",reason:`${requirement.ownerFunction} coverage was not evaluated.`,onShiftPersonIds:[],assignedPersonId:requirement.assignedPersonId||null,confirmed:false});
const safeCloudbedsQueue=async()=>{try{return await getCloudbedsOperationsQueue();}catch{return null;}};
const arrivalRiskFor=(requirements:Requirement[],queue:CloudbedsWorkQueue|null,mode:OperatingMode)=>{
  if(!queue)return{} as Record<string,TurnoverArrivalAssessment>;
  const turnoverBySource=new Map(queue.turnover.filter(item=>item.kind==="TURNOVER").map(item=>[item.id,item]));
  const minute=mexicoCityMinuteNow();const result:Record<string,TurnoverArrivalAssessment>={};
  for(const requirement of requirements){if(requirement.source!=="CLOUDBEDS")continue;const item=turnoverBySource.get(requirement.sourceRef);if(!item)continue;const deadline=deadlineMinutes(item);result[requirement.id]=turnoverArrivalAssessment(deadline===null?null:deadline-minute,requirement.status==="VERIFIED",mode);}
  return result;
};

export type ControlQueueItem=ControlItem&{requirementSource?:Requirement['source'];ownerFunction?:string;requirementStatus:RequirementStatus;physicalExecutionBlocked:boolean;actionableNowMeaning:"CURRENT_ATTENTION_ONLY";actionableNow?:boolean;requirementId:string;standardId?:string;standardVersion?:number;policySource:Requirement["policy"]["source"];sequence:RequirementSequence;escalation:ReturnType<typeof evaluateRequirementEscalation>;response:RequirementResponseState;responseIntervention:RequirementResponseIntervention;coverage:RequirementCoverage;coverageIntervention:RequirementCoverageIntervention;arrivalRisk?:TurnoverArrivalAssessment;management:ManagementInterventionDecision;operatingMode:OperatingMode};
export type ControlQueue=Partial<import("@/domain/requirement-readiness").RequirementReadiness>&{currentRelevance?:{status:"ESTABLISHED"|"INCOMPLETE";uncertain:number};ok:true;asOf:string;operatingMode:OperatingMode;houseRevision:number;controlRevision:number;items:ControlQueueItem[];guestConduct:import("@/domain/types").GuestCase[];counts:{open:number;critical:number;high:number;escalated:number;unacknowledged:number;responseBreached:number;managementIntervention:number;observedEscalated:number;observedResponseBreached:number;ownerCoverageIssues:number;coverageUnconfirmed:number}};

export function controlQueueFromRequirements(requirements:Requirement[],input:{houseRevision?:number;controlRevision?:number;acknowledgements?:Record<string,ControlAcknowledgement>;lifecycleControls?:Record<string,RequirementLifecycleControl>;coverageById?:Record<string,RequirementCoverage>;arrivalRiskById?:Record<string,TurnoverArrivalAssessment>;asOf?:string;operatingDate?:string|null;operatingMode?:OperatingMode;guestConduct?:import("@/domain/types").GuestCase[]}={}):ControlQueue{
  const acknowledgements=input.acknowledgements||{},lifecycle=input.lifecycleControls||{},coverageById=input.coverageById||{},arrivalRiskById=input.arrivalRiskById||{},asOf=input.asOf||new Date().toISOString(),asOfMs=Date.parse(asOf),operatingMode=input.operatingMode||"LIVE",enforced=operatingMode==="LIVE";
  const items=requirements.map(requirement=>{const lifecycleControl=lifecycle[requirement.id],ack=acknowledgements[requirement.id],sequence=requirementSequence(requirement,lifecycleControl,Number.isFinite(asOfMs)?asOfMs:Date.now()),escalation=evaluateRequirementEscalation(requirement,Boolean(ack)),response=requirementResponseState(requirement,lifecycleControl,asOf),responseIntervention=requirementResponseIntervention(requirement,response),coverage=coverageById[requirement.id]||unconfirmedCoverage(requirement),coverageIntervention=requirementCoverageIntervention(requirement,coverage),arrivalRisk=arrivalRiskById[requirement.id],management=managementInterventionDecision({operatingMode,deadline:escalation,response:responseIntervention,coverage:coverageIntervention,arrival:arrivalRisk});return{...controlFromRequirement(requirement),requirementStatus:requirement.status,physicalExecutionBlocked:requirement.currentDemand?.physicalExecutionBlocked===true||requirement.status==="BLOCKED",actionableNowMeaning:"CURRENT_ATTENTION_ONLY" as const,actionableNow:requirementNeedsAttention(requirement,{operatingDate:input.operatingDate??operatingDateFor(new Date(asOf)),controls:lifecycle,at:asOf}),requirementId:requirement.id,requirementSource:requirement.source,ownerFunction:requirement.ownerFunction,standardId:requirement.policy.standardId,standardVersion:requirement.policy.standardVersion,policySource:requirement.policy.source,sequence,escalation,response,responseIntervention,coverage,coverageIntervention,arrivalRisk,management,operatingMode};}).sort((a,b)=>escalationRank(b.management.level)-escalationRank(a.management.level)||compareRequirementSequence(a.sequence,b.sequence)||a.observation.localeCompare(b.observation));
  const observedEscalated=items.filter(x=>x.escalation.level!=="NONE").length,observedResponseBreached=items.filter(x=>!["NONE","CLOCK_UNAVAILABLE"].includes(x.response.breach)).length,ownerCoverageIssues=items.filter(x=>x.coverage.confirmed&&x.coverage.state!=="AVAILABLE").length,coverageUnconfirmed=items.filter(x=>!x.coverage.confirmed).length;
  return{ok:true,asOf,operatingMode,houseRevision:input.houseRevision||0,controlRevision:input.controlRevision||0,items,guestConduct:input.guestConduct??[],counts:{open:items.length,critical:items.filter(x=>x.priority==="CRITICAL").length,high:items.filter(x=>x.priority==="HIGH").length,escalated:enforced?observedEscalated:0,unacknowledged:enforced?items.filter(x=>x.escalation.level!=="NONE"&&!x.escalation.acknowledged).length:0,responseBreached:enforced?observedResponseBreached:0,managementIntervention:items.filter(x=>x.management.level!=="NONE").length,observedEscalated,observedResponseBreached,ownerCoverageIssues,coverageUnconfirmed}};
}
const coverageFor=(requirements:Requirement[],tools:Partial<ToolsState>,operatingDate:string|null,at=new Date())=>Object.fromEntries(requirements.map(requirement=>[requirement.id,requirementCoverage(requirement,tools.scheduleAssignments||[],tools.people||[],at,operatingDate)]));

export async function getRetainedControlQueue(input:{forManagementAlerts?:boolean;requirements?:Requirement[]|Promise<Requirement[]>;population?:Awaited<ReturnType<typeof getCurrentRequirementPopulation>>;documents?:CurrentDemandDocuments}={}):Promise<ControlQueue>{
  const documents=input.documents??readCurrentDemandDocuments();
  const [houseDoc,controlDoc,requirements,lifecycle,modeDoc,toolsDoc,cloudbeds]=await Promise.all([documents.house,getSharedDocument("control"),input.population?.current??input.requirements??listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true}),input.population?.controls??listRequirementLifecycleControls(),readOperatingMode(),documents.tools,input.population?Promise.resolve(input.population.queue):safeCloudbedsQueue()]);
  const control=normalizeControl(controlDoc?.state),tools=normalizeTools(toolsDoc?.state),operatingDate=houseDoc?.state&&typeof houseDoc.state==="object"&&!Array.isArray(houseDoc.state)&&typeof (houseDoc.state as Record<string,unknown>).operatingDate==="string"?(houseDoc.state as Record<string,unknown>).operatingDate as string:null,population=input.population??await currentActive(requirements,cloudbeds,houseDoc?.state,tools,lifecycle),effective=population.current.filter(requirement=>!input.forManagementAlerts||!isHousekeepingAlertPaused(requirement)).map(requirement=>applyRequirementLifecycle(requirement,lifecycle[requirement.id])).filter(activeRequirement),coverageById=coverageFor(effective,tools,operatingDate),arrivalRiskById=arrivalRiskFor(effective,cloudbeds,modeDoc.state.mode);
  return {...controlQueueFromRequirements(effective,{operatingDate,houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,acknowledgements:control.acknowledgements,lifecycleControls:lifecycle,coverageById,arrivalRiskById,operatingMode:modeDoc.state.mode,guestConduct:((houseDoc?.state as Partial<import("@/domain/types").RuntimeState>|null)?.guestCases??[]).filter(row=>row.conduct)}),currentRelevance:{status:population.sourceEstablished?"ESTABLISHED":"INCOMPLETE",uncertain:population.uncertain.length}};
}

// This legacy reconciliation path genuinely needs complete state below. Keep its
// reads coalesced with the full engine read instead of adding parallel projections.
export async function getControlQueue():Promise<ControlQueue>{
  await Promise.allSettled([refreshGuestDataCompletenessControl(),refreshBirthdayPreparationControls()]);
  const [houseDoc,controlDoc,reconciliation,modeDoc,toolsDoc,cloudbeds]=await Promise.all([getSharedDocument("house"),getSharedDocument("control"),getRequirementQueueWithReadiness(),readOperatingMode(),getSharedDocument("tools"),safeCloudbedsQueue()]);
  const {requirements,...readiness}=reconciliation;
  const operatingDate=houseDoc?.state&&typeof houseDoc.state==="object"&&!Array.isArray(houseDoc.state)&&typeof (houseDoc.state as Record<string,unknown>).operatingDate==="string"?(houseDoc.state as Record<string,unknown>).operatingDate as string:null,tools=normalizeTools(toolsDoc?.state),priorControls=await listRequirementLifecycleControls(),population=await currentActive(requirements,cloudbeds,houseDoc?.state,tools,priorControls),lifecycle=await reconcileRequirementLifecycleControls(population.current),effective=population.current.map(requirement=>applyRequirementLifecycle(requirement,lifecycle.controls[requirement.id])).filter(activeRequirement),control=normalizeControl(controlDoc?.state),coverageById=coverageFor(effective,tools,operatingDate),arrivalRiskById=arrivalRiskFor(effective,cloudbeds,modeDoc.state.mode);
  return {...controlQueueFromRequirements(effective,{operatingDate,houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,acknowledgements:control.acknowledgements,lifecycleControls:lifecycle.controls,coverageById,arrivalRiskById,operatingMode:modeDoc.state.mode,guestConduct:((houseDoc?.state as Partial<import("@/domain/types").RuntimeState>|null)?.guestCases??[]).filter(row=>row.conduct)}),...readiness,currentRelevance:{status:population.sourceEstablished?"ESTABLISHED":"INCOMPLETE",uncertain:population.uncertain.length}};
}

export async function acknowledgeControl(controlId:string,user:StoredUser,note?:string){
  if(!controlId.trim())throw new Error("controlId is required.");
  for(let attempt=0;attempt<3;attempt++){
    const current=await getSharedDocument("control");const state=normalizeControl(current?.state);const ack:ControlAcknowledgement={controlId,acknowledgedAt:new Date().toISOString(),acknowledgedBy:user.displayName,note:note?.trim()||undefined};
    const next={acknowledgements:{...state.acknowledgements,[controlId]:ack}};const saved=await saveSharedDocument("control",next,current?.revision||0,user.displayName);if(saved.ok){await Promise.allSettled([appendAuditLedger({actor:user.displayName,action:"ACKNOWLEDGE_ESCALATION",scope:"control",target:controlId,changedKeys:["acknowledgement"],source:"HOUSE_OS",beforeRevision:current?.revision||0,afterRevision:saved.document.revision,note:ack.note}),appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"REQUIREMENT_ESCALATION_ACKNOWLEDGED",source:"HOUSE_OS",entityType:"REQUIREMENT",entityId:controlId,requirementId:controlId,personId:user.id,actor:user.displayName,payload:{note:ack.note||null}})]);return ack;}
  }
  throw new Error("Control acknowledgement changed on another device. Try again.");
}
