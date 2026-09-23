import {atlasActionFingerprint,type AtlasActionProposal,type AtlasSyntheticTarget} from '@/domain/atlas-action';

export const ATLAS_VERIFICATION_SCHEMA_VERSION=1 as const;
export const ATLAS_VERIFICATION_TYPE='atlas-verification-v1' as const;
export const ATLAS_VERIFICATION_LIFECYCLE=['PENDING','DUE','IN_PROGRESS','VERIFIED','UNAVAILABLE','EXPIRED'] as const;
export const ATLAS_VERIFICATION_OUTCOMES=['EXPECTED_EFFECT_OBSERVED','PARTIAL_EFFECT_OBSERVED','NO_MEANINGFUL_CHANGE','CONTRARY_EFFECT_OBSERVED','OUTCOME_UNAVAILABLE','INSUFFICIENT_EVIDENCE'] as const;
export const ATLAS_VERIFICATION_CONFIDENCE=['HIGH','MODERATE','LOW','INSUFFICIENT'] as const;
export const ATLAS_VERIFICATION_FOLLOW_UP=['CLOSED','REVIEW_REQUIRED','REASONING_REQUIRED','HUMAN_VERIFICATION_REQUIRED'] as const;
export type AtlasVerificationLifecycle=typeof ATLAS_VERIFICATION_LIFECYCLE[number];
export type AtlasVerificationOutcome=typeof ATLAS_VERIFICATION_OUTCOMES[number];
export type AtlasVerificationConfidence=typeof ATLAS_VERIFICATION_CONFIDENCE[number];
export type AtlasVerificationFollowUp=typeof ATLAS_VERIFICATION_FOLLOW_UP[number];
export type AtlasVerificationMode='AUTOMATIC'|'HUMAN_REQUIRED';
export type AtlasVerificationDueState='NOT_YET_DUE'|'DUE'|'OVERDUE'|'ALREADY_VERIFIED'|'UNAVAILABLE'|'EXPIRED';
export type AtlasVerificationFailureCode='ACTION_NOT_EXECUTED'|'MISSING_EXECUTION_RECEIPT'|'MISSING_BASELINE'|'MISSING_EXPECTED_EFFECT'|'IMMUTABLE_SNAPSHOT_CHANGED'|'VERIFICATION_NOT_DUE'|'VERIFICATION_EXPIRED'|'TARGET_CHANGED'|'HUMAN_VERIFICATION_REQUIRED'|'INVALID_EVIDENCE'|'ALREADY_VERIFIED';

export type AtlasVerificationProvenance={source:string;sourceRef:string;truth:'OBSERVED'|'MANUAL'|'MISSING'|'CONFLICTING'|'UNAVAILABLE';freshness:'CURRENT'|'STALE'|'MISSING'|'UNAVAILABLE';observedAt?:string};
export type AtlasBaselineEvidence={id:string;statement:string;observedAt:string;provenance:AtlasVerificationProvenance[]};
export type AtlasPostActionEvidence={
 id:string;
 targetId:string;
 targetVersion:number;
 statement:string;
 observedAt:string;
 comparison:'MATCHES_EXPECTATION'|'PARTIAL_MATCH'|'NO_CHANGE'|'OPPOSES_EXPECTATION'|'UNAVAILABLE'|'INSUFFICIENT';
 provenance:AtlasVerificationProvenance[];
};
export type AtlasVerificationAuditEvent={id:string;type:'VERIFICATION_CREATED'|'BECAME_DUE'|'STARTED'|'EVIDENCE_CAPTURED'|'CLASSIFIED'|'HUMAN_REQUIRED'|'HUMAN_VERIFIED'|'DUPLICATE_SUPPRESSED'|'UNAVAILABLE'|'EXPIRED';at:string;actor:string;detail?:string};

export type AtlasVerificationRecord={
 schemaVersion:typeof ATLAS_VERIFICATION_SCHEMA_VERSION;
 verificationType:typeof ATLAS_VERIFICATION_TYPE;
 id:string;
 idempotencyKey:string;
 propertyId:string;
 proposalId:string;
 reasoningContract:{fingerprint:string};
 execution:{receiptId:string;executedAt:string;status:'SUCCEEDED'|'OUTCOME_UNKNOWN';resultingState?:string;fingerprint:string};
 target:{id:string;kind:'SYNTHETIC_ACCEPTANCE_FIXTURE';version:number;state:string;fingerprint:string};
 baseline:{capturedAt:string;evidence:AtlasBaselineEvidence[];fingerprint:string};
 expectation:{effect:AtlasActionProposal['expectedEffect'];method:AtlasActionProposal['verificationPlan']['method'];dueAt:string;overdueAt:string;expiresAt:string;fingerprint:string};
 mode:AtlasVerificationMode;
 lifecycle:AtlasVerificationLifecycle;
 postActionEvidence:AtlasPostActionEvidence[];
 postActionEvidenceFingerprint?:string;
 missingEvidence:string[];
 conflictingEvidence:string[];
 outcome?:{classification:AtlasVerificationOutcome;confidence:AtlasVerificationConfidence;statement:string;causalConclusion:false;classifiedAt:string};
 followUpState:AtlasVerificationFollowUp;
 humanVerification?:{classification:AtlasVerificationOutcome;statement:string;provenance:AtlasVerificationProvenance[];recordedAt:string;recordedBy:{id:string;name:string}};
 audit:AtlasVerificationAuditEvent[];
};

export type AtlasVerificationState={schemaVersion:typeof ATLAS_VERIFICATION_SCHEMA_VERSION;records:AtlasVerificationRecord[]};
export type AtlasVerificationResult={ok:true;record:AtlasVerificationRecord;state:AtlasVerificationState;created?:boolean;duplicateSuppressed?:boolean}|{ok:false;code:AtlasVerificationFailureCode;message:string;record?:AtlasVerificationRecord;state:AtlasVerificationState};

const clone=<T>(value:T):T=>structuredClone(value);
// Verification snapshots cross the managed JSON storage boundary before they are
// evaluated. Strip optional `undefined` properties before fingerprinting so the
// stored representation validates identically after that round trip.
const durableClone=<T>(value:T):T=>JSON.parse(JSON.stringify(value)) as T;
const time=(value:string)=>{const parsed=Date.parse(value);if(!Number.isFinite(parsed))throw new Error(`Invalid governed timestamp: ${value}`);return parsed};
const audit=(id:string,type:AtlasVerificationAuditEvent['type'],at:string,actor:string,detail?:string):AtlasVerificationAuditEvent=>({id:`${id}:${type}:${at}`,type,at,actor,detail:detail?.trim()||undefined});
const replace=(state:AtlasVerificationState,record:AtlasVerificationRecord):AtlasVerificationState=>({...state,records:state.records.map(row=>row.id===record.id?clone(record):row)});
const fail=(state:AtlasVerificationState,code:AtlasVerificationFailureCode,message:string,record?:AtlasVerificationRecord):AtlasVerificationResult=>({ok:false,code,message,record:record?clone(record):undefined,state});
const snapshotValid=(record:AtlasVerificationRecord)=>record.baseline.fingerprint===atlasActionFingerprint({capturedAt:record.baseline.capturedAt,evidence:record.baseline.evidence})&&record.expectation.fingerprint===atlasActionFingerprint({effect:record.expectation.effect,method:record.expectation.method,dueAt:record.expectation.dueAt,overdueAt:record.expectation.overdueAt,expiresAt:record.expectation.expiresAt})&&record.execution.fingerprint===atlasActionFingerprint({receiptId:record.execution.receiptId,executedAt:record.execution.executedAt,status:record.execution.status,resultingState:record.execution.resultingState});
const evidenceFingerprint=(evidence:AtlasPostActionEvidence[])=>atlasActionFingerprint([...evidence].sort((a,b)=>a.id.localeCompare(b.id)));

export const emptyAtlasVerificationState=():AtlasVerificationState=>({schemaVersion:ATLAS_VERIFICATION_SCHEMA_VERSION,records:[]});

export function createAtlasVerificationObligation(state:AtlasVerificationState,input:{id:string;proposal:AtlasActionProposal;target:AtlasSyntheticTarget;baseline:AtlasBaselineEvidence[];now:string;windowMs?:number;overdueAfterMs?:number}):AtlasVerificationResult{
 const {proposal,target}=input,execution=proposal.execution;
 if(!['SUCCEEDED','OUTCOME_UNKNOWN'].includes(execution.status)||!execution.completedAt)return fail(state,'ACTION_NOT_EXECUTED','A completed Phase 10 execution is required.');
 if(!execution.receiptId)return fail(state,'MISSING_EXECUTION_RECEIPT','A frozen execution receipt is required.');
 if(!input.baseline.length)return fail(state,'MISSING_BASELINE','A frozen evidence-linked baseline is required.');
 if(!proposal.expectedEffect?.statement?.trim()||!proposal.verificationPlan?.method?.expectedEffectOccurred?.trim())return fail(state,'MISSING_EXPECTED_EFFECT','A frozen expected effect and verification method are required.');
 if(target.id!==proposal.target.id||!target.actionReceipts.includes(execution.receiptId))return fail(state,'TARGET_CHANGED','The executed synthetic target does not match the proposal receipt.');
 const dueAt=proposal.execution.verificationDueAt||proposal.verificationPlan.dueAt,due=time(dueAt),overdueAt=new Date(due+(input.overdueAfterMs??30*60_000)).toISOString(),expiresAt=new Date(due+(input.windowMs??2*60*60_000)).toISOString();
 const idempotencyKey=atlasActionFingerprint({proposalId:proposal.id,receiptId:execution.receiptId,targetId:target.id});
 const existing=state.records.find(row=>row.idempotencyKey===idempotencyKey);
 if(existing)return{ok:true,record:clone(existing),state,created:false,duplicateSuppressed:true};
 const baseline={capturedAt:proposal.createdAt,evidence:durableClone(input.baseline),fingerprint:''};baseline.fingerprint=atlasActionFingerprint({capturedAt:baseline.capturedAt,evidence:baseline.evidence});
 const expectation={effect:durableClone(proposal.expectedEffect),method:durableClone(proposal.verificationPlan.method),dueAt,overdueAt,expiresAt,fingerprint:''};expectation.fingerprint=atlasActionFingerprint({effect:expectation.effect,method:expectation.method,dueAt,overdueAt,expiresAt});
 const executionSnapshot={receiptId:execution.receiptId,executedAt:execution.completedAt,status:execution.status as 'SUCCEEDED'|'OUTCOME_UNKNOWN',resultingState:execution.resultingState,fingerprint:''};executionSnapshot.fingerprint=atlasActionFingerprint({receiptId:executionSnapshot.receiptId,executedAt:executionSnapshot.executedAt,status:executionSnapshot.status,resultingState:executionSnapshot.resultingState});
 const targetSnapshot={id:target.id,kind:target.kind,version:target.version,state:target.state,fingerprint:atlasActionFingerprint(target)};
 const mode:AtlasVerificationMode=proposal.expectedEffect.observable&&proposal.verificationPlan.method.state==='DEFINED'?'AUTOMATIC':'HUMAN_REQUIRED';
 const record:AtlasVerificationRecord={schemaVersion:ATLAS_VERIFICATION_SCHEMA_VERSION,verificationType:ATLAS_VERIFICATION_TYPE,id:input.id,idempotencyKey,propertyId:proposal.propertyId,proposalId:proposal.id,reasoningContract:{fingerprint:proposal.reasoningContract.fingerprint},execution:executionSnapshot,target:targetSnapshot,baseline,expectation,mode,lifecycle:time(input.now)>=due?'DUE':'PENDING',postActionEvidence:[],missingEvidence:[],conflictingEvidence:[],followUpState:mode==='HUMAN_REQUIRED'?'HUMAN_VERIFICATION_REQUIRED':'REVIEW_REQUIRED',audit:[audit(input.id,'VERIFICATION_CREATED',input.now,'House OS','Frozen before-action expectation and execution lineage.'),...(time(input.now)>=due?[audit(input.id,'BECAME_DUE',input.now,'House OS')]:[]),...(mode==='HUMAN_REQUIRED'?[audit(input.id,'HUMAN_REQUIRED',input.now,'House OS','The expected effect is not machine-observable.')]:[])]};
 return{ok:true,record:clone(record),state:{...state,records:[record,...state.records]},created:true};
}

export function atlasVerificationDueState(record:AtlasVerificationRecord,now:string):AtlasVerificationDueState{
 if(record.lifecycle==='VERIFIED')return'ALREADY_VERIFIED';
 if(record.lifecycle==='UNAVAILABLE')return'UNAVAILABLE';
 if(record.lifecycle==='EXPIRED'||time(now)>time(record.expectation.expiresAt))return'EXPIRED';
 if(time(now)<time(record.expectation.dueAt))return'NOT_YET_DUE';
 return time(now)>time(record.expectation.overdueAt)?'OVERDUE':'DUE';
}

export function refreshAtlasVerification(state:AtlasVerificationState,id:string,now:string):AtlasVerificationResult{
 const current=state.records.find(row=>row.id===id);if(!current)return fail(state,'INVALID_EVIDENCE','Verification obligation not found.');
 if(!snapshotValid(current))return fail(state,'IMMUTABLE_SNAPSHOT_CHANGED','Frozen baseline, expectation, or execution history changed.',current);
 const due=atlasVerificationDueState(current,now);
 if(due==='EXPIRED'&&current.lifecycle!=='EXPIRED'){const next={...current,lifecycle:'EXPIRED' as const,followUpState:'HUMAN_VERIFICATION_REQUIRED' as const,audit:[...current.audit,audit(current.id,'EXPIRED',now,'House OS')]};return{ok:true,record:clone(next),state:replace(state,next)}}
 if((due==='DUE'||due==='OVERDUE')&&current.lifecycle==='PENDING'){const next={...current,lifecycle:'DUE' as const,audit:[...current.audit,audit(current.id,'BECAME_DUE',now,'House OS',due)]};return{ok:true,record:clone(next),state:replace(state,next)}}
 return{ok:true,record:clone(current),state,duplicateSuppressed:true};
}

export function beginAtlasVerification(state:AtlasVerificationState,id:string,now:string):AtlasVerificationResult{
 const refreshed=refreshAtlasVerification(state,id,now);if(!refreshed.ok)return refreshed;const current=refreshed.record,due=atlasVerificationDueState(current,now);
 if(due==='NOT_YET_DUE')return fail(refreshed.state,'VERIFICATION_NOT_DUE','Verification is not yet due.',current);
 if(due==='EXPIRED')return fail(refreshed.state,'VERIFICATION_EXPIRED','The verification window expired.',current);
 if(due==='ALREADY_VERIFIED'||current.lifecycle==='IN_PROGRESS')return{ok:true,record:current,state:refreshed.state,duplicateSuppressed:true};
 if(due==='UNAVAILABLE')return fail(refreshed.state,'ALREADY_VERIFIED','The outcome was already recorded as unavailable.',current);
 const next={...current,lifecycle:'IN_PROGRESS' as const,audit:[...current.audit,audit(current.id,'STARTED',now,'House OS')]};return{ok:true,record:clone(next),state:replace(refreshed.state,next)};
}

function classificationFor(evidence:AtlasPostActionEvidence[]):{classification:AtlasVerificationOutcome;confidence:AtlasVerificationConfidence;statement:string;followUp:AtlasVerificationFollowUp;lifecycle:AtlasVerificationLifecycle;missing:string[];conflicts:string[]}{
 const missing=evidence.filter(row=>row.comparison==='INSUFFICIENT'||row.provenance.some(item=>item.truth==='MISSING'||item.freshness==='MISSING')).map(row=>row.id);
 const unavailable=evidence.some(row=>row.comparison==='UNAVAILABLE'||row.provenance.some(item=>item.truth==='UNAVAILABLE'||item.freshness==='UNAVAILABLE'));
 const stale=evidence.filter(row=>row.provenance.some(item=>item.freshness==='STALE')).map(row=>row.id);
 const comparisons=[...new Set(evidence.filter(row=>!['INSUFFICIENT','UNAVAILABLE'].includes(row.comparison)).map(row=>row.comparison))];
 const conflicts=evidence.filter(row=>row.provenance.some(item=>item.truth==='CONFLICTING')).map(row=>row.id);if(comparisons.length>1)conflicts.push(...evidence.map(row=>row.id));
 if(unavailable)return{classification:'OUTCOME_UNAVAILABLE',confidence:'INSUFFICIENT',statement:'The bounded source cannot establish the post-action outcome.',followUp:'HUMAN_VERIFICATION_REQUIRED',lifecycle:'UNAVAILABLE',missing,conflicts};
 if(!evidence.length||missing.length||stale.length||conflicts.length)return{classification:'INSUFFICIENT_EVIDENCE',confidence:'INSUFFICIENT',statement:stale.length?'Post-action evidence is stale and cannot establish the current outcome.':conflicts.length?'Post-action evidence conflicts; no synthetic consensus was created.':'Required post-action evidence is missing or insufficient.',followUp:'REVIEW_REQUIRED',lifecycle:'VERIFIED',missing:[...new Set([...missing,...stale])],conflicts:[...new Set(conflicts)]};
 const comparison=comparisons[0];
 if(comparison==='MATCHES_EXPECTATION')return{classification:'EXPECTED_EFFECT_OBSERVED',confidence:evidence.length>1?'HIGH':'MODERATE',statement:'The expected effect is present in current bounded post-action evidence.',followUp:'CLOSED',lifecycle:'VERIFIED',missing,conflicts};
 if(comparison==='PARTIAL_MATCH')return{classification:'PARTIAL_EFFECT_OBSERVED',confidence:'MODERATE',statement:'Current evidence shows part, but not all, of the frozen expected effect.',followUp:'REVIEW_REQUIRED',lifecycle:'VERIFIED',missing,conflicts};
 if(comparison==='NO_CHANGE')return{classification:'NO_MEANINGFUL_CHANGE',confidence:'MODERATE',statement:'Current evidence shows no meaningful change from the frozen baseline.',followUp:'REASONING_REQUIRED',lifecycle:'VERIFIED',missing,conflicts};
 return{classification:'CONTRARY_EFFECT_OBSERVED',confidence:'MODERATE',statement:'Current evidence moved contrary to the frozen expected effect.',followUp:'REASONING_REQUIRED',lifecycle:'VERIFIED',missing,conflicts};
}

export function verifyAtlasOutcome(state:AtlasVerificationState,id:string,input:{now:string;target:AtlasSyntheticTarget;evidence:AtlasPostActionEvidence[]}):AtlasVerificationResult{
 const begun=beginAtlasVerification(state,id,input.now);if(!begun.ok)return begun;const current=begun.record;
 if(current.lifecycle==='VERIFIED'||current.lifecycle==='UNAVAILABLE')return{ok:true,record:current,state:begun.state,duplicateSuppressed:true};
 if(current.mode==='HUMAN_REQUIRED')return fail(begun.state,'HUMAN_VERIFICATION_REQUIRED','This expected effect requires an authorized human observation.',current);
 if(input.target.id!==current.target.id||input.target.version!==current.target.version||atlasActionFingerprint(input.target)!==current.target.fingerprint)return fail(begun.state,'TARGET_CHANGED','The synthetic target changed after execution; fresh reasoning is required.',current);
 if(input.evidence.some(row=>row.targetId!==current.target.id||row.targetVersion!==current.target.version))return fail(begun.state,'TARGET_CHANGED','Post-action evidence does not belong to the frozen executed target.',current);
 const fingerprint=evidenceFingerprint(input.evidence);if(current.postActionEvidenceFingerprint===fingerprint)return{ok:true,record:current,state:begun.state,duplicateSuppressed:true};
 if(current.postActionEvidence.length)return fail(begun.state,'ALREADY_VERIFIED','A different verification result is already recorded.',current);
 const outcome=classificationFor(input.evidence),next:AtlasVerificationRecord={...current,lifecycle:outcome.lifecycle,postActionEvidence:clone(input.evidence),postActionEvidenceFingerprint:fingerprint,missingEvidence:outcome.missing,conflictingEvidence:outcome.conflicts,outcome:{classification:outcome.classification,confidence:outcome.confidence,statement:outcome.statement,causalConclusion:false,classifiedAt:input.now},followUpState:outcome.followUp,audit:[...current.audit,audit(current.id,'EVIDENCE_CAPTURED',input.now,'House OS',`${input.evidence.length} bounded evidence record(s).`),audit(current.id,outcome.lifecycle==='UNAVAILABLE'?'UNAVAILABLE':'CLASSIFIED',input.now,'House OS',outcome.classification)]};
 return{ok:true,record:clone(next),state:replace(begun.state,next)};
}

export function recordHumanAtlasVerification(state:AtlasVerificationState,id:string,input:{now:string;actor:{id:string;name:string};classification:AtlasVerificationOutcome;statement:string;provenance:AtlasVerificationProvenance[]}):AtlasVerificationResult{
 const begun=beginAtlasVerification(state,id,input.now);if(!begun.ok)return begun;const current=begun.record;
 if(current.lifecycle==='VERIFIED')return{ok:true,record:current,state:begun.state,duplicateSuppressed:true};
 if(!input.statement.trim()||!input.provenance.length)return fail(begun.state,'INVALID_EVIDENCE','Human verification requires a statement and provenance.',current);
 if(!ATLAS_VERIFICATION_OUTCOMES.includes(input.classification))return fail(begun.state,'INVALID_EVIDENCE','Unsupported outcome classification.',current);
 const confidence:AtlasVerificationConfidence=input.classification==='OUTCOME_UNAVAILABLE'||input.classification==='INSUFFICIENT_EVIDENCE'?'INSUFFICIENT':'MODERATE',followUp:AtlasVerificationFollowUp=input.classification==='EXPECTED_EFFECT_OBSERVED'?'CLOSED':input.classification==='OUTCOME_UNAVAILABLE'?'HUMAN_VERIFICATION_REQUIRED':input.classification==='PARTIAL_EFFECT_OBSERVED'?'REVIEW_REQUIRED':'REASONING_REQUIRED';
 const next:AtlasVerificationRecord={...current,lifecycle:input.classification==='OUTCOME_UNAVAILABLE'?'UNAVAILABLE':'VERIFIED',outcome:{classification:input.classification,confidence,statement:input.statement.trim(),causalConclusion:false,classifiedAt:input.now},followUpState:followUp,humanVerification:{classification:input.classification,statement:input.statement.trim(),provenance:clone(input.provenance),recordedAt:input.now,recordedBy:clone(input.actor)},audit:[...current.audit,audit(current.id,'HUMAN_VERIFIED',input.now,input.actor.name,input.classification)]};
 return{ok:true,record:clone(next),state:replace(begun.state,next)};
}
