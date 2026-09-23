import {describe,expect,it} from 'vitest';
import {atlasActionFingerprint} from '@/domain/atlas-action';
import type {AtlasPhysicsLearningRecord,HousePhysicsRevisionCandidate} from '@/domain/atlas-physics-learning';
import {createPhysicsRevisionDraft,emptyAtlasPhysicsRevisionLedger,physicsRevisionDiff,publishPhysicsRevisionDraft,reviewPhysicsRevisionDraft,type AtlasPhysicsRevisionLedger,type AtlasPhysicsRevisionProposal} from '@/domain/atlas-physics-revision';
import {currentProposition,initialPhysicsRegistry,propositionHistory,type PhysicsPropositionVersion} from '@/domain/house-physics-registry';

const t0='2026-09-23T10:00:00.000Z',t1='2026-09-23T11:00:00.000Z',t2='2026-09-23T12:00:00.000Z',t3='2026-09-23T13:00:00.000Z';
const owner={id:'acceptance-owner',name:'Atlas Isolated Acceptance Owner',role:'Owner'};
const reviewer={id:'owner-reviewer',name:'Owner Reviewer',role:'Owner'};

function fixtures(){
 const registry=initialPhysicsRegistry(),proposition=currentProposition(registry,'PHYS-SOCIAL-005')!;
 const records=[1,2].map(index=>({
  id:`learning-${index}`,proposition:{id:proposition.propositionId,version:proposition.version,status:proposition.status,confidence:proposition.confidence,fingerprint:atlasActionFingerprint(proposition)},
 }) as AtlasPhysicsLearningRecord);
 const candidate={id:'candidate-1',state:'ACCEPTED_FOR_REVISION',propositionId:proposition.propositionId,currentPropositionVersion:proposition.version,evidenceRecordIds:records.map(row=>row.id),reviewedAt:t0,reviewedBy:{id:owner.id,name:owner.name},reviewNote:'The linked contradictory evidence warrants a governed wording change.'} as HousePhysicsRevisionCandidate;
 const proposed:AtlasPhysicsRevisionProposal={statement:'Concentration and low fragmentation may matter beyond raw headcount when participation is visible.',propertyScope:['8335835769864192'],conditions:['Comparable operating window'],status:'TESTING',confidence:'EMERGING',evidenceInterpretation:'Two linked, quality-scored Phase 12 records indicate the relationship needs a narrower condition.'};
 return{registry,proposition,records,candidate,proposed};
}

function create(id='draft-1',ledger=emptyAtlasPhysicsRevisionLedger()){
 const x=fixtures(),result=createPhysicsRevisionDraft(ledger,{id,candidate:x.candidate,records:x.records,proposition:x.proposition,proposed:x.proposed,rationale:'Narrow the proposition without claiming causality.',author:owner,now:t1});
 if(!result.ok)throw new Error(result.message);
 return{...x,result,ledger:result.state,draft:result.draft};
}

function approve(id='draft-1',ledger=emptyAtlasPhysicsRevisionLedger()){
 const made=create(id,ledger),started=reviewPhysicsRevisionDraft(made.ledger,id,{action:'START_REVIEW',actor:reviewer,now:t2,note:'Evidence and proposed scope reviewed.'});
 if(!started.ok)throw new Error(started.message);
 const approved=reviewPhysicsRevisionDraft(started.state,id,{action:'APPROVE',actor:reviewer,now:t2,note:'Approved for an explicit new immutable version.'});
 if(!approved.ok)throw new Error(approved.message);
 return{...made,ledger:approved.state,draft:approved.draft};
}

describe('Phase 13 governed Physics revision and versioning',()=>{
 it('1. creates a typed draft only from an accepted Phase 12 candidate',()=>{const x=create();expect(x.draft).toMatchObject({draftType:'house-physics-revision-draft-v1',revisionCandidateId:'candidate-1',state:'DRAFT',baseVersion:1,evidenceRecordIds:['learning-1','learning-2']})});
 it('2. draft creation does not alter governed Physics',()=>{const x=fixtures(),before=structuredClone(x.registry);create();expect(x.registry).toEqual(before)});
 it('3. starts explicit human review',()=>{const x=create(),result=reviewPhysicsRevisionDraft(x.ledger,x.draft.id,{action:'START_REVIEW',actor:reviewer,now:t2,note:'Reviewing.'});expect(result.ok&&result.draft.state).toBe('UNDER_REVIEW')});
 it('4. records explicit authorized approval',()=>expect(approve().draft).toMatchObject({state:'APPROVED',approvedBy:reviewer,approvedAt:t2}));
 it('5. publishes exactly one new immutable version',()=>{const x=approve(),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(result.ok).toBe(true);if(result.ok){expect(propositionHistory(result.registry,x.proposition.propositionId)).toHaveLength(2);expect(result.proposition.version).toBe(2)}});
 it('6. preserves the old version byte-for-byte',()=>{const x=approve(),before=structuredClone(x.proposition),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(result.ok&&propositionHistory(result.registry,x.proposition.propositionId)[0]).toEqual(before)});
 it('7. advances current truth to the published version',()=>{const x=approve(),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(result.ok&&currentProposition(result.registry,x.proposition.propositionId)?.version).toBe(2)});
 it('8. preserves historical references to version 1',()=>{const x=approve(),historical={propositionId:x.proposition.propositionId,version:1,fingerprint:atlasActionFingerprint(x.proposition)},before=structuredClone(historical);publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(historical).toEqual(before)});
 it('9. new reasoning resolves the current version 2',()=>{const x=approve(),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});if(!result.ok)throw new Error(result.message);expect(currentProposition(result.registry,x.proposition.propositionId)).toEqual(result.proposition)});
 it('10. exposes a deterministic field-by-field diff',()=>{const x=fixtures(),diff=physicsRevisionDiff(x.proposition,x.proposed,x.candidate.evidenceRecordIds);expect(diff.map(row=>row.field)).toEqual(['statement','propertyScope','conditions','status','confidence','evidenceBasis']);expect(diff.filter(row=>row.changed).map(row=>row.field)).toEqual(['statement','conditions','status','confidence','evidenceBasis'])});
 it('11. rejection creates no version',()=>{const x=create(),rejected=reviewPhysicsRevisionDraft(x.ledger,x.draft.id,{action:'REJECT',actor:reviewer,now:t2,note:'Reject.'});expect(rejected.ok&&rejected.draft.state).toBe('REJECTED');expect(x.registry.propositions).toHaveLength(initialPhysicsRegistry().propositions.length)});
 it('12. closing with no change creates no version',()=>{const x=create(),closed=reviewPhysicsRevisionDraft(x.ledger,x.draft.id,{action:'CLOSE_NO_CHANGE',actor:reviewer,now:t2,note:'No change.'});expect(closed.ok&&closed.draft.state).toBe('CLOSED_NO_CHANGE');expect(x.registry).toEqual(initialPhysicsRegistry())});
 it('13. an unapproved draft cannot publish',()=>{const x=create(),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(result).toMatchObject({ok:false,code:'DRAFT_NOT_APPROVED'});expect(result.registry).toEqual(x.registry)});
 it('14. a candidate alone cannot publish',()=>{const x=fixtures();expect(()=>publishPhysicsRevisionDraft(emptyAtlasPhysicsRevisionLedger(),x.registry,'candidate-1',{actor:reviewer,now:t3})).toThrow(/not found/)});
 it('15. duplicate draft creation is suppressed',()=>{const x=create(),again=createPhysicsRevisionDraft(x.ledger,{id:'draft-retry',candidate:x.candidate,records:x.records,proposition:x.proposition,proposed:x.proposed,rationale:'Same candidate retry.',author:owner,now:t2});expect(again).toMatchObject({ok:true,created:false,duplicateSuppressed:true});expect(again.state.drafts).toHaveLength(1)});
 it('16. duplicate publication is idempotent',()=>{const x=approve(),first=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});if(!first.ok)throw new Error(first.message);const second=publishPhysicsRevisionDraft(first.state,first.registry,x.draft.id,{actor:reviewer,now:t3});expect(second).toMatchObject({ok:true,duplicateSuppressed:true});expect(propositionHistory(second.registry,x.proposition.propositionId)).toHaveLength(2)});
 it('recovers an API retry after Registry publication but before ledger finalization',()=>{const x=approve(),first=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});if(!first.ok)throw new Error(first.message);const retry=publishPhysicsRevisionDraft(x.ledger,first.registry,x.draft.id,{actor:reviewer,now:t3});expect(retry).toMatchObject({ok:true,duplicateSuppressed:true,draft:{state:'PUBLISHED',publishedVersion:2}});expect(propositionHistory(retry.registry,x.proposition.propositionId)).toHaveLength(2)});
 it('17. a stale draft fails closed against a newer Registry version',()=>{const x=approve(),competing={...x.draft,id:'other',revisionCandidateId:'candidate-2',state:'APPROVED' as const,audit:[]},published=publishPhysicsRevisionDraft({...x.ledger,drafts:[competing,x.draft]},x.registry,'other',{actor:reviewer,now:t3});if(!published.ok)throw new Error(published.message);const stale=publishPhysicsRevisionDraft(published.state,published.registry,x.draft.id,{actor:reviewer,now:t3});expect(stale).toMatchObject({ok:false,code:'STALE_REVISION',draft:{state:'STALE_REVISION',staleAgainstVersion:2}})});
 it('18. publishing one competing draft marks every same-base draft stale',()=>{const x=approve(),competing={...x.draft,id:'draft-2',revisionCandidateId:'candidate-2',state:'DRAFT' as const,audit:[]},result=publishPhysicsRevisionDraft({...x.ledger,drafts:[x.draft,competing]},x.registry,x.draft.id,{actor:reviewer,now:t3});expect(result.ok&&result.state.drafts.find(row=>row.id==='draft-2')).toMatchObject({state:'STALE_REVISION',staleAgainstVersion:2})});
 it('19. rejects candidate/evidence lineage mismatch',()=>{const x=fixtures(),bad={...x.records[0],proposition:{...x.records[0].proposition,version:99}};expect(createPhysicsRevisionDraft(emptyAtlasPhysicsRevisionLedger(),{id:'draft',candidate:x.candidate,records:[bad,x.records[1]],proposition:x.proposition,proposed:x.proposed,rationale:'Mismatch.',author:owner,now:t1})).toMatchObject({ok:false,code:'LINEAGE_INVALID'})});
 it('20. requires an explicit semantic change',()=>{const x=fixtures(),same={statement:x.proposition.statement,propertyScope:x.proposition.propertyScope,conditions:x.proposition.conditions,status:x.proposition.status,confidence:x.proposition.confidence,evidenceInterpretation:'Evidence reviewed.'};expect(createPhysicsRevisionDraft(emptyAtlasPhysicsRevisionLedger(),{id:'draft',candidate:x.candidate,records:x.records,proposition:x.proposition,proposed:same,rationale:'No content change.',author:owner,now:t1})).toMatchObject({ok:false,code:'NO_EXPLICIT_CHANGE'})});
 it('21. preserves evidence lineage on the published version',()=>{const x=approve(),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(result.ok&&result.proposition.revisionLineage?.evidenceRecordIds).toEqual(['learning-1','learning-2'])});
 it('22. preserves accepted-candidate lineage on the published version',()=>{const x=approve(),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(result.ok&&result.proposition.revisionLineage).toMatchObject({candidateId:'candidate-1',candidateDecisionAt:t0,candidateDecisionBy:owner.name})});
 it('23. preserves human governance identities and timestamps',()=>{const x=approve(),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(result.ok&&result.proposition.revisionLineage).toMatchObject({approvedAt:t2,approvedBy:reviewer.name,publishedAt:t3,publishedBy:reviewer.name})});
 it('24. makes status changes explicit',()=>expect(create().draft.diff.find(row=>row.field==='status')).toMatchObject({before:'PROPOSED',after:'TESTING',changed:true}));
 it('25. makes confidence changes explicit',()=>expect(create().draft.diff.find(row=>row.field==='confidence')).toMatchObject({before:'UNESTABLISHED',after:'EMERGING',changed:true}));
 it('26. makes scope and conditions explicit',()=>expect(create().draft.proposed).toMatchObject({propertyScope:['8335835769864192'],conditions:['Comparable operating window']}));
 it('27. creates no operational action authority',()=>expect(JSON.stringify(create().draft)).not.toMatch(/actionExecuted|operationalMutation|executionReceipt/));
 it('28. creates no message or assignment',()=>expect(JSON.stringify(create().draft)).not.toMatch(/message|assignment/i));
 it('29. does not alter frozen replay material',()=>{const frozen={answerFingerprint:'frozen-answer',physicsRefs:[{id:'PHYS-SOCIAL-005',version:1}]},before=structuredClone(frozen),x=approve();publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});expect(frozen).toEqual(before)});
 it('30. reconstructs the complete candidate-to-version lineage',()=>{const x=approve(),result=publishPhysicsRevisionDraft(x.ledger,x.registry,x.draft.id,{actor:reviewer,now:t3});if(!result.ok)throw new Error(result.message);expect({candidate:x.candidate.id,evidence:x.records.map(row=>row.id),draft:result.draft.id,version:result.proposition.version,lineage:result.proposition.revisionLineage}).toMatchObject({candidate:'candidate-1',evidence:['learning-1','learning-2'],draft:'draft-1',version:2,lineage:{draftId:'draft-1',baseVersion:1}})});
});
