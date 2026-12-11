import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {staffSourceFixture,staffDate,staffInstant,staffProperty} from './helpers/staff-overview-fixture';

const f=vi.hoisted(()=>({baseline:false,db:null as PGlite|null,reads:0,bytes:0,auth:0,fixture:null as ReturnType<typeof staffSourceFixture>|null}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:vi.fn(async()=>({data:f.fixture!.today,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}})),reconcileGuestCountriesRepresented:vi.fn()}));
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:vi.fn(async()=>new Map())}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:vi.fn(async()=>({assignments:{},moves:[]}))}));
vi.mock('@/server/requirement-lifecycle-store',()=>({listRequirementLifecycleControls:vi.fn(async()=>({}))}));
const readActive=vi.hoisted(()=>vi.fn(async()=>[]));
vi.mock('@/server/binding-store',()=>({readDashboardCandidates:()=>readActive(),listAllRequirements:readActive,listRequirementsBySourceRefs:vi.fn(async()=>[])}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:vi.fn(async()=>({current:[],retainedRequirements:[],sourceEstablished:true}))}));
vi.mock('@/server/daily-house-brief-snapshot',()=>({mexicoOperatingDate:()=>staffDate,readDailyBriefSnapshot:vi.fn(async()=>null)}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({DOB_REFRESH_MS:600_000,readCloudbedsDobSnapshot:vi.fn(async()=>null)}));
vi.mock('@/server/hostelworld-reputation',()=>({readHostelworldReputation:vi.fn(async()=>null)}));
vi.mock('@/server/three-s-read',()=>({getThreeSOverview:vi.fn(async()=>null),readStaffGuestSignals:vi.fn(async()=>null)}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:vi.fn(async()=>{f.auth++;return{profile:{id:'synthetic',permissions:'ALL',properties:[staffProperty]},user:{id:'synthetic',role:'Owner',displayName:'Synthetic',active:true}}})}));
import {GET} from '@/app/api/operations/staff-overview/route';

beforeAll(async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(staffInstant));vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','synthetic');
 vi.spyOn(console,'info').mockImplementation(()=>{});f.fixture=staffSourceFixture();f.db=new PGlite();
 await f.db.exec('create role anon;create role authenticated;create role service_role;create table houseos_shared_documents(scope text primary key,revision bigint,state_json jsonb,updated_at timestamptz,updated_by text)');
 await f.db.exec(readFileSync(new URL('../database/proposals/overview_document_projection.sql',import.meta.url),'utf8'));
 for(const scope of ['house','tools'] as const)await f.db.query('insert into houseos_shared_documents values($1,3,$2,$3,\'Synthetic\')',[scope,JSON.stringify(f.fixture[scope]),staffInstant]);
 // Synthetic retained history has realistic compression; it never leaves this local database.
 for(const [scope,n,mult] of [['house',1200,8],['tools',500,1.5]] as const){
  await f.db.query(`with retained as(select jsonb_agg(jsonb_build_object('id',n,'text',repeat(value,floor($2::numeric)::int)||left(value,(length(value)*($2::numeric-floor($2::numeric)))::int))) v from(select n,string_agg(md5((n*1000+k)::text),'') value from generate_series(1,$1::int)n cross join generate_series(1,120)k group by n)x) update houseos_shared_documents set state_json=state_json||jsonb_build_object('privateArchive',(select v from retained)) where scope=$3`,[n,mult,scope]);
 }
 vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
  const url=new URL(input);expect(url.origin).toBe('https://synthetic.invalid');expect(init?.method).toBeUndefined();expect(init?.cache).toBe('no-store');
  const scope=url.searchParams.get('p_scope')??url.searchParams.get('scope')?.replace('eq.','');
  if(url.pathname==='/rest/v1/houseos_shared_documents'&&scope?.startsWith('housekeeping-'))return Response.json([{scope,revision:3,state_json:{},updated_at:staffInstant,updated_by:'Synthetic'}]);
  expect(['house','tools']).toContain(scope);f.reads++;
  let value:unknown;
  expect(url.pathname).toBe('/rest/v1/rpc/houseos_get_overview_document');
  if(!f.baseline)value=(await f.db!.query<{value:unknown}>('select houseos_get_overview_document($1) value',[scope])).rows[0].value;
  else{
   const fields=scope==='house'?['operatingDate','rooms','roomControls','guestCases','tasks','exceptions','eventPreflight']:['calendarEvents','scheduleAssignments','people','scheduleStatus','maintenanceTickets','standards','schedulePublications','scheduleResponsibilityDefinitions','scheduleTemplateWeeks'];
   value=(await f.db!.query<{value:unknown}>(`select jsonb_build_object('scope',scope,'revision',revision,'state',jsonb_build_object(${fields.map(field=>`'${field}',state_json->'${field}'`).join(',')}),'updatedAt',updated_at,'updatedBy',updated_by) value from houseos_shared_documents where scope=$1`,[scope])).rows[0].value;
  }
  f.bytes+=Buffer.byteLength(JSON.stringify(value));return Response.json(value);
 }));
},30_000);
afterAll(async()=>{await f.db?.close();vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks()});

it('compares the actual progressive Overview route under four concurrent authorized readers with identical final content',async()=>{
 const results:Record<string,unknown>[]=[];let reference:unknown;
 for(const baseline of [true,false,false,true,true,false]){
  f.baseline=baseline;f.reads=0;f.bytes=0;f.auth=0;
  const batch=await Promise.all(Array.from({length:4},async()=>{
   const start=performance.now(),response=await GET(new Request('https://isolated.invalid/api/operations/staff-overview?surface=house',{headers:{accept:'application/x-ndjson'}}));
   expect(response.status).toBe(200);const reader=response.body!.getReader();let text='',firstMs:number|null=null;
   while(true){const chunk=await reader.read();if(chunk.done)break;if(firstMs===null)firstMs=performance.now()-start;text+=new TextDecoder().decode(chunk.value);}
   const frames=text.trim().split('\n').map(line=>JSON.parse(line));expect(frames.some(frame=>frame.type==='sections')).toBe(true);expect(frames.at(-1)?.type).toBe('complete');
   const final=frames.at(-1).value;if(reference)expect(final).toEqual(reference);else reference=final;
   expect(text).not.toContain('privateArchive');return{firstMs:Number(firstMs!.toFixed(2)),fullMs:Number((performance.now()-start).toFixed(2)),bytes:Buffer.byteLength(text),frames:frames.length};
  }));
  expect(f.reads).toBe(8);expect(f.auth).toBe(batch.reduce((n,row)=>n+row.frames+1,0));
  results.push({mode:baseline?'released':'single_pass',dbRequests:f.reads,dbResponseBytes:f.bytes,authChecks:f.auth,readers:batch});
 }
 const evidence={kind:'ISOLATED_SYNTHETIC_NOT_PRODUCTION',concurrentReaders:4,exactContentEqual:true,noProviderCalls:true,limitations:['PGlite uses a single database connection; not a Production concurrency benchmark','Baseline reproduces released separate JSON field extraction behind the same transport adapter','Other canonical sources are fixed synthetic saved fixtures; request-local actor checks retain the existing route boundary'],sizes:(await f.db!.query('select scope,pg_column_size(state_json) stored_bytes,octet_length(state_json::text) json_bytes from houseos_shared_documents order by scope')).rows,batches:results};
 const path=resolve(process.cwd(),'../../outputs/overview-projection-read');mkdirSync(path,{recursive:true});writeFileSync(resolve(path,'route-concurrency.json'),JSON.stringify(evidence,null,2));
},30_000);
