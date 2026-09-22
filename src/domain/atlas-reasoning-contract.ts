import type {Permission,Position} from '@/config/access/permissions';
import {ATLAS_AUTHORITY_STATES,ATLAS_INTERVENTION_DISPOSITIONS,resolveAtlasInterventionAuthority,type AtlasAuthorityState,type AtlasInterventionDisposition} from '@/domain/atlas-intervention-policy';
import type {AtlasModelDraft} from '@/domain/atlas-model';
import type {AtlasShadowCertainty,AtlasShadowClaim,AtlasShadowProvenance,AtlasShadowResponse} from '@/domain/atlas-shadow';

export const ATLAS_REASONING_CONTRACT_SCHEMA_VERSION=1 as const;
export const ATLAS_REASONING_CONTRACT_TYPE='atlas-reasoning-contract-v1' as const;
export const ATLAS_RELATIONSHIP_STATES=['SUPPORTED','PARTIALLY_SUPPORTED','CONFLICTING','UNESTABLISHED','INSUFFICIENT_EVIDENCE','NOT_APPLICABLE'] as const;
export {ATLAS_AUTHORITY_STATES,ATLAS_INTERVENTION_DISPOSITIONS} from '@/domain/atlas-intervention-policy';
export type {AtlasAuthorityState,AtlasInterventionDisposition} from '@/domain/atlas-intervention-policy';
export const ATLAS_CONFIDENCE_STATES=['HIGH','MODERATE','LOW','INSUFFICIENT'] as const;
export const ATLAS_MISSING_INFORMATION_PRIORITIES=['USEFUL','DECISION_RELEVANT','DECISION_BLOCKING'] as const;

export type AtlasRelationshipState=typeof ATLAS_RELATIONSHIP_STATES[number];
export type AtlasConfidenceState=typeof ATLAS_CONFIDENCE_STATES[number];
export type AtlasMissingInformationPriority=typeof ATLAS_MISSING_INFORMATION_PRIORITIES[number];
export type AtlasEvidenceKind='FACT'|'OBSERVATION'|'PHYSICS'|'COMPARABLE'|'MISSING_INFORMATION'|'INTERPRETATION'|'UNCERTAINTY';

export type AtlasReasoningContract={
 schemaVersion:typeof ATLAS_REASONING_CONTRACT_SCHEMA_VERSION;
 contractType:typeof ATLAS_REASONING_CONTRACT_TYPE;
 condition:{statement:string;certainty:AtlasShadowCertainty;supportingClaimIds:string[]};
 relevantPhysics:Array<{claimId:string;propositionId:string;version:number;status:string;confidence:string;evidenceState:AtlasShadowCertainty;provenance:AtlasShadowProvenance[]}>;
 evidence:Array<{claimId:string;kind:AtlasEvidenceKind;statement:string;certainty:AtlasShadowCertainty;provenance:AtlasShadowProvenance[]}>;
 relationshipState:AtlasRelationshipState;
 alternatives:Array<{statement:string;state:'SUPPORTED'|'LEFT_OPEN';supportingClaimIds:string[]}>;
 missingInformation:Array<{statement:string;priority:AtlasMissingInformationPriority;supportingClaimIds:string[]}>;
 proposedIntervention:{disposition:AtlasInterventionDisposition;statement:string;consequential:boolean;reversible:boolean;supportingClaimIds:string[]};
 authority:{owner:Position|'UNESTABLISHED';requiredActionClass:string|null;requiredPermission:Permission|null;state:AtlasAuthorityState;escalationRequired:boolean};
 expectedEffect:{state:'ESTABLISHED'|'NOT_ESTABLISHED';statement:string;observable:boolean};
 verification:{state:'DEFINED'|'NOT_YET_DEFINABLE';interventionHappened:string;expectedEffectOccurred:string;conditionImproved:string;hypothesisAssessment:string;escalationReview:string};
 confidence:{state:AtlasConfidenceState;basis:string[]};
 actionStatus:{recommendationGenerated:true;interventionProposed:boolean;actionExecuted:false;operationalMutation:false};
};

export type AtlasReasoningContractDiagnostic={rule:string;field:string;reason:string};
export class AtlasReasoningContractError extends Error{constructor(message:string,public diagnostic:AtlasReasoningContractDiagnostic={rule:'CONTRACT_VALIDATION',field:'reasoningContract',reason:'Reasoning contract failed deterministic validation.'}){super(message);this.name='AtlasReasoningContractError'}}
const contractError=(message:string,rule:string,field:string,reason:string)=>new AtlasReasoningContractError(message,{rule,field,reason});

const allClaims=(baseline:AtlasShadowResponse)=>[...baseline.facts,...baseline.observations,...baseline.housePhysics,...baseline.comparables,...baseline.missingEvidence,...baseline.interpretation,...baseline.uncertainty,baseline.recommendation];
const physicsIdentity=(claim:AtlasShadowClaim)=>{const sourceRef=claim.provenance.find(row=>row.source==='Physics Registry')?.sourceRef||'';const match=sourceRef.match(/^(.+):v(\d+)$/);if(!match)throw contractError(`Physics claim ${claim.id} lacks a governed proposition identity.`,'CONTRACT_PHYSICS_IDENTITY','relevantPhysics','Relevant Physics must retain governed proposition identity.');const detail=claim.statement.match(/\(([^,]+),\s*([^)]+)\)/);return{propositionId:match[1],version:Number(match[2]),status:claim.provenance[0]?.truth||detail?.[1]||'UNAVAILABLE',confidence:detail?.[2]||'UNAVAILABLE'}};
const unique=<T>(rows:T[],key:(row:T)=>string)=>[...new Map(rows.map(row=>[key(row),row])).values()];
function relationshipFor(baseline:AtlasShadowResponse):AtlasRelationshipState{
 if(baseline.uncertainty.some(row=>row.certainty==='CONFLICTING'))return'CONFLICTING';
 if(!baseline.housePhysics.length)return'UNESTABLISHED';
 if(baseline.missingEvidence.length||baseline.uncertainty.some(row=>row.certainty==='STALE'||row.id.startsWith('tool:')))return'INSUFFICIENT_EVIDENCE';
 const states=baseline.housePhysics.map(row=>physicsIdentity(row).status);
 if(states.every(state=>state==='SUPPORTED'||state==='ESTABLISHED'))return'SUPPORTED';
 if(states.some(state=>state==='SUPPORTED'||state==='ESTABLISHED'))return'PARTIALLY_SUPPORTED';
 return'UNESTABLISHED';
}

export function buildAtlasReasoningContract(baseline:AtlasShadowResponse,draft:AtlasModelDraft):AtlasReasoningContract{
 if(draft.recommendation.statement!==baseline.recommendation.statement||draft.recommendation.certainty!==baseline.recommendation.certainty||draft.recommendation.supportingClaimIds.length!==1||draft.recommendation.supportingClaimIds[0]!==baseline.recommendation.id)throw contractError('The model recommendation does not match the deterministic evidence-bound policy.','CONTRACT_INTERVENTION_POLICY','recommendation','Recommendation must reproduce the deterministic statement, certainty and bounded recommendation claim exactly.');
 const allowed=new Map(allClaims(baseline).map(row=>[row.id,row])),referenced=[draft.summary,...draft.interpretation,draft.recommendation,...draft.uncertainty].flatMap(row=>row.supportingClaimIds),evidenceIds=new Set(referenced);
 const evidenceKinds=new Map<AtlasShadowClaim,AtlasEvidenceKind>([...baseline.facts.map(row=>[row,'FACT'] as const),...baseline.observations.map(row=>[row,'OBSERVATION'] as const),...baseline.housePhysics.map(row=>[row,'PHYSICS'] as const),...baseline.comparables.map(row=>[row,'COMPARABLE'] as const),...baseline.missingEvidence.map(row=>[row,'MISSING_INFORMATION'] as const),...baseline.interpretation.map(row=>[row,'INTERPRETATION'] as const),...baseline.uncertainty.map(row=>[row,'UNCERTAINTY'] as const)]);
 const evidence=allClaims(baseline).filter(row=>evidenceIds.has(row.id)&&row.id!=='recommendation').map(row=>({claimId:row.id,kind:evidenceKinds.get(row)||'INTERPRETATION',statement:row.statement,certainty:row.certainty,provenance:structuredClone(row.provenance)}));
 const relevantPhysics=baseline.housePhysics.map(claim=>({...physicsIdentity(claim),claimId:claim.id,evidenceState:claim.certainty,provenance:structuredClone(claim.provenance)}));
 const relationshipState=relationshipFor(baseline),interventionDisposition=baseline.interventionPolicy.disposition,authority=resolveAtlasInterventionAuthority(baseline.authority,baseline.requestingRole,baseline.propertyId,interventionDisposition);
 const alternatives=unique([...draft.interpretation,...draft.uncertainty].filter(row=>row.statement!==draft.summary.statement).map(row=>({statement:row.statement,state:(row.certainty==='KNOWN'?'SUPPORTED':'LEFT_OPEN') as 'SUPPORTED'|'LEFT_OPEN',supportingClaimIds:[...row.supportingClaimIds]})),row=>row.statement).slice(0,6);
 const missingInformation=unique([...baseline.missingEvidence.map(row=>({statement:row.statement,priority:'DECISION_BLOCKING' as const,supportingClaimIds:[row.id]})),...baseline.uncertainty.filter(row=>row.certainty==='CONFLICTING'||row.certainty==='STALE').map(row=>({statement:row.statement,priority:'DECISION_RELEVANT' as const,supportingClaimIds:[row.id]}))],row=>row.statement);
 const interventionProposed=interventionDisposition!=='NO_INTERVENTION';
 const effectEstablished=interventionProposed&&authority.state==='ESTABLISHED'&&relationshipState!=='CONFLICTING';
 const expectedEffect=effectEstablished?{state:'ESTABLISHED' as const,statement:`The proposed ${interventionDisposition.toLowerCase()} step should produce observable evidence that strengthens or weakens the current operational interpretation; it does not guarantee an outcome.`,observable:true}:{state:'NOT_ESTABLISHED' as const,statement:'No operational effect is established from the current evidence; resolve the stated evidence or authority boundary before a stronger intervention.',observable:false};
 const verification:AtlasReasoningContract['verification']=interventionProposed?{state:'DEFINED',interventionHappened:'Confirm through the governed operational record that the proposed step was completed by an authorized human.',expectedEffectOccurred:'Compare the next governed observation with the evidence state frozen in this contract.',conditionImproved:'Re-evaluate the same condition against fresh bounded evidence.',hypothesisAssessment:'Classify whether new evidence supports, weakens, conflicts with, or leaves the relationship unestablished.',escalationReview:'Escalate only if the governed threshold remains unmet and authority is established.'}:{state:'NOT_YET_DEFINABLE',interventionHappened:'No intervention is proposed.',expectedEffectOccurred:'No expected operational effect is asserted.',conditionImproved:'Continue governed observation of the condition.',hypothesisAssessment:'Reassess only when fresh decision-relevant evidence exists.',escalationReview:'Do not escalate from this contract.'};
 const confidenceState:AtlasConfidenceState=relationshipState==='SUPPORTED'&&missingInformation.length===0?'HIGH':relationshipState==='PARTIALLY_SUPPORTED'&&missingInformation.length===0?'MODERATE':relationshipState==='CONFLICTING'||relationshipState==='INSUFFICIENT_EVIDENCE'||relationshipState==='UNESTABLISHED'?'INSUFFICIENT':'LOW';
 const basis=[`Relationship state is ${relationshipState}.`,`${relevantPhysics.length} governed Physics proposition(s) are relevant.`,`${missingInformation.length} decision-relevant or blocking information gap(s) remain.`,authority.state==='ESTABLISHED'||authority.state==='NOT_REQUIRED'?`Authority state is ${authority.state}.`:`Authority is ${authority.state.toLowerCase()}; escalation is required before action.`];
 const contract:AtlasReasoningContract={schemaVersion:ATLAS_REASONING_CONTRACT_SCHEMA_VERSION,contractType:ATLAS_REASONING_CONTRACT_TYPE,condition:{statement:draft.summary.statement,certainty:draft.summary.certainty,supportingClaimIds:[...draft.summary.supportingClaimIds]},relevantPhysics,evidence,relationshipState,alternatives,missingInformation,proposedIntervention:{disposition:interventionDisposition,statement:draft.recommendation.statement,consequential:['RECONCILE','ESCALATE'].includes(interventionDisposition),reversible:interventionDisposition!=='ESCALATE',supportingClaimIds:[...draft.recommendation.supportingClaimIds]},authority,expectedEffect,verification,confidence:{state:confidenceState,basis},actionStatus:{recommendationGenerated:true,interventionProposed,actionExecuted:false,operationalMutation:false}};
 return validateAtlasReasoningContract(contract,baseline);
}

export function validateAtlasReasoningContract(value:AtlasReasoningContract,baseline:AtlasShadowResponse):AtlasReasoningContract{
 const expectedKeys=['actionStatus','alternatives','authority','condition','confidence','contractType','evidence','expectedEffect','missingInformation','proposedIntervention','relationshipState','relevantPhysics','schemaVersion','verification'];
 if(Object.keys(value).sort().join(',')!==expectedKeys.sort().join(','))throw contractError('Reasoning contract contains unsupported fields.','CONTRACT_UNSUPPORTED_FIELDS','reasoningContract','Contract contains fields outside atlas-reasoning-contract-v1.');
 if(value.schemaVersion!==ATLAS_REASONING_CONTRACT_SCHEMA_VERSION||value.contractType!==ATLAS_REASONING_CONTRACT_TYPE)throw contractError('Unsupported Atlas reasoning contract identity.','CONTRACT_IDENTITY','schemaVersion|contractType','Contract identity does not match atlas-reasoning-contract-v1.');
 if(!ATLAS_RELATIONSHIP_STATES.includes(value.relationshipState)||!ATLAS_INTERVENTION_DISPOSITIONS.includes(value.proposedIntervention.disposition)||!ATLAS_AUTHORITY_STATES.includes(value.authority.state)||!ATLAS_CONFIDENCE_STATES.includes(value.confidence.state))throw contractError('Reasoning contract contains an unsupported governed state.','CONTRACT_GOVERNED_STATE','relationshipState|proposedIntervention.disposition|authority.state|confidence.state','Contract contains a state outside the governed enumerations.');
 const allowedClaims=new Map(allClaims(baseline).map(row=>[row.id,row])),allowed=new Set(allowedClaims.keys()),cited=[...value.condition.supportingClaimIds,...value.evidence.map(row=>row.claimId),...value.alternatives.flatMap(row=>row.supportingClaimIds),...value.missingInformation.flatMap(row=>row.supportingClaimIds),...value.proposedIntervention.supportingClaimIds];
 if(!value.condition.statement.trim()||!value.proposedIntervention.statement.trim()||cited.some(id=>!allowed.has(id)))throw contractError('Reasoning contract contains an ungrounded material claim.','CONTRACT_GROUNDING','condition|proposedIntervention|supportingClaimIds','Material contract claims must be non-empty and cite bounded evidence.');
 if(value.relevantPhysics.some(row=>!allowed.has(row.claimId)||!row.propositionId||!Number.isInteger(row.version)||row.version<1||!row.status||!row.confidence||!row.provenance.length))throw contractError('Reasoning contract lost governed House Physics identity or provenance.','CONTRACT_PHYSICS_IDENTITY','relevantPhysics','Relevant Physics must retain governed identity and provenance.');
 if(value.evidence.some(row=>{const source=allowedClaims.get(row.claimId);return!source||row.statement!==source.statement||row.certainty!==source.certainty||JSON.stringify(row.provenance)!==JSON.stringify(source.provenance)})||value.missingInformation.some(row=>!ATLAS_MISSING_INFORMATION_PRIORITIES.includes(row.priority)))throw contractError('Reasoning contract evidence or missing-information priority is invalid.','CONTRACT_EVIDENCE','evidence|missingInformation','Evidence must reproduce bounded claims and missing-information priority must be governed.');
 if(value.relationshipState!==relationshipFor(baseline))throw contractError('Relationship state does not match the deterministic evidence state.','CONTRACT_RELATIONSHIP_STATE','relationshipState','Relationship state must be derived deterministically from bounded evidence.');
 if(value.authority.state==='UNAUTHORIZED')throw contractError('An unauthorized requester cannot generate privileged operational reasoning.','CONTRACT_AUTHORIZATION','authority.state','Unauthorized requesters cannot receive privileged operational reasoning.');
 if(value.proposedIntervention.consequential&&value.authority.state!=='ESTABLISHED'&&!value.authority.escalationRequired)throw contractError('A consequential intervention requires established authority or an explicit escalation boundary.','CONTRACT_CONSEQUENTIAL_AUTHORITY','authority','Consequential intervention requires established authority or explicit escalation.');
 if(value.proposedIntervention.disposition!==baseline.interventionPolicy.disposition||value.proposedIntervention.statement!==baseline.recommendation.statement||!value.proposedIntervention.supportingClaimIds.includes(baseline.recommendation.id))throw contractError('The proposed intervention does not match the deterministic evidence-bound policy.','CONTRACT_INTERVENTION_POLICY','proposedIntervention','Proposed intervention must reproduce the deterministic disposition and recommendation exactly.');
 if(value.proposedIntervention.supportingClaimIds.length!==1)throw contractError('The proposed intervention cites claims outside the deterministic recommendation.','CONTRACT_INTERVENTION_PROVENANCE','proposedIntervention.supportingClaimIds','Proposed intervention must cite only the deterministic recommendation claim.');
 if(JSON.stringify(value.authority)!==JSON.stringify(resolveAtlasInterventionAuthority(baseline.authority,baseline.requestingRole,baseline.propertyId,value.proposedIntervention.disposition)))throw contractError('Authority does not match deterministic House OS decision rights.','CONTRACT_AUTHORITY','authority','Authority must be derived deterministically from House OS decision rights.');
 if(value.proposedIntervention.disposition==='ESCALATE'&&!value.authority.escalationRequired)throw contractError('Escalation must explicitly cross an authority boundary.','CONTRACT_ESCALATION_BOUNDARY','authority.escalationRequired','Escalation must retain an explicit authority boundary.');
 if(value.relationshipState==='CONFLICTING'&&value.confidence.state!=='INSUFFICIENT')throw contractError('Conflict cannot support high confidence.','CONTRACT_CONFLICT_CONFIDENCE','confidence.state','Conflicting evidence cannot support high confidence.');
 if(value.actionStatus.actionExecuted!==false||value.actionStatus.operationalMutation!==false||baseline.actionTaken!==false||baseline.readOnly!==true)throw contractError('Atlas reasoning contracts cannot execute actions or operational mutations.','CONTRACT_ACTION_SAFETY','actionStatus','Atlas must remain read-only and mutation-free.');
 if(value.actionStatus.interventionProposed!==(value.proposedIntervention.disposition!=='NO_INTERVENTION'))throw contractError('Action status and intervention disposition disagree.','CONTRACT_ACTION_STATUS','actionStatus.interventionProposed','Action status must agree with the deterministic intervention disposition.');
 return structuredClone(value);
}
