import {atlasActionFingerprint} from '@/domain/atlas-action';
import type {AtlasPhysicsLearningRecord,HousePhysicsRevisionCandidate} from '@/domain/atlas-physics-learning';
import {currentProposition,publishRevision,type PhysicsActor,type PhysicsConfidence,type PhysicsPropositionVersion,type PhysicsRegistryState,type PhysicsStatus} from '@/domain/house-physics-registry';

export const ATLAS_PHYSICS_REVISION_SCHEMA_VERSION=1 as const;
export const ATLAS_PHYSICS_REVISION_DRAFT_TYPE='house-physics-revision-draft-v1' as const;
export const ATLAS_PHYSICS_REVISION_STATES=['DRAFT','UNDER_REVIEW','APPROVED','PUBLISHED','REJECTED','CLOSED_NO_CHANGE','STALE_REVISION'] as const;
export type AtlasPhysicsRevisionState=typeof ATLAS_PHYSICS_REVISION_STATES[number];
export type AtlasPhysicsRevisionAction='START_REVIEW'|'APPROVE'|'REJECT'|'CLOSE_NO_CHANGE';
export type AtlasPhysicsRevisionActor={id:string;name:string;role:string};
export type AtlasPhysicsRevisionAuditEvent={id:string;type:'DRAFT_CREATED'|'REVIEW_STARTED'|'APPROVED'|'REJECTED'|'CLOSED_NO_CHANGE'|'PUBLISHED'|'DUPLICATE_PUBLICATION_SUPPRESSED'|'STALE_REVISION';at:string;actor:AtlasPhysicsRevisionActor;detail:string};
export type AtlasPhysicsRevisionDiffEntry={field:'statement'|'propertyScope'|'conditions'|'status'|'confidence'|'evidenceBasis';before:string;after:string;changed:boolean};
export type AtlasPhysicsRevisionProposal={statement:string;propertyScope:'ALL'|string[];conditions:string[];status:PhysicsStatus;confidence:PhysicsConfidence;evidenceInterpretation:string};
export type AtlasPhysicsRevisionDraft={
 schemaVersion:typeof ATLAS_PHYSICS_REVISION_SCHEMA_VERSION;draftType:typeof ATLAS_PHYSICS_REVISION_DRAFT_TYPE;id:string;idempotencyKey:string;
 revisionCandidateId:string;propositionId:string;baseVersion:number;baseFingerprint:string;evidenceRecordIds:string[];
 candidateDecision:{state:'ACCEPTED_FOR_REVISION';decidedAt:string;decidedBy:{id:string;name:string};note:string};
 proposed:AtlasPhysicsRevisionProposal;diff:AtlasPhysicsRevisionDiffEntry[];rationale:string;author:AtlasPhysicsRevisionActor;createdAt:string;
 state:AtlasPhysicsRevisionState;reviewedAt?:string;reviewedBy?:AtlasPhysicsRevisionActor;reviewNote?:string;approvedAt?:string;approvedBy?:AtlasPhysicsRevisionActor;
 publishedAt?:string;publishedBy?:AtlasPhysicsRevisionActor;publishedVersion?:number;publishedFingerprint?:string;staleAgainstVersion?:number;
 audit:AtlasPhysicsRevisionAuditEvent[];
};
export type AtlasPhysicsRevisionLedger={schemaVersion:typeof ATLAS_PHYSICS_REVISION_SCHEMA_VERSION;drafts:AtlasPhysicsRevisionDraft[]};
export type AtlasPhysicsRevisionResult={ok:true;state:AtlasPhysicsRevisionLedger;draft:AtlasPhysicsRevisionDraft;created?:boolean;duplicateSuppressed?:boolean}|{ok:false;code:'CANDIDATE_NOT_ACCEPTED'|'LINEAGE_INVALID'|'NO_EXPLICIT_CHANGE'|'INVALID_LIFECYCLE'|'STALE_REVISION';message:string;state:AtlasPhysicsRevisionLedger;draft?:AtlasPhysicsRevisionDraft};
export type AtlasPhysicsPublicationResult={ok:true;state:AtlasPhysicsRevisionLedger;registry:PhysicsRegistryState;draft:AtlasPhysicsRevisionDraft;proposition:PhysicsPropositionVersion;duplicateSuppressed:boolean}|{ok:false;code:'DRAFT_NOT_APPROVED'|'STALE_REVISION';message:string;state:AtlasPhysicsRevisionLedger;registry:PhysicsRegistryState;draft:AtlasPhysicsRevisionDraft};

const clone=<T>(value:T):T=>structuredClone(value);
const display=(value:unknown)=>typeof value==='string'?value:JSON.stringify(value);
const event=(id:string,type:AtlasPhysicsRevisionAuditEvent['type'],at:string,actor:AtlasPhysicsRevisionActor,detail:string):AtlasPhysicsRevisionAuditEvent=>({id:`${id}:${type}:${at}`,type,at,actor:clone(actor),detail:detail.trim()});
const replace=(state:AtlasPhysicsRevisionLedger,draft:AtlasPhysicsRevisionDraft)=>({...state,drafts:state.drafts.map(row=>row.id===draft.id?clone(draft):row)});
export const emptyAtlasPhysicsRevisionLedger=():AtlasPhysicsRevisionLedger=>({schemaVersion:ATLAS_PHYSICS_REVISION_SCHEMA_VERSION,drafts:[]});

export function physicsRevisionDiff(current:PhysicsPropositionVersion,proposed:AtlasPhysicsRevisionProposal,evidenceRecordIds:string[]):AtlasPhysicsRevisionDiffEntry[]{
 const entry=(field:AtlasPhysicsRevisionDiffEntry['field'],before:unknown,after:unknown):AtlasPhysicsRevisionDiffEntry=>({field,before:display(before),after:display(after),changed:JSON.stringify(before)!==JSON.stringify(after)});
 return[entry('statement',current.statement,proposed.statement),entry('propertyScope',current.propertyScope,proposed.propertyScope),entry('conditions',current.conditions,proposed.conditions),entry('status',current.status,proposed.status),entry('confidence',current.confidence,proposed.confidence),entry('evidenceBasis',[],evidenceRecordIds)];
}

export function createPhysicsRevisionDraft(state:AtlasPhysicsRevisionLedger,input:{id:string;candidate:HousePhysicsRevisionCandidate;records:AtlasPhysicsLearningRecord[];proposition:PhysicsPropositionVersion;proposed:AtlasPhysicsRevisionProposal;rationale:string;author:AtlasPhysicsRevisionActor;now:string}):AtlasPhysicsRevisionResult{
 const {candidate,proposition}=input,existing=state.drafts.find(row=>row.revisionCandidateId===candidate.id);
 if(existing)return{ok:true,state,draft:clone(existing),created:false,duplicateSuppressed:true};
 if(candidate.state!=='ACCEPTED_FOR_REVISION'||!candidate.reviewedAt||!candidate.reviewedBy||!candidate.reviewNote)return{ok:false,code:'CANDIDATE_NOT_ACCEPTED',message:'Only an explicitly accepted Phase 12 revision candidate may create a draft.',state};
 const records=input.records.filter(row=>candidate.evidenceRecordIds.includes(row.id)),baseFingerprint=atlasActionFingerprint(proposition);
 if(proposition.propositionId!==candidate.propositionId||proposition.version!==candidate.currentPropositionVersion||records.length!==candidate.evidenceRecordIds.length||records.some(row=>row.proposition.id!==proposition.propositionId||row.proposition.version!==proposition.version||row.proposition.fingerprint!==baseFingerprint))return{ok:false,code:'LINEAGE_INVALID',message:'Candidate, learning evidence, and governed Physics version do not form one immutable lineage.',state};
 if(!input.proposed.statement.trim()||!input.proposed.evidenceInterpretation.trim()||!input.rationale.trim())return{ok:false,code:'NO_EXPLICIT_CHANGE',message:'A proposed statement, evidence interpretation, and revision rationale are required.',state};
 const evidenceRecordIds=[...candidate.evidenceRecordIds].sort(),diff=physicsRevisionDiff(proposition,input.proposed,evidenceRecordIds);
 if(!diff.some(row=>row.field!=='evidenceBasis'&&row.changed))return{ok:false,code:'NO_EXPLICIT_CHANGE',message:'A revision draft must explicitly change governed Physics content or state.',state};
 const idempotencyKey=atlasActionFingerprint({candidateId:candidate.id,propositionId:proposition.propositionId,baseVersion:proposition.version,evidenceRecordIds});
 const draft:AtlasPhysicsRevisionDraft={schemaVersion:1,draftType:ATLAS_PHYSICS_REVISION_DRAFT_TYPE,id:input.id,idempotencyKey,revisionCandidateId:candidate.id,propositionId:proposition.propositionId,baseVersion:proposition.version,baseFingerprint,evidenceRecordIds,candidateDecision:{state:'ACCEPTED_FOR_REVISION',decidedAt:candidate.reviewedAt,decidedBy:clone(candidate.reviewedBy),note:candidate.reviewNote},proposed:{...clone(input.proposed),statement:input.proposed.statement.trim(),evidenceInterpretation:input.proposed.evidenceInterpretation.trim()},diff,rationale:input.rationale.trim(),author:clone(input.author),createdAt:input.now,state:'DRAFT',audit:[]};
 draft.audit=[event(draft.id,'DRAFT_CREATED',input.now,input.author,`Created from accepted candidate ${candidate.id}; governed Physics is unchanged.`)];
 return{ok:true,state:{...state,drafts:[draft,...state.drafts]},draft:clone(draft),created:true,duplicateSuppressed:false};
}

export function reviewPhysicsRevisionDraft(state:AtlasPhysicsRevisionLedger,id:string,input:{action:AtlasPhysicsRevisionAction;actor:AtlasPhysicsRevisionActor;now:string;note:string}):AtlasPhysicsRevisionResult{
 const current=state.drafts.find(row=>row.id===id);if(!current)throw new Error('Physics revision draft not found.');if(!input.note.trim())throw new Error('Human revision governance requires a review note.');
 if(['PUBLISHED','REJECTED','CLOSED_NO_CHANGE','STALE_REVISION'].includes(current.state))return{ok:false,code:'INVALID_LIFECYCLE',message:`Draft is ${current.state} and cannot be reviewed again.`,state,draft:clone(current)};
 let nextState:AtlasPhysicsRevisionState,type:AtlasPhysicsRevisionAuditEvent['type'];
 if(input.action==='START_REVIEW'){if(current.state!=='DRAFT')return{ok:false,code:'INVALID_LIFECYCLE',message:'Only a draft may enter review.',state,draft:clone(current)};nextState='UNDER_REVIEW';type='REVIEW_STARTED'}
 else if(input.action==='APPROVE'){if(current.state!=='UNDER_REVIEW')return{ok:false,code:'INVALID_LIFECYCLE',message:'Only an under-review draft may be approved.',state,draft:clone(current)};nextState='APPROVED';type='APPROVED'}
 else{if(!['DRAFT','UNDER_REVIEW'].includes(current.state))return{ok:false,code:'INVALID_LIFECYCLE',message:'Only an open draft may receive a terminal no-publication decision.',state,draft:clone(current)};nextState=input.action==='REJECT'?'REJECTED':'CLOSED_NO_CHANGE';type=input.action==='REJECT'?'REJECTED':'CLOSED_NO_CHANGE'}
 const next:AtlasPhysicsRevisionDraft={...current,state:nextState,reviewedAt:input.now,reviewedBy:clone(input.actor),reviewNote:input.note.trim(),...(nextState==='APPROVED'?{approvedAt:input.now,approvedBy:clone(input.actor)}:{}),audit:[...current.audit,event(current.id,type,input.now,input.actor,input.note)]};
 return{ok:true,state:replace(state,next),draft:clone(next)};
}

export function publishPhysicsRevisionDraft(state:AtlasPhysicsRevisionLedger,registry:PhysicsRegistryState,id:string,input:{actor:AtlasPhysicsRevisionActor;now:string}):AtlasPhysicsPublicationResult{
 const current=state.drafts.find(row=>row.id===id);if(!current)throw new Error('Physics revision draft not found.');
 const existingPublication=registry.propositions.find(row=>row.propositionId===current.propositionId&&row.revisionLineage?.draftId===current.id);
 if(existingPublication){
  const duplicate:AtlasPhysicsRevisionDraft={...current,state:'PUBLISHED',publishedAt:existingPublication.revisionLineage!.publishedAt,publishedBy:current.publishedBy||clone(input.actor),publishedVersion:existingPublication.version,publishedFingerprint:atlasActionFingerprint(existingPublication),audit:[...current.audit,event(current.id,'DUPLICATE_PUBLICATION_SUPPRESSED',input.now,input.actor,'Duplicate publication request suppressed; the existing governed version was returned.')]};return{ok:true,state:replace(state,duplicate),registry,draft:clone(duplicate),proposition:clone(existingPublication),duplicateSuppressed:true};
 }
 if(current.state==='PUBLISHED')throw new Error('Published draft lineage is missing from the Physics Registry.');
 if(current.state==='STALE_REVISION')return{ok:false,code:'STALE_REVISION',message:'The draft is stale because a newer governed Physics version exists. Rebase and review are required.',state,registry,draft:clone(current)};
 if(current.state!=='APPROVED')return{ok:false,code:'DRAFT_NOT_APPROVED',message:'Explicit authorized approval is required before publication.',state,registry,draft:clone(current)};
 const base=currentProposition(registry,current.propositionId);
 if(!base||base.version!==current.baseVersion||atlasActionFingerprint(base)!==current.baseFingerprint){const stale:AtlasPhysicsRevisionDraft={...current,state:'STALE_REVISION',staleAgainstVersion:base?.version,audit:[...current.audit,event(current.id,'STALE_REVISION',input.now,input.actor,`Draft base v${current.baseVersion} is not the current governed version${base?` v${base.version}`:''}; rebase is required.`)]};return{ok:false,code:'STALE_REVISION',message:'The draft is stale because a newer governed Physics version exists. Rebase and review are required.',state:replace(state,stale),registry,draft:clone(stale)}}
 const lineage={draftId:current.id,candidateId:current.revisionCandidateId,evidenceRecordIds:clone(current.evidenceRecordIds),baseVersion:current.baseVersion,baseFingerprint:current.baseFingerprint,candidateDecisionAt:current.candidateDecision.decidedAt,candidateDecisionBy:current.candidateDecision.decidedBy.name,approvedAt:current.approvedAt!,approvedBy:current.approvedBy!.name,publishedAt:input.now,publishedBy:input.actor.name,rationale:current.rationale,evidenceInterpretation:current.proposed.evidenceInterpretation};
 const next:PhysicsPropositionVersion={...base,statement:current.proposed.statement,propertyScope:clone(current.proposed.propertyScope),conditions:clone(current.proposed.conditions),status:current.proposed.status,confidence:current.proposed.confidence,version:base.version+1,replacesVersion:base.version,createdBy:{id:input.actor.id,name:input.actor.name,role:input.actor.role},createdAt:input.now,notes:[...base.notes,`Governed revision draft ${current.id}: ${current.rationale}`],revisionLineage:lineage};
 const nextRegistry=publishRevision(registry,next),publishedFingerprint=atlasActionFingerprint(next),published:AtlasPhysicsRevisionDraft={...current,state:'PUBLISHED',publishedAt:input.now,publishedBy:clone(input.actor),publishedVersion:next.version,publishedFingerprint,audit:[...current.audit,event(current.id,'PUBLISHED',input.now,input.actor,`Explicit human publication created ${next.propositionId}:v${next.version}.`)]};
 const drafts=state.drafts.map(row=>row.id===published.id?published:row.propositionId===published.propositionId&&row.baseVersion===published.baseVersion&&['DRAFT','UNDER_REVIEW','APPROVED'].includes(row.state)?{...row,state:'STALE_REVISION' as const,staleAgainstVersion:next.version,audit:[...row.audit,event(row.id,'STALE_REVISION',input.now,input.actor,`Competing draft ${published.id} published v${next.version}; rebase is required.`)]}:row);
 return{ok:true,state:{...state,drafts},registry:nextRegistry,draft:clone(published),proposition:clone(next),duplicateSuppressed:false};
}
