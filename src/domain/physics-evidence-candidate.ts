import type {PhysicsTruthValue} from "@/domain/house-physics";
import type {Requirement} from "@/domain/requirement";

export type PhysicsEvidenceCompleteness="COMPLETE"|"INCOMPLETE"|"CONFLICT"|"UNKNOWN";
export type PhysicsEvidenceVerificationState="VERIFIED"|"REJECTED"|"INCOMPLETE";

export type PhysicsEvidenceCandidate={
 evidenceId:string;
 propertyId:string;
 sourceType:"REQUIREMENT_VERIFICATION";
 source:"HOUSE_OS_REQUIREMENT";
 sourceRef:string;
 sourceTruth:PhysicsTruthValue;
 observedAt:string|null;
 scheduledAt:string|null;
 actualObservedAt:string|null;
 freshness:"ESTABLISHED"|"INCOMPLETE"|"CONFLICT"|"UNKNOWN";
 value:Record<string,unknown>;
 provenance:Record<string,unknown>;
 interventionRef:string|null;
 domain:string;
 subject:{type:string;id:string};
 verificationState:PhysicsEvidenceVerificationState;
 completeness:PhysicsEvidenceCompleteness;
 eligible:boolean;
};

const clean=(value:string)=>encodeURIComponent(value);
function completeness(requirement:Requirement):PhysicsEvidenceCompleteness{
 if(requirement.status==="DISPUTED")return "CONFLICT";
 if(requirement.policy.creationIssue||requirement.policy.deadlineIssue)return "INCOMPLETE";
 if(!requirement.verification?.verifiedAt)return "INCOMPLETE";
 return "COMPLETE";
}
function intervention(requirement:Requirement){return requirement.eventId||requirement.maintenanceId||requirement.guestCaseId||null}

/** A read-only projection over one canonical Requirement verification boundary. */
export function projectRequirementEvidenceCandidate(requirement:Requirement):PhysicsEvidenceCandidate{
 const state=completeness(requirement),verification=requirement.verification;
 const verificationState:PhysicsEvidenceVerificationState=verification?.result||"INCOMPLETE";
 const sourceTruth:PhysicsTruthValue=verification?.result==="VERIFIED"?{kind:"BOOLEAN",value:true}:verification?.result==="REJECTED"?{kind:"BOOLEAN",value:false}:{kind:"UNKNOWN"};
 const boundary=verification?.verifiedAt||requirement.updatedAt;
 const evidenceId=`requirement:${clean(requirement.propertyId)}:${clean(requirement.id)}:verification:${clean(boundary)}:${verificationState}`;
 const standard=requirement.policy.standardId?{id:requirement.policy.standardId,version:requirement.policy.standardVersion??null,title:requirement.policy.standardTitle??null}:null;
 const value={
  requirementId:requirement.id,requirementKey:requirement.key,status:requirement.status,observation:requirement.observation,
  requiredOutcome:requirement.requiredOutcome,priority:requirement.priority,ownerFunction:requirement.ownerFunction,
  subjectType:requirement.subjectType,subjectId:requirement.subjectId,source:requirement.source,sourceRef:requirement.sourceRef,
  verification:verification?{...verification}:null,standard,signalKey:requirement.policy.signalKey??null,
  evidenceIds:[...requirement.evidenceIds],relatedRequirementIds:[...(requirement.relatedRequirementIds||[])],
 };
 const provenance={
  canonicalStore:"houseos_requirements",canonicalModule:"src/server/binding-store.ts",requirementId:requirement.id,
  requirementKey:requirement.key,sourceRowUpdatedAt:requirement.updatedAt,sourceCreatedAt:requirement.createdAt,
  policySource:requirement.policy.source,standard,signalKey:requirement.policy.signalKey??null,
  evidenceIds:[...requirement.evidenceIds],verificationPolicy:requirement.policy.verificationPolicy,
  independentlyVerified:requirement.policy.independentVerification,completeness:state,
 };
 return{
  evidenceId,propertyId:requirement.propertyId,sourceType:"REQUIREMENT_VERIFICATION",source:"HOUSE_OS_REQUIREMENT",
  sourceRef:`requirement:${requirement.id}`,sourceTruth,observedAt:requirement.satisfiedAt||verification?.verifiedAt||requirement.updatedAt,
  scheduledAt:requirement.deadline||null,actualObservedAt:verification?.verifiedAt||null,
  freshness:state==="COMPLETE"?"ESTABLISHED":state, value,provenance,interventionRef:intervention(requirement),
  domain:requirement.ownerFunction,subject:{type:requirement.subjectType,id:requirement.subjectId},verificationState,
  completeness:state,eligible:state==="COMPLETE"&&Boolean(verification),
 };
}

export function eligibleRequirementEvidence(requirements:Requirement[]){
 return requirements.map(projectRequirementEvidenceCandidate).filter(item=>item.eligible).sort((a,b)=>(b.actualObservedAt||b.observedAt||"").localeCompare(a.actualObservedAt||a.observedAt||"")||a.evidenceId.localeCompare(b.evidenceId));
}
