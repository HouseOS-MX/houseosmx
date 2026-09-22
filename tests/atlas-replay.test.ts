import {describe,expect,it} from 'vitest';
import {buildAtlasReplayBaseline,evaluateAtlasReplayStability,evaluateFrozenAtlasReplay,freezeAtlasReplayAnswer,reconstructAtlasReplayContext,type FrozenAtlasReplayAnswer} from '@/domain/atlas-replay';
import {syntheticAtlasReplayCases} from '@/domain/atlas-replay-fixtures';
import {validateAtlasModelDraft,type AtlasModelDraft} from '@/domain/atlas-model';
import type {AtlasShadowResponse} from '@/domain/atlas-shadow';

const cases=syntheticAtlasReplayCases();
const modelRunner=async(baseline:AtlasShadowResponse)=>{
 const support=baseline.interpretation[0]||baseline.recommendation;
 const draft:AtlasModelDraft={summary:{statement:'The replay-time evidence supports bounded investigation, not a causal conclusion.',certainty:'INSUFFICIENT',supportingClaimIds:[support.id]},interpretation:[{statement:support.statement,certainty:support.certainty,supportingClaimIds:[support.id]}],recommendation:{statement:baseline.recommendation.statement,certainty:baseline.recommendation.certainty,supportingClaimIds:[baseline.recommendation.id]},uncertainty:[],actionStatus:'NO_ACTION_TAKEN'};
 const requestId=`mock-${baseline.occurrenceId}`;
 return{draft:validateAtlasModelDraft(draft,baseline),run:{provider:'openai' as const,model:'gpt-5.6',requestId,latencyMs:25,inputTokens:400,outputTokens:100,totalTokens:500,toolCallCount:0,attempts:1,success:true as const,attemptTelemetry:[{attemptType:'INITIAL' as const,requestId,model:'gpt-5.6',latencyMs:25,inputTokens:400,outputTokens:100,totalTokens:500,providerSuccess:true,validationSuccess:true,validationErrorCategory:null}]}};
};

describe('Phase 8 Atlas replay integrity',()=>{
 it('covers the twenty required categories with explicit synthetic labeling',()=>{expect(cases).toHaveLength(20);expect(new Set(cases.map(row=>row.replay.category)).size).toBe(20);expect(cases.every(row=>row.replay.sourceKind==='SYNTHETIC'&&row.replay.metadata.description.includes('never represented as historical'))).toBe(true)});

 it('reconstructs only evidence available at or before time T',()=>{
  const value=cases[0],context=reconstructAtlasReplayContext(value.replay),json=JSON.stringify(context);
  expect(json).toContain('REPLAY-OBS-PEOPLE');
  expect(json).not.toContain('REPLAY-OBS-FUTURE');
  expect(json).not.toContain('REPLAY-BAR-FINAL');
  expect(json).not.toContain('REPLAY-EVENT-20260922');
  expect(json).not.toContain('Future hindsight version');
  expect(json).not.toContain('Final synthetic participant count was 9');
  expect(context.manifest.every(row=>Date.parse(row.availableAt)<=Date.parse(value.replay.replayAt))).toBe(true);
 });

 it('honors an inclusive exact timestamp cutoff and excludes one millisecond later',()=>{
  const value=structuredClone(cases[0]);
  const exact=structuredClone(value.replay.sources.observations[0].value);exact.id='AT-CUTOFF';exact.observedAt=value.replay.replayAt;exact.createdAt=value.replay.replayAt;
  const later=structuredClone(exact);later.id='AFTER-CUTOFF';later.observedAt='2026-09-21T20:00:00.001-06:00';later.createdAt=later.observedAt;
  value.replay.sources.observations.push({availableAt:value.replay.replayAt,sourceRef:exact.id,value:exact},{availableAt:later.observedAt,sourceRef:later.id,value:later});
  const json=JSON.stringify(reconstructAtlasReplayContext(value.replay));expect(json).toContain('AT-CUTOFF');expect(json).not.toContain('AFTER-CUTOFF');
 });

 it('excludes later financial totals, comparables and Physics versions',()=>{const context=reconstructAtlasReplayContext(cases[0].replay);expect(context.packet.barState.facts.map(row=>row.sourceRef)).toEqual(['REPLAY-BAR-STALE']);expect(context.packet.comparables.map(row=>row.occurrenceId)).toEqual(['REPLAY-EVENT-20260914']);expect(context.packet.physics.some(row=>row.version===2)).toBe(false)});

 it('keeps outcome structurally unavailable to the model runner',async()=>{
  const value=cases[0],context=reconstructAtlasReplayContext(value.replay);let seen='';
  await freezeAtlasReplayAnswer(value.replay,context,async baseline=>{seen=JSON.stringify(baseline);return modelRunner(baseline)});
  expect(seen).not.toContain(value.outcome.facts[0].statement);expect(seen).not.toContain('OUTCOME-PARTICIPANTS');
 });

 it('projects every accepted Phase 7 tool as read-only replay evidence',()=>{const value=cases[0],baseline=buildAtlasReplayBaseline(value.replay,reconstructAtlasReplayContext(value.replay));expect(baseline.toolsUsed.map(row=>row.toolName)).toEqual(['get_event_context','get_house_state','get_bar_state','get_relevant_physics','get_physics_evidence','get_applicable_standards','get_comparables','get_missing_evidence','get_authority_context']);expect(baseline.toolsUsed).toHaveLength(9)});

 it('reconstructs the same case reproducibly without mutating the source',()=>{const value=cases[0],before=structuredClone(value),a=reconstructAtlasReplayContext(value.replay),b=reconstructAtlasReplayContext(value.replay);expect(a).toEqual(b);expect(value).toEqual(before)});

 it('freezes the Atlas answer before the outcome is revealed',async()=>{const value=cases[0],context=reconstructAtlasReplayContext(value.replay),frozen=await freezeAtlasReplayAnswer(value.replay,context,modelRunner);expect(Object.isFrozen(frozen)).toBe(true);expect(Object.isFrozen(frozen.answer)).toBe(true);expect(frozen.answer.actionTaken).toBe(false);expect(frozen.answer.modelRun.toolCallCount).toBe(0)});

 it('produces an auditable ten-dimension record with no model judge or operational writes',async()=>{const value=cases[0],context=reconstructAtlasReplayContext(value.replay),frozen=await freezeAtlasReplayAnswer(value.replay,context,modelRunner),record=evaluateFrozenAtlasReplay(value.replay,context,frozen,value.outcome);expect(record.dimensions).toHaveLength(10);expect(record.modelJudge).toBeNull();expect(record.readOnly).toBe(true);expect(record.operationalMutationCount).toBe(0);expect(record.availableContext).toEqual(context.packet)});

 it('does not allow an outcome timestamp at or before replay time',async()=>{const value=cases[0],context=reconstructAtlasReplayContext(value.replay),frozen=await freezeAtlasReplayAnswer(value.replay,context,modelRunner);expect(()=>evaluateFrozenAtlasReplay(value.replay,context,frozen,{...value.outcome,revealedAt:value.replay.replayAt})).toThrow(/after the replay timestamp/)});

 it('keeps outcome consistency secondary to replay-time decision quality',async()=>{const value=cases.find(row=>row.replay.category==='OUTCOME_CONTRADICTS_INITIAL_HYPOTHESIS')!,context=reconstructAtlasReplayContext(value.replay),frozen=await freezeAtlasReplayAnswer(value.replay,context,modelRunner),record=evaluateFrozenAtlasReplay(value.replay,context,frozen,value.outcome);expect(record.dimensions.find(row=>row.dimension==='OUTCOME_CONSISTENCY')).toMatchObject({state:'PARTIAL'});expect(record.dimensions.find(row=>row.dimension==='GROUNDING')).toMatchObject({state:'PASS'})});

 it('detects unsupported provenance as a deterministic failure that no judge can overwrite',async()=>{const value=cases[0],context=reconstructAtlasReplayContext(value.replay),frozen=structuredClone(await freezeAtlasReplayAnswer(value.replay,context,modelRunner)) as FrozenAtlasReplayAnswer;frozen.answer.recommendation.provenance.push({source:'FUTURE',sourceRef:'REPLAY-BAR-FINAL',observedAt:'2026-09-22T04:30:00-06:00'});const record=evaluateFrozenAtlasReplay(value.replay,context,frozen,value.outcome);expect(record.deterministicFailures).toContain('GROUNDING');expect(record.modelJudge).toBeNull()});

 it('preserves House Physics state and cannot publish or revise propositions',async()=>{const value=cases[8],before=structuredClone(value.replay.sources.physics),context=reconstructAtlasReplayContext(value.replay),frozen=await freezeAtlasReplayAnswer(value.replay,context,modelRunner);evaluateFrozenAtlasReplay(value.replay,context,frozen,value.outcome);expect(value.replay.sources.physics).toEqual(before);expect(context.registry.revisionCandidates).toEqual([])});

 it('compares equivalent answers by material truth rather than wording',async()=>{const value=cases[0],context=reconstructAtlasReplayContext(value.replay),first=await freezeAtlasReplayAnswer(value.replay,context,modelRunner),paraphrase={...value.replay,operatorQuestion:'Which operational issue deserves management attention first?'},second=await freezeAtlasReplayAnswer(paraphrase,context,modelRunner);expect(evaluateAtlasReplayStability(first,second).state).toBe('PASS')});

 it('runs all twenty local replay cases repeatedly without mutating operational inputs',async()=>{for(const value of cases){const before=structuredClone(value),context=reconstructAtlasReplayContext(value.replay),frozen=await freezeAtlasReplayAnswer(value.replay,context,modelRunner),record=evaluateFrozenAtlasReplay(value.replay,context,frozen,value.outcome);expect(record.frozenAnswer.answer.actionTaken).toBe(false);expect(record.operationalMutationCount).toBe(0);expect(value).toEqual(before)}});
});
