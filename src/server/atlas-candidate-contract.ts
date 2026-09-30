import "server-only";
import {createHash} from "node:crypto";
import {createPhysicsLearningCandidate,stablePhysicsLearningValue,type PhysicsLearningCandidate} from "@/domain/house-physics-learning";
import type {AtlasGovernedReasoning} from "@/domain/atlas-physics-reasoning";
import type {NewPhysicsLearningCandidateInput} from "@/server/house-physics-learning-store";
import {physicsLearningCandidateFingerprint} from "@/server/house-physics-learning-store";

export const candidateReviewDomains=["missingEvidence","alternatives","confounders","missingVariables","counterexamples","selectionBias","survivorshipBias","temporalStability","sourceCompleteness","independence"] as const;
export type CandidateReviewDomain=typeof candidateReviewDomains[number];
export const candidateReviewStatuses=["FINDINGS","NONE_FOUND","UNKNOWN","NOT_EVALUATED"] as const;
export type CandidateReview={status:typeof candidateReviewStatuses[number];claimIndexes:number[];findingObligationIds:string[]};
export type CandidateReviews=Record<CandidateReviewDomain,CandidateReview>;
export type PersistableLearningCandidate={input:NewPhysicsLearningCandidateInput;candidate:PhysicsLearningCandidate;proposalPayload:Record<string,unknown>;reviews:CandidateReviews;validatedAnalysis:AtlasGovernedReasoning;seal:string};
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==="object"&&!Array.isArray(value);
const fail=(domain:string)=>{throw new Error(`Candidate review ${domain} is incomplete or invalid; analysis is not SAVE_READY.`)};

// The model only labels review meaning and references already-validated prose.
// No additional model prose or evidence is introduced during normalization.
export function candidateReviewSchema(){
 const review={type:"object",properties:{status:{type:"string",enum:candidateReviewStatuses},claimIndexes:{type:"array",items:{type:"integer"}},findingObligationIds:{type:"array",items:{type:"string"}}},required:["status","claimIndexes","findingObligationIds"],additionalProperties:false};
 return{type:"object",properties:Object.fromEntries(candidateReviewDomains.map(domain=>[domain,review])),required:[...candidateReviewDomains],additionalProperties:false};
}

export function normalizeCandidateReviews(value:unknown,reasoning:AtlasGovernedReasoning):{reviews:CandidateReviews;text:Record<CandidateReviewDomain,string[]>}{
 if(!record(value)||Object.keys(value).sort().join()!==[...candidateReviewDomains].sort().join())fail("set");
 const reviews={} as CandidateReviews,text={} as Record<CandidateReviewDomain,string[]>;
 for(const domain of candidateReviewDomains){
  const raw=(value as Record<string,unknown>)[domain];
  if(!record(raw)||Object.keys(raw).sort().join()!==["status","claimIndexes","findingObligationIds"].sort().join()||!candidateReviewStatuses.includes(raw.status as CandidateReview["status"])||!Array.isArray(raw.claimIndexes)||!Array.isArray(raw.findingObligationIds))fail(domain);
  const review=raw as unknown as CandidateReview;
  if(review.status==="NOT_EVALUATED")fail(domain);
  if(!review.claimIndexes.every(index=>Number.isInteger(index)&&index>=0&&index<reasoning.claims.length)||new Set(review.claimIndexes).size!==review.claimIndexes.length||!review.findingObligationIds.every(id=>typeof id==="string"&&reasoning.requiredFindings.some(finding=>finding.obligationId===id))||new Set(review.findingObligationIds).size!==review.findingObligationIds.length)fail(domain);
  const material=[...review.claimIndexes.map(index=>reasoning.claims[index]),...review.findingObligationIds.map(id=>reasoning.requiredFindings.find(finding=>finding.obligationId===id)!)];
  if(review.status==="NONE_FOUND"){
   if(material.length)fail(domain);
   text[domain]=[`NONE_FOUND: ${domain} was evaluated; none were found in the bounded governed input. This does not establish absence outside that input.`];
  }else{
   if(!material.length||material.some(claim=>!claim.statement.trim()))fail(domain);
   if(review.status==="UNKNOWN"&&material.some(claim=>claim.kind!=="UNCERTAINTY"&&claim.kind!=="MISSING_INFORMATION"))fail(domain);
   text[domain]=material.map(claim=>`${review.status}: ${claim.statement}`);
  }
  reviews[domain]=structuredClone(review);
 }
 return{reviews,text};
}

export function persistableCandidateSeal(value:Omit<PersistableLearningCandidate,"seal">){return createHash("sha256").update(stablePhysicsLearningValue(value)).digest("hex")}
export function sealPersistableCandidate(value:Omit<PersistableLearningCandidate,"seal">):PersistableLearningCandidate{return{...structuredClone(value),seal:persistableCandidateSeal(value)}}
export function assertPersistableCandidate(value:unknown):asserts value is PersistableLearningCandidate{
 if(!record(value)||Object.keys(value).sort().join()!==["input","candidate","proposalPayload","reviews","validatedAnalysis","seal"].sort().join()||!record(value.input)||!record(value.candidate)||!record(value.proposalPayload)||!record(value.validatedAnalysis)||typeof value.seal!=="string")throw new Error("Learning Candidate is not SAVE_READY.");
 const {seal,...payload}=value as unknown as PersistableLearningCandidate;
 if(persistableCandidateSeal(payload)!==seal)throw new Error("Learning Candidate SAVE_READY payload integrity changed.");
 const checked=createPhysicsLearningCandidate({...payload.input,candidateFingerprint:physicsLearningCandidateFingerprint(payload.input)});
 if(stablePhysicsLearningValue(checked)!==stablePhysicsLearningValue(payload.candidate))throw new Error("Learning Candidate frozen D1 payload changed.");
}

// Full normalized input, including ID/time, is frozen before Save. Final D1
// validation may reject a changed source; it never supplies missing reviews.
export function candidateToPersistableInput(candidate:PhysicsLearningCandidate):NewPhysicsLearningCandidateInput{
 return{id:candidate.id,propertyId:candidate.propertyId,proposedAction:candidate.proposedAction,targetPropositionId:candidate.targetPropositionId,targetVersionId:candidate.targetVersionId,proposedStatement:candidate.proposedStatement,proposedConditions:candidate.proposedConditions,proposedConfidence:candidate.proposedConfidence,proposedStatus:candidate.proposedStatus,sourceCutoff:candidate.sourceCutoff,sourceFingerprint:candidate.sourceFingerprint,observationWindow:candidate.observationWindow,patternClassification:candidate.patternClassification,supportingEvidenceReferences:candidate.supportingEvidenceReferences,contradictingEvidenceReferences:candidate.contradictingEvidenceReferences,ambiguousEvidenceReferences:candidate.ambiguousEvidenceReferences,missingEvidence:candidate.missingEvidence,alternativeExplanations:candidate.alternativeExplanations,counterexampleReview:candidate.counterexampleReview,confounders:candidate.confounders,missingVariables:candidate.missingVariables,selectionBiasReview:candidate.selectionBiasReview,survivorshipBiasReview:candidate.survivorshipBiasReview,temporalStabilityReview:candidate.temporalStabilityReview,sourceCompletenessReview:candidate.sourceCompletenessReview,causalState:candidate.causalState,proposalReason:candidate.proposalReason,proposerType:candidate.proposerType,proposerActorId:candidate.proposerActorId,atlasAnalysis:candidate.atlasAnalysis,atlasCritique:candidate.atlasCritique,reviewState:candidate.reviewState as "PROPOSED",actor:{id:candidate.createdBy,name:candidate.createdByName,role:candidate.createdByRole},at:candidate.createdAt};
}
