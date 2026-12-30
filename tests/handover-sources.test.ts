import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {WorkItem} from '@/domain/handover-work';
import type {Requirement} from '@/domain/requirement';
import {readHandoverSources} from '@/server/handover-sources';

const state=vi.hoisted(()=>({
 house:{} as any,tools:{} as any,population:{} as any,bar:{} as Record<string,any>,
 history:new Set<string>(),fail:new Set<string>(),
}));
vi.mock('@/server/operational-read-projections',()=>({
 currentDemandHouseFields:[],currentDemandToolsFields:[],
 readCurrentHouseFields:async()=>({state:state.house}),
 readToolsFields:async()=>{
  if(state.fail.has('tools'))throw Error('provider details');
  return {state:state.tools};
 },
}));
vi.mock('@/server/current-requirement-demand',()=>({
 getCurrentRequirementPopulation:async()=>{
  if(state.fail.has('requirements'))throw Error('provider details');
  return state.population;
 },
}));
vi.mock('@/server/control-engine',()=>({
 getRetainedControlQueue:async()=>({items:state.population.current.map((r:Requirement)=>({requirementId:r.id,escalation:{acknowledged:false}}))}),
}));
vi.mock('@/server/handover-guest-reminders',()=>({
 handoverGuestHistory:async()=>({historicalIds:state.history,unconfirmedIds:new Set()}),
}));
vi.mock('@/server/house-store',()=>({
 getSharedDocumentRaw:async(scope:string)=>state.bar[scope]??null,
 readSharedDocumentFields:async(scope:string)=>{
  if(state.fail.has('orders'))throw Error('provider details');
  return state.bar[scope]??null;
 },
 readSharedDocumentFieldsMany:async(scopes:string[])=>new Map(scopes.filter(s=>state.bar[s]).map(s=>[s,state.bar[s]])),
}));

const property='8335835769864192',date='2026-12-01',now=date+'T20:00:00Z';
const req=(patch:Partial<Requirement>={}):Requirement=>({
 id:'r1',key:'key',propertyId:property,source:'SYSTEM',sourceRef:'ref',subjectType:'HOUSE',subjectId:'ref',
 observation:'original',requiredOutcome:'Confirm safety',priority:'NORMAL',status:'OPEN',ownerFunction:'Management',
 policy:{source:'SOURCE_TRUTH',evidencePolicy:[],verificationPolicy:'SOURCE',independentVerification:false,deadlinePolicy:'SOURCE',escalationPolicy:[]},
 evidenceIds:[],createdAt:now,updatedAt:now,...patch,
});
const repair={id:'ticket',title:'Repair lamp',owner:'Maintenance',assignedPersonId:'p1',due:'Immediate',
 assignmentDue:'2026-12-04',requiredOutcome:'Lamp works',reportedAt:now,severity:'URGENT',evidence:[],status:'ASSIGNED'};
const event:WorkItem={source:'Event',id:'event:a:action:b',sourceRef:'event:a:action:b',title:'Receive DJ',ownerId:'dj',department:'Activities',due:now,createdAt:now,href:'/operations/events/a'};
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(now));
 state.house={operatingDate:date,guestCases:[],tasks:[]};
 state.tools={people:[],maintenanceTickets:[],calendarEvents:[],marketingItems:[],trainingPrograms:[],trainingProgress:[]};
 state.population={current:[],controls:{},sourceEstablished:true,uncertain:[],
  context:{operatingDate:date,source:{currentTurnovers:{}},tasks:[],controls:{}},
  queue:{property:{id:property},date,asOf:now,turnover:[],sourceFreshness:'LIVE',housekeepingAvailable:true}};
 state.bar={};state.history.clear();state.fail.clear();
});
afterEach(()=>vi.useRealTimers());
describe('read-only work from canonical sources',()=>{
 it('uses the named repair assignment, ordered step and due date once, retaining independent closure',async()=>{
  const steps=[{id:'one',personId:'helper',status:'BLOCKED',action:'Get spare bulb'},{id:'two',personId:'later',status:'PENDING'}];
  state.tools.maintenanceTickets=[{...repair,workSteps:{steps}},{...repair,id:'closed',status:'CLOSED'},
   {...repair,id:'archived',ownerClosure:{at:now}},{...repair,id:'verified',status:'VERIFIED'}];
  state.population.current=[req({source:'MAINTENANCE',sourceRef:'ticket',maintenanceId:'ticket',assignedPersonId:'roster',deadline:now}),
   req({id:'stale',source:'MAINTENANCE',sourceRef:'archived'})];
  const result=await readHandoverSources([]);
  expect(result.issues).toEqual([]);
  expect(result.items.filter(i=>i.source==='Maintenance')).toMatchObject([
   {ownerId:'p1',due:'2026-12-04',status:'Blocked',requirementId:'r1',href:'/tools/maintenance#repair-ticket'},
   {ownerId:'helper',leadId:'p1',status:'BLOCKED'},{status:'Needs closure'}]);
  expect(result.items.some(item=>item.requirementId==='stale')).toBe(false);
 });
 it('keeps actionable obligations beyond the first page, excludes retired work, and applies transfers without changing the source',async()=>{
  const control={transfer:{previousPersonId:'out',nextPersonId:'in'},deadlineOverride:{deadline:'2026-12-09T15:00:00Z'}};
  state.population.controls={r1:control};
  state.population.current=[req(),req({id:'closed',status:'VERIFIED'}),req({id:'old'}),req({id:'other',propertyId:'elsewhere'}),
   ...Array.from({length:110},(_,i)=>req({id:'row-'+i}))];
  state.history.add('old');
  const list=async()=> (await readHandoverSources([])).items.filter(i=>i.source==='Requirement');
  const rows=await list();
  expect(rows).toHaveLength(111);
  expect(rows[0]).toMatchObject({ownerId:'out',nextId:'in',requirementId:'r1',due:control.deadlineOverride.deadline});
  expect(state.population.current[0].assignedPersonId).toBeUndefined();
  Object.assign(control.transfer,{acceptedAt:now});
  expect((await list())[0]).toMatchObject({ownerId:'in',nextId:null});
 });
 it('does not republish a passive profile monitor unless explicitly linked',async()=>{
  const monitor=req({sourceRef:'dob-capture-current',subjectId:'dob-capture-current',ownerFunction:'Front Desk',
   policy:{...req().policy,source:'PUBLISHED_STANDARD',standardId:'std-frontdesk-dob-capture',standardVersion:1,
    signalKey:'dob-capture-coverage',verificationPolicy:'SYSTEM · CLOUDBEDS',deadlinePolicy:'NONE',
    evidencePolicy:['CLOUDBEDS_PMS_GUEST_PROFILE_STATE']},evidenceIds:['a'.repeat(64)]});
  state.population.current=[monitor];
  expect((await readHandoverSources([])).items.some(i=>i.requirementId==='r1')).toBe(false);
  state.population.current.push(req({id:'other',relatedRequirementIds:['r1']}));
  expect((await readHandoverSources([])).items.some(i=>i.requirementId==='r1')).toBe(true);
 });
 it('keeps private guest follow-up separate from its operational handoff',async()=>{
  const guest={id:'case/01',status:'FOLLOW_UP_PENDING',followUpDue:now,guest:'Secret guest',category:'Complaint',detail:'Private notes',time:now};
  state.house.guestCases=[guest,{...guest,id:'done',status:'RESOLVED'},{...guest,id:'other',cleaningObstruction:{}}];
  const source=req({source:'GUEST',sourceRef:guest.id,subjectType:'GUEST_CASE',guestCaseId:guest.id,observation:guest.guest,requiredOutcome:guest.detail});
  state.population.current=[source,{...source,id:'handoff',policy:{...source.policy,guestOperationalHandoff:{caseId:guest.id,operationId:'op'}}}];
  const result=await readHandoverSources([]);
  expect(result.items.filter(i=>i.source==='Guest Care')).toMatchObject([
   {sensitive:true,requirementId:'r1',href:'/operations/guest-care?case=case%2F01',due:now},
   {sensitive:true,requirementId:'handoff',href:'/operations/staff-overview/handoff/handoff'}]);
  expect(JSON.stringify(result)).not.toMatch(/Secret guest|Private notes/);
 });
 it('deduplicates precise event actions and keeps separate whole-event obligations',async()=>{
  state.population.current=[req({source:'EVENT',sourceRef:event.sourceRef}),req({id:'overall',source:'EVENT',sourceRef:'a'})];
  const result=await readHandoverSources([event,event]);
  expect(result.items.filter(i=>i.source==='Event')).toMatchObject([{ownerId:'dj',requirementId:'r1'}]);
  expect(result.items.find(i=>i.requirementId==='overall')).toBeDefined();
 });
 it('identifies submitted inspections and rejected cleaning work, without exposing guest names or occupied beds',async()=>{
  const bed={kind:'TURNOVER',ownerFunction:'Cleaning',workReleased:true,guestName:'Secret guest',houseRoomNumber:5,bedNumber:1,roomID:'a'};
  state.population.queue.turnover=[{...bed,id:'a'},{...bed,id:'b',bedNumber:2},{...bed,id:'c',roomOccupied:true}];
  state.population.context.source.currentTurnovers={a:{workStatus:'SUBMITTED'},b:{workStatus:'REJECTED'},c:{workStatus:'SUBMITTED'}};
  state.population.current=[req({source:'CLOUDBEDS',sourceRef:'a'})];
  const result=await readHandoverSources([]);
  expect(result.items.filter(i=>i.source==='Inspection'||i.source==='Cleaning')).toMatchObject([
   {source:'Inspection',department:'Front Desk',requirementId:'r1'},{source:'Cleaning',department:'Cleaning'}]);
  expect(JSON.stringify(result)).not.toContain('Secret guest');
 });
 it('routes current named cleaning and active work through the native queue, without routine unassigned or held beds',async()=>{
  const bed={kind:'TURNOVER',ownerFunction:'Cleaning',workReleased:true,houseRoomNumber:5,roomID:'a'};
  state.population.queue.turnover=['named','routine','started','held'].map(id=>({...bed,id,entryHold:id==='held'}));
  state.population.context.source.currentTurnovers={named:{workStatus:'OPEN'},routine:{workStatus:'OPEN'},
   started:{workStatus:'IN_PROGRESS'},held:{workStatus:'IN_PROGRESS'}};
  state.population.current=[req({source:'CLOUDBEDS',sourceRef:'named',assignedPersonId:'p1'})];
  const result=await readHandoverSources([]);
  const rows=result.items.filter(i=>i.source==='Cleaning');
  expect(rows).toMatchObject([{sourceRef:'named',ownerId:'p1',requirementId:'r1'},{sourceRef:'started',status:'IN_PROGRESS'}]);
  expect(rows[0].href).toMatch(/^\/operations\/housekeeping#handover-cleaning-[a-f0-9]{64}$/);
  expect(rows[0].href).not.toBe(rows[1].href);
 });
 it('keeps named and started Cleaning on the route during training until submission',async()=>{
  const bed={kind:'TURNOVER',ownerFunction:'Cleaning',workReleased:true,houseRoomNumber:5,roomID:'a',
   houseRoomId:'room',readinessReason:'DEPARTURE',mappingConfidence:'EXACT_ID',releaseState:'RELEASED',roomOccupied:false,roomBlocked:false};
  state.population.queue.turnoverTraining={enabled:true,available:true,propertyId:property,revision:1};
  state.population.queue.turnover=['named','routine','started','sent'].map(id=>({...bed,id}));
  state.population.context.source.currentTurnovers={named:{workStatus:'OPEN'},routine:{workStatus:'OPEN'},
   started:{workStatus:'IN_PROGRESS'},sent:{workStatus:'SUBMITTED'}};
  state.population.current=[req({source:'CLOUDBEDS',sourceRef:'named',assignedPersonId:'p1'})];
  const result=await readHandoverSources([]);
  expect(result.items.filter(i=>i.source==='Cleaning').map(i=>i.sourceRef)).toEqual(['named','started']);
  expect(result.items.filter(i=>i.source==='Inspection').map(i=>i.sourceRef)).toEqual(['routine','sent']);
 });
 it('links only the native Front Desk shift list for today and keeps earlier tasks in Handover',async()=>{
  const current={function:'Front Desk',title:'Review keys',desiredOutcome:'All keys accounted for',scheduledDate:date,dueAt:'12:00',role:'MANAGER',status:'OPEN'};
  state.house.tasks=[{...current,id:'current'},{...current,id:'prior',scheduledDate:'2026-11-30'},
   {...current,id:'bar',function:'Bar'},{...current,id:'guest',source:'GUEST',desiredOutcome:'Private guest detail'}];
  const result=await readHandoverSources([]);
  const rows=result.items.filter(i=>i.source==='Shift');
  expect(rows[0].href).toMatch(/^\/app#handover-shift-[a-f0-9]{64}$/);
  expect(rows[0].outcome).toBe(current.desiredOutcome);
  expect(rows[1].href).toBeNull();expect(rows[2].href).toBeNull();
  expect(JSON.stringify(rows)).not.toContain('Private guest detail');
 });
 it('includes earlier partial receipts and a current buying draft without treating either as received',async()=>{
  const earlier='2026-11-24';
  state.bar['bar-order-index:'+property]={state:{schemaVersion:1,open:[{id:earlier,deliveryDate:earlier,lines:[{quantity:4,received:1}]}]}};
  for(const d of [date,earlier])state.bar['bar-order:'+property+':'+d]={state:{id:d,deliveryDate:d,createdAt:now,history:[],status:d===date?'DRAFT':'PART_RECEIVED'}};
  const result=await readHandoverSources([]);
  expect(result.items.filter(i=>i.source==='Purchasing')).toMatchObject([{due:date,status:'DRAFT'},{due:earlier,status:'PART_RECEIVED'}]);
  delete state.bar['bar-order:'+property+':'+earlier];
  expect((await readHandoverSources([])).issues).toContain('Bar orders unavailable.');
 });
 it('keeps successful independent sources visible on failure, never reporting a complete empty list',async()=>{
  state.fail=new Set(['requirements','orders']);
  state.tools.maintenanceTickets=[repair];
  const result=await readHandoverSources([event]);
  expect(result.items.map(item=>item.source)).toEqual(expect.arrayContaining(['Event','Maintenance']));
  expect(result.issues).toEqual(expect.arrayContaining(['Bar orders unavailable.','Current Requirements unavailable.','Inspections and Cleaning unavailable.']));
  expect(JSON.stringify(result)).not.toContain('provider details');
 });

 it('includes only open training, campaign, and shift work with dates tied to the source day',async()=>{
  state.tools.people=[{id:'p',active:true}];
  state.tools.trainingPrograms=[{id:'program',title:'Basics',status:'PUBLISHED',modules:[{id:'m',title:'Reception'}]}];
  const course={personId:'p',programId:'program',moduleId:'m',dueDate:date};
  state.tools.trainingProgress=[{...course,id:'old',status:'COMPLETED'},{...course,id:'new',status:'IN_PROGRESS'}];
  state.tools.calendarEvents=[{id:'event',date:'2026-12-08',eventLeadPersonId:'p',status:'PUBLISHED'}];
  const campaign={eventId:'event',title:'Create poster',due:'T-7'};
  state.tools.marketingItems=[{...campaign,id:'active',stage:'BRIEF'},{...campaign,id:'done',stage:'RESULTS'}];
  const task={title:'Review keys',scheduledDate:'2026-11-30',dueAt:'Overdue · 2026-11-30 · 12:00',role:'MANAGER',status:'OPEN'};
  state.house.tasks=[{...task,id:'t1'},{...task,id:'t2',source:'REQUIREMENT'},{...task,id:'t3',status:'VERIFIED'}];
  const result=await readHandoverSources([]);
  expect(result.items.filter(i=>i.source!=='Bar')).toMatchObject([
   {source:'Shift',due:'2026-11-30T18:00:00.000Z'},{source:'Marketing',due:date},
   {source:'Training',ownerId:'p',due:date,sensitive:true}]);
 });
 it('never counts missing tools or stale inspection authority as healthy empty coverage',async()=>{
  state.fail.add('tools');
  state.population.sourceEstablished=false;
  const result=await readHandoverSources([event]);
  expect(result.issues).toEqual(expect.arrayContaining(['Maintenance unavailable.','Training unavailable.','Inspections and Cleaning unavailable.']));
  expect(result.items).toContainEqual(event);
 });
});

it('respects linked assignments and never infers an event owner using a superseded deadline',async()=>{
 const scheduled={...event,ownerId:'staff',suggestedId:'staff'};
 state.population.current=[req({source:'EVENT',sourceRef:event.id,assignedPersonId:'confirmed'})];
 expect((await readHandoverSources([scheduled])).items.filter(item=>item.source==='Event')).toMatchObject([{ownerId:'confirmed',suggestedId:null}]);
 state.population.current=[req({source:'EVENT',sourceRef:event.id})];
 const deadline='2026-12-12T10:00:00Z';
 state.population.controls={r1:{deadlineOverride:{deadline}}};
 expect((await readHandoverSources([scheduled])).items.filter(item=>item.source==='Event')).toMatchObject([{ownerId:null,suggestedId:null,due:deadline,gap:'Confirm cover'}]);
});
