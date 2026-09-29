import "server-only";
import {createHash} from "node:crypto";
import {openPhysicsLearningStates,stablePhysicsLearningValue,type PhysicsLearningAction,type PhysicsLearningCausalState,type PhysicsLearningEvidenceReference,type PhysicsLearningPatternClass} from "@/domain/house-physics-learning";
import type {PhysicsActor,PhysicsConfidence,PhysicsStatus} from "@/domain/house-physics";
import {createLearningCandidate,listLearningCandidates,physicsLearningCandidateFingerprint,type NewPhysicsLearningCandidateInput} from "@/server/house-physics-learning-store";
import {listPhysicsRegistry} from "@/server/house-physics-store";
import {atlasCausalDisclosureContract,deriveAtlasClaimSupportEligibility,deriveAtlasDisclosureObligations,projectAtlasEvidenceState,type AtlasBoundedClaim} from "@/domain/atlas-physics-reasoning";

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

export type AtlasLearningCandidateContext={actor:PhysicsActor;canPropose:boolean;explicitPersistenceIntent:boolean;contextInspected:boolean;governedContextPersistenceEligible:boolean;sourceCutoff?:string|null;sourceFingerprint?:string|null};
export type AtlasLearningCandidateMatchStatus="MATCHED"|"NO_MATCH"|"AMBIGUOUS";
export type AtlasCandidateActionEligibility={targetExists:boolean;resolvedPropositionId:string|null;resolvedVersionId:string|null;allowedCandidateActions:PhysicsLearningAction[];forbiddenCandidateActions:Array<{action:PhysicsLearningAction;reason:string}>};
export type AtlasFrozenCandidatePackageLifecycleState="ACTIVE"|"CONSUMED"|"ABANDONED";
export type AtlasFrozenCandidatePackageLifecycle={packageId:string;state:Exclude<AtlasFrozenCandidatePackageLifecycleState,"ACTIVE">;at:string;reason:string};
export type AtlasFrozenCandidatePackage={
 packageId:string;ownerUserId:string;threadId:string;createdAt:string;lifecycleState:"ACTIVE";
 propertyId:string;targetPropositionId:string|null;targetVersionId:string|null;recommendedCandidateAction:PhysicsLearningAction;allowedCandidateActions:PhysicsLearningAction[];
 supportingEvidenceClassificationIds:string[];contradictingEvidenceClassificationIds:string[];ambiguousEvidenceClassificationIds:string[];
 missingInformation:string[];counterexampleReview:string;alternativeExplanations:string[];confounders:string[];biasReview:string;independenceReview:string;
 causalState:PhysicsLearningCausalState;sourceCutoff:string;sourceFingerprint:string;requiredFindingsFulfilled:string[];proposerActorId:string;proposerRole:string;
};

export function deriveCandidateActionEligibility(resolvedPropositionId:unknown,resolvedVersionId:unknown):AtlasCandidateActionEligibility{
 const propositionId=clean(resolvedPropositionId)||null,versionId=clean(resolvedVersionId)||null,targetExists=Boolean(propositionId&&versionId);
 const allowedCandidateActions:PhysicsLearningAction[]=targetExists?["REVISE","CHALLENGE","RETIRE","NO_CHANGE"]:["NEW"];
 return{targetExists,resolvedPropositionId:propositionId,resolvedVersionId:versionId,allowedCandidateActions,forbiddenCandidateActions:actions.filter(action=>!allowedCandidateActions.includes(action)).map(action=>({action,reason:targetExists?`${action} is not eligible because an exact governed proposition/version already exists.`:`${action} requires an exact governed proposition/version target.`}))};
}

export function deriveRecommendedCandidateAction(input:{eligibility:AtlasCandidateActionEligibility;userRequest:string;hasContradiction:boolean;hasAmbiguity:boolean}):PhysicsLearningAction{
 const {allowedCandidateActions}=input.eligibility,request=normalizeSearch(input.userRequest);
 const positive=(pattern:RegExp)=>{
  const match=pattern.exec(request);if(!match)return false;
  const prefix=request.slice(Math.max(0,match.index-36),match.index);
  return !/(?:do not|don t|dont|never|should not|shouldn t|not a|without)\s+(?:\w+\s+){0,4}$/.test(prefix);
 };
 const preferred:PhysicsLearningAction=input.eligibility.targetExists
  ?positive(/\bretir(?:e|ement|ing)\b/)?"RETIRE"
  :positive(/\b(?:revise|revision|update|change)\b/)?"REVISE"
  :/\bno change\b/.test(request)?"NO_CHANGE"
  :input.hasContradiction||input.hasAmbiguity||positive(/\b(?:challenge|contradict|counterexample|argues against)\b/)?"CHALLENGE"
  :"NO_CHANGE"
  :"NEW";
 if(!allowedCandidateActions.includes(preferred))throw new Error("The recommended Learning Candidate action is not eligible for the resolved target state.");
 return preferred;
}

const normalizeSearch=(value:unknown)=>clean(value).toLowerCase().replace(/[‘’]/g,"'").replace(/[^a-z0-9]+/g," ").trim();
const phraseIn=(text:string,phrase:string)=>Boolean(phrase)&&` ${text} `.includes(` ${phrase} `);

export function isLearningCandidateRequest(message:string){return /\b(?:learning candidate|learn(?:ing)? something|pattern|challenge (?:the )?(?:house )?physics|physics applicability)\b/i.test(message)||/\b(?:save|submit|create|propose)\s+(?:this\s+)?candidate(?:\s+for\s+review)?\b/i.test(message)}
export function hasExplicitLearningCandidatePersistenceIntent(message:string){
 const normalized=message.replace(/\s+/g," ").trim();
 const action="(?:save|submit|persist|record|create|propose)";
 const candidate="(?:(?:physics\\s+)?learning\\s+candidate|candidate\\s+for\\s+review)";
 if(new RegExp(`\\b(?:do\\s+not|don't|dont|never|without)\\b[^.!?]{0,160}\\b${action}\\b[^.!?]{0,160}\\b${candidate}\\b`,"i").test(normalized))return false;
 if(new RegExp(`\\b(?:do\\s+not|don't|dont|never|without)\\b[^.!?]{0,160}\\b${candidate}\\b[^.!?]{0,160}\\b${action}\\b`,"i").test(normalized))return false;
 if(new RegExp(`^\\s*(?:should|could|would|can|may|might|what|whether|are|is|do|does)\\b[^?]{0,240}\\b(?:${action}|${candidate}|become)\\b[^?]*\\?`,"i").test(normalized))return false;
 return new RegExp(`\\b${action}\\b[^.!?]{0,120}\\b${candidate}\\b`,"i").test(normalized)
  ||new RegExp(`\\b${candidate}\\b[^.!?]{0,120}\\b${action}\\b`,"i").test(normalized);
}

export function hasExplicitLearningCandidateAbandonIntent(message:string){
 const normalized=message.replace(/\s+/g," ").trim();
 return /^(?:please\s+)?(?:forget|discard|abandon)\s+(?:this|the)\s+(?:analysis|candidate|learning candidate)\b[.!]?$/i.test(normalized)
  ||/^(?:please\s+)?(?:do not|don't|dont)\s+save\s+(?:this|the)\s*(?:analysis|candidate|learning candidate)?\b[.!]?$/i.test(normalized)
  ||/^(?:please\s+)?start\s+over\s+(?:on|with)\s+(?:this|the)\s+(?:analysis|candidate)\b[.!]?$/i.test(normalized);
}

export function parseFrozenCandidatePackage(value:unknown):AtlasFrozenCandidatePackage|null{
 const row=object(value),nullable=(value:unknown)=>value===null||typeof value==="string",stringArray=(value:unknown)=>Array.isArray(value)&&value.every(item=>typeof item==="string"&&Boolean(item.trim()));
 if(!row||typeof row.packageId!=="string"||typeof row.ownerUserId!=="string"||typeof row.threadId!=="string"||typeof row.createdAt!=="string"||!Number.isFinite(Date.parse(row.createdAt))||row.lifecycleState!=="ACTIVE")return null;
 if(typeof row.propertyId!=="string"||!nullable(row.targetPropositionId)||!nullable(row.targetVersionId)||Boolean(row.targetPropositionId)!==Boolean(row.targetVersionId))return null;
 if(!actions.includes(row.recommendedCandidateAction as PhysicsLearningAction)||!Array.isArray(row.allowedCandidateActions)||!row.allowedCandidateActions.every(item=>actions.includes(item as PhysicsLearningAction)))return null;
 const eligibility=deriveCandidateActionEligibility(row.targetPropositionId,row.targetVersionId);
 if(row.allowedCandidateActions.join("|")!==eligibility.allowedCandidateActions.join("|")||!eligibility.allowedCandidateActions.includes(row.recommendedCandidateAction as PhysicsLearningAction))return null;
 for(const field of["supportingEvidenceClassificationIds","contradictingEvidenceClassificationIds","ambiguousEvidenceClassificationIds","missingInformation","alternativeExplanations","confounders","requiredFindingsFulfilled"] as const)if(!stringArray(row[field]))return null;
 for(const field of["counterexampleReview","biasReview","independenceReview","sourceCutoff","sourceFingerprint","proposerActorId","proposerRole"] as const)if(typeof row[field]!=="string"||!row[field].trim())return null;
 if(!causalStates.includes(row.causalState as PhysicsLearningCausalState)||!Number.isFinite(Date.parse(row.sourceCutoff as string)))return null;
 return row as unknown as AtlasFrozenCandidatePackage;
}

export function parseFrozenCandidatePackageLifecycle(value:unknown):AtlasFrozenCandidatePackageLifecycle|null{
 const row=object(value);
 if(typeof row.packageId!=="string"||(row.state!=="CONSUMED"&&row.state!=="ABANDONED")||typeof row.at!=="string"||!Number.isFinite(Date.parse(row.at))||typeof row.reason!=="string"||!row.reason.trim())return null;
 return row as unknown as AtlasFrozenCandidatePackageLifecycle;
}

export function assertFrozenCandidatePackageCurrent(input:{package:AtlasFrozenCandidatePackage;ownerUserId:string;threadId:string;actor:PhysicsActor;canPropose:boolean;inspected:Record<string,unknown>}){
 const frozen=input.package,current=input.inspected;
 if(frozen.ownerUserId!==input.ownerUserId||frozen.threadId!==input.threadId||frozen.proposerActorId!==input.actor.id||frozen.proposerRole!==input.actor.role)throw new Error("Learning Candidate package scope or authority changed; a fresh governed analysis is required.");
 if(!input.canPropose)throw new Error("Permission required: PHYSICS_PROPOSE.");
 const eligibility=deriveCandidateActionEligibility(current.resolvedPropositionId,current.resolvedVersionId);
 const same=(left:unknown,right:unknown)=>left===right;
 const evidenceRows=Array.isArray(current.publishedPhysics)?current.publishedPhysics.flatMap(entry=>{const row=object(entry);return Array.isArray(row.evidence)?row.evidence.map(object):[]}):[];
 const ids=(relation:string)=>evidenceRows.filter(row=>row.relation===relation&&typeof row.classificationId==="string").map(row=>String(row.classificationId)).sort();
 const sameIds=(left:string[],right:string[])=>left.slice().sort().join("|")===right.slice().sort().join("|");
 if(current.matchStatus!=="MATCHED"||current.persistenceEligible!==true||!same(current.propertyId,frozen.propertyId)||!same(eligibility.resolvedPropositionId,frozen.targetPropositionId)||!same(eligibility.resolvedVersionId,frozen.targetVersionId)||!same(current.sourceCutoff,frozen.sourceCutoff)||!same(current.sourceFingerprint,frozen.sourceFingerprint)||eligibility.allowedCandidateActions.join("|")!==frozen.allowedCandidateActions.join("|")||!eligibility.allowedCandidateActions.includes(frozen.recommendedCandidateAction)||!sameIds(ids("SUPPORTS"),frozen.supportingEvidenceClassificationIds)||!sameIds(ids("CONTRADICTS"),frozen.contradictingEvidenceClassificationIds)||!sameIds(ids("AMBIGUOUS"),frozen.ambiguousEvidenceClassificationIds))throw new Error("Learning Candidate source identity changed; a fresh governed analysis is required.");
}

export async function inspectLearningCandidateContext(args:Record<string,unknown>){
 const query=normalizeSearch(args.query),targetPropositionId=clean(args.target_proposition_id),targetVersionId=clean(args.target_version_id);
 const [registry,candidates]=await Promise.all([listPhysicsRegistry(PROPERTY_ID),listLearningCandidates(PROPERTY_ID)]);
 let matches:typeof registry;
 if(targetPropositionId&&targetVersionId){
  matches=registry.filter(entry=>entry.propositionId===targetPropositionId&&entry.versions.some(version=>version.id===targetVersionId&&version.propositionId===targetPropositionId));
 }else if(targetPropositionId){
  matches=registry.filter(entry=>entry.propositionId===targetPropositionId);
 }else if(targetVersionId){
  matches=registry.filter(entry=>entry.versions.some(version=>version.id===targetVersionId));
 }else if(query){
  const keyMatches=registry.filter(entry=>phraseIn(query,normalizeSearch(entry.propositionKey)));
  if(keyMatches.length)matches=keyMatches;
  else{
   const titleMatches=registry.filter(entry=>phraseIn(query,normalizeSearch(entry.current.title)));
   if(titleMatches.length)matches=titleMatches;
   else matches=registry.filter(entry=>[entry.propositionId,entry.propositionKey,entry.current.title,entry.current.statement].some(value=>normalizeSearch(value).includes(query)));
  }
 }else matches=[];
 const matchStatus:AtlasLearningCandidateMatchStatus=matches.length===1?"MATCHED":matches.length?"AMBIGUOUS":"NO_MATCH";
  const resolved=matchStatus==="MATCHED"?matches[0]:null;
  const resolvedVersion=resolved?(targetVersionId?resolved.versions.find(version=>version.id===targetVersionId)||null:resolved.current):null;
  const relevant=resolved&&resolvedVersion?.governanceState==="PUBLISHED"?[resolved]:[];
  const rawClassifications=relevant.flatMap(entry=>entry.classifications.filter(item=>item.propositionVersion===resolvedVersion!.version));
  const sourceTimes=[resolvedVersion?.publishedAt,...rawClassifications.map(item=>item.classifiedAt)].filter((value):value is string=>typeof value==="string"&&Number.isFinite(Date.parse(value)));
  const sourceCutoff=sourceTimes.length?new Date(Math.max(...sourceTimes.map(value=>Date.parse(value)))).toISOString():new Date().toISOString();
  const publishedPhysics=relevant.map(entry=>{
    const evidenceState=projectAtlasEvidenceState(entry.classifications.filter(item=>item.propositionVersion===resolvedVersion!.version),Date.parse(sourceCutoff));
    return{
     propositionId:entry.propositionId,propositionKey:entry.propositionKey,
     current:{id:resolvedVersion!.id,propositionId:entry.propositionId,propositionKey:entry.propositionKey,version:resolvedVersion!.version,governanceState:resolvedVersion!.governanceState,title:resolvedVersion!.title,status:resolvedVersion!.status,confidence:resolvedVersion!.confidence,statement:resolvedVersion!.statement,conditions:resolvedVersion!.conditions,publishedAt:resolvedVersion!.publishedAt,causalConclusion:false},
     evidence:evidenceState.map(item=>({id:item.classification.id,classificationId:item.classification.id,propositionId:entry.propositionId,propositionVersion:resolvedVersion!.version,evidenceId:item.classification.evidenceId,relation:item.classification.relation,sourceType:item.classification.sourceType,sourceRef:item.classification.sourceRef,sourceTruth:item.classification.sourceTruth,freshness:item.classification.freshness,classifiedAt:item.classification.classifiedAt,supersedesClassificationId:item.classification.supersedesClassificationId,active:item.active,provenanceState:item.provenanceState,usableAsCurrentFact:item.usableAsCurrentFact,causalConclusion:false})),
    };
   }),openCandidates=candidates.filter(candidate=>openPhysicsLearningStates.has(candidate.reviewState)).map(candidate=>({id:candidate.id,reviewState:candidate.reviewState,proposedAction:candidate.proposedAction,targetPropositionId:candidate.targetPropositionId,targetVersionId:candidate.targetVersionId,sourceFingerprint:candidate.sourceFingerprint,candidateFingerprint:candidate.candidateFingerprint,evidenceClassificationIds:[...candidate.supportingEvidenceReferences,...candidate.contradictingEvidenceReferences,...candidate.ambiguousEvidenceReferences].map(item=>item.classificationId)}));
 const evidencePackageComplete=publishedPhysics.length===1&&publishedPhysics[0].evidence.some(item=>item.relation==="SUPPORTS");
 const persistenceEligible=matchStatus==="MATCHED"&&resolvedVersion?.governanceState==="PUBLISHED"&&evidencePackageComplete;
  const resolvedPropositionId=resolved?.propositionId||null,resolvedVersionId=resolvedVersion?.id||null;
 const sourceFingerprint=createHash("sha256").update(stablePhysicsLearningValue({propertyId:PROPERTY_ID,targetPropositionId:resolvedPropositionId,targetVersionId:resolvedVersionId,publishedPhysics})).digest("hex");
 const claims:AtlasBoundedClaim[]=publishedPhysics.flatMap(entry=>[
  {id:`physics:${entry.propositionId}:v${entry.current.version}`,kind:"PROPOSITION" as const,data:entry.current},
  ...entry.evidence.map(item=>({id:`physics-evidence:${item.classificationId}`,kind:"EVIDENCE" as const,data:{...item,propertyId:PROPERTY_ID,cutoffValid:true}})),
 ]),disclosureObligations=deriveAtlasDisclosureObligations(claims),claimSupportEligibility=deriveAtlasClaimSupportEligibility(claims);
 const actionEligibility=deriveCandidateActionEligibility(resolvedPropositionId,resolvedVersionId);
 return{
  propertyId:PROPERTY_ID,matchStatus,evidencePackageComplete,persistenceEligible,sourceCutoff,sourceFingerprint,publishedPhysics,claims,disclosureObligations,claimSupportEligibility,causalDisclosureContract:atlasCausalDisclosureContract,openCandidates,
  ...actionEligibility,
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
 if(!context.governedContextPersistenceEligible)throw new Error("Learning Candidate persistence requires a complete governed evidence context.");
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
 const frozen=context as AtlasLearningCandidateContext&{frozenPackage?:AtlasFrozenCandidatePackage|null};
 const proposedAction=enumValue(args.proposed_action,actions,"Proposed action") as PhysicsLearningAction;
 if(frozen.frozenPackage){
  if(!frozen.frozenPackage.allowedCandidateActions.includes(proposedAction))throw new Error(`Proposed action ${proposedAction} is not eligible for the resolved governed target.`);
  if(proposedAction!==frozen.frozenPackage.recommendedCandidateAction)throw new Error(`Explicit Save must preserve the validated ${frozen.frozenPackage.recommendedCandidateAction} action.`);
  if(optional(args.target_proposition_id)!==frozen.frozenPackage.targetPropositionId||optional(args.target_version_id)!==frozen.frozenPackage.targetVersionId)throw new Error("Learning Candidate target does not match the frozen governed analysis.");
  const sameIds=(value:unknown,expected:string[])=>strings(value).sort().join("|")===expected.slice().sort().join("|");
  if(!sameIds(args.supporting_evidence_classification_ids,frozen.frozenPackage.supportingEvidenceClassificationIds)||!sameIds(args.contradicting_evidence_classification_ids,frozen.frozenPackage.contradictingEvidenceClassificationIds)||!sameIds(args.ambiguous_evidence_classification_ids,frozen.frozenPackage.ambiguousEvidenceClassificationIds))throw new Error("Learning Candidate evidence does not match the frozen governed analysis.");
  if(context.actor.id!==frozen.frozenPackage.proposerActorId||context.actor.role!==frozen.frozenPackage.proposerRole)throw new Error("Learning Candidate authority does not match the frozen governed analysis.");
 }
 const input:NewPhysicsLearningCandidateInput={
  propertyId:PROPERTY_ID,proposedAction,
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
