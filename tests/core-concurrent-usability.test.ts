import {AsyncLocalStorage} from 'node:async_hooks';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import type {StoredUser} from '@/server/house-store';
import type {ToolsState} from '@/domain/tools';
const actors=new AsyncLocalStorage<{token:string}>();
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:actors.getStore()?.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
import * as store from '@/server/house-store';
import {saveSharedDocument as seed} from '@/server/house-db';
import {GET as sharedGET,PUT} from '@/app/api/shared/[scope]/route';
import {GET as overviewGET} from '@/app/api/operations/staff-overview/route';
import {GET as guestGET} from '@/app/api/integrations/cloudbeds/guest-intelligence/route';
import {GET as frontDeskGET,POST as legacyFrontDeskPOST} from '@/app/api/front-desk/automation/route';
import {GET as dayGET} from '@/app/api/system/operating-day/route';
import {GET as scheduleGET} from '@/app/api/schedule/route';
import {toolsWriteBody} from '@/domain/tools-write';
import {weekStartForDate} from '@/domain/schedule-roster';
import {seedRuntime} from '@/simulator/seed';
import {staffSourceFixture} from './helpers/staff-overview-fixture';
import * as cloudbeds from '@/server/cloudbeds-sync';
import * as automation from '@/server/front-desk-automation';
import * as morning from '@/server/morning-cycle';
import * as requirements from '@/server/requirement-engine';

const date='2026-11-09',at=date+'T20:00:00.000Z',property='8335835769864192';
const users:Array<{user:StoredUser;token:string}>=[],calls:Record<string,number>={};
const count=(name:string)=>{calls[name]=(calls[name]||0)+1};
const as=<T,>(i:number,run:()=>Promise<T>)=>actors.run({token:users[i].token},run);
const read=async(i:number,scope:string)=>as(i,async()=>{count('GET shared/'+scope);const response=await sharedGET(new Request('https://isolated.invalid/api/shared/'+scope),{params:Promise.resolve({scope})});expect(response.status).toBe(200);return response.json()});
const metrics:Record<string,unknown>={environment:'15 independent synthetic authenticated sessions, actual application routes and SQLite persistence; NOT Production timings',users:15};
let finishGuests!:(value:Awaited<ReturnType<typeof cloudbeds.getCanonicalCloudbedsGuests>>)=>void;
const guestBarrier=new Promise<Awaited<ReturnType<typeof cloudbeds.getCanonicalCloudbedsGuests>>>(resolve=>{finishGuests=resolve});
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','VERCEL_ENV','CLOUDBEDS_API_KEY','PARROT_API_KEY'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'houseos-core-15-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(at));expect(store.storageMode()).toBe('sqlite');
 vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('External/provider transport is prohibited in this isolated test')}));
 for(let i=0;i<15;i++){const user=await store.createUser('Synthetic operator '+i,'Owner','8642',String(20+i));users.push({user,token:(await store.createSession(user.id)).token})}
 const fixture=JSON.parse(JSON.stringify(staffSourceFixture()).replaceAll('2026-10-27',date).replaceAll('2026-10-29','2026-11-11'));
 const tools={scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{},people:users.map(({user},i)=>({id:'isolated-person-'+i,name:user.displayName,active:true,authUserId:user.id,userCode:user.userCode,primaryFunction:'Front Desk',functions:['Front Desk'],phone:''})),calendarEvents:[],activityRecurrenceSeries:[],eventPlans:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]} as unknown as ToolsState;
 expect(seed('tools',tools,0,'Synthetic fixture').ok).toBe(true);expect(seed('house',{...seedRuntime,operatingDate:date,rooms:{},guestCases:[],exceptions:[],tasks:[],eventItems:[],standardAudits:[],handovers:[]},0,'Synthetic fixture').ok).toBe(true);
 for(const [domain,data]of [['pms-today',fixture.today],['guest-nationalities-current-v6',fixture.geography]] as const)expect(seed(`canonical:${property}:${domain}`,{schemaVersion:1,domain,propertyId:property,source:'ISOLATED_SAVED',syncedAt:at,serviceDate:date,attempts:1,data},0,'Synthetic fixture').ok).toBe(true);
 const receipt={schemaVersion:1,kind:'FRONT_DESK',date,confirmedAt:at,value:{ok:true,date,readiness:'INCOMPLETE',issues:[],message:'Synthetic retained readiness; not a READY state'}};
 expect(seed(`live-refresh-cadence-v2:${property}:CLOUDBEDS`,{attempts:[{interval:Math.floor(Date.now()/300000),startedAt:at,completedAt:at,status:'CONFIRMED',phases:[{name:'front-desk-controls',ok:true,receipt}]}]},0,'Synthetic fixture').ok).toBe(true);
 vi.spyOn(cloudbeds,'getCanonicalCloudbedsGuests').mockImplementation(()=>guestBarrier);
 vi.spyOn(automation,'runFrontDeskAutomation');vi.spyOn(morning,'runMorningCycle');vi.spyOn(requirements,'reconcileRequirementsWithReadiness');
});
afterAll(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks()});

it('15 authorized users can read, save, find and conflict safely while optional Guest Intelligence remains pending',async()=>{
 let guestCompleted=0;
 const optional=users.map((_,i)=>as(i,async()=>{count('GET guest-intelligence');const response=await guestGET(new Request('https://isolated.invalid/api/integrations/cloudbeds/guest-intelligence'));guestCompleted++;return response}));
 const started=performance.now();const usable=await Promise.all(users.map(async(_,i)=>{
  const began=performance.now();const [tools,house,overview,frontDesk,day,schedule]=await Promise.all([
   read(i,'tools'),read(i,'house'),as(i,async()=>{count('GET overview');const r=await overviewGET(new Request('https://isolated.invalid/api/operations/staff-overview?surface=house'));expect(r.status).toBe(200);return r.json()}),
   as(i,async()=>{count('GET front-desk saved');const r=await frontDeskGET();expect(r.status).toBe(200);return r.json()}),
   as(i,async()=>{count('GET operating-day saved');const r=await dayGET();expect(r.status).toBe(200);return r.json()}),
   as(i,async()=>{count('GET schedule');const r=await scheduleGET(new Request('https://isolated.invalid/api/schedule?week='+weekStartForDate(date)));expect(r.status).toBe(200);return r.json()}),
  ]);
  expect(tools.state.people).toHaveLength(15);expect(house.state.operatingDate).toBe(date);expect(overview.today.data.guests).toBeGreaterThan(0);expect(frontDesk.confirmedAt).toBe(at);expect(day.operatingDateConfirmed).toBe(true);expect(schedule.events).toEqual([]);
  return performance.now()-began;
 }));
 expect(guestCompleted).toBe(0);expect(automation.runFrontDeskAutomation).not.toHaveBeenCalled();expect(morning.runMorningCycle).not.toHaveBeenCalled();expect(requirements.reconcileRequirementsWithReadiness).not.toHaveBeenCalled();
 const saveTimes=[];
 for(let i=0;i<15;i++){
  const before=await read(i,'tools'),next=structuredClone(before.state),phone='isolated-'+i;next.people.find((p:{id:string})=>p.id==='isolated-person-'+i).phone=phone;
  const begin=performance.now(),response=await as(i,()=>{count('PUT people');return PUT(new Request('https://isolated.invalid/api/shared/tools',{method:'PUT',body:toolsWriteBody(before.state,next,before.revision)}),{params:Promise.resolve({scope:'tools'})})});
  expect(response.status).toBe(200);const confirmed=await response.json();expect(confirmed.revision).toBeGreaterThan(before.revision);saveTimes.push(performance.now()-begin);
  expect((await read((i+1)%15,'tools')).state.people.find((p:{id:string})=>p.id==='isolated-person-'+i).phone).toBe(phone);
 }
 expect(guestCompleted).toBe(0);
 const snapshot=await read(0,'tools');const burst=await Promise.all(users.map((_,i)=>as(i,async()=>{
  const next=structuredClone(snapshot.state);next.people[0].phone='conflict-'+i;count('PUT same-record burst');return PUT(new Request('https://isolated.invalid/api/shared/tools',{method:'PUT',body:toolsWriteBody(snapshot.state,next,snapshot.revision)}),{params:Promise.resolve({scope:'tools'})});
 })));
 expect(burst.filter(r=>r.status===200)).toHaveLength(1);expect(burst.filter(r=>r.status===409)).toHaveLength(14);
 for(const response of burst.filter(r=>r.status===409))expect((await response.json()).error).toMatch(/changed/);
 expect((await read(14,'tools')).state.people).toHaveLength(15);
 count('POST front-desk compatibility saved read');expect((await as(1,()=>legacyFrontDeskPOST())).status).toBe(200);expect(automation.runFrontDeskAutomation).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
 const endCore=performance.now();finishGuests({data:{ok:true,date,source:'SYNTHETIC_PREVIEW',guests:[],nationalities:{countries:[],representedGuests:0,unknownGuests:0,totalGuests:0}},sync:{syncedAt:at}} as never);await Promise.all(optional);
 Object.assign(metrics,{calls,coreReadMs:usable,coreReadsAllUsableAtMs:Math.max(...usable),normalSaveConfirmationMs:saveTimes,normalSavesConfirmed:15,secondUserReadbacks:15,simultaneousSameRecord:{accepted:1,conflicts:14},guestCompletedBeforeAllCoreWork:0,optionalCompletionAfterCoreMs:performance.now()-endCore,totalMs:performance.now()-started,reconciliationInvocations:0,providerRequests:vi.mocked(fetch).mock.calls.length});
 if(process.env.CORE_USABILITY_EVIDENCE)writeFileSync(process.env.CORE_USABILITY_EVIDENCE,JSON.stringify(metrics,null,2));
});
