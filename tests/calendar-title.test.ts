import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
const session=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>session.token?{value:session.token}:undefined})}));
let directory:string;
beforeEach(()=>{vi.resetModules();directory=mkdtempSync(join(tmpdir(),'houseos-title-'));session.token='';for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','HOUSEOS_REQUIRE_MANAGED_DB','VERCEL'])vi.stubEnv(key,'');vi.stubEnv('CLOUDBEDS_PROPERTY_ID','8335835769864192');vi.stubEnv('HOUSEOS_DB_PATH',join(directory,'synthetic.sqlite'));vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Synthetic title acceptance forbids provider network');}));});
afterEach(()=>{vi.restoreAllMocks();const dbs=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync;__houseOsBindingDb?:DatabaseSync};dbs.__houseOsDb?.close();dbs.__houseOsBindingDb?.close();delete dbs.__houseOsDb;delete dbs.__houseOsBindingDb;vi.unstubAllGlobals();vi.unstubAllEnvs();const target=resolve(directory);if(dirname(target)!==resolve(tmpdir())||!basename(target).startsWith('houseos-title-'))throw Error('Unsafe synthetic cleanup target');rmSync(target,{recursive:true,force:true});});
const clock:RecurrenceClock={date:"2099-09-21",time:"10:00",iso:"2099-09-21T16:00:00.000Z"};
const definition=(title:string)=>({activityKey:"live-music",title,start:"20:00",end:"23:00",location:"Rooftop",owner:"Activities",expectedAttendance:40,capacity:50,ticketPrice:100,intention:"Run the weekly social safely.",guestPromise:"A hosted live-music night.",dependencies:["Bar ready"],contingencies:["Indoor fallback"],contentCapture:["One recap"],closeConditions:["House restored"],departmentWork:[{id:"work-template",department:"Activities" as const,task:"Host activity",status:"OPEN" as const}],notes:"Canonical activity instructions."});
const standard=(id:string,version:number,title:string):StandardTemplateDefinition=>({id,title:"Live music Standard",area:"Activities",version,status:"PUBLISHED",owner:"Management",intent:"Repeat a controlled weekly activity.",criteria:["Ready"],evidence:"Event Command",verifier:"Management",frequency:"Weekly",failureResponse:"Pause and review.",changeNote:`v${version}`,activityDefinition:definition(title)});
const v1=standard("std-mf-v1",1,"Live music");
const v2=standard("std-mf-v2",2,"Live music · revised");
const state=():ToolsState=>({scheduleStatus:"DRAFT",scheduleAssignments:[],schedulePublications:{},people:[],calendarEvents:[],activityRecurrenceSeries:[],eventPlans:[],marketingItems:[],checklists:[],standards:[v2,v1],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
const series=(patch:Partial<ActivityRecurrenceSeries>={}):ActivityRecurrenceSeries=>({id:"rec-mf",activityKey:"live-music",title:"Live music",frequency:"WEEKLY",weekday:5,startDate:"2099-09-25",active:true,skippedDates:[],activityStandardId:v1.id,activityStandardVersion:1,createdAt:clock.iso,createdBy:"Owner",updatedAt:clock.iso,updatedBy:"Owner",...patch});
import {generateRecurringActivities,saveRecurringSeries,type RecurrenceClock} from '@/domain/activity-recurrence';
import {applyActivityRecurrenceCommand} from '@/domain/activity-recurrence-command';
import {prepareCalendarTitle,titleTargets} from '@/domain/calendar-title';
import type {ActivityRecurrenceSeries,CalendarEvent,StandardTemplateDefinition,ToolsState} from '@/domain/tools';

const draft:CalendarEvent={id:'draft',type:'EVENT',date:'2099-02-13',title:'Original',status:'DRAFT',start:'14:00',end:'19:00',location:'Bar',owner:'Lead',guestFacing:true};
const draftInput={scope:'DRAFT' as const,expectedTitle:draft.title,expectedRevision:1,title:'New name',count:1};
function example(){
 const input=saveRecurringSeries(state(),series(),clock).state;
 const [first,second,third,fourth,fifth]=input.calendarEvents;
 const other={...first,id:'other',date:'2099-09-26',recurrenceDate:'2099-09-26',recurrenceSeriesId:'separate'};
 input.calendarEvents=[first,second,{...third,recurrenceOverride:true},{...fourth,status:'ARCHIVED'},fifth,other,draft];
 input.eventPlans=input.eventPlans.map(p=>p.eventId===fifth.id?{...p,performance:{participants:0}}:p);
 return input;
}
const command={scope:'SERIES' as const,expectedTitle:v1.activityDefinition!.title,seriesId:series().id,title:'Friday live',count:2};

describe('Calendar title corrections',()=>{
 it('changes only the intended series and titles, preserving plans, dates, pins, results and assignments',()=>{
   const before=example(),[a,b,...rest]=before.calendarEvents;
   const after=prepareCalendarTitle(before,a.id,clock,command)!.next;
   expect(after).toEqual({...before,calendarEvents:[{...a,title:command.title},{...b,title:command.title},...rest],
     activityRecurrenceSeries:[{...before.activityRecurrenceSeries![0],title:command.title,titleCorrected:true}]});
   const refreshed=generateRecurringActivities(after,series().id,clock).state;
   const added=refreshed.calendarEvents.filter(e=>!after.calendarEvents.some(old=>old.id===e.id));
   expect(added.length).toBeGreaterThan(0);
   expect(added.every(e=>e.title===command.title&&e.activityStandardVersion===1)).toBe(true);
   const saved=applyActivityRecurrenceCommand(after,{action:'SAVE',series:after.activityRecurrenceSeries![0]},'Lead',clock).state;
   expect(saved.activityRecurrenceSeries![0].title).toBe(command.title);
 });
 it('guards past and started occurrences, overrides, unrelated series, old counts and legacy assignments',()=>{
   const before=example(),[a,b]=before.calendarEvents;
   const now={...clock,date:a.date,time:a.start};
   expect(titleTargets(before,a,now)).toBeNull();
   expect(titleTargets(before,b,now)?.events).toEqual([b]);
   expect(prepareCalendarTitle(before,b.id,now,command)).toBeNull();
   expect(prepareCalendarTitle(before,b.id,clock,{...command,seriesId:'wrong'})).toBeNull();
   before.scheduleAssignments=[{date:b.date,function:'Activities',position:b.title} as ToolsState['scheduleAssignments'][number]];
   expect(prepareCalendarTitle(before,a.id,clock,command)).toBeNull();
 });
 it('will not rename an archived, published, started or completed event',()=>{
   const before=example();
   for(const status of ['PUBLISHED','ARCHIVED','IN_REVIEW'] as const)expect(titleTargets(before,{...draft,status},clock)).toBeNull();
   expect(titleTargets(before,draft,{...clock,date:draft.date,time:draft.start})).toBeNull();
   before.eventPlans.push({...before.eventPlans[0],eventId:draft.id,status:'DRAFT',performance:{eventRevenue:0}});
   expect(titleTargets(before,draft,clock)).toBeNull();
 });
 it('saves in place with a manager session, rejects stale, unauthorized and non-title changes, and retains audit history',async()=>{
   const store=await import('@/server/house-store'),raw=await import('@/server/house-db');
   const user=await store.createUser('Synthetic manager','General Manager','1234','81');
   const before=example();
   raw.saveSharedDocument('tools',before,0,'SYSTEM · synthetic fixture');
   const {PATCH}=await import('@/app/api/events/[id]/calendar-title/route');
   const save=(body:object,id=draft.id)=>PATCH(new Request('http://localhost/api/events/'+id+'/calendar-title',
     {method:'PATCH',body:JSON.stringify(body)}),{params:Promise.resolve({id})});
   expect((await save(draftInput)).status).toBe(401);
   const other=await store.createUser('Synthetic cleaner','Cleaning','2334','82');
   session.token=(await store.createSession(other.id)).token;
   expect((await save(draftInput)).status).toBe(403);
   expect((await save({...command,expectedRevision:1},before.calendarEvents[0].id)).status).toBe(403);
   session.token=(await store.createSession(user.id)).token;
   for(const extra of [{owner:'other'},{date:'2099-03-01'},{title:'   '},{title:'a'.repeat(161)}]){
     expect((await save({...draftInput,...extra})).status).toBe(400);
   }
   expect((await save({...draftInput,expectedTitle:'stale'})).status).toBe(409);
   expect((await save(draftInput)).status).toBe(200);
   expect((await save(draftInput)).status).toBe(409);
   const after={...before,calendarEvents:before.calendarEvents.map(e=>e.id===draft.id?{...e,title:draftInput.title}:e)};
   expect(raw.getSharedDocument('tools')?.state).toEqual(JSON.parse(JSON.stringify(after)));
   const history=await import('@/server/binding-store');
   expect(await history.listOperationalEvents({entityId:draft.id})).toMatchObject([{actor:user.displayName,payload:{newTitle:draftInput.title,affected:[{id:draft.id,title:draft.title}]}}]);
   const id=before.calendarEvents[0].id;
   expect((await save({...command,expectedRevision:2},id)).status).toBe(200);
   expect(raw.getSharedDocument('tools')?.state).toEqual(JSON.parse(JSON.stringify(prepareCalendarTitle(after,id,clock,command)!.next)));
   expect(await history.listOperationalEvents({entityId:id})).toMatchObject([{payload:{seriesId:command.seriesId,affected:[{title:command.expectedTitle},{title:command.expectedTitle}]}}]);
 });
});
