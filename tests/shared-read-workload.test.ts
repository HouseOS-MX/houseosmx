import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {masterAccessProfile} from '@/config/access/permissions';
const access=vi.hoisted(()=>({profile:{id:'synthetic',label:'Cleaning',mode:'ROLE',properties:['8335835769864192'],permissions:['SCHEDULE_OWN_VIEW','SHIFT_EXECUTION','HOUSEKEEPING_VIEW']} as any,user:{id:'auth',userCode:'21',displayName:'Synthetic',role:'Cleaning',active:true,createdAt:'2026-01-01T00:00:00Z'}}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>access.profile,permissionDenied:(p:string)=>Response.json({error:p},{status:403})}));
vi.mock('@/server/house-store',async original=>({...await original<any>(),sessionUser:async()=>access.user}));
import {canonicalPersonForUser} from '@/server/person-model';
import {listGuestCases} from '@/server/guest-case-service';
import {GET} from '@/app/api/shared/[scope]/route';
import {useScopedTools} from '@/lib/use-scoped-tools';
import type {ToolsState} from '@/domain/tools';
const person={id:'person',name:'Synthetic',authUserId:'auth',userCode:'21',active:true,primaryFunction:'Cleaning',functions:['Cleaning'],staffType:'EMPLOYEE',phone:''};
// Source widths follow the observed collection sizes without copying live data.
// Other staff rows must still stay outside this actor's authorized projection.
const people=[person,...Array.from({length:64},(_,i)=>({...person,id:'person-'+i,authUserId:'auth-'+i,userCode:String(i+22),name:'Synthetic '+i,notes:'x'.repeat(500)}))];
const shifts=[{id:'shift',personId:'person',person:'Synthetic',function:'Cleaning',date:'2026-11-27',start:'11:00',end:'19:00',status:'PUBLISHED'},...Array.from({length:299},(_,i)=>({id:'other-shift-'+i,personId:'person-'+i%64,person:'Synthetic '+i%64,function:'Cleaning',date:'2026-11-27',start:'11:00',end:'19:00',status:'PUBLISHED',notes:'x'.repeat(800)}))];
const tools={people,scheduleAssignments:shifts,scheduleStatus:'PUBLISHED',schedulePublications:{},scheduleTemplateWeeks:[{id:'synthetic-week',propertyId:'8335835769864192',slots:[],notes:'x'.repeat(35_046)}],scheduleResponsibilityDefinitions:[],trainingProgress:[],trainingPrograms:[],calendarEvents:[{id:'event',type:'ACTIVITY',notes:'x'.repeat(146_509)}],eventPlans:[{id:'plan',notes:'x'.repeat(4_865_094)}],standards:[{id:'synthetic-standard',version:1,criteria:['x'.repeat(631_908)]}],checklists:[],maintenanceTickets:[]};
const house={operatingDate:'2026-11-27',publishedRoster:null,rooms:{},roomControls:{},eventControls:{},exceptions:[],tasks:[],eventItems:[],eventPreflight:{},cashRequests:[],cashSources:{},payments:[],guestCases:Array.from({length:500},(_,i)=>({id:'case-'+i,category:'Other',status:'OPEN',detail:'x'.repeat(2500)})),auditTrail:[{id:'history',record:'x'.repeat(9_538_704)}],handovers:[],standardAudits:[],developmentTaskArchive:['x'.repeat(32_735_503)]};
let entries:Array<{path:string;scope:string|null;full:boolean;bytes:number}>,delayMs=0,renderer:ReactTestRenderer|undefined;
const stable=(v:any):any=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
const businessEnvelope=({readScope:_,...envelope}:Record<string,unknown>)=>envelope;
beforeEach(()=>{
 entries=[];delayMs=0;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-27T17:00:00Z'));
 vi.stubEnv('SUPABASE_URL','https://database.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('document',{visibilityState:'visible'});
 vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit):Promise<Response>=>{
  if(input.startsWith('/api/shared/')){const url=new URL(input,'https://synthetic.invalid'),scope=url.pathname.split('/').pop()!;return GET(new Request(url),{params:Promise.resolve({scope})});}
  const url=new URL(input);if(url.origin!=='https://database.synthetic.invalid'||init?.method&&init.method!=='GET')throw Error('Isolated read-only benchmark forbids provider/operational writes');
  if(delayMs)await new Promise(resolve=>setTimeout(resolve,delayMs));
  const scope=url.searchParams.get('scope')?.slice(3)||null,select=url.searchParams.get('select');let payload:unknown;
  if(url.pathname.endsWith('/houseos_users'))payload=people.map(row=>({id:row.authUserId,user_code:row.userCode,display_name:row.name,role:'Cleaning',active:true,created_at:'2026-01-01T00:00:00Z'}));
  else if(url.pathname.endsWith('/houseos_get_operational_house')){const {developmentTaskArchive:_,...state}=house;payload={scope:'house',revision:9,state,updatedAt:'2026-11-27T16:00:00Z',updatedBy:'Synthetic'};}
  else if(url.pathname.endsWith('/houseos_shared_documents')){
   const state=(scope==='house'?house:tools) as Record<string,unknown>;
   const row:Record<string,unknown>={scope,revision:9,updated_at:'2026-11-27T16:00:00Z',updated_by:'Synthetic'};
   if(select==='*')row.state_json=state;
   for(const item of select?.split(',')||[]){const match=item.match(/^(field\d+):state_json->(.+)$/);if(match)row[match[1]]=state[match[2]]??null;}
   payload=[row];
  }else throw Error('Unexpected source '+url.pathname);
  const body=JSON.stringify(payload);entries.push({path:url.pathname.split('/').pop()!,scope,full:select==='*'||url.pathname.endsWith('/houseos_get_operational_house'),bytes:Buffer.byteLength(body)});
  return new Response(body,{headers:{'content-type':'application/json'}});
 }));
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
const metrics=()=>({requests:entries.length,fullTools:entries.filter(r=>r.scope==='tools'&&r.full).length,fullHouse:entries.filter(r=>r.path==='houseos_get_operational_house').length,sourceResponseBytes:entries.reduce((sum,r)=>sum+r.bytes,0)});
it('compares identical authorized identity, Schedule, House and Guest Care reads with actual managed transport serialization',async()=>{
 const result=[];
 for(const delay of [0,100]){
  delayMs=delay;const samples=[];
  for(let i=0;i<3;i++){
   entries=[];const began=performance.now();
   const person=await canonicalPersonForUser('auth');
   const schedule=await(await GET(new Request('https://synthetic.invalid/api/shared/tools'),{params:Promise.resolve({scope:'tools'})})).json();
   const house=await(await GET(new Request('https://synthetic.invalid/api/shared/house'),{params:Promise.resolve({scope:'house'})})).json();
   const cases=await listGuestCases();
   samples.push({...metrics(),elapsedMs:performance.now()-began,outputSha256:digest({person,schedule:businessEnvelope(schedule),house:businessEnvelope(house),cases})});
   expect(person?.id).toBe('person');expect(cases).toHaveLength(500);expect(schedule.state.scheduleAssignments).toHaveLength(1);expect(house.state.tasks).toEqual([]);
  }
  result.push({transportDelayMs:delay,samples});
 }
 if(process.env.EGRESS_WORKLOAD_OUT)writeFileSync(process.env.EGRESS_WORKLOAD_OUT,JSON.stringify({basis:'Actual route/person/Guest Care functions and managed-store serialization, synthetic populated state; not billed bytes or Production latency',result},null,2));
},20000);
it('compares actual scoped staff runtime five-minute unchanged polling against the same authorized route and source',async()=>{
 vi.useRealTimers();
 vi.useFakeTimers({toFake:['Date','setInterval','clearInterval','setTimeout','clearTimeout']});vi.setSystemTime(new Date('2026-11-27T17:00:00Z'));
 const empty={people:[],scheduleAssignments:[],eventPlans:[]} as unknown as ToolsState;
 let current:ReturnType<typeof useScopedTools>;
 function Probe(){current=useScopedTools('synthetic',empty);return null;}
 await act(async()=>{renderer=create(createElement(Probe));});
 expect(vi.getTimerCount()).toBeGreaterThan(0);
 await act(async()=>{await vi.advanceTimersByTimeAsync(300000);});
 expect(current!.state.scheduleAssignments).toHaveLength(1);expect(current!.sync.status).toBe('SYNCED');
 expect(entries).toHaveLength(31);
 if(process.env.EGRESS_POLL_OUT)writeFileSync(process.env.EGRESS_POLL_OUT,JSON.stringify({basis:'Actual React hook → authorized GET → managed-store transport; controlled 300000ms clock, unchanged source, no writes, not billed GB',...metrics()},null,2));
});
