import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash} from 'node:crypto';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {ToolsState} from '@/domain/tools';
type Reader={id:string;permissions:AccessProfile['permissions'];properties:AccessProfile['properties'];active:boolean};
const s=vi.hoisted(()=>({context:null as AsyncLocalStorage<Reader>|null,state:{} as ToolsState,revision:1,clock:'2026-12-02T18:00:00Z',metadata:0,rosters:0,bytes:0,objects:0,writes:0,metadataFail:false,absent:false,readHold:null as Promise<void>|null,readStarted:()=>{},afterObject:null as (()=>void|Promise<void>)|null,lagged:null as null|{revision:number;clock:string},sourceHook:null as (()=>void)|null}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-context-token'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>{const r=s.context!.getStore()!;return{id:r.id,label:'Synthetic',mode:'USER',permissions:r.permissions,properties:r.properties};}}));
vi.mock('@/server/house-store',async original=>({...await original<typeof import('@/server/house-store')>(),sessionUser:async()=>{const r=s.context!.getStore()!;return r.active?{id:r.id,userCode:'11',displayName:'Synthetic reader',role:'Owner',active:true,createdAt:''}:null;}}));
vi.mock('@/server/staff-photo-storage',()=>({normalizeStaffPhoto:vi.fn(),uploadStaffPhoto:vi.fn(),removeStaffPhoto:vi.fn(),readStaffPhoto:async()=>{s.objects++;await s.afterObject?.();return Buffer.from('synthetic-private-webp');}}));
const property='8335835769864192',photo='staff-photo:11111111-1111-4111-8111-111111111111';
const owner=():Reader=>({id:'owner-reader',active:true,permissions:'ALL',properties:[property]});
const wait=()=>{let release!:()=>void;const promise=new Promise<void>(r=>{release=r});return{promise,release};};
let GET:typeof import('@/app/api/staff-photos/[personId]/route')['GET'];
const read=(id='person-0',surface='PEOPLE',context='',metadata=false,reader=owner())=>s.context!.run(reader,()=>GET(new Request(`https://app.synthetic.invalid/api/staff-photos/${id}?${new URLSearchParams({surface,context,...metadata?{metadata:'1'}:{}})}`),{params:Promise.resolve({personId:id})}));
const change=(edit:(state:ToolsState)=>void)=>{edit(s.state);s.revision++;s.clock=new Date(Date.parse(s.clock)+1000).toISOString();};
beforeEach(async()=>{
 vi.resetModules();s.context=new AsyncLocalStorage<Reader>();Object.assign(s,{revision:1,clock:'2026-12-02T18:00:00Z',metadata:0,rosters:0,bytes:0,objects:0,writes:0,metadataFail:false,absent:false,readHold:null,readStarted:()=>{},afterObject:null,lagged:null,sourceHook:null});
 s.state={people:Array.from({length:65},(_,i)=>({id:`person-${i}`,name:`Synthetic ${i}`,active:true,primaryFunction:'Front Desk',functions:['Front Desk'],phone:'synthetic private phone',notes:'synthetic private note',photo})),scheduleAssignments:Array.from({length:300},(_,i)=>({id:`shift-${i}`,personId:`person-${i%65}`,person:`Synthetic ${i%65}`,function:'Front Desk',position:'FD',date:'2026-12-02',start:'08:00',end:'16:00',status:'PUBLISHED',location:'Apapacho'})),standingResponsibilityLinks:[{propertyId:property,key:'front-desk',personId:'person-0',displayLabel:'Synthetic',actorUserId:'fixture',at:s.clock,revision:1}],scheduleTemplateWeeks:[],scheduleResponsibilityDefinitions:[],schedulePublications:[],staffPhotoJobs:[]} as unknown as ToolsState;
 vi.stubEnv('SUPABASE_URL','https://photo-roster.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_fixture_only');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=new URL(String(input));if(url.origin!=='https://photo-roster.synthetic.invalid')throw Error('Non-synthetic request forbidden');
  if(init?.method&&init.method!=='GET'){s.writes++;throw Error('Read fixture forbids writes');}
  if(url.pathname!=='/rest/v1/houseos_shared_documents')throw Error('Unexpected synthetic source');
  const fields=(url.searchParams.get('select')||'').split(','),full=fields.some(f=>f.startsWith('field0:'));
  if(full)s.rosters++;else{s.metadata++;if(s.metadataFail)return new Response('unavailable',{status:503});}
  const row:Record<string,unknown>={scope:'tools',revision:s.lagged?.revision??s.revision,updated_at:s.lagged?.clock??s.clock,updated_by:'Synthetic fixture'};
  if(full){for(const f of fields){const m=f.match(/^field(\d+):state_json->(\w+)$/);if(m)row[`field${m[1]}`]=structuredClone((s.state as unknown as Record<string,unknown>)[m[2]]??null);}s.readStarted();await s.readHold;}
  s.sourceHook?.();const body=JSON.stringify(s.absent?[]:[row]);s.bytes+=Buffer.byteLength(body);return new Response(body,{status:200,headers:{'content-type':'application/json'}});
 }));
 GET=(await import('@/app/api/staff-photos/[personId]/route')).GET;
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe('canonical-version revalidated private photo roster',()=>{
 it.each([{windowMs:0,expectedRosters:1},{windowMs:300_000,expectedRosters:5}])('112 photo requests preserve both checks over modeled $windowMs ms',async({windowMs,expectedRosters})=>{
  const started=performance.now(),output=createHash('sha256');
  const initialWall=Date.now();let wall=initialWall;const clock=vi.spyOn(Date,'now').mockImplementation(()=>wall);
  try{for(let i=0;i<112;i++){wall=initialWall+i*windowMs/112;const response=await read(`person-${i%65}`);expect(response.status).toBe(200);const body=await response.text();expect(body).toBe('synthetic-private-webp');expect(response.headers.get('cache-control')).toContain('no-store');output.update(JSON.stringify([response.status,...['content-type','cache-control','vary','content-disposition'].map(k=>response.headers.get(k)),body]));}}finally{clock.mockRestore();}
  console.log(JSON.stringify({workload:'65people/300shifts/112privateImages',modeledRetentionWindowMs:windowMs,rosterReads:s.rosters,metadataReads:s.metadata,sourceTextBytes:s.bytes,objectReads:s.objects,writes:s.writes,elapsedMs:performance.now()-started,outputHash:output.digest('hex')}));
  expect(s.objects).toBe(112);expect(s.rosters).toBe(expectedRosters);expect(s.metadata).toBe(224);expect(s.writes).toBe(0);
 });
 it('coalesces overlapping roster consumers without sharing mutable state',async()=>{
  const gate=wait(),started=wait();s.readHold=gate.promise;s.readStarted=started.release;
  const requests=Array.from({length:20},(_,i)=>read(`person-${i}`));await started.promise;gate.release();expect((await Promise.all(requests)).every(r=>r.status===200)).toBe(true);expect(s.rosters).toBe(1);expect(s.metadata).toBe(40);
  const {readStaffPhotoRoster}=await import('@/server/staff-photo-roster');const a=await readStaffPhotoRoster();a.state.people[0].active=false;expect((await readStaffPhotoRoster()).state.people[0].active).toBe(true);
 });
 it.each(['remove','deactivate','replace','standing','schedule'] as const)('rejects %s during the private object read',async mode=>{
  const surface=mode==='standing'?'COVERAGE':mode==='schedule'?'SCHEDULE':'PEOPLE';
  const reader=owner();if(mode==='standing')reader.permissions=['STAFF_OVERVIEW_VIEW'];if(mode==='schedule'){reader.permissions=['SCHEDULE_OWN_VIEW'];Object.assign(s.state.people[0],{authUserId:reader.id,userCode:'11'});}
  s.afterObject=()=>change(state=>{if(mode==='remove')state.people.splice(0,1);if(mode==='deactivate')state.people[0].active=false;if(mode==='replace')state.people[0].photo='staff-photo:22222222-2222-4222-8222-222222222222';if(mode==='standing')state.standingResponsibilityLinks=[];if(mode==='schedule')state.people[0].authUserId='someone-else';});
  const response=await read('person-0',surface,mode==='standing'?'front-desk':'',false,reader);expect([403,404]).toContain(response.status);expect(await response.text()).not.toContain('synthetic-private-webp');expect(s.rosters).toBe(2);expect(s.writes).toBe(0);
 });
 it.each(['rights','property','logout','account'] as const)('rechecks %s after storage even with a warm roster',async mode=>{
  expect((await read()).status).toBe(200);const reader=owner();s.afterObject=()=>{if(mode==='rights')reader.permissions=[];if(mode==='property')reader.properties=['other'];if(mode==='logout')reader.active=false;if(mode==='account')reader.id='different-reader';};
  const response=await read('person-0','PEOPLE','',false,reader);expect([401,403]).toContain(response.status);expect(await response.text()).not.toContain('synthetic-private-webp');
 });
 it('does not share user authorization or private metadata across simultaneous readers',async()=>{
  const denied={...owner(),id:'denied',permissions:[] as AccessProfile['permissions']};
  const [yes,no]=await Promise.all([read(),read('person-0','PEOPLE','',true,denied)]);expect(yes.status).toBe(200);expect(no.status).toBe(403);expect(await no.text()).not.toMatch(/private-webp|staff-photo:|private phone|private note/);expect(s.objects).toBe(1);
 });
 it('fails closed on missing source, malformed version and metadata failure; never serves retained data',async()=>{
  expect((await read()).status).toBe(200);s.absent=true;expect((await read()).status).toBe(503);s.absent=false;s.clock='invalid';expect((await read()).status).toBe(503);s.clock='2026-12-02T18:00:00Z';s.metadataFail=true;expect((await read()).status).toBe(503);expect(s.objects).toBe(1);
 });
 it('rejects downgrade or same-revision clock changes and accepts a genuine newer source',async()=>{
  expect((await read()).status).toBe(200);change(state=>{state.people[0].name='Changed'});expect((await read()).status).toBe(200);s.lagged={revision:1,clock:'2026-12-02T18:00:00Z'};expect((await read()).status).toBe(503);s.lagged=null;s.clock='2026-12-02T18:00:05Z';expect((await read()).status).toBe(503);expect(s.objects).toBe(2);
 });
 it('does not publish an older in-flight roster after another consumer observes a newer version',async()=>{
  const gate=wait(),started=wait();s.readHold=gate.promise;s.readStarted=started.release;const old=read();await started.promise;change(state=>{state.people[0].active=false;});s.readHold=null;expect((await read()).status).toBe(404);gate.release();expect((await old).status).toBe(503);expect(s.objects).toBe(0);
 });
 it('drops reuse after retention expires without treating elapsed time as freshness',async()=>{
  expect((await read()).status).toBe(200);const now=Date.now();const clock=vi.spyOn(Date,'now').mockReturnValue(now+60_001);try{expect((await read()).status).toBe(200);expect(s.rosters).toBe(2);expect(s.metadata).toBe(4);}finally{clock.mockRestore();}
 });
 it('accepts an explicitly present zero revision but not an absent document',async()=>{
  s.revision=0;expect((await read()).status).toBe(200);expect(s.rosters).toBe(1);s.absent=true;expect((await read()).status).toBe(503);expect(s.objects).toBe(1);
 });
 it('does not retain an oversized roster between consumers',async()=>{
  s.state.people[0].notes='synthetic bounded-memory fixture '.repeat(300_000);
  expect((await read()).status).toBe(200);expect((await read()).status).toBe(200);expect(s.rosters).toBe(4);expect(s.metadata).toBe(4);
 });
 it('fences a source switch during the canonical read',async()=>{
  s.sourceHook=()=>{vi.stubEnv('SUPABASE_URL','https://different.synthetic.invalid');};expect((await read()).status).toBe(503);expect(s.objects).toBe(0);
 });
 it('keeps metadata and initials/no-photo behavior on the same authorized surfaces',async()=>{
  const metadata=await read('person-0','PEOPLE','',true);expect(await metadata.json()).toMatchObject({revision:1,hasPhoto:true});expect(s.objects).toBe(0);
  change(state=>{state.people[0].photo=undefined;});expect((await read()).status).toBe(404);expect(await(await read('person-0','PEOPLE','',true)).json()).toMatchObject({hasPhoto:false});expect((await read('person-0','HR')).status).toBe(403);expect(s.objects).toBe(0);
 });
});
