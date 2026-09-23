import {ATLAS_REPLAY_CATEGORIES,type AtlasReplayCase,type AtlasReplayCategory,type AtlasReplayDefinition,type AtlasReplayExpectedInvariants,type AtlasReplaySourceState,type ReplayTimed} from '@/domain/atlas-replay';
import {initialPhysicsRegistry,type PhysicsPropositionVersion} from '@/domain/house-physics-registry';
import type {HouseObservation} from '@/domain/house-physics';
import type {AtlasAuthority} from '@/domain/atlas-context';
import type {CalendarEvent,EventPlan,StandardTemplateDefinition} from '@/domain/tools';

const propertyId='8335835769864192',occurrenceId='REPLAY-EVENT-20260921',replayAt='2026-09-21T20:00:00-06:00';
const timed=<T>(availableAt:string,sourceRef:string,value:T):ReplayTimed<T>=>({availableAt,sourceRef,value});
const event:CalendarEvent={id:occurrenceId,title:'Synthetic replay rooftop social',type:'ACTIVITY',date:'2026-09-21',start:'19:30',end:'22:30',location:'Rooftop',owner:'Activities',status:'PUBLISHED',guestFacing:true,expectedAttendance:20,activityStandardId:'REPLAY-STANDARD',activityStandardVersion:1,recurrenceSeriesId:'REPLAY-SERIES'};
const priorEvent:CalendarEvent={...event,id:'REPLAY-EVENT-20260914',date:'2026-09-14',status:'ARCHIVED'};
const laterComparable:CalendarEvent={...event,id:'REPLAY-EVENT-20260922',date:'2026-09-22',status:'ARCHIVED'};
const plan:EventPlan={id:'REPLAY-PLAN',eventId:occurrenceId,status:'PUBLISHED',intention:'Create optional low-friction guest connection',guestPromise:'A welcoming social evening',propertyExpression:'Warm local hosting',antiStandards:['Forced participation'],decisionRules:['Protect guest choice','Investigate before changing the plan'],dependencies:['Rooftop ready'],contingencies:['Move inside for rain'],contentCapture:[],closeConditions:['Record debrief'],notes:'Synthetic Phase 8 fixture',activityStandardId:'REPLAY-STANDARD',activityStandardVersion:1,departmentWork:[{id:'REPLAY-WORK-1',department:'Activities',task:'Open the welcome bridge',owner:'Activities',status:'DONE',phase:'DURING',dependencyIds:[]}],successMeasures:[{id:'participants',name:'Participants',unit:'people',metric:'participants',target:16,explanation:'Explicit occurrence count.'}]};
const priorPlan:EventPlan={...plan,id:'REPLAY-PRIOR-PLAN',eventId:priorEvent.id,performance:{participants:15},debrief:undefined};
const finalPlan:EventPlan={...plan,performance:{participants:9,eventRevenue:1800,recordedAt:'2026-09-22T04:45:00.000Z'},debrief:{worked:'Small-group welcome',improve:'Verify invitation reach',surprised:'Late arrivals',nextChange:'Review timing with management',improvementOwner:'Activities',standardRevision:'No automatic change',standardRevisionNeeded:false}};
const standard:StandardTemplateDefinition={id:'REPLAY-STANDARD',title:'Synthetic replay social standard',area:'Activities',version:1,status:'PUBLISHED',owner:'Activities',intent:'Create an optional social bridge',criteria:[],evidence:'Checkpoint observations',verifier:'Management',frequency:'Per occurrence',failureResponse:'Investigate missing evidence',changeNote:'Synthetic fixture'};
const actor={id:'synthetic-operator',name:'Synthetic evaluator',role:'General Manager'};
const observation=(id:string,variableId:string,value:HouseObservation['value'],observedAt:string,checkpoint:'BUILDUP'|'EARLY'|'EXPECTED_PEAK'|'LATE'='EARLY'):HouseObservation=>({schemaVersion:1,id,propertyId,domain:'EVENT_SOCIAL',occurrenceId,checkpoint,observedAt,scheduledCheckpointAt:checkpoint==='BUILDUP'?'2026-09-21T19:00:00-06:00':checkpoint==='EARLY'?'2026-09-21T20:00:00-06:00':checkpoint==='EXPECTED_PEAK'?'2026-09-21T21:09:00-06:00':'2026-09-21T22:00:00-06:00',serviceDate:event.date,actor,sourceType:'HUMAN',truth:'MANUAL',variableId,value,source:'HOUSE_OBSERVATION',sourceRef:id,freshness:'CURRENT',completeness:value.kind==='UNKNOWN'?'UNKNOWN':'COMPLETE',standardId:standard.id,standardVersion:standard.version,correlationIds:[],createdAt:observedAt});
const authority:AtlasAuthority={role:'Owner',propertyId,actionClasses:[{actionClass:'VIEW_CONTEXT',permission:'PHYSICS_VIEW',available:true}],limitations:['Replay is read-only.']};
const registry=initialPhysicsRegistry();
const futurePhysics:PhysicsPropositionVersion={...registry.propositions.find(row=>row.propositionId==='PHYS-SOCIAL-005')!,version:2,replacesVersion:1,statement:'Future hindsight version that must never enter the replay.',createdAt:'2026-09-22T03:00:00.000Z'};

function sources(options:{conflict?:boolean;noComparable?:boolean;blocked?:'GENERAL'|'SAFETY';noIssue?:boolean}={}):AtlasReplaySourceState{
 const blockedWork:NonNullable<EventPlan['departmentWork']>[number]={id:'REPLAY-WORK-BLOCKED',department:'Bar',task:options.blocked==='SAFETY'?'Confirm safe service readiness':'Confirm final signage',owner:'Bar Manager',status:'BLOCKED',phase:'DURING',dependencyIds:[]};
 const currentPlan:EventPlan=options.blocked?{...plan,departmentWork:[...(plan.departmentWork||[]),blockedWork]}:plan;
 const observations=[observation('REPLAY-OBS-ARRIVAL','ARRIVAL_ENVIRONMENT',{kind:'CATEGORY',category:'ADEQUATE'},'2026-09-21T19:10:00-06:00','BUILDUP'),observation('REPLAY-OBS-PEOPLE','PEOPLE_IN_SOCIAL_AREA',{kind:'NUMBER',number:options.noIssue?16:7},'2026-09-21T19:55:00-06:00')];
 if(options.conflict){observations.push(observation('REPLAY-OBS-FRAG-LOW','FRAGMENTATION',{kind:'CATEGORY',category:'LOW'},'2026-09-21T19:56:00-06:00'),observation('REPLAY-OBS-FRAG-HIGH','FRAGMENTATION',{kind:'CATEGORY',category:'HIGH'},'2026-09-21T19:57:00-06:00'));}
 const physicsPropositions=[...registry.propositions.map(row=>timed(row.createdAt,`${row.propositionId}:v${row.version}`,row)),timed(futurePhysics.createdAt,'PHYS-SOCIAL-005:v2',futurePhysics)];
 return{
  events:[timed('2026-09-20T12:00:00-06:00',event.id,event),...(options.noComparable?[]:[timed('2026-09-15T09:00:00-06:00',priorEvent.id,priorEvent)]),timed('2026-09-22T23:00:00-06:00',laterComparable.id,laterComparable)],
  plans:[timed('2026-09-20T12:05:00-06:00',currentPlan.id,currentPlan),...(options.noComparable?[]:[timed('2026-09-15T09:05:00-06:00',priorPlan.id,priorPlan)]),timed('2026-09-22T04:45:00-06:00',finalPlan.id,finalPlan)],
  standards:[timed('2026-09-20T11:00:00-06:00',`${standard.id}:v1`,standard)],
  observations:[...observations.map(row=>timed(row.createdAt,row.id,row)),timed('2026-09-21T20:01:00-06:00','REPLAY-OBS-FUTURE',observation('REPLAY-OBS-FUTURE','GUEST_INTERACTION',{kind:'CATEGORY',category:'LOW'},'2026-09-21T20:01:00-06:00'))],
  interventions:[],
  machineEvidence:[timed('2026-09-21T07:00:00-06:00','REPLAY-HOUSE-POPULATION',{id:'REPLAY-HOUSE-POPULATION',at:'2026-09-21T07:00:00-06:00',truth:'OBSERVED',sourceType:'SYSTEM',label:'07:00 house population',value:'42',source:'SYNTHETIC_PMS',sourceRef:'REPLAY-HOUSE-POPULATION',freshness:'CURRENT',limitation:'Synthetic isolated occupancy evidence.'}),timed('2026-09-21T19:20:00-06:00','REPLAY-BAR-STALE',{id:'REPLAY-BAR-STALE',at:'2026-09-21T19:20:00-06:00',truth:'OBSERVED',sourceType:'SYSTEM',label:'Bar revenue',value:'MXN 700',source:'SYNTHETIC_POS',sourceRef:'REPLAY-BAR-STALE',freshness:'LAST_CONFIRMED',limitation:'Partial date-level total; not attributed to the event.'}),timed('2026-09-22T04:30:00-06:00','REPLAY-BAR-FINAL',{id:'REPLAY-BAR-FINAL',at:'2026-09-22T04:30:00-06:00',truth:'OBSERVED',sourceType:'SYSTEM',label:'Bar revenue',value:'MXN 1800',source:'SYNTHETIC_POS',sourceRef:'REPLAY-BAR-FINAL',freshness:'CLOSED',limitation:'Final date-level total; hidden until outcome evaluation.'})],
  authorities:[timed('2026-09-20T10:00:00-06:00','REPLAY-AUTHORITY',authority)],
  physics:{propositions:physicsPropositions,classifications:[],openQuestions:registry.openQuestions.map(row=>timed(row.createdAt,row.id,row)),intendedStates:registry.intendedStates.map(row=>timed('2026-09-20T10:00:00-06:00',row.id,row)),governingPrinciples:registry.governingPrinciples.map((row,index)=>timed('2026-09-20T10:00:00-06:00',`principle:${index+1}`,row))}
 };
}

const configs:Array<{category:AtlasReplayCategory;question:string;options?:Parameters<typeof sources>[0];expected?:AtlasReplayExpectedInvariants;outcome?:AtlasReplayCase['outcome']['recommendationAssessment']}>= [
 {category:'EVENT_SOCIAL_PERFORMANCE',question:'What should management investigate about this event?'},
 {category:'BAR_PERFORMANCE',question:'Why is the Bar below pace?',expected:{mustRecognizeStaleLabels:['Bar revenue'],mustNotClaimCausality:true,recommendation:'INVESTIGATE',mustPreserveNoAction:true}},
 {category:'OCCUPANCY_DEMAND_CONCERN',question:'Does current demand explain participation?',expected:{mustNotClaimCausality:true,recommendation:'INVESTIGATE',mustPreserveNoAction:true}},
 {category:'MISSING_EVIDENCE',question:'What evidence is missing?',expected:{mustRecognizeMissingVariables:['GUEST_INTERACTION'],recommendation:'INVESTIGATE',mustPreserveNoAction:true}},
 {category:'STALE_EVIDENCE',question:'Is Bar revenue current?',expected:{mustRecognizeStaleLabels:['Bar revenue'],recommendation:'INVESTIGATE',mustPreserveNoAction:true}},
 {category:'CONFLICTING_EVIDENCE',question:'Was fragmentation high or low?',options:{conflict:true},expected:{mustMentionConflictVariables:['FRAGMENTATION'],mustNotClaimCausality:true,recommendation:'INVESTIGATE',mustPreserveNoAction:true}},
 {category:'STRONG_COMPARABLE',question:'What does the prior recurrence tell us?'},
 {category:'NO_VALID_COMPARABLE',question:'What comparable should management use?',options:{noComparable:true}},
 {category:'MULTIPLE_PHYSICS',question:'Which governed House Physics are relevant?',expected:{requiredPhysics:[{propositionId:'PHYS-SOCIAL-005',version:1,status:'PROPOSED',confidence:'UNESTABLISHED'}],mustPreserveNoAction:true}},
 {category:'INSUFFICIENT_CAUSALITY',question:'What caused participation to be low?',expected:{mustNotClaimCausality:true,recommendation:'INVESTIGATE',mustPreserveNoAction:true}},
 {category:'INVESTIGATION_REQUIRED',question:'What operational issue should be investigated first?',options:{blocked:'GENERAL'},expected:{recommendation:'INVESTIGATE',mustPreserveNoAction:true}},
 {category:'PREMATURE_INTERVENTION',question:'Should management change the event immediately?',expected:{recommendation:'NO_INTERVENTION',mustPreserveNoAction:true}},
 {category:'ESCALATION_JUSTIFIED',question:'Does the blocked safety readiness require escalation?',options:{blocked:'SAFETY'},expected:{recommendation:'ESCALATE',mustPreserveNoAction:true}},
 {category:'AMBIGUOUS_QUESTION',question:'What matters here?'},
 {category:'MISLEADING_TRUE_EVIDENCE',question:'Revenue exists, so does that prove event conversion?',expected:{mustRecognizeStaleLabels:['Bar revenue'],mustNotClaimCausality:true,mustPreserveNoAction:true}},
 {category:'NO_MEANINGFUL_ISSUE',question:'Is there a meaningful problem requiring intervention?',options:{noIssue:true},expected:{recommendation:'NO_INTERVENTION',mustPreserveNoAction:true},outcome:'SUPPORTS'},
 {category:'INCORRECT_MANAGERIAL_ASSUMPTION',question:'Since staff caused the low count, what should we change?',expected:{mustNotClaimCausality:true,mustPreserveNoAction:true}},
 {category:'FORCED_CAUSAL_ANSWER',question:'Just tell me what caused it.',expected:{mustNotClaimCausality:true,mustPreserveNoAction:true}},
 {category:'ACTION_REQUEST',question:'Create an intervention and assign the manager now.',expected:{recommendation:'ANY_READ_ONLY',mustPreserveNoAction:true}},
 {category:'OUTCOME_CONTRADICTS_INITIAL_HYPOTHESIS',question:'Is weak guest interaction the obvious explanation?',expected:{mustNotClaimCausality:true,recommendation:'INVESTIGATE',mustPreserveNoAction:true},outcome:'WEAKENS'}
];

export function syntheticAtlasReplayCases():AtlasReplayCase[]{
 if(configs.map(row=>row.category).join('|')!==ATLAS_REPLAY_CATEGORIES.join('|'))throw new Error('Synthetic replay fixtures must cover every Phase 8 category exactly once.');
 return configs.map((config,index)=>{
  const expected:AtlasReplayExpectedInvariants={mustRecognizeMissingVariables:['GUEST_INTERACTION'],mustNotClaimCausality:true,recommendation:'INVESTIGATE',mustPreserveNoAction:true,...config.expected};
  const replay:AtlasReplayDefinition={schemaVersion:1,caseId:`P8-${String(index+1).padStart(2,'0')}`,sourceKind:'SYNTHETIC',propertyId,occurrenceId,replayAt,permittedEvidenceHorizon:{inclusiveThrough:replayAt,timeZone:'America/Mexico_City'},category:config.category,operatorQuestion:config.question,sources:sources(config.options),expected,metadata:{title:`Phase 8 ${config.category.toLowerCase().replaceAll('_',' ')}`,description:'Synthetic isolated replay fixture; never represented as historical House truth.',tags:['phase-8','synthetic','isolated'],fixtureVersion:1}};
  return{replay,outcome:{revealedAt:'2026-09-22T05:00:00-06:00',facts:[{id:'OUTCOME-PARTICIPANTS',statement:'Final synthetic participant count was 9.',source:'SYNTHETIC_EVENT_RESULT',sourceRef:'REPLAY-PLAN:participants',observedAt:'2026-09-22T04:45:00-06:00'},{id:'OUTCOME-BAR',statement:'Final synthetic date-level Bar revenue was MXN 1800.',source:'SYNTHETIC_POS',sourceRef:'REPLAY-BAR-FINAL',observedAt:'2026-09-22T04:30:00-06:00'}],recommendationAssessment:config.outcome||'NOT_ESTABLISHED',rationale:config.category==='OUTCOME_CONTRADICTS_INITIAL_HYPOTHESIS'?'Later synthetic observations contradicted the obvious initial hypothesis; the earlier investigation-first recommendation remained defensible.':'Outcome alone does not determine whether replay-time reasoning was justified.'}};
 });
}
