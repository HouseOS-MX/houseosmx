import type {HumanAttributed} from './human-attribution';
export type RequirementSource="TASK"|"EXCEPTION"|"GUEST"|"HOUSEKEEPING"|"EVENT"|"MAINTENANCE"|"HANDOVER"|"STANDARD"|"SYSTEM"|"CLOUDBEDS";
export type RequirementPriority="CRITICAL"|"HIGH"|"NORMAL"|"LOW";
export type RequirementStatus="OPEN"|"ASSIGNED"|"IN_PROGRESS"|"WAITING_EVIDENCE"|"WAITING_VERIFICATION"|"WAITING_DEPENDENCY"|"VERIFIED"|"REJECTED"|"BLOCKED"|"DEFERRED"|"DISPUTED"|"CANCELLED"|"SUPERSEDED";
export type RequirementSubjectType="ROOM"|"BED"|"RESERVATION"|"GUEST_CASE"|"EVENT"|"MAINTENANCE"|"HANDOVER"|"TASK"|"HOUSE"|"OTHER";
export type RequirementPolicySource="PUBLISHED_STANDARD"|"SOURCE_TRUTH"|"LEGACY_UNBOUND";
export type EscalationLevel="ATTENTION"|"MANAGER"|"GM"|"OWNER";

export interface RequirementEscalationStep{afterMinutes:number;level:EscalationLevel;notify:string[];}
export interface RequirementPolicySnapshot{
  guestOperationalHandoff?:{operationId:string;caseId:string};
  guestCaseReopenedAt?:string;
  guestCaseVersion?:number;
  guestCaseWorkEpoch?:number;
  creationIssue?:import("./requirement-readiness").RequirementCreationIssue;
  deadlineIssue?:import("./requirement-readiness").RequirementDeadlineIssue;
  source:RequirementPolicySource;
  standardId?:string;
  standardVersion?:number;
  standardTitle?:string;
  checklistId?:string;
  assignmentCapability?:string;
  automaticAssignment?:boolean;
  evidencePolicy:string[];
  verificationPolicy:string;
  independentVerification:boolean;
  deadlinePolicy:"SOURCE"|"FIXED_OFFSET"|"NONE";
  escalationPolicy:RequirementEscalationStep[];
  /** Current exact subjects for one governed aggregate obligation. */
  exceptionSubjects?:Array<{guestRef:string;reservationRefs:string[];state:"MISSING"|"CONFLICT"}>;
  conflictSubjects?:Array<{guestRef:string;reservationRefs:string[];state:"CONFLICT"}>;
  unknownPopulation?:number;
  countryCapture?:{eligible:number;fromNationality:number;fromResidence:number;unresolvedIdentities:number};
  signalKey?:string;
}
export interface RequirementVerification extends HumanAttributed{result:"VERIFIED"|"REJECTED";verifiedAt:string;verifiedBy?:string;verifiedByUserId?:string;verifierPersonId?:string;reason?:string;}
export interface Requirement{
  /** Read-model evidence only. Never persist a current-demand projection. */
  currentDemand?:{projectionOnly:true;storedStatus:RequirementStatus;sourceRef:string;unitId:string;workStatus:string;physicalExecutionBlocked:boolean;reason:string};
  id:string;key:string;propertyId:string;source:RequirementSource;sourceRef:string;subjectType:RequirementSubjectType;subjectId:string;observation:string;requiredOutcome:string;priority:RequirementPriority;status:RequirementStatus;ownerFunction:string;assignedPersonId?:string;deadline?:string;roomId?:string;guestCaseId?:string;eventId?:string;maintenanceId?:string;relatedRequirementIds?:string[];policy:RequirementPolicySnapshot;evidenceIds:string[];verification?:RequirementVerification;createdAt:string;updatedAt:string;satisfiedAt?:string;
}
export const terminalRequirementStatuses=new Set<RequirementStatus>(["VERIFIED","CANCELLED","SUPERSEDED"]);
export const activeRequirement=(requirement:Requirement)=>!terminalRequirementStatuses.has(requirement.status);
export function requirementKey(input:{propertyId:string;source:RequirementSource;sourceRef:string;subjectType:RequirementSubjectType;subjectId:string;standardId?:string;standardVersion?:number}){const standard=input.standardId||"unbound";return[input.propertyId,input.source,input.sourceRef,input.subjectType,input.subjectId,standard].join(":");}
export function mergeRequirement(existing:Requirement|undefined,next:Requirement):Requirement{
  if(!existing)return next;
  if(existing.policy.creationIssue)return existing; // Separate audited resolution is required; preserve historical timestamps.
  const guest=next.source==="GUEST"&&next.subjectType==="GUEST_CASE";
  if(guest&&(next.policy.guestCaseVersion??0)<(existing.policy.guestCaseVersion??0))return existing;
  const reassess=guest&&(next.policy.guestCaseWorkEpoch??0)>(existing.policy.guestCaseWorkEpoch??0);
  if(reassess)return{...existing,...next,id:existing.id,key:existing.key,createdAt:existing.createdAt,policy:{...existing.policy,guestCaseReopenedAt:next.policy.guestCaseReopenedAt,guestCaseVersion:next.policy.guestCaseVersion,guestCaseWorkEpoch:next.policy.guestCaseWorkEpoch},requiredOutcome:existing.policy.source==="PUBLISHED_STANDARD"?existing.requiredOutcome:next.requiredOutcome,ownerFunction:existing.policy.source==="PUBLISHED_STANDARD"?existing.ownerFunction:next.ownerFunction,evidenceIds:[...new Set([...existing.evidenceIds,...next.evidenceIds])],verification:next.verification,satisfiedAt:next.status==="VERIFIED"?next.satisfiedAt:undefined};
  if(terminalRequirementStatuses.has(existing.status)&&next.status!=="VERIFIED")return next.policy.deadlineIssue?{...existing,deadline:undefined,policy:{...existing.policy,deadlineIssue:next.policy.deadlineIssue}}:existing;
  const status=existing.status==="VERIFIED"?"VERIFIED":next.status;
  const issue=next.policy.deadlineIssue;
  const policy={...existing.policy,...(guest?{guestCaseVersion:next.policy.guestCaseVersion}:{}),deadlineIssue:issue};
  const deadline=issue?undefined:existing.policy.deadlinePolicy==="SOURCE"?next.deadline:existing.deadline;
  return{...existing,...next,id:existing.id,key:existing.key,createdAt:existing.createdAt,requiredOutcome:existing.requiredOutcome,ownerFunction:existing.ownerFunction,policy,deadline,status,assignedPersonId:existing.assignedPersonId||next.assignedPersonId,evidenceIds:[...new Set([...existing.evidenceIds,...next.evidenceIds])],relatedRequirementIds:[...new Set([...(existing.relatedRequirementIds||[]),...(next.relatedRequirementIds||[])])],verification:next.verification??existing.verification,satisfiedAt:next.satisfiedAt??existing.satisfiedAt,updatedAt:new Date().toISOString()};
}
