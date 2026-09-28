import "server-only";
import {createHash} from "node:crypto";
import {openPhysicsLearningStates,stablePhysicsLearningValue,type PhysicsLearningAction,type PhysicsLearningCausalState,type PhysicsLearningEvidenceReference,type PhysicsLearningPatternClass} from "@/domain/house-physics-learning";
import type {PhysicsActor,PhysicsConfidence,PhysicsStatus} from "@/domain/house-physics";
import {createLearningCandidate,listLearningCandidates,physicsLearningCandidateFingerprint,type NewPhysicsLearningCandidateInput} from "@/server/house-physics-learning-store";
import {listPhysicsRegistry} from "@/server/house-physics-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const clean=(value:unknown)=>typeof value==="string"?value.trim():"";
const object=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const strings=(value:unknown)=>Array.isArray(value)?value.map(clean).filter(Boolean):[];
const required=(value:unknown,label:string)=>{const result=clean(value);if(!result)throw new Error(`${label} is required.`);return result};
const optional=(value:unknown)=>clean(value)||null;
const enumValue=<T extends readonly string[]>(value:unknown,values:T,label:string)=>{if(typeof value!=="string"||!values.includes(value))throw new Error(`${label} is invalid.`);return value as T[number]};
const actions=["NEW","REVISE","CHALLENGE","RETIRE","NO_CHANGE"] as const;
const patterns=["ONE_EVENT","REPEATED_PATTERN","ROBUST_OPERATIONAL_RELATIONSHIP"] as const;
const causalStates=["NON_CAUSAL","NOT_ESTABLISHED"] as const;
const confidence=["UNESTABLISHED","EMERGING","SUPPORTED","STRONG"] as const;
const statuses=["PROPOSED","TESTING","SUPPORTED","CONTESTED","RETIRED"] as const;

export type AtlasLearningCandidateContext={actor:PhysicsActor;canPropose:boolean;explicitPersistenceIntent:boolean;contextInspected:boolean;sourceCutoff?:string|null;sourceFingerprint?:string|null};

export function isLearningCandidateRequest(message:string){return /\b(?:learning candidate|learn(?:ing)? something|pattern|challenge (?:the )?(?:house )?physics|physics applicability)\b/i.test(message)}
export function hasExplicitLearningCandidatePersistenceIntent(message:string){
 return /\b(?:save|submit|persist|record|create|propose)\b[\s\S]{0,100}\b(?:physics\s+)?learning candidate\b/i.test(message)
  ||/\b(?:physics\s+)?learning candidate\b[\s\S]{0,100}\b(?:save|submit|persist|record|create|propose)\b/i.test(message);
}

export async function inspectLearningCandidateContext(args:Record<string,unknown>){
 const query=clean(args.query).toLowerCase(),targetPropositionId=clean(args.target_proposition_id),targetVersionId=clean(args.target_version_id);
 const [registry,candidates]=await Promise.all([listPhysicsRegistry(PROPERTY_ID),listLearningCandidates(PROPERTY_ID)]);
 const relevant=registry.filter(entry=>{
  if(targetPropositionId&&entry.propositionId===targetPropositionId)return true;
  if(targetVersionId&&entry.versions.some(version=>version.id===targetVersionId))return true;
  if(!query)return true;
  return[entry.propositionId,entry.propositionKey,entry.current.title,entry.current.statement].some(value=>value.toLowerCase().includes(query));
 });
 const publishedPhysics=relevant.map(entry=>({
   propositionId:entry.propositionId,propositionKey:entry.propositionKey,
   current:{id:entry.current.id,version:entry.current.version,governanceState:entry.current.governanceState,status:entry.current.status,confidence:entry.current.confidence,statement:entry.current.statement,conditions:entry.current.conditions,publishedAt:entry.current.publishedAt,causalConclusion:false},
   evidence:entry.classifications.map(item=>({classificationId:item.id,evidenceId:item.evidenceId,relation:item.relation,sourceType:item.sourceType,sourceRef:item.sourceRef,sourceTruth:item.sourceTruth,freshness:item.freshness,classifiedAt:item.classifiedAt,supersedesClassificationId:item.supersedesClassificationId,causalConclusion:false})),
  })),openCandidates=candidates.filter(candidate=>openPhysicsLearningStates.has(candidate.reviewState)).map(candidate=>({id:candidate.id,reviewState:candidate.reviewState,proposedAction:candidate.proposedAction,targetPropositionId:candidate.targetPropositionId,targetVersionId:candidate.targetVersionId,sourceFingerprint:candidate.sourceFingerprint,candidateFingerprint:candidate.candidateFingerprint,evidenceClassificationIds:[...candidate.supportingEvidenceReferences,...candidate.contradictingEvidenceReferences,...candidate.ambiguousEvidenceReferences].map(item=>item.classificationId)}));
 const sourceTimes=publishedPhysics.flatMap(entry=>[entry.current.publishedAt,...entry.evidence.map(item=>item.classifiedAt)]).filter((value):value is string=>typeof value==="string"&&Number.isFinite(Date.parse(value)));
 const sourceCutoff=sourceTimes.length?new Date(Math.max(...sourceTimes.map(value=>Date.parse(value)))).toISOString():new Date().toISOString();
 const sourceFingerprint=createHash("sha256").update(stablePhysicsLearningValue({propertyId:PROPERTY_ID,targetPropositionId,targetVersionId,publishedPhysics})).digest("hex");
 return{
  propertyId:PROPERTY_ID,sourceCutoff,sourceFingerprint,publishedPhysics,openCandidates,
  evidencePolicy:{canonicalType:"PHYSICS_EVIDENCE_CLASSIFICATION",privateMemoryAllowed:false,conversationStatementsAllowed:false,atlasStatementsAllowed:false},
  causalityAllowed:["NON_CAUSAL","NOT_ESTABLISHED"],
  independencePolicy:"Repeated observations are not independent unless canonical provenance establishes independence.",
 };
}

function evidence(value:unknown):PhysicsLearningEvidenceReference[]{return strings(value).map(classificationId=>({canonicalType:"PHYSICS_EVIDENCE_CLASSIFICATION",classificationId,propertyId:PROPERTY_ID}))}
function materiallyDifferentEvidence(candidate:{supportingEvidenceReferences:PhysicsLearningEvidenceReference[];contradictingEvidenceReferences:PhysicsLearningEvidenceReference[];ambiguousEvidenceReferences:PhysicsLearningEvidenceReference[]},input:{supportingEvidenceReferences:PhysicsLearningEvidenceReference[];contradictingEvidenceReferences:PhysicsLearningEvidenceReference[];ambiguousEvidenceReferences:PhysicsLearningEvidenceReference[]}){
 const ids=(values:PhysicsLearningEvidenceReference[])=>values.map(item=>item.classificationId).sort().join("|");
 return ids(candidate.supportingEvidenceReferences)!==ids(input.supportingEvidenceReferences)||ids(candidate.contradictingEvidenceReferences)!==ids(input.contradictingEvidenceReferences)||ids(candidate.ambiguousEvidenceReferences)!==ids(input.ambiguousEvidenceReferences);
}

export async function proposePhysicsLearningCandidateFromAtlas(args:Record<string,unknown>,context:AtlasLearningCandidateContext){
 if(!context.explicitPersistenceIntent)throw new Error("Learning Candidate persistence requires explicit user intent.");
 if(!context.canPropose)throw new Error("Permission required: PHYSICS_PROPOSE.");
 if(!context.contextInspected)throw new Error("Learning Candidate context must be inspected before persistence.");
 const inspectedSourceCutoff=required(context.sourceCutoff,"Inspected source cutoff"),inspectedSourceFingerprint=required(context.sourceFingerprint,"Inspected source fingerprint");
 if(required(args.source_cutoff,"Source cutoff")!==inspectedSourceCutoff||required(args.source_fingerprint,"Source fingerprint")!==inspectedSourceFingerprint)throw new Error("Learning Candidate source basis does not match the inspected context.");
 const observation=object(args.observation_window),conditions=object(args.proposed_conditions);
 const contradictionReview=required(args.contradiction_review,"Contradiction review"),ambiguityReview=required(args.ambiguity_review,"Ambiguity review"),independenceReview=required(args.independence_review,"Observation-independence review");
 const atlasAnalysis=required(args.atlas_analysis,"Atlas analysis"),critic=required(args.atlas_critique,"Atlas critique");
 const supportingEvidenceReferences=evidence(args.supporting_evidence_classification_ids),contradictingEvidenceReferences=evidence(args.contradicting_evidence_classification_ids),ambiguousEvidenceReferences=evidence(args.ambiguous_evidence_classification_ids),missingEvidence=strings(args.missing_evidence),alternativeExplanations=strings(args.alternative_explanations),confounders=strings(args.confounders),missingVariables=strings(args.missing_variables);
 if(!supportingEvidenceReferences.length)throw new Error("At least one supporting canonical evidence classification is required.");
 if(!missingEvidence.length)throw new Error("Missing evidence review must record at least one finding or an explicit none-found result.");
 if(!alternativeExplanations.length)throw new Error("Alternative-explanation review must record at least one finding or an explicit none-found result.");
 if(!confounders.length)throw new Error("Confounder review must record at least one finding or an explicit none-found result.");
 if(!missingVariables.length)throw new Error("Missing-variable review must record at least one finding or an explicit none-found result.");
 const input:NewPhysicsLearningCandidateInput={
  propertyId:PROPERTY_ID,proposedAction:enumValue(args.proposed_action,actions,"Proposed action") as PhysicsLearningAction,
  targetPropositionId:optional(args.target_proposition_id),targetVersionId:optional(args.target_version_id),proposedStatement:optional(args.proposed_statement),proposedConditions:conditions,
  proposedConfidence:args.proposed_confidence?enumValue(args.proposed_confidence,confidence,"Proposed confidence") as PhysicsConfidence:null,
  proposedStatus:args.proposed_status?enumValue(args.proposed_status,statuses,"Proposed status") as PhysicsStatus:null,
  sourceCutoff:inspectedSourceCutoff,sourceFingerprint:inspectedSourceFingerprint,
  observationWindow:{from:required(observation.from,"Observation window start"),to:required(observation.to,"Observation window end")},
  patternClassification:enumValue(args.pattern_classification,patterns,"Pattern classification") as PhysicsLearningPatternClass,
  supportingEvidenceReferences,contradictingEvidenceReferences,ambiguousEvidenceReferences,
  missingEvidence,alternativeExplanations,counterexampleReview:required(args.counterexample_review,"Counterexample review"),
  confounders,missingVariables,selectionBiasReview:required(args.selection_bias_review,"Selection-bias review"),survivorshipBiasReview:required(args.survivorship_bias_review,"Survivorship-bias review"),
  temporalStabilityReview:required(args.temporal_stability_review,"Temporal-stability review"),sourceCompletenessReview:required(args.source_completeness_review,"Source-completeness review"),
  causalState:enumValue(args.causal_state,causalStates,"Causal state") as PhysicsLearningCausalState,proposalReason:required(args.proposal_reason,"Proposal reason"),proposerType:"ATLAS_ANALYSIS",proposerActorId:context.actor.id,
  atlasAnalysis,atlasCritique:[critic,`Contradiction review: ${contradictionReview}`,`Ambiguity review: ${ambiguityReview}`,`Observation-independence review: ${independenceReview}`].join("\n"),reviewState:"PROPOSED",actor:context.actor,
 };
 const candidateFingerprint=physicsLearningCandidateFingerprint((({actor:_,...value})=>value)(input));
 const existing=(await listLearningCandidates(PROPERTY_ID)).find(candidate=>candidate.candidateFingerprint===candidateFingerprint&&openPhysicsLearningStates.has(candidate.reviewState));
 if(existing)return{created:false,duplicate:true,existingCandidate:{id:existing.id,reviewState:existing.reviewState,proposedAction:existing.proposedAction,targetPropositionId:existing.targetPropositionId,targetVersionId:existing.targetVersionId},materialEvidenceChange:materiallyDifferentEvidence(existing,{supportingEvidenceReferences:input.supportingEvidenceReferences||[],contradictingEvidenceReferences:input.contradictingEvidenceReferences||[],ambiguousEvidenceReferences:input.ambiguousEvidenceReferences||[]}),message:"An equivalent open Learning Candidate already exists. House Physics is unchanged."};
 const candidate=await createLearningCandidate(input);
 return{created:true,duplicate:false,candidate:{id:candidate.id,action:candidate.proposedAction,targetPropositionId:candidate.targetPropositionId,targetVersionId:candidate.targetVersionId,reviewState:candidate.reviewState,evidence:{supporting:candidate.supportingEvidenceReferences.map(item=>item.classificationId),contradicting:candidate.contradictingEvidenceReferences.map(item=>item.classificationId),ambiguous:candidate.ambiguousEvidenceReferences.map(item=>item.classificationId),missing:candidate.missingEvidence},causalState:candidate.causalState},message:"This has not changed House Physics."};
}
