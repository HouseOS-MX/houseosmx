import {retiredDeskAlert,retiredDeskRecord,retiredDeskCase} from "@/domain/automatic-desk-alerts";
import {commissioningRoomMoveHistory} from "@/domain/commissioning-room-move";
import {operationalHandoffRequirement} from '@/domain/guest-operational-handoff';
import {verificationAttribution} from '@/domain/verification-attribution';
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
import {readCurrentHouseFields,readToolsFields} from '@/server/operational-read-projections';
import {requirementLifecycleCategory} from '@/domain/requirement-current-demand';
import {currentConduct} from "@/domain/guest-case-lifecycle";
import {requirementJson} from "@/server/requirement-json";
import {measureActionPhase} from "@/server/action-timing";
import {COMMISSIONING_SCOPE,commissioningCutoff,obsoleteCommissioningCandidate} from '@/domain/commissioning-reset';
import {assessRequirementDeadline,sourceCreationTimestamp,requirementReadiness,RequirementCreationTimeError,type RequirementCreationIssue} from "@/domain/requirement-readiness";
import {legacySourceInstant,requirementTimestamp,requirementDeadline} from "@/domain/requirement-timestamp";
import {classifyLegacyVerificationDebt} from '@/domain/legacy-verification-debt';
import {randomUUID} from "node:crypto";
import type {
  RuntimeState,
  TaskInstance,
  OperationalException,
  GuestCase,
  HandoverRecord,
  EventItem,
  RoomOperatingControl,
  RoomState,
  PublishedRosterSnapshot,
  StandardAudit,
} from "@/domain/types";
import type {ToolsState,MaintenanceTicket,StandardTemplateDefinition,ChecklistTemplateDefinition,CalendarEvent} from "@/domain/tools";
import type {CloudbedsWorkItem,CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {cloudbedsRequirementSourceRef,normalizeCloudbedsWorkRecord,workTitle} from "@/domain/cloudbeds-work";
import {cloudbedsReconciliationTitle} from "@/domain/daily-brief-exceptions";
import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";
import {guestCaseRequirementProjection} from "@/domain/guest-recovery";
import {routineLateCheckout,routineLateCheckoutRequirementRetirement,mergeLateCheckoutRequirement as mergeRequirement} from "@/domain/late-checkout-workflow";
import {stayoverConditionSources,stayoverContext,type StayoverConditionSource} from "@/domain/stayover-condition";
import {
  activeRequirement,
  requirementKey,
  type Requirement,
  type RequirementPolicySnapshot,
  type RequirementPriority,
  type RequirementStatus,
  type RequirementSubjectType,
} from "@/domain/requirement";
import {applyRequirementLifecycle,type RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {isExecutablePublishedStandard,standardMatchesContext,type StandardTriggerType} from "@/domain/standard-execution";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {getSharedDocument} from "@/server/house-store";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {appendOperationalEvent,createRequirementIfAbsent,getRequirementById,getRequirementByKey,listAllRequirements,listRequirementsBySourceRefs,upsertRequirement} from "@/server/binding-store";
import {applyWorkProgress,materializeRequirementWork} from "@/server/requirement-work";
import {getRequirementLifecycleControl,listRequirementLifecycleControls} from "@/server/requirement-lifecycle-store";
import {getCloudbedsRoomMoveLedger} from "@/server/room-move-store";
import {supersedeRoomMoveRequirements} from "@/server/room-move-requirements";
import {autoReconcileCloudbedsRequirementLifecycle} from "@/server/cloudbeds-requirement-lifecycle";

const PROPERTY_ID="8335835769864192";
const terminalSourceStatus=(status:string)=>status==="VERIFIED"||status==="RESOLVED"||status==="CLOSED";
const now=()=>new Date().toISOString();
const safeTools=(value:unknown):Partial<ToolsState>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
const norm=(value:string)=>value.trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g," ").trim();

function unboundPolicy(verificationPolicy="SOURCE"):RequirementPolicySnapshot{return{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy,independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]};}
function policyFromStandard(standard:StandardTemplateDefinition):RequirementPolicySnapshot{const e=standard.execution!;return{source:"PUBLISHED_STANDARD",standardId:standard.id,standardVersion:standard.version,standardTitle:standard.title,checklistId:e.checklistId,assignmentCapability:e.assignmentCapability,automaticAssignment:e.automaticAssignment,evidencePolicy:e.evidencePolicy,verificationPolicy:e.verificationPolicy,independentVerification:e.independentVerification,deadlinePolicy:e.deadline.source,escalationPolicy:e.escalation};}
function legacyVerifiedReadyPolicy(standard:StandardTemplateDefinition,checklist?:ChecklistTemplateDefinition):RequirementPolicySnapshot{const verification=checklist?.items.some(item=>item.verification==="INDEPENDENT")?"INDEPENDENT":standard.verifier||"SOURCE";const evidence=checklist?.items.map(item=>item.evidence).filter(value=>value!=="NONE")||[];return{source:"PUBLISHED_STANDARD",standardId:standard.id,standardVersion:standard.version,standardTitle:standard.title,checklistId:checklist?.id,evidencePolicy:[...new Set(evidence)],verificationPolicy:verification,independentVerification:verification==="INDEPENDENT",deadlinePolicy:"SOURCE",escalationPolicy:[]};}

export function matchingExecutableStandards(tools:Partial<ToolsState>,trigger:StandardTriggerType,context:Record<string,unknown>={}){
  return(tools.standards||[]).filter(standard=>isExecutablePublishedStandard(standard)&&standard.execution.trigger===trigger&&standardMatchesContext(standard,context));
}

function deadlineFromPolicy(sourceDeadline:string|undefined,sourceAt:string|undefined,standard?:StandardTemplateDefinition,sourceRef="unknown"){const policy=standard?.execution?.deadline;if(!policy||policy.source==="SOURCE")return sourceDeadline;if(policy.source==="NONE")return undefined;const base=Date.parse(sourceCreationTimestamp(sourceRef,sourceAt,legacySourceInstant(sourceRef)));return new Date(base+policy.offsetMinutes*60_000).toISOString();}
function priorityFromSeverity(value:string|undefined):RequirementPriority{const clean=(value||"").toUpperCase();return clean==="CRITICAL"?"CRITICAL":clean==="HIGH"||clean==="URGENT"?"HIGH":clean==="LOW"||clean==="PREVENTIVE"?"LOW":"NORMAL";}
function sourceStatus(value:string):RequirementStatus{return value==="VERIFIED"||value==="RESOLVED"||value==="CLOSED"?"VERIFIED":value==="SUBMITTED"?"WAITING_VERIFICATION":value==="REJECTED"?"REJECTED":value==="IN_PROGRESS"||value==="DIAGNOSING"?"IN_PROGRESS":value==="ASSIGNED"?"ASSIGNED":"OPEN";}

function makeRequirement(input:{source:Requirement["source"];sourceRef:string;subjectType:RequirementSubjectType;subjectId:string;observation:string;requiredOutcome:string;ownerFunction:string;priority?:RequirementPriority;status?:RequirementStatus;assignedPersonId?:string;deadline?:string;roomId?:string;guestCaseId?:string;eventId?:string;maintenanceId?:string;evidenceIds?:string[];verification?:Requirement["verification"];standard?:StandardTemplateDefinition;policy?:RequirementPolicySnapshot;createdAt?:string}){const stamp=now(),createdAt=sourceCreationTimestamp(input.sourceRef,input.createdAt,legacySourceInstant(input.sourceRef)),verification=input.verification?{...input.verification,verifiedAt:requirementTimestamp(input.verification.verifiedAt,createdAt)}:undefined,policy=input.policy||(input.standard?policyFromStandard(input.standard):unboundPolicy());const assessed=assessRequirementDeadline(input.sourceRef,input.deadline,createdAt);if(assessed.deadlineIssue)policy.deadlineIssue=assessed.deadlineIssue;const key=requirementKey({propertyId:PROPERTY_ID,source:input.source,sourceRef:input.sourceRef,subjectType:input.subjectType,subjectId:input.subjectId,standardId:policy.standardId,standardVersion:policy.standardVersion});return{id:randomUUID(),key,propertyId:PROPERTY_ID,source:input.source,sourceRef:input.sourceRef,subjectType:input.subjectType,subjectId:input.subjectId,observation:input.observation,requiredOutcome:input.requiredOutcome,priority:input.priority||"NORMAL",status:input.status||"OPEN",ownerFunction:input.ownerFunction,assignedPersonId:input.assignedPersonId,deadline:assessed.deadline,roomId:input.roomId,guestCaseId:input.guestCaseId,eventId:input.eventId,maintenanceId:input.maintenanceId,policy,evidenceIds:input.evidenceIds||[],verification,createdAt,updatedAt:stamp,satisfiedAt:input.status==="VERIFIED"?(verification?.verifiedAt||createdAt):undefined} satisfies Requirement;}

type SourceCandidate=Omit<Parameters<typeof makeRequirement>[0],"standard"|"policy"|"requiredOutcome"|"deadline">&{requiredOutcome:string;deadline?:string;sourceAt?:string};
function expandWithStandards(base:SourceCandidate,standards:StandardTemplateDefinition[]){base={...base,createdAt:sourceCreationTimestamp(base.sourceRef,base.createdAt,legacySourceInstant(base.sourceRef))};if(!standards.length)return[makeRequirement({...base,requiredOutcome:base.requiredOutcome,deadline:base.deadline})];return standards.map(standard=>makeRequirement({...base,standard,requiredOutcome:standard.execution!.requiredOutcome,deadline:deadlineFromPolicy(base.deadline,base.createdAt,standard,base.sourceRef)}));}

export function runtimeTaskRequirementCandidates(task:TaskInstance,tools:Partial<ToolsState>){
  if(task.source==="REQUIREMENT")return[];
  const context:Record<string,unknown>={...task};
  const standards=matchingExecutableStandards(tools,"RUNTIME_TASK",context);
  if(!standards.length)return[];
  return expandWithStandards({source:"TASK",sourceRef:task.id,subjectType:"TASK",subjectId:task.id,observation:task.title,requiredOutcome:task.desiredOutcome,ownerFunction:task.function||task.owner,priority:"NORMAL",status:sourceStatus(task.status),assignedPersonId:task.assignedPersonId,deadline:task.dueAt||undefined,evidenceIds:task.evidence||[],verification:task.status==="VERIFIED"?{result:"VERIFIED",verifiedAt:now(),verifiedBy:task.verifier,...verificationAttribution(task,task.verifiedByUserId)}:task.status==="REJECTED"?{result:"REJECTED",verifiedAt:now(),verifiedBy:task.verifier,...verificationAttribution(task,task.verifiedByUserId),reason:task.rejectionReason}:undefined,createdAt:task.scheduledDate,sourceAt:task.scheduledDate},standards);
}
function exceptionCandidates(x:OperationalException){return[makeRequirement({source:"EXCEPTION",sourceRef:x.id,subjectType:x.kind==="ROOM"?"ROOM":"HOUSE",subjectId:x.sourceRef||x.id,observation:`${x.title} · ${x.detail}`,requiredOutcome:x.outcome,ownerFunction:x.owner,priority:priorityFromSeverity(x.severity),status:sourceStatus(x.status),deadline:x.deadline||undefined,roomId:x.kind==="ROOM"?x.sourceRef:undefined,createdAt:x.createdAt})];}
export function guestCandidates(x:GuestCase,tools:Partial<ToolsState>){
 // The linked turnover Requirement remains the sole work authority.
 if(x.cleaningObstruction)return[];
 if(commissioningRoomMoveHistory(x))return[];
 const history=x.lifecycleHistory||[],epoch=history.reduce((last,h,i)=>["REOPEN_CASE","RECLASSIFY_CASE","CLASSIFY"].includes(h.action)?i+1:last,0),reopenedAt=epoch?history[epoch-1].at:undefined;
 const conduct=currentConduct(x);
 const decorate=(r:Requirement):Requirement=>({...r,policy:{...r.policy,guestCaseVersion:x.lifecycleVersion??0,guestCaseWorkEpoch:epoch,...(reopenedAt?{guestCaseReopenedAt:reopenedAt}:{})}});
 const context:Record<string,unknown>={...x};
 const standards=matchingExecutableStandards(tools,"GUEST_CASE",context);
 // Routine late departures are Front Desk events under the existing control,
 // not one persistent checklist obligation per guest. Other standards retain
 // their independent obligations, including material Late checkout cases.
 if(routineLateCheckout(x)&&(!standards.length||standards.every(s=>s.id==="std-frontdesk-late-checkout")))return [];
 const conductOutcome=conduct?.policyLevel===null?"Management classifies the unlisted conduct from observable facts before a policy action is recorded":conduct?conduct.requiredActions.join(" "):null;
 const base={source:"GUEST" as const,sourceRef:x.id,subjectType:"GUEST_CASE" as const,subjectId:x.id,observation:`${x.category} · ${x.guest} · ${x.detail}`,requiredOutcome:conductOutcome||"Guest recovery is explicitly confirmed by follow-up; operational restoration alone is not guest recovery",ownerFunction:conduct?(conduct.policyLevel===1?"Front Desk":"Management"):(x.guestOwner||"Front Desk"),priority:priorityFromSeverity(x.severity),deadline:x.followUpDue,roomId:x.roomId,guestCaseId:x.id,createdAt:x.time};
 const operational=operationalHandoffRequirement(x,PROPERTY_ID);
 if(!standards.length){const projection=guestCaseRequirementProjection(x,false);return[decorate(makeRequirement({...base,status:projection.status,verification:projection.verification})),...(operational?[operational]:[])];}
 return [...standards.map(standard=>{const projection=guestCaseRequirementProjection(x,Boolean(standard.execution?.checklistId));return decorate(makeRequirement({...base,status:projection.status,verification:projection.verification,standard,requiredOutcome:standard.execution!.requiredOutcome,deadline:deadlineFromPolicy(x.followUpDue,x.time,standard,x.id)}));}),...(operational?[operational]:[])];
}
function handoverCandidates(x:HandoverRecord,tools:Partial<ToolsState>){if(!x.nextAction?.trim())return[];const context:Record<string,unknown>={...x};return expandWithStandards({source:"HANDOVER",sourceRef:x.id,subjectType:"HANDOVER",subjectId:x.id,observation:x.facts||"Shift handover",requiredOutcome:x.nextAction,ownerFunction:x.fromRole,priority:"NORMAL",status:"OPEN",createdAt:x.time,sourceAt:x.time},matchingExecutableStandards(tools,"HANDOVER",context));}
function maintenanceCandidates(x:MaintenanceTicket,tools:Partial<ToolsState>){const context:Record<string,unknown>={...x};return expandWithStandards({source:"MAINTENANCE",sourceRef:x.id,subjectType:"MAINTENANCE",subjectId:x.assetId||x.id,observation:`${x.title} · ${x.detail}`,requiredOutcome:`${x.title} is verified resolved`,ownerFunction:x.owner,priority:priorityFromSeverity(x.severity),status:sourceStatus(x.status),deadline:x.due||undefined,maintenanceId:x.id,evidenceIds:x.evidence,verification:terminalSourceStatus(x.status)?{result:"VERIFIED",verifiedAt:now(),verifiedBy:x.verification,...verificationAttribution(x)}:undefined,createdAt:x.reportedAt,sourceAt:x.reportedAt},matchingExecutableStandards(tools,"MAINTENANCE_TICKET",context));}
function eventItemCandidates(x:EventItem,tools:Partial<ToolsState>){if(x.state==="READY")return[];const context:Record<string,unknown>={...x,kind:"EVENT_ITEM"};return expandWithStandards({source:"EVENT",sourceRef:x.id,subjectType:"EVENT",subjectId:x.id,observation:x.title,requiredOutcome:`${x.title} reaches READY`,ownerFunction:x.ownerRole,priority:x.state==="BLOCKER"?"HIGH":"NORMAL",status:"OPEN"},matchingExecutableStandards(tools,"EVENT_INSTANCE",context));}
function calendarEventCandidates(x:CalendarEvent,tools:Partial<ToolsState>){if(x.status==="ARCHIVED")return[];const context:Record<string,unknown>={...x,kind:"CALENDAR_EVENT"};const standards=matchingExecutableStandards(tools,"EVENT_INSTANCE",context);if(!standards.length)return[];const deadline=x.date&&x.start?`${x.date}T${x.start}:00`:undefined;return standards.map(standard=>makeRequirement({source:"EVENT",sourceRef:x.id,subjectType:"EVENT",subjectId:x.id,observation:`${x.title} · ${x.location}`,requiredOutcome:standard.execution!.requiredOutcome,ownerFunction:standard.execution!.ownerFunction||x.owner,priority:"NORMAL",status:"OPEN",deadline:deadlineFromPolicy(deadline,deadline,standard,x.id),eventId:x.id,standard}));}

function roomStateCandidates(roomId:string,status:RoomState,control:RoomOperatingControl|undefined,tools:Partial<ToolsState>){const context:Record<string,unknown>={roomId,status,reason:control?.reason,actor:control?.actor,changedAt:control?.changedAt};const standards=matchingExecutableStandards(tools,"ROOM_STATE",context);if(!standards.length)return[];return standards.map(standard=>makeRequirement({source:"SYSTEM",sourceRef:`room-state:${roomId}`,subjectType:"ROOM",subjectId:roomId,roomId,observation:`${roomId} · ${status.replaceAll("_"," ")}${control?.reason?` · ${control.reason}`:""}`,requiredOutcome:standard.execution!.requiredOutcome,ownerFunction:standard.execution!.ownerFunction,priority:"NORMAL",status:"OPEN",deadline:deadlineFromPolicy(undefined,control?.changedAt,standard,`room-state:${roomId}`),createdAt:control?.changedAt,standard}));}
function rosterStateCandidates(snapshot:PublishedRosterSnapshot,tools:Partial<ToolsState>){const functions=[...new Set(snapshot.assignments.map(row=>row.function))];const context:Record<string,unknown>={weekStart:snapshot.weekStart,publishedAt:snapshot.publishedAt,assignmentCount:snapshot.assignments.length,functions,assignments:snapshot.assignments};const standards=matchingExecutableStandards(tools,"ROSTER_STATE",context);return standards.map(standard=>makeRequirement({source:"SYSTEM",sourceRef:`roster:${snapshot.weekStart}`,subjectType:"HOUSE",subjectId:`roster:${snapshot.weekStart}`,observation:`Published roster · ${snapshot.weekStart} · ${snapshot.assignments.length} assignments`,requiredOutcome:standard.execution!.requiredOutcome,ownerFunction:standard.execution!.ownerFunction,priority:"NORMAL",status:"OPEN",deadline:deadlineFromPolicy(undefined,snapshot.publishedAt,standard,`roster:${snapshot.weekStart}`),createdAt:snapshot.publishedAt,standard}));}
function standardAuditCandidates(audit:StandardAudit,tools:Partial<ToolsState>){if(audit.status==="PASSED")return[];const context:Record<string,unknown>={...audit};const standards=matchingExecutableStandards(tools,"STANDARD_AUDIT",context);return standards.map(standard=>makeRequirement({source:"STANDARD",sourceRef:audit.id,subjectType:"OTHER",subjectId:audit.id,observation:`Standard audit · ${audit.area} · ${audit.status}${audit.finding?` · ${audit.finding}`:""}`,requiredOutcome:standard.execution!.requiredOutcome,ownerFunction:standard.execution!.ownerFunction,priority:audit.status==="FAILED"?"HIGH":"NORMAL",status:audit.status==="IN_PROGRESS"?"IN_PROGRESS":"OPEN",deadline:deadlineFromPolicy(audit.due||undefined,undefined,standard,audit.id),standard}));}

function cloudbedsStatus(state:CloudbedsWorkState):RequirementStatus{return state.status==="SUBMITTED"?"WAITING_VERIFICATION":state.status==="VERIFIED"?"VERIFIED":state.status;}
function cloudbedsPriority(item:CloudbedsWorkItem,policy:RequirementPolicySnapshot,state:CloudbedsWorkState):RequirementPriority{
 if(item.kind==='RECONCILE'&&item.readinessReason==='DEPARTURE'&&item.departureCheckout?.state==='NOT_DUE'
  &&policy.source==='SOURCE_TRUTH'&&state.status==='OPEN'&&!state.evidence.length&&!state.rejectionReason&&!state.verifier)return 'NORMAL';
 return item.priority==="SAME_DAY_ARRIVAL"||item.priority==="UNASSIGNED"?"HIGH":"NORMAL";
}
function verifiedReadyPolicy(tools:Partial<ToolsState>,context:Record<string,unknown>){const standard=(tools.standards||[]).find(s=>s.id==="std-arrival-room"&&s.status==="PUBLISHED");if(!standard)return null;const checklist=(tools.checklists||[]).find(c=>c.id==="cl-room-ready"&&c.status==="PUBLISHED");if(standard.execution?.enabled){if(!isExecutablePublishedStandard(standard)||standard.execution.trigger!=="CLOUDBEDS_ARRIVAL_READINESS"||!standardMatchesContext(standard,context))return null;return{standard,policy:policyFromStandard(standard)};}return{standard,policy:legacyVerifiedReadyPolicy(standard,checklist)};}
export function cloudbedsCandidates(item:CloudbedsWorkItem,state:CloudbedsWorkState,tools:Partial<ToolsState>,coveredByTurnover:boolean){
 // A departed stay may still reference a unit occupied by its next guest.
 // Do not persist an unbound fallback that blocks later governed turnover.
 if(item.kind==="TURNOVER"&&item.ownerFunction==="Cleaning"&&item.roomOccupied===true)return[];
 if(item.kind==="ARRIVAL_READY"&&coveredByTurnover)return[];if(item.kind==="TURNOVER"&&item.ownerFunction==="Cleaning"&&item.workReleased===false&&state.status!=="VERIFIED")return[];const trigger:StandardTriggerType=item.kind==="ARRIVAL_READY"?"CLOUDBEDS_ARRIVAL_READINESS":"CLOUDBEDS_TURNOVER";const context:Record<string,unknown>={...item,workStatus:state.status,evidenceCount:state.evidence.length,rejectionReason:state.rejectionReason,verifier:state.verifier};const configured=matchingExecutableStandards(tools,trigger,context);const ready=item.kind==="ARRIVAL_READY"?verifiedReadyPolicy(tools,context):null;const standards=configured.length?configured:ready?[ready.standard]:[];const policies=configured.length?configured.map(policyFromStandard):ready?[ready.policy]:[unboundPolicy(state.status==="VERIFIED"?"SOURCE":"HOUSE_OS_VERIFICATION")];return policies.map((policy,index)=>{const standard=standards[index];const sourceRef=cloudbedsRequirementSourceRef(item);return makeRequirement({source:"CLOUDBEDS",sourceRef,subjectType:item.houseRoomId?"ROOM":"RESERVATION",subjectId:item.houseRoomId||item.reservationID,observation:item.kind==="RECONCILE"?cloudbedsReconciliationTitle(item):`${item.readinessReason==="ROOM_MOVE"?"ROOM MOVE · ":""}${item.kind.replaceAll("_"," ")} · ${workTitle(item)}`,requiredOutcome:standard?.execution?.requiredOutcome||item.outcome,ownerFunction:standard?.execution?.ownerFunction||item.ownerFunction,priority:cloudbedsPriority(item,policy,state),status:cloudbedsStatus(state),deadline:deadlineFromPolicy(item.departureCheckout?.deadline||item.arrivalDeadline||item.dueAt,state.updatedAt||item.sourceObservedAt,standard,sourceRef),roomId:item.houseRoomId||undefined,evidenceIds:state.evidence.map(e=>e.id),verification:state.status==="VERIFIED"?{result:"VERIFIED",verifiedAt:state.updatedAt||now(),verifiedBy:state.verifier,...verificationAttribution(state)}:state.status==="REJECTED"?{result:"REJECTED",verifiedAt:state.updatedAt||now(),verifiedBy:state.verifier,...verificationAttribution(state),reason:state.rejectionReason}:undefined,policy,createdAt:item.assignmentChangedAt||state.updatedAt||item.sourceObservedAt});});}

const stayoverSourceAt=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)?`${date}T07:00:00-06:00`:undefined;
export function stayoverRequirementCandidates(source:StayoverConditionSource,tools:Partial<ToolsState>){
 const standards=matchingExecutableStandards(tools,"CLOUDBEDS_STAYOVER",stayoverContext(source));
 if(!standards.length)return[];
 const mapping=mapCloudbedsUnit(source.roomID,source.roomName);
 if(mapping.confidence==="UNMAPPED")return[makeRequirement({source:"CLOUDBEDS",sourceRef:source.sourceRef,subjectType:"ROOM",subjectId:source.roomID,observation:`STAYOVER RECONCILIATION · ${source.roomName} · ${source.guestName}`,requiredOutcome:`Map Cloudbeds unit ${source.roomName} (${source.roomID}) to its exact House OS physical room before stayover work is assigned.`,ownerFunction:"Front Desk",priority:"HIGH",status:"OPEN",policy:unboundPolicy("HOUSE_OS_RECONCILIATION"),createdAt:stayoverSourceAt(source.operatingDate)})];
 const flags=[source.doNotDisturb===true?"DND":null,source.refusedService===true?"SERVICE REFUSED":null,source.roomBlocked===true?"ROOM BLOCKED":null].filter(Boolean).join(" · ");
 const observation=`STAYOVER CONDITION · ${source.roomName} · ${source.guestName} · source condition ${source.housekeepingCondition}${flags?` · ${flags}`:""}`;
 return standards.map(standard=>makeRequirement({source:"CLOUDBEDS",sourceRef:source.sourceRef,subjectType:"ROOM",subjectId:source.roomID,roomId:mapping.houseRoomId||undefined,observation,requiredOutcome:standard.execution!.requiredOutcome,ownerFunction:standard.execution!.ownerFunction,priority:"NORMAL",status:"OPEN",deadline:deadlineFromPolicy(undefined,stayoverSourceAt(source.operatingDate),standard,source.sourceRef),standard,createdAt:stayoverSourceAt(source.operatingDate)}));
}

async function stayoverRuleCandidate(tools:Partial<ToolsState>,hasStayoverSource:boolean){
 if(!hasStayoverSource)return null;
 const defined=(tools.standards||[]).some(standard=>isExecutablePublishedStandard(standard)&&standard.execution.trigger==="CLOUDBEDS_STAYOVER");
 const probe=makeRequirement({source:"SYSTEM",sourceRef:"operating-rule:stayover",createdAt:now(),subjectType:"HOUSE",subjectId:"stayover-condition",observation:defined?"Stayover operating rule is executable.":"OPERATING RULE UNDEFINED · current in-house stay exists but no executable published stayover Standard defines when service is due.",requiredOutcome:"Publish an executable stayover Standard defining due conditions/cadence, owner, required evidence, verification, deadline policy and escalation.",ownerFunction:"Management",priority:"NORMAL",status:defined?"VERIFIED":"OPEN",verification:defined?{result:"VERIFIED",verifiedAt:now(),verifiedBy:"SYSTEM · Published Standard"}:undefined,policy:unboundPolicy("STANDARD_GOVERNANCE")});
 if(!defined)return probe;
 // Publication alone must not mutate the existing governance control. The
 // explicit housekeeping-governance migration closes it after a dry run.
 return null;
}

export function housekeepingGovernanceMigrationPending(candidate:Requirement,requirements:Requirement[]){
 if(candidate.policy.standardId==="std-stayover-clean"&&candidate.policy.standardVersion===2){
  return requirements.some(row=>activeRequirement(row)&&row.source==="SYSTEM"&&row.sourceRef==="operating-rule:stayover");
 }
 if(candidate.policy.standardId==="std-cloudbeds-turnover"){
  return requirements.some(row=>activeRequirement(row)&&row.source==="CLOUDBEDS"&&row.sourceRef===candidate.sourceRef&&row.policy.source!=="PUBLISHED_STANDARD");
 }
 return false;
}

export function assignFromPublishedRoster(requirement:Requirement,tools:Partial<ToolsState>,operatingDate?:string){if(requirement.assignedPersonId||!operatingDate||requirement.policy.automaticAssignment===false)return requirement;const assignments=(tools.scheduleAssignments||[]).filter(row=>row.status==="PUBLISHED"&&row.date===operatingDate&&row.personId&&norm(row.function)===norm(requirement.ownerFunction));const people=new Map((tools.people||[]).map(person=>[person.id,person]));const capability=requirement.policy.assignmentCapability;const eligible=assignments.filter(row=>{if(!capability)return true;const person=row.personId?people.get(row.personId):undefined;if(!person)return false;return[...(person.capabilities||[]),...(person.functions||[])].some(value=>norm(value)===norm(capability));});const personIds=[...new Set(eligible.map(row=>row.personId).filter((value):value is string=>Boolean(value)))];if(personIds.length!==1)return requirement;return{...requirement,assignedPersonId:personIds[0],status:requirement.status==="OPEN"?"ASSIGNED":requirement.status};}

function timedDeparture(row:Requirement){return row.source==='CLOUDBEDS'&&/^departure-reconcile-\d{4}-\d{2}-\d{2}-/.test(row.sourceRef)&&row.policy.source==='SOURCE_TRUTH'&&Boolean(row.deadline)&&Number.isFinite(Date.parse(row.deadline!));}
function departureLifecycleControl(candidate:Requirement,existing:Requirement|undefined,controls?:Record<string,RequirementLifecycleControl>){
 if(!existing||!timedDeparture(candidate)||!controls)return undefined;
 const control=controls[existing.id];
 if(Object.prototype.hasOwnProperty.call(controls,existing.id)&&(!control||typeof control!=='object'||Array.isArray(control)))throw Error('Canonical departure lifecycle control is unavailable.');
 return control;
}
function preserveDepartureWorkPriority(candidate:Requirement,existing?:Requirement,control?:RequirementLifecycleControl){
 if(!existing||!timedDeparture(candidate)||!['OPEN','ASSIGNED'].includes(candidate.status))return candidate;
 if(control||existing.status!=='OPEN'||existing.assignedPersonId||existing.evidenceIds.length||existing.verification||existing.relatedRequirementIds?.length
  ||existing.eventId||existing.maintenanceId||existing.guestCaseId||existing.policy.creationIssue||existing.policy.escalationPolicy.length){
  const effective=applyRequirementLifecycle(existing,control);
  if(candidate.priority==='HIGH'&&['NORMAL','LOW'].includes(existing.priority)&&activeRequirement(effective)&&!['DEFERRED','WAITING_DEPENDENCY'].includes(effective.status)
   &&effective.deadline&&Date.parse(effective.deadline)<=Date.now())return{...existing,priority:'HIGH' as const};
  return existing;
 }
 return candidate;
}

async function syncRequirement(candidate:Requirement,known?:Requirement,retirementContext?:Omit<Parameters<typeof routineLateCheckoutRequirementRetirement>[0],"requirement">,controls?:Record<string,RequirementLifecycleControl>){const originalCandidate=candidate;const existing=known??await getRequirementByKey(candidate.key);if(retirementContext&&existing){const eligible=routineLateCheckoutRequirementRetirement({...retirementContext,requirement:existing});if(!eligible)return existing;candidate=eligible;}if(existing?.verification&&candidate.verification){const {verifiedAt:oldAt,...oldResult}=existing.verification;const {verifiedAt:_newAt,...newResult}=candidate.verification;if(requirementJson(oldResult)===requirementJson(newResult))candidate={...candidate,verification:{...candidate.verification,verifiedAt:oldAt},satisfiedAt:existing.satisfiedAt??candidate.satisfiedAt};}candidate=preserveDepartureWorkPriority(candidate,existing||undefined,departureLifecycleControl(candidate,existing||undefined,controls));const merged=mergeRequirement(existing||undefined,candidate);const changed=!existing||(timedDeparture(candidate)&&existing.priority!==merged.priority)||existing.status!==merged.status||existing.assignedPersonId!==merged.assignedPersonId||existing.deadline!==merged.deadline||existing.observation!==merged.observation||requirementJson(existing.evidenceIds)!==requirementJson(merged.evidenceIds)||requirementJson(existing.policy)!==requirementJson(merged.policy)||requirementJson(existing.verification)!==requirementJson(merged.verification);if(known&&changed)return syncRequirement(originalCandidate,undefined,retirementContext,controls);const saved=changed?await upsertRequirement(merged):existing!;if(changed){const assignmentChanged=existing?.assignedPersonId!==saved.assignedPersonId&&Boolean(saved.assignedPersonId);await appendOperationalEvent({propertyId:saved.propertyId,eventType:existing?assignmentChanged?"REQUIREMENT_ASSIGNED":existing.status!==saved.status?"REQUIREMENT_STATUS_CHANGED":"REQUIREMENT_UPDATED":"REQUIREMENT_CREATED",source:saved.source,sourceRef:saved.sourceRef,entityType:saved.subjectType,entityId:saved.subjectId,requirementId:saved.id,personId:saved.assignedPersonId,actor:"SYSTEM · Requirement engine",correlationId:saved.key,payload:{status:saved.status,previousStatus:existing?.status||null,requiredOutcome:saved.requiredOutcome,standardId:saved.policy.standardId||null,standardVersion:saved.policy.standardVersion||null,deadline:saved.deadline||null,deadlineIssue:saved.policy.deadlineIssue||null,assignedPersonId:saved.assignedPersonId||null,verification:saved.verification||null}});}return saved;}

export async function syncCloudbedsHousekeepingCandidates(input:{items:CloudbedsWorkItem[];workState:Record<string,CloudbedsWorkState>;tools:Partial<ToolsState>;operatingDate:string;createMissingOnly?:boolean;knownRequirements?:Requirement[]}){
 const synced:Requirement[]=[];
 const controls=!input.createMissingOnly&&input.items.some(item=>item.departureCheckout)?await listRequirementLifecycleControls({requireDocument:true}):undefined;
 const known=input.createMissingOnly?(input.knownRequirements??await listRequirementsBySourceRefs({propertyId:PROPERTY_ID,source:"CLOUDBEDS",sourceRefs:input.items.map(cloudbedsRequirementSourceRef),fresh:true})):[];
 for(const item of input.items){
  const state=effectiveCloudbedsWorkState(item,input.workState[item.id]||{status:"OPEN",evidence:[]});
  for(const raw of cloudbedsCandidates(item,state,input.tools,false)){
   if(retiredDeskAlert(raw)){
    if(input.createMissingOnly)continue;
    const existing=await getRequirementByKey(raw.key);
    if(existing)synced.push(await syncRequirement(assignFromPublishedRoster(raw,input.tools,input.operatingDate),existing,undefined,controls));
    continue;
   }
   if(!input.createMissingOnly){synced.push(await syncRequirement(assignFromPublishedRoster(raw,input.tools,input.operatingDate),undefined,undefined,controls));continue;}
   // Never turn legacy ungoverned work into a migration, or replace a policy.
   if(raw.policy.source!=="PUBLISHED_STANDARD"||raw.policy.standardId!=="std-cloudbeds-turnover"||raw.policy.standardVersion!==1||housekeepingGovernanceMigrationPending(raw,known))continue;
   const result=await createRequirementIfAbsent(assignFromPublishedRoster(raw,input.tools,input.operatingDate));
   synced.push(result.requirement);
   if(result.created)await appendOperationalEvent({propertyId:result.requirement.propertyId,eventType:"REQUIREMENT_CREATED",source:"CLOUDBEDS",sourceRef:result.requirement.sourceRef,entityType:result.requirement.subjectType,entityId:result.requirement.subjectId,requirementId:result.requirement.id,personId:result.requirement.assignedPersonId,actor:"SYSTEM · Requirement engine",correlationId:result.requirement.key,payload:{status:result.requirement.status,previousStatus:null,requiredOutcome:result.requirement.requiredOutcome,standardId:result.requirement.policy.standardId,standardVersion:result.requirement.policy.standardVersion,deadline:result.requirement.deadline||null,deadlineIssue:result.requirement.policy.deadlineIssue||null,assignedPersonId:result.requirement.assignedPersonId||null,verification:result.requirement.verification||null}});
  }
 }
 return synced;
}
async function reconcileRequirementsWithReadinessUntimed(){const [houseDoc,toolsDoc]=await Promise.all([getSharedDocument("house"),getSharedDocument("tools")]);const runtime=(houseDoc?.state||null) as RuntimeState|null;const tools=safeTools(toolsDoc?.state);const candidates:Requirement[]=[];const creationIssues:RequirementCreationIssue[]=[];let legacyVerificationDebt:ReturnType<typeof classifyLegacyVerificationDebt>[]=[];
  const collect=(build:()=>Requirement[],rawDeadline?:string)=>{try{candidates.push(...build().filter(row=>!retiredDeskRecord(row)));}catch(error){if(!(error instanceof RequirementCreationTimeError))throw error;creationIssues.push({code:"UNRESOLVED_CREATION_TIMESTAMP",status:"UNRESOLVED",sourceRef:error.sourceRef,rawCreation:error.rawValue??null,rawDeadline});}};
let moveContext:{date:string;moves:Awaited<ReturnType<typeof getCloudbedsRoomMoveLedger>>["moves"];items:CloudbedsWorkItem[]}|null=null,cloudbedsQueue:Awaited<ReturnType<typeof getCloudbedsOperationsQueue>>|null=null;
  if(runtime){
    for(const task of runtime.tasks)collect(()=>runtimeTaskRequirementCandidates(task,tools),task.dueAt);
    for(const x of runtime.exceptions)collect(()=>exceptionCandidates(x),x.deadline);
    for(const x of runtime.guestCases)if(!retiredDeskCase(x))collect(()=>guestCandidates(x,tools));
    for(const x of runtime.handovers.slice(0,50))collect(()=>handoverCandidates(x,tools));
    for(const x of runtime.eventItems)collect(()=>eventItemCandidates(x,tools));
    for(const [roomId,status] of Object.entries(runtime.rooms))collect(()=>roomStateCandidates(roomId,status,runtime.roomControls[roomId],tools));
    if(runtime.publishedRoster)collect(()=>rosterStateCandidates(runtime.publishedRoster!,tools));
    for(const audit of runtime.standardAudits)collect(()=>standardAuditCandidates(audit,tools));
  }
  for(const ticket of tools.maintenanceTickets||[])collect(()=>maintenanceCandidates(ticket,tools));
  for(const event of tools.calendarEvents||[])collect(()=>calendarEventCandidates(event,tools));
  try{
    const [operations,today]=await Promise.all([getCloudbedsOperationsQueue(),getCanonicalCloudbedsToday()]);
    cloudbedsQueue=operations;
    // A resolved source is not proof that all financial/inventory/safety obligations cleared.
    // No universal canonical clearance exists for these legacy records; retain review unless
    // affirmative current activity proves the stricter active classification.
    legacyVerificationDebt=(runtime?.guestCases||[]).filter(row=>row.status==='RESOLVED'&&!/^\d{4}-\d{2}-\d{2}T/.test(row.time||'')).map(row=>{
      const active=Boolean(row.reservationID&&today.data.inHouse.some(stay=>stay.reservationID===row.reservationID));
      return classifyLegacyVerificationDebt({sourceRef:row.id,sourceTerminal:true,activity:active?'ACTIVE':'UNKNOWN',obligations:'UNKNOWN',missingEvidence:'UNKNOWN',standardProtection:'UNKNOWN',provenance:active?{activity:'canonical:pms-today:inHouse:'+row.reservationID}:{}});
    });
    const workDoc=await getSharedDocument(`housekeeping-${operations.date}`);
    const states=normalizeCloudbedsWorkRecord(workDoc?.state);
    const turnoverSubjects=new Set(operations.turnover.filter(item=>item.kind==="TURNOVER").map(item=>item.houseRoomId||item.reservationID));
    for(const item of [...operations.turnover,...operations.arrivalReadiness]){const state=effectiveCloudbedsWorkState(item,states[item.id]||{status:"OPEN",evidence:[]});const coveredByTurnover=item.kind==="ARRIVAL_READY"&&turnoverSubjects.has(item.houseRoomId||item.reservationID);collect(()=>cloudbedsCandidates(item,state,tools,coveredByTurnover));}
    const stayovers=stayoverConditionSources(today.data.inHouse,today.data.housekeeping,today.data.date,today.data.property?.id);
    const rule=await stayoverRuleCandidate(tools,stayovers.length>0);if(rule)candidates.push(rule);
    for(const source of stayovers)collect(()=>stayoverRequirementCandidates(source,tools));
    const ledger=await getCloudbedsRoomMoveLedger();moveContext={date:operations.date,moves:ledger.moves,items:[...operations.turnover,...operations.arrivalReadiness]};
  }catch(error){throw error;}
  // Request-local read batch only: unchanged rows require no point read. Changed or missing rows
  // retain the original fresh-read/write path; never write from a stale batch snapshot.
  const knownRows=await listAllRequirements({propertyId:PROPERTY_ID}),known=new Map(knownRows.map(row=>[row.key,row]));
 const lifecycleControls=await listRequirementLifecycleControls({requireDocument:candidates.some(timedDeparture)});
 // A valid reset cutoff cannot be ahead of the House day. Only a missing,
 // older daily candidate needs this saved read; normal current work gains no read.
 const needsCutoff=candidates.some(row=>obsoleteCommissioningCandidate(row,runtime?.operatingDate||null)&&!known.has(row.key));
 const cutoff=needsCutoff?commissioningCutoff((await getSharedDocument(COMMISSIONING_SCOPE))?.state):null;
 // Refresh source and lifecycle controls before retiring legacy routine work.
 // Keep every historical row/task/evidence; no display-only count filtering.
 const routineRows=knownRows.filter(row=>!retiredDeskRecord(row)&&activeRequirement(row)&&row.policy.standardId==="std-frontdesk-late-checkout");
 if(routineRows.length){
  const freshHouse=await getSharedDocument("house"),controls=lifecycleControls;
  const fresh=freshHouse?.state as RuntimeState|undefined;
  for(const row of routineRows){
   const caseRecord=fresh?.guestCases.find(item=>item.id===row.sourceRef);if(!caseRecord)continue;
   const retired=routineLateCheckoutRequirementRetirement({propertyId:PROPERTY_ID,requirement:row,caseRecord,tasks:fresh?.tasks||[],control:controls[row.id]});
   if(retired){const saved=await syncRequirement(retired,row,{propertyId:PROPERTY_ID,caseRecord,tasks:fresh?.tasks||[],control:controls[row.id]});known.set(saved.key,saved);}
  }
 }
  const synced:Requirement[]=[];for(const raw of candidates){if((retiredDeskAlert(raw)||obsoleteCommissioningCandidate(raw,cutoff))&&!known.has(raw.key))continue;if(housekeepingGovernanceMigrationPending(raw,knownRows))continue;const assigned=assignFromPublishedRoster(raw,tools,runtime?.operatingDate);const saved=await syncRequirement(assigned,known.get(assigned.key),undefined,lifecycleControls);synced.push(saved);known.set(saved.key,saved);}
  if(moveContext)await supersedeRoomMoveRequirements(moveContext.date,moveContext.moves,moveContext.items);
  if(cloudbedsQueue)await autoReconcileCloudbedsRequirementLifecycle(cloudbedsQueue,runtime?.operatingDate||null);
  // Existing canonical chronology is preserved; only an unresolved marker is attached.
  const retained=(await listAllRequirements({propertyId:PROPERTY_ID})).filter(row=>!retiredDeskRecord(row));
  for(const row of retained){const issue=creationIssues.find(x=>x.sourceRef===row.sourceRef);if(issue&&requirementJson(row.policy.creationIssue)!==requirementJson(issue)){await upsertRequirement({...row,policy:{...row.policy,creationIssue:issue}});}}
  const active=(await getCurrentRequirementPopulation({runtime:runtime||undefined,tools,queue:cloudbedsQueue,controls:lifecycleControls})).current.filter(row=>!row.policy.creationIssue);const tasks=await materializeRequirementWork(active,tools);const progressed:Requirement[]=[];for(const requirement of active)progressed.push(await applyWorkProgress(requirement,tasks));const issues=[...creationIssues,...retained.flatMap(row=>row.policy.creationIssue&&!creationIssues.some(x=>x.sourceRef===row.sourceRef)?[row.policy.creationIssue]:[]),...synced.flatMap(row=>row.policy.deadlineIssue?[row.policy.deadlineIssue]:[])];return {requirements:progressed,...requirementReadiness(issues),legacyVerificationDebt};
}

function mexicoMinute(){const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(parts.find(p=>p.type==="hour")?.value||0)*60+Number(parts.find(p=>p.type==="minute")?.value||0);}
function overdueMinutes(deadline?:string){if(!deadline)return null;const absolute=Date.parse(deadline);if(Number.isFinite(absolute))return Math.floor((Date.now()-absolute)/60_000);const match=deadline.match(/(?:T|^)(\d{1,2}):(\d{2})/);if(!match)return null;const target=Number(match[1])*60+Number(match[2]);return mexicoMinute()-target;}
export interface RequirementEscalationDecision{level:"NONE"|"ATTENTION"|"MANAGER"|"GM"|"OWNER";reason:string;notify:string[];overdueMinutes:number|null;acknowledged:boolean;}
export function evaluateRequirementEscalation(requirement:Requirement,acknowledged=false):RequirementEscalationDecision{if(!activeRequirement(requirement))return{level:"NONE",reason:"Outcome closed",notify:[],overdueMinutes:null,acknowledged};if(requirement.policy.creationIssue)return{level:"NONE",reason:`Creation timestamp unresolved · ${requirement.sourceRef}`,notify:[],overdueMinutes:null,acknowledged};if(requirement.policy.deadlineIssue)return{level:"NONE",reason:`Deadline unresolved · ${requirement.sourceRef}`,notify:[],overdueMinutes:null,acknowledged};const overdue=overdueMinutes(requirement.deadline);const steps=[...requirement.policy.escalationPolicy].sort((a,b)=>a.afterMinutes-b.afterMinutes);if(overdue===null||!steps.length)return{level:"NONE",reason:steps.length?"Waiting for a source deadline that can be evaluated":"No published escalation policy",notify:[],overdueMinutes:overdue===null?null:Math.max(0,overdue),acknowledged};if(overdue<0)return{level:"NONE",reason:"Before published deadline",notify:[],overdueMinutes:0,acknowledged};const matched=steps.filter(step=>overdue>=step.afterMinutes).at(-1);if(!matched)return{level:"NONE",reason:"Within published escalation window",notify:[],overdueMinutes:overdue,acknowledged};return{level:matched.level,reason:`Published escalation policy · ${overdue} min overdue`,notify:[...new Set(matched.notify)],overdueMinutes:overdue,acknowledged};}

export async function reconcileRequirements(){return (await reconcileRequirementsWithReadiness()).requirements;}

// An ordinary Level 1 warning changes one guest case. Published guest standards
// still decide its obligations. Source-specific or historical exceptions continue
// through the full reconciler, which has their other required source facts.
export async function reconcileVerbalWarningRequirements(caseId:string):Promise<void>{
 return reconcileOneGuestCase(caseId,'warning');
}
/** Ordinary routing changes only this case's source-bound obligations. Physical,
 * historical and independently linked work retain the complete reconciler. */
export async function reconcileRoutedGuestCaseRequirements(caseId:string):Promise<void>{
 return reconcileOneGuestCase(caseId,'routing');
}
export async function reconcileClosedGuestCaseRequirements(caseId:string):Promise<void>{
 return reconcileOneGuestCase(caseId,'closure');
}
export function reconcileCreatedGuestCaseRequirements(caseId:string){
 return reconcileOneGuestCase(caseId,'creation');
}
async function reconcileOneGuestCase(caseId:string,kind:'warning'|'routing'|'closure'|'creation'):Promise<void>{
 const [house,toolsDoc,known,creationControls]=await Promise.all([
  readCurrentHouseFields(['guestCases']),
  readToolsFields(['standards','checklists','scheduleAssignments','people']),
  listRequirementsBySourceRefs({propertyId:PROPERTY_ID,source:'GUEST',sourceRefs:[caseId],fresh:true}),
  kind==='creation'?listRequirementLifecycleControls():undefined,
 ]);
 const runtime=house?.state as Partial<RuntimeState>|undefined;
 const matches=runtime?.guestCases?.filter(row=>row.id===caseId);
 if(!matches||matches.length!==1)throw new Error('Cannot confirm one saved case for guest case reconciliation.');
 const selected=matches[0],conduct=currentConduct(selected);
 const eligible=kind==='creation'?selected.status==='OPEN'&&!selected.lifecycleVersion&&!selected.conduct&&!selected.operationalHandoff
   &&!selected.commissioningDisposition&&!selected.cleaningObstruction&&!retiredDeskCase(selected)&&!selected.caseClosure
   &&/^\d{4}-\d{2}-\d{2}T/.test(selected.time||'')
  :kind==='warning'?selected.status==='OPEN'&&conduct?.policyLevel===1&&conduct.outcome==='VERBAL_WARNING_RECORDED'
  :kind==='closure'?selected.status==='RESOLVED'&&Boolean(selected.caseClosure)&&!selected.operationalHandoff
   &&!selected.conduct&&!selected.commissioningDisposition&&!selected.cleaningObstruction&&!retiredDeskCase(selected)
   &&/^\d{4}-\d{2}-\d{2}T/.test(selected.time||'')
  :selected.status==='WAITING_OPS'&&!selected.conduct&&Boolean(selected.operationalHandoff)&&!selected.commissioningDisposition;
 if(!runtime?.operatingDate||!toolsDoc||!eligible
  ||selected.containment||selected.blockedUnitIds?.length||selected.noShow||selected.followUpStatus==='DUE'||conduct?.blacklistReview==='MANAGEMENT_REVIEW_REQUIRED'){
  await reconcileRequirements();return;
 }
 const tools=safeTools(toolsDoc.state);
 let candidates:Requirement[];
 try{candidates=guestCandidates(selected,tools);}
 catch(error){if(!(error instanceof RequirementCreationTimeError))throw error;await reconcileRequirements();return;}
 // Only ordinary guest-case policies have source-independent current demand.
 // In particular, reclassified no-shows/physical work and governance migrations
 // must use their own authoritative sources, even when tied to this case ID.
 const caseOnly=(row:Requirement)=>row.propertyId===PROPERTY_ID&&row.source==='GUEST'&&row.sourceRef===caseId
  &&row.subjectType==='GUEST_CASE'&&row.subjectId===caseId&&row.guestCaseId===caseId
  &&(requirementLifecycleCategory(row)==='UNKNOWN_LIFECYCLE_POLICY'||kind==='routing'&&requirementLifecycleCategory(row)==='GUEST_OPERATIONAL_HANDOFF')
  &&!row.policy.creationIssue&&!row.relatedRequirementIds?.length&&!row.eventId&&!row.maintenanceId
  &&row.policy.standardId!=='std-stayover-clean'&&row.policy.standardId!=='std-cloudbeds-turnover';
 if(!candidates.length||![...known,...candidates].every(caseOnly)){await reconcileRequirements();return;}
 const byKey=new Map(known.map(row=>[row.key,row]));
 const controls=creationControls??await listRequirementLifecycleControls();
 for(const raw of candidates){
  const assigned=assignFromPublishedRoster(raw,tools,runtime.operatingDate);
  if(retiredDeskRecord(assigned)||retiredDeskAlert(assigned)&&!byKey.has(assigned.key))continue;
  await syncRequirement(assigned,byKey.get(assigned.key),undefined,controls);
 }
 const requirements=await listRequirementsBySourceRefs({propertyId:PROPERTY_ID,source:'GUEST',sourceRefs:[caseId],fresh:true,activeOnly:true});
 if(!requirements.every(row=>caseOnly(row)&&(row.policy.guestCaseVersion??0)<=(selected.lifecycleVersion??0))){await reconcileRequirements();return;}
 if(!requirements.length)return;
 // After requirement writes, independent reads can overlap. A materializer
 // still reads the latest state for all actual checklist or deadline edits.
 const readTasks=kind==='creation'&&requirements.every(row=>!row.policy.checklistId&&!row.policy.deadlineIssue);
 const [{current},taskSource]=await Promise.all([
  getCurrentRequirementPopulation({requirements,runtime:{operatingDate:runtime.operatingDate,guestCases:[selected]},tools,controls,queue:null,today:null}),
  readTasks?readCurrentHouseFields(['tasks']):undefined,
 ]);
 if(!current.length)return;
 // A checklist can create tasks and an unresolved deadline can clear task due
 // dates. Both need the full revision-checked materializer. Otherwise only the
 // existing task evidence is needed, including work from an older standard.
 let tasks:TaskInstance[];
 if(current.some(row=>row.policy.checklistId||row.policy.deadlineIssue)){
  tasks=await materializeRequirementWork(current,tools);
 }else{
  const taskState=(readTasks?taskSource:await readCurrentHouseFields(['tasks']))?.state as Partial<RuntimeState>|undefined;
  if(!Array.isArray(taskState?.tasks))throw new Error('Cannot confirm saved work for guest case reconciliation.');
  tasks=taskState.tasks;
 }
 for(const requirement of current)await applyWorkProgress(requirement,tasks);
}
export async function getRequirementQueueWithReadiness(){const {requirements:_,...readiness}=await reconcileRequirementsWithReadiness();const [rows,controls]=await Promise.all([listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true}),listRequirementLifecycleControls()]);const population=await getCurrentRequirementPopulation({requirements:rows,controls});return {requirements:population.current.filter(row=>!row.policy.creationIssue),...readiness};}
export async function getRequirementQueue(){return (await getRequirementQueueWithReadiness()).requirements;}
export async function getRequirementDetail(id:string,options:{currentDemand?:boolean}={}){const row=await getRequirementById(id);if(!row||row.propertyId!==PROPERTY_ID)return null;if(options.currentDemand!==false&&row.source==="CLOUDBEDS"&&row.sourceRef.startsWith("turnover-")){const population=await getCurrentRequirementPopulation({requirements:[row],sourceRefs:[row.sourceRef]});return population.decisions.find(decision=>decision.requirement.id===id)?.requirement||row;}return applyRequirementLifecycle(row,await getRequirementLifecycleControl(id));}


export async function reconcileRequirementsWithReadiness(){return measureActionPhase("reconciliation",()=>reconcileRequirementsWithReadinessUntimed());}
