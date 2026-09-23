import {atlasActionFingerprint,type AtlasActionProposal} from '@/domain/atlas-action';
import type {AtlasVerificationRecord,AtlasVerificationOutcome,AtlasVerificationConfidence} from '@/domain/atlas-verification';
import type {PhysicsConfidence,PhysicsPropositionVersion,PhysicsStatus} from '@/domain/house-physics-registry';

export const ATLAS_PHYSICS_LEARNING_SCHEMA_VERSION=1 as const;
export const ATLAS_PHYSICS_LEARNING_TYPE='atlas-physics-learning-v1' as const;
export const HOUSE_PHYSICS_REVISION_CANDIDATE_TYPE='house-physics-revision-candidate-v1' as const;
export const ATLAS_PHYSICS_LEARNING_CLASSIFICATIONS=['SUPPORTING_EVIDENCE','CONTRADICTING_EVIDENCE','MIXED_EVIDENCE','INCONCLUSIVE_EVIDENCE','NOT_RELEVANT','INSUFFICIENT_EVIDENCE'] as const;
export const ATLAS_PHYSICS_CANDIDATE_STATES=['OPEN','UNDER_REVIEW','ACCEPTED_FOR_REVISION','REJECTED','CLOSED_NO_CHANGE'] as const;
export const ATLAS_PHYSICS_LEARNING_POLICY={
 version:1,
 supportingUnestablished:{minimumMeaningfulRecords:3,minimumQualityPoints:6},
 contradicting:{minimumMeaningfulRecords:2,minimumQualityPoints:5},
 mixed:{minimumMeaningfulRecords:4,minimumSupporting:1,minimumContradicting:1},
} as const;

export type AtlasPhysicsLearningClassification=typeof ATLAS_PHYSICS_LEARNING_CLASSIFICATIONS[number];
export type AtlasPhysicsCandidateState=typeof ATLAS_PHYSICS_CANDIDATE_STATES[number];
export type AtlasPhysicsEvidenceRelationship='BEARS_ON_RELATIONSHIP'|'DEPENDENT_MEASUREMENT_MISSING'|'UNRELATED_TO_PROPOSITION';
export type AtlasPhysicsEvidenceQuality={
 strength:'HIGH'|'MODERATE'|'LOW'|'INSUFFICIENT';points:0|1|2|3;
 verificationConfidence:AtlasVerificationConfidence;evidenceCompleteness:'COMPLETE'|'PARTIAL'|'MISSING';
 freshness:'CURRENT'|'STALE'|'MISSING';conflicts:boolean;baselineQuality:'HIGH'|'MODERATE'|'LOW'|'UNAVAILABLE';
 comparableQuality:'HIGH'|'MODERATE'|'LOW'|'UNAVAILABLE';expectedMeasurementObserved:boolean;alternativeExplanationsOpen:boolean;
};
export type AtlasPhysicsLearningAuditEvent={id:string;type:'LEARNING_RECORDED'|'DUPLICATE_SUPPRESSED'|'CANDIDATE_CREATED'|'REVIEW_STARTED'|'ACCEPTED_FOR_REVISION'|'REJECTED'|'CLOSED_NO_CHANGE';at:string;actor:string;detail?:string};
export type AtlasPhysicsLearningRecord={
 schemaVersion:typeof ATLAS_PHYSICS_LEARNING_SCHEMA_VERSION;learningType:typeof ATLAS_PHYSICS_LEARNING_TYPE;id:string;idempotencyKey:string;
 proposition:{id:string;version:number;status:PhysicsStatus;confidence:PhysicsConfidence;fingerprint:string};
 reasoningContractFingerprint:string;actionProposalId:string;executionReceiptId:string;verificationId:string;baselineFingerprint:string;expectedEffectFingerprint:string;
 verifiedOutcome:AtlasVerificationOutcome;verificationConfidence:AtlasVerificationConfidence;causalConclusion:false;
 evidenceRelationship:AtlasPhysicsEvidenceRelationship;provenance:Array<{source:string;sourceRef:string;observedAt?:string}>;evidenceTimestamp:string;
 classification:AtlasPhysicsLearningClassification;candidateImpact:'SUPPORTS_REVIEW'|'CONTRADICTS_REVIEW'|'MIXED_REVIEW'|'NONE';quality:AtlasPhysicsEvidenceQuality;
 revisionCandidateId?:string;governanceState:'EVIDENCE_RECORDED'|'CANDIDATE_OPEN'|'CANDIDATE_REVIEWED';audit:AtlasPhysicsLearningAuditEvent[];
};
export type HousePhysicsRevisionCandidate={
 schemaVersion:typeof ATLAS_PHYSICS_LEARNING_SCHEMA_VERSION;candidateType:typeof HOUSE_PHYSICS_REVISION_CANDIDATE_TYPE;id:string;propositionId:string;currentPropositionVersion:number;
 currentStatus:PhysicsStatus;evidenceRecordIds:string[];supportingEvidenceCount:number;contradictingEvidenceCount:number;mixedOrInconclusiveEvidenceCount:number;
 evidenceQualitySummary:{high:number;moderate:number;low:number;insufficient:number;supportingPoints:number;contradictingPoints:number};
 reason:string;governanceQuestion:string;state:AtlasPhysicsCandidateState;createdAt:string;provenance:string[];reviewedAt?:string;reviewedBy?:{id:string;name:string};reviewNote?:string;
 audit:AtlasPhysicsLearningAuditEvent[];
};
export type AtlasPhysicsLearningState={schemaVersion:typeof ATLAS_PHYSICS_LEARNING_SCHEMA_VERSION;records:AtlasPhysicsLearningRecord[];candidates:HousePhysicsRevisionCandidate[]};
export type AtlasPhysicsLearningResult={ok:true;record:AtlasPhysicsLearningRecord;state:AtlasPhysicsLearningState;candidate?:HousePhysicsRevisionCandidate;created:boolean;duplicateSuppressed:boolean}|{ok:false;code:'VERIFICATION_NOT_FINAL'|'OUTCOME_MISSING'|'PHYSICS_NOT_IN_REASONING'|'PHYSICS_VERSION_MISMATCH'|'LINEAGE_INVALID';message:string;state:AtlasPhysicsLearningState};

export type AtlasPhysicsLearningAssessment={relationship:AtlasPhysicsEvidenceRelationship;evidenceCompleteness:'COMPLETE'|'PARTIAL'|'MISSING';freshness:'CURRENT'|'STALE'|'MISSING';conflicts:boolean;baselineQuality:'HIGH'|'MODERATE'|'LOW'|'UNAVAILABLE';comparableQuality:'HIGH'|'MODERATE'|'LOW'|'UNAVAILABLE';expectedMeasurementObserved:boolean;alternativeExplanationsOpen:boolean};
export type AtlasPhysicsReviewer={id:string;name:string};

const clone=<T>(value:T):T=>structuredClone(value);
const event=(id:string,type:AtlasPhysicsLearningAuditEvent['type'],at:string,actor:string,detail?:string):AtlasPhysicsLearningAuditEvent=>({id:`${id}:${type}:${at}`,type,at,actor,detail:detail?.trim()||undefined});
const fail=(state:AtlasPhysicsLearningState,code:Extract<AtlasPhysicsLearningResult,{ok:false}>['code'],message:string):AtlasPhysicsLearningResult=>({ok:false,code,message,state});
export const emptyAtlasPhysicsLearningState=():AtlasPhysicsLearningState=>({schemaVersion:ATLAS_PHYSICS_LEARNING_SCHEMA_VERSION,records:[],candidates:[]});

function qualityOf(verification:AtlasVerificationRecord,assessment:AtlasPhysicsLearningAssessment):AtlasPhysicsEvidenceQuality{
 let raw=verification.outcome?.confidence==='HIGH'?3:verification.outcome?.confidence==='MODERATE'?2:verification.outcome?.confidence==='LOW'?1:0;
 if(assessment.evidenceCompleteness==='PARTIAL')raw-=1;if(assessment.evidenceCompleteness==='MISSING')raw=0;
 if(assessment.freshness==='STALE')raw-=1;if(assessment.freshness==='MISSING')raw=0;
 if(assessment.conflicts)raw-=1;if(assessment.baselineQuality==='LOW'||assessment.baselineQuality==='UNAVAILABLE')raw-=1;
 if(!assessment.expectedMeasurementObserved)raw=0;
 const points=Math.max(0,Math.min(3,raw)) as 0|1|2|3;
 return{...assessment,verificationConfidence:verification.outcome?.confidence||'INSUFFICIENT',points,strength:points===3?'HIGH':points===2?'MODERATE':points===1?'LOW':'INSUFFICIENT'};
}

function classify(outcome:AtlasVerificationOutcome,quality:AtlasPhysicsEvidenceQuality,relationship:AtlasPhysicsEvidenceRelationship):AtlasPhysicsLearningClassification{
 if(relationship==='UNRELATED_TO_PROPOSITION')return'NOT_RELEVANT';
 if(relationship==='DEPENDENT_MEASUREMENT_MISSING'||!quality.expectedMeasurementObserved||quality.evidenceCompleteness==='MISSING'||quality.freshness==='MISSING'||outcome==='OUTCOME_UNAVAILABLE')return'INSUFFICIENT_EVIDENCE';
 if(quality.conflicts||quality.freshness==='STALE'||quality.verificationConfidence==='INSUFFICIENT')return'INCONCLUSIVE_EVIDENCE';
 if(outcome==='INSUFFICIENT_EVIDENCE')return'INSUFFICIENT_EVIDENCE';
 if(outcome==='EXPECTED_EFFECT_OBSERVED')return'SUPPORTING_EVIDENCE';
 if(outcome==='PARTIAL_EFFECT_OBSERVED')return'MIXED_EVIDENCE';
 return'CONTRADICTING_EVIDENCE';
}

const impactOf=(classification:AtlasPhysicsLearningClassification):AtlasPhysicsLearningRecord['candidateImpact']=>classification==='SUPPORTING_EVIDENCE'?'SUPPORTS_REVIEW':classification==='CONTRADICTING_EVIDENCE'?'CONTRADICTS_REVIEW':classification==='MIXED_EVIDENCE'?'MIXED_REVIEW':'NONE';

export function summarizePhysicsLearning(records:AtlasPhysicsLearningRecord[]){
 const meaningful=records.filter(row=>row.quality.points>0&&!['NOT_RELEVANT','INSUFFICIENT_EVIDENCE'].includes(row.classification));
 const supporting=meaningful.filter(row=>row.classification==='SUPPORTING_EVIDENCE'),contradicting=meaningful.filter(row=>row.classification==='CONTRADICTING_EVIDENCE'),mixed=meaningful.filter(row=>['MIXED_EVIDENCE','INCONCLUSIVE_EVIDENCE'].includes(row.classification));
 const quality=(strength:AtlasPhysicsEvidenceQuality['strength'])=>records.filter(row=>row.quality.strength===strength).length;
 return{supporting,contradicting,mixed,meaningful,evidenceQualitySummary:{high:quality('HIGH'),moderate:quality('MODERATE'),low:quality('LOW'),insufficient:quality('INSUFFICIENT'),supportingPoints:supporting.reduce((n,row)=>n+row.quality.points,0),contradictingPoints:contradicting.reduce((n,row)=>n+row.quality.points,0)}};
}

function candidateReason(proposition:PhysicsPropositionVersion,records:AtlasPhysicsLearningRecord[]):string|null{
 const summary=summarizePhysicsLearning(records),policy=ATLAS_PHYSICS_LEARNING_POLICY;
 if(summary.contradicting.length>=policy.contradicting.minimumMeaningfulRecords&&summary.evidenceQualitySummary.contradictingPoints>=policy.contradicting.minimumQualityPoints)return'Repeated meaningful contradictory evidence warrants governed review.';
 if(['PROPOSED','TESTING'].includes(proposition.status)&&summary.supporting.length>=policy.supportingUnestablished.minimumMeaningfulRecords&&summary.evidenceQualitySummary.supportingPoints>=policy.supportingUnestablished.minimumQualityPoints)return'Repeated supporting evidence for an unestablished proposition warrants governed review.';
 if(summary.meaningful.length>=policy.mixed.minimumMeaningfulRecords&&summary.supporting.length>=policy.mixed.minimumSupporting&&summary.contradicting.length>=policy.mixed.minimumContradicting)return'Materially mixed evidence warrants governed review of conditions and confounders.';
 return null;
}

export function recordAtlasPhysicsLearning(state:AtlasPhysicsLearningState,input:{id:string;proposal:AtlasActionProposal;verification:AtlasVerificationRecord;proposition:PhysicsPropositionVersion;assessment:AtlasPhysicsLearningAssessment;now:string;actor:string}):AtlasPhysicsLearningResult{
 const {proposal,verification,proposition}=input;
 if(!['VERIFIED','UNAVAILABLE'].includes(verification.lifecycle))return fail(state,'VERIFICATION_NOT_FINAL','Only a final Phase 11 verification may become Physics learning evidence.');
 if(!verification.outcome)return fail(state,'OUTCOME_MISSING','The final verification has no governed outcome.');
 const physics=proposal.relevantPhysics.find(row=>row.propositionId===proposition.propositionId&&row.version===proposition.version);
 if(!physics)return fail(state,'PHYSICS_NOT_IN_REASONING','The proposition was not part of the frozen reasoning contract.');
 if(proposition.version!==physics.version||proposition.status!==physics.status)return fail(state,'PHYSICS_VERSION_MISMATCH','The supplied Physics snapshot does not match the version used for reasoning.');
 if(verification.proposalId!==proposal.id||verification.execution.receiptId!==proposal.execution.receiptId||verification.reasoningContract.fingerprint!==proposal.reasoningContract.fingerprint)return fail(state,'LINEAGE_INVALID','Phase 9–11 lineage identities do not match.');
 const idempotencyKey=atlasActionFingerprint({proposalId:proposal.id,receiptId:verification.execution.receiptId,propositionId:proposition.propositionId,propositionVersion:proposition.version});
 const existing=state.records.find(row=>row.idempotencyKey===idempotencyKey);
 if(existing)return{ok:true,record:clone(existing),state,created:false,duplicateSuppressed:true,candidate:state.candidates.find(row=>row.id===existing.revisionCandidateId)};
 const quality=qualityOf(verification,input.assessment),classification=classify(verification.outcome.classification,quality,input.assessment.relationship);
 const record:AtlasPhysicsLearningRecord={schemaVersion:1,learningType:ATLAS_PHYSICS_LEARNING_TYPE,id:input.id,idempotencyKey,proposition:{id:proposition.propositionId,version:proposition.version,status:proposition.status,confidence:proposition.confidence,fingerprint:atlasActionFingerprint(proposition)},reasoningContractFingerprint:proposal.reasoningContract.fingerprint,actionProposalId:proposal.id,executionReceiptId:verification.execution.receiptId,verificationId:verification.id,baselineFingerprint:verification.baseline.fingerprint,expectedEffectFingerprint:verification.expectation.fingerprint,verifiedOutcome:verification.outcome.classification,verificationConfidence:verification.outcome.confidence,causalConclusion:false,evidenceRelationship:input.assessment.relationship,provenance:[...physics.provenance.map(row=>({source:row.source,sourceRef:row.sourceRef||physics.claimId,observedAt:row.observedAt})),...verification.postActionEvidence.flatMap(row=>row.provenance.map(item=>({source:item.source,sourceRef:item.sourceRef,observedAt:item.observedAt})))],evidenceTimestamp:verification.outcome.classifiedAt,classification,candidateImpact:impactOf(classification),quality,governanceState:'EVIDENCE_RECORDED',audit:[event(input.id,'LEARNING_RECORDED',input.now,input.actor,classification)]};
 const related=[record,...state.records.filter(row=>row.proposition.id===proposition.propositionId&&row.proposition.version===proposition.version)],reason=candidateReason(proposition,related);
 if(!reason)return{ok:true,record:clone(record),state:{...state,records:[record,...state.records]},created:true,duplicateSuppressed:false};
 const open=state.candidates.find(row=>row.propositionId===proposition.propositionId&&row.currentPropositionVersion===proposition.version&&['OPEN','UNDER_REVIEW'].includes(row.state));
 const summary=summarizePhysicsLearning(related),candidateId=open?.id||`physics-candidate:${atlasActionFingerprint({propositionId:proposition.propositionId,version:proposition.version,evidenceRecordIds:related.map(row=>row.id).sort()})}`;
 const candidate:HousePhysicsRevisionCandidate={schemaVersion:1,candidateType:HOUSE_PHYSICS_REVISION_CANDIDATE_TYPE,id:candidateId,propositionId:proposition.propositionId,currentPropositionVersion:proposition.version,currentStatus:proposition.status,evidenceRecordIds:related.map(row=>row.id).sort(),supportingEvidenceCount:summary.supporting.length,contradictingEvidenceCount:summary.contradicting.length,mixedOrInconclusiveEvidenceCount:summary.mixed.length,evidenceQualitySummary:summary.evidenceQualitySummary,reason,governanceQuestion:'Should human governance revise this proposition, its conditions, or its confounders?',state:open?.state||'OPEN',createdAt:open?.createdAt||input.now,provenance:related.flatMap(row=>row.provenance.map(item=>`${item.source}:${item.sourceRef}`)).filter((value,index,all)=>all.indexOf(value)===index),reviewedAt:open?.reviewedAt,reviewedBy:open?.reviewedBy,reviewNote:open?.reviewNote,audit:[...(open?.audit||[]),...(!open?[event(candidateId,'CANDIDATE_CREATED',input.now,input.actor,reason)]:[])]};
 record.revisionCandidateId=candidate.id;record.governanceState=candidate.state==='OPEN'||candidate.state==='UNDER_REVIEW'?'CANDIDATE_OPEN':'CANDIDATE_REVIEWED';record.audit.push(event(record.id,'CANDIDATE_CREATED',input.now,input.actor,candidate.id));
 const records=[record,...state.records].map(row=>candidate.evidenceRecordIds.includes(row.id)?{...row,revisionCandidateId:candidate.id,governanceState:candidate.state==='OPEN'||candidate.state==='UNDER_REVIEW'?'CANDIDATE_OPEN' as const:'CANDIDATE_REVIEWED' as const}:row);
 return{ok:true,record:clone(record),candidate:clone(candidate),state:{...state,records,candidates:open?state.candidates.map(row=>row.id===candidate.id?candidate:row):[candidate,...state.candidates]},created:true,duplicateSuppressed:false};
}

export function reviewPhysicsRevisionCandidate(state:AtlasPhysicsLearningState,id:string,input:{action:'START_REVIEW'|'ACCEPT_FOR_REVISION'|'REJECT'|'CLOSE_NO_CHANGE';actor:AtlasPhysicsReviewer;now:string;note:string}):AtlasPhysicsLearningState{
 const current=state.candidates.find(row=>row.id===id);if(!current)throw new Error('Physics revision candidate not found.');if(!input.note.trim())throw new Error('Human governance requires a review note.');
 const nextState:AtlasPhysicsCandidateState=input.action==='START_REVIEW'?'UNDER_REVIEW':input.action==='ACCEPT_FOR_REVISION'?'ACCEPTED_FOR_REVISION':input.action==='REJECT'?'REJECTED':'CLOSED_NO_CHANGE';
 if(current.state==='ACCEPTED_FOR_REVISION'||current.state==='REJECTED'||current.state==='CLOSED_NO_CHANGE'){if(current.state===nextState)return state;throw new Error('The candidate already has a final human governance decision.');}
 const type:AtlasPhysicsLearningAuditEvent['type']=nextState==='UNDER_REVIEW'?'REVIEW_STARTED':nextState==='ACCEPTED_FOR_REVISION'?'ACCEPTED_FOR_REVISION':nextState==='REJECTED'?'REJECTED':'CLOSED_NO_CHANGE';
 const next={...current,state:nextState,reviewedAt:input.now,reviewedBy:clone(input.actor),reviewNote:input.note.trim(),audit:[...current.audit,event(current.id,type,input.now,input.actor.name,input.note)]};
 return{...state,candidates:state.candidates.map(row=>row.id===id?next:row),records:state.records.map(row=>row.revisionCandidateId===id?{...row,governanceState:nextState==='UNDER_REVIEW'?'CANDIDATE_OPEN':'CANDIDATE_REVIEWED'}:row)};
}
