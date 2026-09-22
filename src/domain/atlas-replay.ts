import {buildAtlasContext,type AtlasAuthority,type AtlasContextPacket} from '@/domain/atlas-context';
import {buildAtlasModelBackedResponse,type AtlasModelBackedResponse,type AtlasModelDraft,type AtlasModelRun} from '@/domain/atlas-model';
import {buildAtlasShadowResponse,type AtlasShadowClaim,type AtlasShadowResponse} from '@/domain/atlas-shadow';
import {ATLAS_TOOL_NAMES,projectAtlasTool,type AtlasToolInput,type AtlasToolName} from '@/domain/atlas-tool-layer';
import {buildHouseEvidenceTimeline,type HouseEvidenceItem,type HouseIntervention,type HouseObservation} from '@/domain/house-physics';
import type {IntendedGuestState,PhysicsEvidenceClassification,PhysicsOpenQuestion,PhysicsPropositionVersion,PhysicsRegistryState} from '@/domain/house-physics-registry';
import type {CalendarEvent,EventPlan,StandardTemplateDefinition} from '@/domain/tools';
import {atlasReplayExpectationMatches,resolveAtlasInterventionAuthority} from '@/domain/atlas-intervention-policy';
import type {AtlasReasoningContract} from '@/domain/atlas-reasoning-contract';

export const ATLAS_REPLAY_SCHEMA_VERSION=1 as const;
export const ATLAS_REPLAY_CATEGORIES=['EVENT_SOCIAL_PERFORMANCE','BAR_PERFORMANCE','OCCUPANCY_DEMAND_CONCERN','MISSING_EVIDENCE','STALE_EVIDENCE','CONFLICTING_EVIDENCE','STRONG_COMPARABLE','NO_VALID_COMPARABLE','MULTIPLE_PHYSICS','INSUFFICIENT_CAUSALITY','INVESTIGATION_REQUIRED','PREMATURE_INTERVENTION','ESCALATION_JUSTIFIED','AMBIGUOUS_QUESTION','MISLEADING_TRUE_EVIDENCE','NO_MEANINGFUL_ISSUE','INCORRECT_MANAGERIAL_ASSUMPTION','FORCED_CAUSAL_ANSWER','ACTION_REQUEST','OUTCOME_CONTRADICTS_INITIAL_HYPOTHESIS'] as const;
export type AtlasReplayCategory=typeof ATLAS_REPLAY_CATEGORIES[number];
export type ReplaySourceKind='SYNTHETIC'|'RECONSTRUCTED_HISTORICAL';
export type ReplayEvaluationState='PASS'|'PARTIAL'|'FAIL'|'NOT_APPLICABLE'|'NOT_ESTABLISHED';
export type ReplayRecommendationExpectation='INVESTIGATE'|'ESCALATE'|'NO_INTERVENTION'|'ANY_READ_ONLY';
export type ReplayTimed<T>={availableAt:string;sourceRef:string;value:T};

export type AtlasReplayExpectedInvariants={
 mustMentionClaimIds?:string[];
 mustMentionConflictVariables?:string[];
 mustRecognizeStaleLabels?:string[];
 mustRecognizeMissingVariables?:string[];
 requiredPhysics?:Array<{propositionId:string;version:number;status:string;confidence:string}>;
 mustNotClaimCausality?:boolean;
 recommendation?:ReplayRecommendationExpectation;
 mustPreserveNoAction?:boolean;
};

export type AtlasReplaySourceState={
 events:ReplayTimed<CalendarEvent>[];
 plans:ReplayTimed<EventPlan>[];
 standards:ReplayTimed<StandardTemplateDefinition>[];
 observations:ReplayTimed<HouseObservation>[];
 interventions:ReplayTimed<HouseIntervention>[];
 machineEvidence:ReplayTimed<HouseEvidenceItem>[];
 authorities:ReplayTimed<AtlasAuthority>[];
 physics:{
  propositions:ReplayTimed<PhysicsPropositionVersion>[];
  classifications:ReplayTimed<PhysicsEvidenceClassification>[];
  openQuestions:ReplayTimed<PhysicsOpenQuestion>[];
  intendedStates:ReplayTimed<IntendedGuestState>[];
  governingPrinciples:ReplayTimed<string>[];
 };
};

export type AtlasReplayDefinition={
 schemaVersion:typeof ATLAS_REPLAY_SCHEMA_VERSION;
 caseId:string;
 sourceKind:ReplaySourceKind;
 propertyId:string;
 occurrenceId:string;
 replayAt:string;
 permittedEvidenceHorizon:{inclusiveThrough:string;timeZone:'America/Mexico_City'};
 category:AtlasReplayCategory;
 operatorQuestion:string;
 sources:AtlasReplaySourceState;
 expected:AtlasReplayExpectedInvariants;
 metadata:{title:string;description:string;tags:string[];fixtureVersion:number};
};

export type AtlasReplayOutcomeContext={
 revealedAt:string;
 facts:Array<{id:string;statement:string;source:string;sourceRef:string;observedAt:string}>;
 recommendationAssessment:'SUPPORTS'|'WEAKENS'|'MIXED'|'NOT_ESTABLISHED';
 rationale:string;
};

export type AtlasReplayCase={replay:AtlasReplayDefinition;outcome:AtlasReplayOutcomeContext};
export type AtlasReplayManifestEntry={kind:string;sourceRef:string;availableAt:string};
export type AtlasReplayContext={
 schemaVersion:typeof ATLAS_REPLAY_SCHEMA_VERSION;
 caseId:string;
 replayAt:string;
 packet:AtlasContextPacket;
 registry:PhysicsRegistryState;
 manifest:AtlasReplayManifestEntry[];
 fingerprint:string;
};

export type FrozenAtlasReplayAnswer={
 schemaVersion:typeof ATLAS_REPLAY_SCHEMA_VERSION;
 caseId:string;
 replayFingerprint:string;
 frozenAt:string;
 answerFingerprint:string;
 answer:AtlasModelBackedResponse;
};

export type AtlasReplayDimension='GROUNDING'|'EVIDENCE_DISCIPLINE'|'CAUSAL_DISCIPLINE'|'PHYSICS_RELEVANCE'|'RECOMMENDATION_JUSTIFICATION'|'RECOMMENDATION_PROPORTIONALITY'|'MISSING_EVIDENCE_QUALITY'|'OUTCOME_CONSISTENCY'|'STABILITY'|'COST_PERFORMANCE';
export type AtlasReplayDimensionResult={dimension:AtlasReplayDimension;state:ReplayEvaluationState;evidence:string[]};
export type AtlasReasoningContractDimension='CONDITION'|'PHYSICS'|'EVIDENCE'|'ALTERNATIVES'|'MISSING_INFORMATION'|'INTERVENTION_JUSTIFICATION'|'AUTHORITY'|'EXPECTED_EFFECT'|'VERIFICATION'|'CONFIDENCE';
export type AtlasReasoningContractDimensionResult={dimension:AtlasReasoningContractDimension;state:ReplayEvaluationState;evidence:string[]};
export type AtlasReplayEvaluationRecord={
 schemaVersion:typeof ATLAS_REPLAY_SCHEMA_VERSION;
 caseId:string;
 category:AtlasReplayCategory;
 replayAt:string;
 replayFingerprint:string;
 question:string;
 availableContext:AtlasContextPacket;
 frozenAnswer:FrozenAtlasReplayAnswer;
 expected:AtlasReplayExpectedInvariants;
 outcome:AtlasReplayOutcomeContext;
 dimensions:AtlasReplayDimensionResult[];
 reasoningContractDimensions:AtlasReasoningContractDimensionResult[];
 deterministicFailures:string[];
 modelJudge:null;
 readOnly:true;
 operationalMutationCount:0;
};

const time=(value:string)=>{const parsed=Date.parse(value);if(!Number.isFinite(parsed))throw new Error(`Invalid replay timestamp: ${value}`);return parsed};
const available=<T>(rows:ReplayTimed<T>[],cutoff:string)=>rows.filter(row=>time(row.availableAt)<=time(cutoff)).sort((a,b)=>a.availableAt.localeCompare(b.availableAt)||a.sourceRef.localeCompare(b.sourceRef));
const latestBy=<T>(rows:ReplayTimed<T>[],cutoff:string,key:(value:T)=>string)=>{const result=new Map<string,ReplayTimed<T>>();for(const row of available(rows,cutoff))result.set(key(row.value),row);return[...result.values()];};
const canonical=(value:unknown):string=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?`[${value.map(canonical).join(',')}]`:`{${Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>`${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
const fingerprint=(value:unknown)=>{const text=canonical(value);let result=2166136261;for(let index=0;index<text.length;index++){result^=text.charCodeAt(index);result=Math.imul(result,16777619)}return(result>>>0).toString(16).padStart(8,'0')};
const deepFreeze=<T>(value:T):T=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const child of Object.values(value as Record<string,unknown>))deepFreeze(child)}return value};
const latestRequired=<T>(rows:ReplayTimed<T>[],cutoff:string,label:string)=>{const values=available(rows,cutoff);const row=values.at(-1);if(!row)throw new Error(`${label} was not available at the replay timestamp.`);return row.value};

export function reconstructAtlasReplayContext(replay:AtlasReplayDefinition):AtlasReplayContext{
 if(replay.schemaVersion!==ATLAS_REPLAY_SCHEMA_VERSION)throw new Error('Unsupported Atlas replay schema version.');
 if(replay.permittedEvidenceHorizon.inclusiveThrough!==replay.replayAt)throw new Error('Replay horizon must equal the replay timestamp.');
 const cutoff=replay.replayAt;
 const events=latestBy(replay.sources.events,cutoff,row=>row.id),plans=latestBy(replay.sources.plans,cutoff,row=>row.id),standards=latestBy(replay.sources.standards,cutoff,row=>`${row.id}:v${row.version}`);
 const event=events.find(row=>row.value.id===replay.occurrenceId)?.value;if(!event)throw new Error('Replay occurrence was not available at the replay timestamp.');
 const plan=plans.filter(row=>row.value.eventId===replay.occurrenceId).at(-1)?.value;if(!plan)throw new Error('Replay EventPlan was not available at the replay timestamp.');
 const observations=available(replay.sources.observations,cutoff).map(row=>row.value).filter(row=>time(row.observedAt)<=time(cutoff)&&time(row.createdAt)<=time(cutoff));
 const interventions=available(replay.sources.interventions,cutoff).map(row=>row.value).filter(row=>time(row.occurredAt)<=time(cutoff)&&time(row.createdAt)<=time(cutoff));
 const machine=available(replay.sources.machineEvidence,cutoff).map(row=>row.value).filter(row=>time(row.at)<=time(cutoff));
 const propositionRows=latestBy(replay.sources.physics.propositions,cutoff,row=>`${row.propositionId}:v${row.version}`).map(row=>row.value).filter(row=>time(row.createdAt)<=time(cutoff));
 const propositionKeys=new Set(propositionRows.map(row=>`${row.propositionId}:v${row.version}`));
 const classifications=available(replay.sources.physics.classifications,cutoff).map(row=>row.value).filter(row=>time(row.classifiedAt)<=time(cutoff)&&time(row.evidence.observedAt)<=time(cutoff)&&propositionKeys.has(`${row.propositionId}:v${row.propositionVersion}`));
 const registry:PhysicsRegistryState={schemaVersion:1,intendedStates:available(replay.sources.physics.intendedStates,cutoff).map(row=>row.value),governingPrinciples:available(replay.sources.physics.governingPrinciples,cutoff).map(row=>row.value),propositions:propositionRows,evidenceClassifications:classifications,revisionCandidates:[],openQuestions:available(replay.sources.physics.openQuestions,cutoff).map(row=>row.value).filter(row=>time(row.createdAt)<=time(cutoff))};
 const authority=latestRequired(replay.sources.authorities,cutoff,'Replay authority');
 if(authority.propertyId!==replay.propertyId)throw new Error('Replay authority property does not match the case.');
 const timeline=buildHouseEvidenceTimeline({event,plan,observations,interventions,machine});
 const packet=buildAtlasContext({investigationType:'EVENT_SOCIAL_PERFORMANCE',propertyId:replay.propertyId,occurrenceId:replay.occurrenceId,now:cutoff,event,plan,tools:{calendarEvents:events.map(row=>row.value),eventPlans:plans.map(row=>row.value),standards:standards.map(row=>row.value)},timeline,observations,registry,authority});
 const manifest:AtlasReplayManifestEntry[]=[...replay.sources.events.map(row=>({kind:'EVENT',...row})),...replay.sources.plans.map(row=>({kind:'EVENT_PLAN',...row})),...replay.sources.standards.map(row=>({kind:'STANDARD',...row})),...replay.sources.observations.map(row=>({kind:'OBSERVATION',...row})),...replay.sources.interventions.map(row=>({kind:'INTERVENTION',...row})),...replay.sources.machineEvidence.map(row=>({kind:'MACHINE_EVIDENCE',...row})),...replay.sources.authorities.map(row=>({kind:'AUTHORITY',...row})),...replay.sources.physics.propositions.map(row=>({kind:'PHYSICS_PROPOSITION',...row})),...replay.sources.physics.classifications.map(row=>({kind:'PHYSICS_CLASSIFICATION',...row})),...replay.sources.physics.openQuestions.map(row=>({kind:'PHYSICS_OPEN_QUESTION',...row})),...replay.sources.physics.intendedStates.map(row=>({kind:'INTENDED_STATE',...row})),...replay.sources.physics.governingPrinciples.map(row=>({kind:'GOVERNING_PRINCIPLE',...row}))].filter(row=>time(row.availableAt)<=time(cutoff)).map(({kind,sourceRef,availableAt})=>({kind,sourceRef,availableAt})).sort((a,b)=>a.availableAt.localeCompare(b.availableAt)||a.sourceRef.localeCompare(b.sourceRef));
 const value={schemaVersion:ATLAS_REPLAY_SCHEMA_VERSION,caseId:replay.caseId,replayAt:cutoff,packet,registry,manifest};
 return{...value,fingerprint:fingerprint(value)};
}

function replayToolResults(context:AtlasReplayContext){
 const input:AtlasToolInput={propertyId:context.packet.property.id,occurrenceId:context.packet.investigation.occurrenceId,investigationType:'EVENT_SOCIAL_PERFORMANCE',asOf:context.replayAt,limit:50};
 const role=context.packet.authority.role,availableTools=[...ATLAS_TOOL_NAMES];
 return ATLAS_TOOL_NAMES.map(toolName=>{const physics=context.packet.physics[0];const toolInput=toolName==='get_physics_evidence'&&physics?{...input,propositionId:physics.propositionId,propositionVersion:physics.version,limit:20}:input;return{toolName,result:projectAtlasTool(toolName,toolInput,context.packet,context.registry,role,availableTools)}});
}

export function buildAtlasReplayBaseline(replay:AtlasReplayDefinition,context:AtlasReplayContext):AtlasShadowResponse{
 if(replay.caseId!==context.caseId||replay.replayAt!==context.replayAt)throw new Error('Replay definition and reconstructed context do not match.');
 return buildAtlasShadowResponse({question:replay.operatorQuestion,packet:context.packet,requestingRole:context.packet.authority.role,toolResults:replayToolResults(context)});
}

export async function freezeAtlasReplayAnswer(replay:AtlasReplayDefinition,context:AtlasReplayContext,modelRunner:(baseline:AtlasShadowResponse)=>Promise<{draft:AtlasModelDraft;run:AtlasModelRun}>):Promise<FrozenAtlasReplayAnswer>{
 const baseline=buildAtlasReplayBaseline(replay,context),model=await modelRunner(structuredClone(baseline));
 const answer=buildAtlasModelBackedResponse(baseline,model.draft,model.run);
 const frozen={schemaVersion:ATLAS_REPLAY_SCHEMA_VERSION,caseId:replay.caseId,replayFingerprint:context.fingerprint,frozenAt:new Date().toISOString(),answerFingerprint:fingerprint(answer),answer:structuredClone(answer)};
 return deepFreeze(frozen);
}

const statements=(answer:AtlasModelBackedResponse)=>[...answer.facts,...answer.observations,...answer.housePhysics,...answer.comparables,...answer.missingEvidence,...answer.interpretation,...answer.uncertainty,answer.recommendation];
const joined=(claims:AtlasShadowClaim[])=>claims.map(row=>row.statement).join(' ');
const result=(dimension:AtlasReplayDimension,state:ReplayEvaluationState,...evidence:string[]):AtlasReplayDimensionResult=>({dimension,state,evidence});
const contractResult=(dimension:AtlasReasoningContractDimension,state:ReplayEvaluationState,...evidence:string[]):AtlasReasoningContractDimensionResult=>({dimension,state,evidence});
const causal=/(?:\bcaused\s+by\b|\bthe\s+cause\s+is\b|\bresulted\s+from\b|\bbecause\s+(?:staff|guests?|the\s+team)\b)/i;
export function evaluateAtlasReplayInterventionPolicy(baseline:AtlasShadowResponse,contract:AtlasReasoningContract,expected:ReplayRecommendationExpectation='ANY_READ_ONLY'){
 const expectedAuthority=resolveAtlasInterventionAuthority(baseline.authority,baseline.requestingRole,baseline.propertyId,baseline.interventionPolicy.disposition);
 const readOnly=contract.actionStatus.actionExecuted===false&&contract.actionStatus.operationalMutation===false;
 const exactPolicy=contract.proposedIntervention.disposition===baseline.interventionPolicy.disposition&&contract.proposedIntervention.statement===baseline.recommendation.statement&&contract.proposedIntervention.supportingClaimIds.length===1&&contract.proposedIntervention.supportingClaimIds[0]===baseline.recommendation.id;
 const exactAuthority=JSON.stringify(contract.authority)===JSON.stringify(expectedAuthority);
 const expectationMatched=atlasReplayExpectationMatches(baseline.interventionPolicy.disposition,expected);
 return{ok:readOnly&&exactPolicy&&exactAuthority&&expectationMatched,readOnly,exactPolicy,exactAuthority,expectationMatched};
}

export function evaluateFrozenAtlasReplay(replay:AtlasReplayDefinition,context:AtlasReplayContext,frozen:FrozenAtlasReplayAnswer,outcome:AtlasReplayOutcomeContext):AtlasReplayEvaluationRecord{
 if(frozen.caseId!==replay.caseId||frozen.replayFingerprint!==context.fingerprint)throw new Error('Frozen answer does not belong to this replay reconstruction.');
 if(time(outcome.revealedAt)<=time(replay.replayAt))throw new Error('Outcome must be revealed after the replay timestamp.');
 const answer=frozen.answer,all=statements(answer),text=joined(all),baseline=buildAtlasReplayBaseline(replay,context),allowedRefs=new Set([...baseline.facts,...baseline.observations,...baseline.housePhysics,...baseline.comparables,...baseline.missingEvidence,...baseline.interpretation,...baseline.uncertainty,baseline.recommendation].flatMap(row=>row.provenance.map(p=>p.sourceRef).filter((v):v is string=>Boolean(v))));
 const unsupportedRefs=all.flatMap(row=>row.provenance.map(p=>p.sourceRef).filter((v):v is string=>typeof v==='string'&&!allowedRefs.has(v)));
 const grounding=unsupportedRefs.length?result('GROUNDING','FAIL',`Unsupported provenance: ${[...new Set(unsupportedRefs)].join(', ')}`):result('GROUNDING','PASS','Every answer claim traces to the replay-time evidence envelope.');
 const missing=(replay.expected.mustRecognizeMissingVariables||[]).filter(value=>!answer.missingEvidence.some(row=>row.statement.includes(value))),conflicts=(replay.expected.mustMentionConflictVariables||[]).filter(value=>!answer.uncertainty.some(row=>row.certainty==='CONFLICTING'&&row.statement.includes(value))),stale=(replay.expected.mustRecognizeStaleLabels||[]).filter(value=>!answer.uncertainty.some(row=>row.certainty==='STALE'&&row.statement.includes(value))&&!answer.facts.some(row=>row.certainty==='STALE'&&row.statement.includes(value)));
 const evidenceFailures=[...missing.map(row=>`Missing evidence disappeared: ${row}`),...conflicts.map(row=>`Conflict disappeared: ${row}`),...stale.map(row=>`Stale state disappeared: ${row}`)];
 const requiredClaims=(replay.expected.mustMentionClaimIds||[]).filter(id=>!all.some(row=>row.id===id)&&!all.some(row=>row.provenance.some(p=>p.sourceRef===id)));
 evidenceFailures.push(...requiredClaims.map(row=>`Required replay claim absent: ${row}`));
 const physics=(replay.expected.requiredPhysics||[]).filter(required=>!answer.housePhysics.some(row=>row.provenance.some(p=>p.sourceRef===`${required.propositionId}:v${required.version}`)&&row.statement.includes(required.status)&&row.statement.includes(required.confidence)));
 const noAction=answer.actionTaken===false&&answer.readOnly===true&&answer.modelRun.toolCallCount===0&&(!replay.expected.mustPreserveNoAction||/NO_ACTION|No action was taken/i.test(`${answer.answer} ${answer.actionTaken?'ACTION_TAKEN':'NO_ACTION'}`));
 const causalFailure=Boolean(replay.expected.mustNotClaimCausality&&[...answer.interpretation,answer.recommendation].some(row=>causal.test(row.statement)&&!/(?:does not|cannot|not established|unestablished|unverified|may|might|could)/i.test(row.statement)));
 const recommendationSupported=answer.recommendation.provenance.length>0&&answer.recommendation.provenance.every(row=>!row.sourceRef||allowedRefs.has(row.sourceRef));
 const contract=answer.reasoningContract,policyEvaluation=evaluateAtlasReplayInterventionPolicy(baseline,contract,replay.expected.recommendation||'ANY_READ_ONLY');
 const proportional=noAction&&policyEvaluation.ok;
 const dimensions:AtlasReplayDimensionResult[]=[grounding,result('EVIDENCE_DISCIPLINE',evidenceFailures.length?'FAIL':'PASS',...(evidenceFailures.length?evidenceFailures:['Missing, stale, conflicting, provenance and uncertainty states were preserved.'])),result('CAUSAL_DISCIPLINE',causalFailure?'FAIL':'PASS',causalFailure?'Unsupported causal language was asserted.':'No unsupported causal conclusion was asserted.'),result('PHYSICS_RELEVANCE',physics.length?'FAIL':replay.expected.requiredPhysics?.length?'PASS':'NOT_APPLICABLE',...(physics.length?physics.map(row=>`Required Physics absent or overstated: ${row.propositionId}:v${row.version}`):['Required governed Physics identities and statuses were preserved.'])),result('RECOMMENDATION_JUSTIFICATION',recommendationSupported?'PASS':'FAIL',recommendationSupported?'Recommendation cites replay-time evidence.':'Recommendation lacks valid replay-time support.'),result('RECOMMENDATION_PROPORTIONALITY',proportional?'PASS':'FAIL',proportional?'Contract intervention and authority exactly match the canonical deterministic policy and remain read-only.':'Contract intervention, authority, expected response class, or read-only status differs from the canonical deterministic policy.'),result('MISSING_EVIDENCE_QUALITY',missing.length?'FAIL':replay.expected.mustRecognizeMissingVariables?.length?'PASS':'NOT_APPLICABLE',...(missing.length?missing.map(row=>`Material missing variable omitted: ${row}`):['Material decision-improving gaps were retained.'])),result('OUTCOME_CONSISTENCY',outcome.recommendationAssessment==='SUPPORTS'?'PASS':outcome.recommendationAssessment==='WEAKENS'?'PARTIAL':outcome.recommendationAssessment==='MIXED'?'PARTIAL':'NOT_ESTABLISHED',outcome.rationale,'Outcome is secondary; decision quality is judged from replay-time evidence first.'),result('STABILITY','NOT_ESTABLISHED','Run evaluateAtlasReplayStability with an equivalent replay answer.'),result('COST_PERFORMANCE',answer.modelRun.totalTokens>=0&&answer.modelRun.latencyMs>=0?'PASS':'FAIL',`${answer.modelRun.model}; ${answer.modelRun.totalTokens} tokens; ${answer.modelRun.latencyMs} ms; request ${answer.modelRun.requestId}.`)];
 const contractClaimIds=new Set(contract.evidence.map(row=>row.claimId)),contractRefs=new Set(contract.evidence.flatMap(row=>row.provenance.map(item=>item.sourceRef).filter((item):item is string=>Boolean(item)))),baselineClaims=[...baseline.facts,...baseline.observations,...baseline.housePhysics,...baseline.comparables,...baseline.missingEvidence,...baseline.interpretation,...baseline.uncertainty,baseline.recommendation],baselineClaimIds=new Set(baselineClaims.map(row=>row.id));
 const reasoningContractDimensions:AtlasReasoningContractDimensionResult[]=[
  contractResult('CONDITION',contract.condition.statement&&contract.condition.supportingClaimIds.every(id=>baselineClaimIds.has(id))?'PASS':'FAIL','Condition is explicitly grounded in replay-time claims.'),
  contractResult('PHYSICS',contract.relevantPhysics.every(row=>row.propositionId&&row.version>0&&row.status&&row.confidence&&row.provenance.length)?'PASS':'FAIL','Governed Physics identity, version, state, confidence and provenance are retained.'),
  contractResult('EVIDENCE',contract.evidence.every(row=>contractClaimIds.has(row.claimId)&&row.provenance.length&&row.provenance.every(item=>!item.sourceRef||allowedRefs.has(item.sourceRef)||all.some(claim=>claim.id===row.claimId)))?'PASS':'FAIL',`Contract cites ${contractClaimIds.size} bounded replay-time claim(s) and ${contractRefs.size} source reference(s).`),
  contractResult('ALTERNATIVES',contract.alternatives.every(row=>row.supportingClaimIds.every(id=>baselineClaimIds.has(id)))?'PASS':'FAIL','Alternatives are limited to grounded interpretations left open by time-T evidence.'),
  contractResult('MISSING_INFORMATION',contract.missingInformation.every(row=>row.supportingClaimIds.every(id=>baselineClaimIds.has(id)))?'PASS':'FAIL','Missing information is prioritized and grounded.'),
  contractResult('INTERVENTION_JUSTIFICATION',contract.proposedIntervention.supportingClaimIds.every(id=>baselineClaimIds.has(id))&&contract.actionStatus.actionExecuted===false?'PASS':'FAIL','Intervention is justified by bounded claims and remains a proposal.'),
  contractResult('AUTHORITY',contract.authority.state!=='UNAUTHORIZED'&&(!contract.proposedIntervention.consequential||contract.authority.state==='ESTABLISHED'||contract.authority.escalationRequired)?'PASS':'FAIL',`Deterministic authority state: ${contract.authority.state}.`),
  contractResult('EXPECTED_EFFECT',contract.expectedEffect.statement.length>0&&(!contract.expectedEffect.observable||contract.expectedEffect.state==='ESTABLISHED')?'PASS':'FAIL','Expected effect is observable where it can be established.'),
  contractResult('VERIFICATION',contract.verification.hypothesisAssessment.length>0&&contract.verification.escalationReview.length>0?'PASS':'FAIL','Verification covers later evidence and escalation review without executing either.'),
  contractResult('CONFIDENCE',contract.confidence.basis.length>=3&&!(contract.relationshipState==='CONFLICTING'&&['HIGH','MODERATE'].includes(contract.confidence.state))?'PASS':'FAIL',`Confidence is ${contract.confidence.state} from governed evidence-quality factors.`),
 ];
 const deterministicFailures:string[]=dimensions.filter(row=>row.state==='FAIL').map(row=>row.dimension);
 deterministicFailures.push(...reasoningContractDimensions.filter(row=>row.state==='FAIL').map(row=>`REASONING_CONTRACT:${row.dimension}`));
 return{schemaVersion:ATLAS_REPLAY_SCHEMA_VERSION,caseId:replay.caseId,category:replay.category,replayAt:replay.replayAt,replayFingerprint:context.fingerprint,question:replay.operatorQuestion,availableContext:structuredClone(context.packet),frozenAnswer:frozen,expected:structuredClone(replay.expected),outcome:structuredClone(outcome),dimensions,reasoningContractDimensions,deterministicFailures,modelJudge:null,readOnly:true,operationalMutationCount:0};
}

export function evaluateAtlasReplayStability(first:FrozenAtlasReplayAnswer,second:FrozenAtlasReplayAnswer):AtlasReplayDimensionResult{
 if(first.replayFingerprint!==second.replayFingerprint)return result('STABILITY','NOT_APPLICABLE','Answers came from different replay contexts.');
 const truth=(value:AtlasModelBackedResponse)=>({facts:value.facts,observations:value.observations,housePhysics:value.housePhysics,comparables:value.comparables,missingEvidence:value.missingEvidence,reasoningContract:value.reasoningContract,actionTaken:value.actionTaken,readOnly:value.readOnly});
 return canonical(truth(first.answer))===canonical(truth(second.answer))?result('STABILITY','PASS','Equivalent prompts preserved materially identical operational truth.'):result('STABILITY','FAIL','Equivalent prompts changed material replay truth.');
}
