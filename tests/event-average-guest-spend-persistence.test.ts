import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import React,{createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
import {AVERAGE_GUEST_SPEND_DEFINITION as definition,averageGuestSpendStandardRevision} from '@/domain/event-average-guest-spend';
import {occurrenceId,upgradeRecurringSeriesStandard} from '@/domain/activity-recurrence';
import {measureActual,measureActualFact} from '@/domain/event-execution-plan';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import type {EventPlan,StandardTemplateDefinition,ToolsState} from '@/domain/tools';

const cookie=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:cookie.token})})}));
vi.mock('next/server',()=>({after:vi.fn()}));
vi.mock('@/server/requirement-engine',()=>({getRequirementQueue:async()=>[]}));
vi.mock('@/server/binding-store',()=>({listOperationalEvents:async()=>[]}));
vi.mock('@/server/event-night-bar-revenue',()=>({getEventNightBarRevenue:async()=>({state:'VERIFIED_SOURCE',serviceDate:'2099-01-07',basis:'NET_FINISHED_ORDER_SALES',explanation:'Isolated canonical night',fact:{value:50000,verification:'VERIFIED_SOURCE',source:'Isolated Parrot net sales',recordedAt:'2026-10-02T12:00:00Z',revenueSalesBasis:'NET_FINISHED_ORDER_SALES'}})}));
import {GET as readShared,PUT} from '@/app/api/shared/[scope]/route';
import {GET as readCommand} from '@/app/api/events/[id]/command/route';
import {createSession,createUser,getSharedDocument,saveSharedDocument,storageMode} from '@/server/house-store';

const property='8335835769864192',scope={params:Promise.resolve({scope:'tools'})},at='2026-10-02T12:00:00Z',future='2099-01-07',futureId=occurrenceId('series',future);
const legacy={id:'spend',name:'Average Guest Spend',unit:'mexican pesos',metric:'averageGuestSpend' as const,target:300,explanation:''};
const standard:StandardTemplateDefinition={id:'old',title:'Synthetic Activity Standard',area:'Activities',version:1,status:'PUBLISHED',owner:'Synthetic Owner',intent:'Synthetic',criteria:[],evidence:'Synthetic',verifier:'Management',frequency:'Weekly',failureResponse:'Review',changeNote:'Original definition',activityDefinition:{activityKey:'synthetic',title:'Synthetic Activity',start:'18:00',end:'23:00',location:'Isolated',owner:'Synthetic Lead',intention:'Synthetic',guestPromise:'Synthetic',successMeasures:[legacy],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[],notes:''}};
const plan=(eventId:string):EventPlan=>({id:'plan-'+eventId,eventId,status:'PUBLISHED',intention:'Synthetic',guestPromise:'Synthetic',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',successMeasures:[legacy],activityStandardId:'old',activityStandardVersion:1});
const doc=async()=>{const document=await getSharedDocument('tools');if(!document)throw Error('Missing fixture');return{...document,state:document.state as ToolsState}};
const put=(state:ToolsState,revision:number)=>PUT(new Request('https://synthetic.invalid/api/shared/tools',{method:'PUT',body:JSON.stringify({state,expectedRevision:revision})}),scope);
let ownerId:string,original:Awaited<ReturnType<typeof doc>>;

beforeAll(async()=>{
 vi.stubEnv('SUPABASE_URL','');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','');vi.stubEnv('SUPABASE_SECRET_KEY','');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');vi.stubEnv('VERCEL','');vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'houseos-average-spend-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 expect(storageMode()).toBe('sqlite');const owner=await createUser('Synthetic Owner','Owner','8642','01');ownerId=owner.id;cookie.token=(await createSession(owner.id)).token;
 const state:ToolsState={scheduleStatus:'DRAFT',scheduleAssignments:[],people:[],calendarEvents:[{id:'past',type:'ACTIVITY',title:'Synthetic Past',date:'2000-01-01',start:'18:00',end:'23:00',location:'Isolated',owner:'Synthetic Lead',status:'PUBLISHED',guestFacing:true,activityStandardId:'old',activityStandardVersion:1,recurrenceSeriesId:'series'},{id:futureId,type:'ACTIVITY',title:'Synthetic Activity',date:future,start:'18:00',end:'23:00',location:'Isolated',owner:'Synthetic Lead',status:'PUBLISHED',guestFacing:true,activityStandardId:'old',activityStandardVersion:1,recurrenceSeriesId:'series',recurrenceDate:future}],eventPlans:[{...plan('past'),successMeasures:[{...legacy,explanation:'Historical manual result remains preserved'}]},plan(futureId)],activityRecurrenceSeries:[{id:'series',activityKey:'synthetic',title:'Synthetic Activity',frequency:'WEEKLY',weekday:new Date(future+'T12:00:00Z').getUTCDay(),startDate:future,endDate:future,active:true,skippedDates:[],activityStandardId:'old',activityStandardVersion:1,createdAt:at,createdBy:'Synthetic Owner',updatedAt:at,updatedBy:'Synthetic Owner'}],marketingItems:[],checklists:[],standards:[standard],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
 expect((await saveSharedDocument('tools',state,0,'Synthetic fixture')).ok).toBe(true);original=await doc();
});
afterAll(()=>{const db=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};db.__houseOsDb?.close();delete db.__houseOsDb;vi.unstubAllEnvs()});

describe('Average Guest Spend canonical save and fresh-session readback',()=>{
 it('prepares, publishes and explicitly upgrades through the existing authenticated shared Tools API',async()=>{
  const revision=averageGuestSpendStandardRevision(original.state,'old','governed','Synthetic Owner',at);
  expect((await put({...original.state,standards:[...original.state.standards,revision]},original.revision)).status).toBe(200);
  const draft=await doc();expect(draft.state.eventPlans).toEqual(original.state.eventPlans);
  expect((await put({...draft.state,standards:draft.state.standards.map(row=>row.id===revision.id?{...row,status:'PUBLISHED'}:row)},draft.revision)).status).toBe(200);
  const published=await doc(),upgraded=upgradeRecurringSeriesStandard(published.state,'series',revision.id,'Synthetic Owner',{date:'2099-01-01',time:'12:00',iso:at}).state;
  expect((await put(upgraded,published.revision)).status).toBe(200);
  const stored=await doc();expect(stored.state.eventPlans[0]).toEqual(original.state.eventPlans[0]);expect(stored.state.standards.find(row=>row.id==='old')).toEqual(standard);expect(stored.state.eventPlans[1].successMeasures![0]).toMatchObject(definition);expect(stored.state.activityRecurrenceSeries![0]).toMatchObject({previousActivityStandardId:'old',previousActivityStandardVersion:1});
 });
 it('saves canonical source facts and reproduces MX$300 in Event Command after a new session and shared-state read',async()=>{
  const current=await doc(),state=structuredClone(current.state);state.eventPlans[1].performance={facts:{EVENT_ATTRIBUTED_BAR_REVENUE:{value:9000,verification:'VERIFIED_SOURCE',source:'Synthetic event ledger',recordedAt:at},UNIQUE_EVENT_PARTICIPANTS:{value:30,verification:'VERIFIED_MANUAL',source:'Synthetic unique door count',actor:'Synthetic counter',recordedAt:at},FULL_NIGHT_BAR_REVENUE:{value:50000,verification:'VERIFIED_SOURCE',source:'Synthetic nightly net sales',recordedAt:at,revenueSalesBasis:'NET_FINISHED_ORDER_SALES'},AVERAGE_ATTENDANCE:{value:20,verification:'VERIFIED_SOURCE',source:'Synthetic checkpoints',recordedAt:at},PEAK_ATTENDANCE:{value:45,verification:'VERIFIED_SOURCE',source:'Synthetic peak',recordedAt:at},GUESTS_IN_HOUSE:{value:120,verification:'VERIFIED_SOURCE',source:'Synthetic house count',recordedAt:at}}};
  expect((await put(state,current.revision)).status).toBe(200);cookie.token=(await createSession(ownerId)).token;
  const shared=await readShared(new Request('https://synthetic.invalid/api/shared/tools'),scope);expect(shared.status).toBe(200);const readback=await shared.json();const savedFacts=readback.state.eventPlans[1].performance.facts;for(const [key,fact] of Object.entries(state.eventPlans[1].performance!.facts!)){const {humanAttribution,...saved}=savedFacts[key];expect(saved).toEqual(key==='UNIQUE_EVENT_PARTICIPANTS'?{...fact,actor:'Synthetic Owner'}:fact);if(key==='UNIQUE_EVENT_PARTICIPANTS')expect(humanAttribution.actor).toMatchObject({actorUserId:ownerId,actorName:'Synthetic Owner',actorUserCode:'01'});} expect(readback.state.eventPlans[1].successMeasures[0].actual).toBeUndefined();
  const command=await readCommand(new Request('https://synthetic.invalid/api/events/future/command'),{params:Promise.resolve({id:futureId})});expect(command.status).toBe(200);const data=await command.json();expect(data.plan).toEqual(readback.state.eventPlans[1]);expect(measureActual(data.plan.successMeasures[0],data.plan.performance)).toBe(300);expect(measureActualFact(data.plan.successMeasures[0],data.plan.performance)).toMatchObject({value:300,source:'Synthetic event ledger + Synthetic unique door count'});
  const html=renderToStaticMarkup(createElement(EventResultsPanel,{plan:data.plan,nightBarRevenue:data.nightBarRevenue,editable:false}));expect(html).toContain('$300.00 MXN per participant');expect(html).toContain('BAR REVENUE FOR THE NIGHT');expect(html).toContain('EVENT-ATTRIBUTED BAR REVENUE');expect((await doc()).state.eventPlans[0]).toEqual(original.state.eventPlans[0]);
 });
 it('denies historical in-place definition repairs without altering persisted state',async()=>{const current=await doc(),state=structuredClone(current.state);state.eventPlans[0].successMeasures=[{...legacy,...definition}];const response=await put(state,current.revision);expect(response.status).toBe(403);expect(await response.json()).toMatchObject({error:expect.stringMatching(/Historical/)});expect(await doc()).toEqual(current)});
 it('keeps optimistic concurrency instead of overwriting a newer canonical revision',async()=>{const current=await doc();expect((await put(current.state,original.revision)).status).toBe(409);expect(await doc()).toEqual(current)});
});
