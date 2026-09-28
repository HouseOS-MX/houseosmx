import type {PhysicsActor,PhysicsConfidence,PhysicsStatus} from "@/domain/house-physics";

export const physicsLearningActions=["NEW","REVISE","CHALLENGE","RETIRE","NO_CHANGE"] as const;
export const physicsLearningStates=["DETECTED","PROPOSED","UNDER_REVIEW","APPROVED_FOR_DRAFT","REJECTED","WITHDRAWN"] as const;
export const physicsLearningCausalStates=["NON_CAUSAL","NOT_ESTABLISHED"] as const;
export const physicsLearningPatternClasses=["ONE_EVENT","REPEATED_PATTERN","ROBUST_OPERATIONAL_RELATIONSHIP"] as const;
export const physicsLearningProposerTypes=["HUMAN","ATLAS_ANALYSIS"] as const;

export type PhysicsLearningAction=typeof physicsLearningActions[number];
export type PhysicsLearningState=typeof physicsLearningStates[number];
export type PhysicsLearningCausalState=typeof physicsLearningCausalStates[number];
export type PhysicsLearningPatternClass=typeof physicsLearningPatternClasses[number];
export type PhysicsLearningProposerType=typeof physicsLearningProposerTypes[number];
export type PhysicsLearningEventType="CREATED"|"REVIEW_STARTED"|"APPROVED_FOR_DRAFT"|"REJECTED"|"WITHDRAWN"|"DRAFT_CREATED";

export type PhysicsLearningEvidenceReference={
 canonicalType:"PHYSICS_EVIDENCE_CLASSIFICATION";
 classificationId:string;
 propertyId:string;
};

export type PhysicsLearningCandidate={
 id:string;propertyId:string;proposedAction:PhysicsLearningAction;
 targetPropositionId:string|null;targetVersionId:string|null;
 proposedStatement:string|null;proposedConditions:Record<string,unknown>;proposedConfidence:PhysicsConfidence|null;proposedStatus:PhysicsStatus|null;
 sourceCutoff:string;sourceFingerprint:string;candidateFingerprint:string;
 observationWindow:{from:string;to:string};patternClassification:PhysicsLearningPatternClass;
 supportingEvidenceReferences:PhysicsLearningEvidenceReference[];contradictingEvidenceReferences:PhysicsLearningEvidenceReference[];ambiguousEvidenceReferences:PhysicsLearningEvidenceReference[];
 missingEvidence:string[];alternativeExplanations:string[];counterexampleReview:string;confounders:string[];missingVariables:string[];
 selectionBiasReview:string;survivorshipBiasReview:string;temporalStabilityReview:string;sourceCompletenessReview:string;
 causalState:PhysicsLearningCausalState;proposalReason:string;
 proposerType:PhysicsLearningProposerType;proposerActorId:string|null;atlasAnalysis:string|null;atlasCritique:string|null;
 reviewState:PhysicsLearningState;reviewerActorId:string|null;reviewerActorName:string|null;reviewerActorRole:string|null;reviewDecisionReason:string|null;reviewedAt:string|null;
 resultingDraftVersionId:string|null;createdBy:string;createdByName:string;createdByRole:string;createdAt:string;updatedAt:string;
};

export type PhysicsLearningCandidateEvent={
 id:string;candidateId:string;propertyId:string;eventType:PhysicsLearningEventType;priorState:PhysicsLearningState|null;resultingState:PhysicsLearningState;
 actorId:string;actorName:string;actorRole:string;occurredAt:string;rationale:string;metadata:Record<string,unknown>;
};

export type CreatePhysicsLearningCandidateInput={
 id?:string;propertyId:string;proposedAction:PhysicsLearningAction;targetPropositionId?:string|null;targetVersionId?:string|null;
 proposedStatement?:string|null;proposedConditions?:Record<string,unknown>;proposedConfidence?:PhysicsConfidence|null;proposedStatus?:PhysicsStatus|null;
 sourceCutoff:string;sourceFingerprint:string;candidateFingerprint:string;observationWindow:{from:string;to:string};patternClassification:PhysicsLearningPatternClass;
 supportingEvidenceReferences?:PhysicsLearningEvidenceReference[];contradictingEvidenceReferences?:PhysicsLearningEvidenceReference[];ambiguousEvidenceReferences?:PhysicsLearningEvidenceReference[];
 missingEvidence?:string[];alternativeExplanations?:string[];counterexampleReview:string;confounders?:string[];missingVariables?:string[];
 selectionBiasReview:string;survivorshipBiasReview:string;temporalStabilityReview:string;sourceCompletenessReview:string;
 causalState:PhysicsLearningCausalState;proposalReason:string;proposerType:PhysicsLearningProposerType;proposerActorId?:string|null;
 atlasAnalysis?:string|null;atlasCritique?:string|null;reviewState?:"DETECTED"|"PROPOSED";actor:PhysicsActor;at?:string;
};

const clean=(value:unknown)=>typeof value==="string"?value.trim():"";
const required=(value:unknown,label:string)=>{const result=clean(value);if(!result)throw new Error(`${label} is required.`);return result};
const iso=(value:unknown,label:string)=>{const result=required(value,label);if(!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(result)||!Number.isFinite(Date.parse(result)))throw new Error(`${label} must be an ISO 8601 timestamp with timezone.`);return new Date(result).toISOString()};
const strings=(values:unknown[]|undefined)=>[...new Set((values||[]).map(clean).filter(Boolean))];
const evidence=(values:PhysicsLearningEvidenceReference[]|undefined,propertyId:string)=>{
 const seen=new Set<string>();
 return(values||[]).map((item)=>{
  if(item.canonicalType!=="PHYSICS_EVIDENCE_CLASSIFICATION")throw new Error("Candidate evidence must reference the canonical Physics evidence store.");
  const classificationId=required(item.classificationId,"Evidence classification ID"),referenceProperty=required(item.propertyId,"Evidence property");
  if(referenceProperty!==propertyId)throw new Error("Candidate evidence must belong to the candidate property.");
  if(seen.has(classificationId))throw new Error("Candidate evidence references must be unique within each relation.");
  seen.add(classificationId);return{canonicalType:item.canonicalType,classificationId,propertyId:referenceProperty};
 });
};
const targetRequired=new Set<PhysicsLearningAction>(["REVISE","CHALLENGE","RETIRE","NO_CHANGE"]);
const statementRequired=new Set<PhysicsLearningAction>(["NEW","REVISE","CHALLENGE"]);
export const openPhysicsLearningStates=new Set<PhysicsLearningState>(["DETECTED","PROPOSED","UNDER_REVIEW"]);

export function stablePhysicsLearningValue(value:unknown):string{
 if(Array.isArray(value))return`[${value.map(stablePhysicsLearningValue).join(",")}]`;
 if(value&&typeof value==="object")return`{${Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>`${JSON.stringify(key)}:${stablePhysicsLearningValue(item)}`).join(",")}}`;
 return JSON.stringify(value);
}

export function physicsLearningCandidateIdentity(input:Omit<CreatePhysicsLearningCandidateInput,"candidateFingerprint"|"actor">){
 return stablePhysicsLearningValue({
  propertyId:clean(input.propertyId),proposedAction:input.proposedAction,targetPropositionId:clean(input.targetPropositionId)||null,targetVersionId:clean(input.targetVersionId)||null,
  proposedStatement:clean(input.proposedStatement).replace(/\s+/g," ").toLowerCase()||null,proposedConditions:input.proposedConditions||{},
  sourceCutoff:iso(input.sourceCutoff,"Source cutoff"),sourceFingerprint:clean(input.sourceFingerprint),
 });
}

export function createPhysicsLearningCandidate(input:CreatePhysicsLearningCandidateInput):PhysicsLearningCandidate{
 const propertyId=required(input.propertyId,"Property"),action=input.proposedAction;
 if(!physicsLearningActions.includes(action))throw new Error("Candidate proposed action is invalid.");
 const targetPropositionId=clean(input.targetPropositionId)||null,targetVersionId=clean(input.targetVersionId)||null;
 if(action==="NEW"&&(targetPropositionId||targetVersionId))throw new Error("A NEW candidate cannot target existing Physics.");
 if(targetRequired.has(action)&&(!targetPropositionId||!targetVersionId))throw new Error(`${action} candidates require an exact target proposition and version.`);
 const proposedStatement=clean(input.proposedStatement)||null;
 if(statementRequired.has(action)&&!proposedStatement)throw new Error(`${action} candidates require a proposed statement.`);
 if(!physicsLearningCausalStates.includes(input.causalState))throw new Error("Candidate causality must remain NON_CAUSAL or NOT_ESTABLISHED.");
 if(!physicsLearningPatternClasses.includes(input.patternClassification))throw new Error("Pattern classification is invalid.");
 if(!physicsLearningProposerTypes.includes(input.proposerType))throw new Error("Candidate proposer type is invalid.");
 const supporting=evidence(input.supportingEvidenceReferences,propertyId),contradicting=evidence(input.contradictingEvidenceReferences,propertyId),ambiguous=evidence(input.ambiguousEvidenceReferences,propertyId);
 const all=[...supporting,...contradicting,...ambiguous],unique=new Set(all.map(item=>item.classificationId));
 if(!all.length)throw new Error("A learning candidate requires at least one canonical evidence reference.");
 if(unique.size!==all.length)throw new Error("A canonical evidence classification cannot occupy more than one evidence relation.");
 const from=iso(input.observationWindow?.from,"Observation window start"),to=iso(input.observationWindow?.to,"Observation window end");
 if(Date.parse(from)>Date.parse(to))throw new Error("Observation window start must not follow its end.");
 const sourceCutoff=iso(input.sourceCutoff,"Source cutoff");
 if(Date.parse(to)>Date.parse(sourceCutoff))throw new Error("Observation evidence cannot occur after the source cutoff.");
 const reviewState=input.reviewState||"PROPOSED";
 if(reviewState!=="DETECTED"&&reviewState!=="PROPOSED")throw new Error("A candidate may only be created as DETECTED or PROPOSED.");
 const at=input.at?iso(input.at,"Creation time"):new Date().toISOString();
 return{
  id:input.id||crypto.randomUUID(),propertyId,proposedAction:action,targetPropositionId,targetVersionId,proposedStatement,proposedConditions:input.proposedConditions||{},
  proposedConfidence:input.proposedConfidence||null,proposedStatus:input.proposedStatus||null,sourceCutoff,sourceFingerprint:required(input.sourceFingerprint,"Source fingerprint"),candidateFingerprint:required(input.candidateFingerprint,"Candidate fingerprint"),
  observationWindow:{from,to},patternClassification:input.patternClassification,supportingEvidenceReferences:supporting,contradictingEvidenceReferences:contradicting,ambiguousEvidenceReferences:ambiguous,
  missingEvidence:strings(input.missingEvidence),alternativeExplanations:strings(input.alternativeExplanations),counterexampleReview:required(input.counterexampleReview,"Counterexample review"),
  confounders:strings(input.confounders),missingVariables:strings(input.missingVariables),selectionBiasReview:required(input.selectionBiasReview,"Selection-bias review"),
  survivorshipBiasReview:required(input.survivorshipBiasReview,"Survivorship-bias review"),temporalStabilityReview:required(input.temporalStabilityReview,"Temporal-stability review"),
  sourceCompletenessReview:required(input.sourceCompletenessReview,"Source-completeness review"),causalState:input.causalState,proposalReason:required(input.proposalReason,"Proposal reason"),
  proposerType:input.proposerType,proposerActorId:clean(input.proposerActorId)||null,atlasAnalysis:clean(input.atlasAnalysis)||null,atlasCritique:clean(input.atlasCritique)||null,
  reviewState,reviewerActorId:null,reviewerActorName:null,reviewerActorRole:null,reviewDecisionReason:null,reviewedAt:null,resultingDraftVersionId:null,
  createdBy:input.actor.id,createdByName:input.actor.name,createdByRole:input.actor.role,createdAt:at,updatedAt:at,
 };
}

const transitions:Record<PhysicsLearningState,PhysicsLearningState[]>={
 DETECTED:["PROPOSED","WITHDRAWN"],PROPOSED:["UNDER_REVIEW","WITHDRAWN"],UNDER_REVIEW:["APPROVED_FOR_DRAFT","REJECTED","WITHDRAWN"],APPROVED_FOR_DRAFT:[],REJECTED:[],WITHDRAWN:[],
};

export function transitionPhysicsLearningCandidate(candidate:PhysicsLearningCandidate,next:PhysicsLearningState,actor:PhysicsActor,rationale:string,at?:string){
 if(!transitions[candidate.reviewState].includes(next))throw new Error(`Candidate transition ${candidate.reviewState} → ${next} is not allowed.`);
 const reviewedAt=at?iso(at,"Review time"):new Date().toISOString();
 return{...candidate,reviewState:next,reviewerActorId:actor.id,reviewerActorName:actor.name,reviewerActorRole:actor.role,reviewDecisionReason:required(rationale,"Review rationale"),reviewedAt,updatedAt:reviewedAt};
}

export function candidateEventType(prior:PhysicsLearningState|null,resulting:PhysicsLearningState):PhysicsLearningEventType{
 if(prior===null)return"CREATED";
 if(resulting==="UNDER_REVIEW")return"REVIEW_STARTED";
 if(resulting==="APPROVED_FOR_DRAFT")return"APPROVED_FOR_DRAFT";
 if(resulting==="REJECTED")return"REJECTED";
 if(resulting==="WITHDRAWN")return"WITHDRAWN";
 throw new Error(`No event type exists for ${prior} → ${resulting}.`);
}
