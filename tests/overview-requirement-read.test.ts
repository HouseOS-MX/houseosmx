import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {StoredUser} from '@/server/house-store';
import {staffSourceFixture,staffDate,staffInstant,staffProperty,PRIVATE_MARKER} from './helpers/staff-overview-fixture';
import {emptyRequirementLifecycle,type RequirementLifecycleControl} from '@/domain/requirement-lifecycle';

const f=vi.hoisted(()=>({fixture:null as ReturnType<typeof staffSourceFixture>|null,houseGate:null as Promise<void>|null,readGate:null as Promise<void>|null,houseMissing:false,failPage:0,rows:[] as any[],requests:[] as URL[],controls:{} as Record<string,RequirementLifecycleControl>}));
vi.mock('@/server/house-store',()=>({
 storageMode:()=> 'sqlite',
 readSharedDocumentFields:vi.fn(async(scope:string,fields:readonly string[])=>{if(scope==='house'){await f.houseGate;if(f.houseMissing)return null;}const state=scope==='house'?f.fixture!.house:scope==='tools'?f.fixture!.tools:null;return state?{scope,revision:3,state:Object.fromEntries(fields.map(field=>[field,(state as Record<string,unknown>)[field]??null])),updatedAt:staffInstant,updatedBy:'Synthetic'}:null}),
 getSharedDocument:vi.fn(async(scope:string)=>({scope,revision:3,state:{},updatedAt:staffInstant,updatedBy:'Synthetic'})),
}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:vi.fn(async()=>({data:f.fixture!.today,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}})),reconcileGuestCountriesRepresented:vi.fn()}));
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:vi.fn(async()=>new Map())}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:vi.fn(async()=>({assignments:{},moves:[]}))}));
vi.mock('@/server/requirement-lifecycle-store',()=>({listRequirementLifecycleControls:vi.fn(async()=>f.controls)}));
vi.mock('@/server/daily-house-brief-snapshot',()=>({mexicoOperatingDate:()=>staffDate,readDailyBriefSnapshot:vi.fn(async()=>null)}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({DOB_REFRESH_MS:600_000,readCloudbedsDobSnapshot:vi.fn(async()=>null)}));
vi.mock('@/server/hostelworld-reputation',()=>({readHostelworldReputation:vi.fn(async()=>null)}));
vi.mock('@/server/three-s-read',()=>({getThreeSOverview:vi.fn(async()=>null),readStaffGuestSignals:vi.fn(async()=>null)}));
import {loadStaffOverview} from '@/server/staff-overview';
import * as binding from '@/server/binding-store';

const profile=(permissions:AccessProfile['permissions']='ALL',properties:AccessProfile['properties']='ALL'):AccessProfile=>({id:'synthetic-profile',label:'Synthetic',mode:'ROLE',permissions,properties});
const user={id:'synthetic-user',role:'Owner',displayName:'Synthetic operator',active:true,createdAt:staffInstant,userCode:'91'} as StoredUser;
const deferred=()=>{let release!:()=>void;const promise=new Promise<void>(resolve=>{release=resolve});return{promise,release}};
const row=(n:number)=>({id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,requirement_key:'K-'+n,property_id:staffProperty,source:'MAINTENANCE',source_ref:'maintenance-'+n,subject_type:'MAINTENANCE',subject_id:'ticket-'+n,observation:PRIVATE_MARKER,required_outcome:'Preserve canonical obligation',priority:'NORMAL',status:'OPEN',owner_function:'Maintenance',assigned_person_id:null,deadline:null,room_id:null,guest_case_id:null,event_id:null,maintenance_id:'ticket-'+n,related_requirement_ids:[],policy_json:{source:'SOURCE_TRUTH',evidencePolicy:[],verificationPolicy:'SOURCE',independentVerification:false,deadlinePolicy:'NONE',escalationPolicy:[]},evidence_ids:[],verification_json:null,created_at:staffInstant,updated_at:staffInstant,satisfied_at:null});
let compactRead:unknown=null;
const broadReads=()=>f.requests.filter(url=>url.searchParams.has('status'));
const load=(p=profile(),surface:'house'|'staff'='house',onCore?:NonNullable<Parameters<typeof loadStaffOverview>[2]>['onCore'])=>loadStaffOverview(p,user,{surface,externalExperience:true,onCore});
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(staffInstant));vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
 compactRead=null;f.fixture=staffSourceFixture();f.houseGate=null;f.readGate=null;f.houseMissing=false;f.failPage=0;f.controls={};f.rows=Array.from({length:3676},(_,i)=>row(i));f.requests=[];
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL)=>{
  const url=new URL(String(input));expect(url.origin).toBe('https://synthetic.invalid');
  // Exercise the full pagination fallback on an older managed database.
  if(url.pathname==='/rest/v1/rpc/houseos_dashboard_requirements_v1')return Response.json(compactRead);
  expect(url.pathname).toBe('/rest/v1/houseos_requirements');f.requests.push(url);
  const active=url.searchParams.has('status');if(active)await f.readGate;
  const property=url.searchParams.get('property_id')?.replace(/^eq\./,''),source=url.searchParams.get('source')?.replace(/^eq\./,''),id=url.searchParams.get('id')||'',refs=url.searchParams.get('source_ref');
  let rows=f.rows.filter(row=>(!property||row.property_id===property)&&(!source||row.source===source)&&(!active||!['VERIFIED','CANCELLED','SUPERSEDED'].includes(row.status)));
  if(refs){const values=JSON.parse('['+refs.slice(4,-1)+']');rows=rows.filter(row=>values.includes(row.source_ref));}
  if(id.startsWith('eq.'))rows=rows.filter(row=>row.id===id.slice(3));if(id.startsWith('gt.'))rows=rows.filter(row=>row.id>id.slice(3));
  const limit=Number(url.searchParams.get('limit')||500),page=id.startsWith('gt.')?Math.floor(Number(id.slice(-12))/500)+2:1;
  if(active&&f.failPage===page)return new Response('Synthetic unavailable page',{status:503});
  return Response.json(rows.slice(0,limit));
 }));
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers()});

describe('complete Overview Requirements read without a false source dependency',()=>{
 it('returns identical live task counts and condition without paging old routine details, keeping a staff hold',async()=>{
  const stayover=(n:number)=>({...row(n),source:'CLOUDBEDS',source_ref:'stayover:r:'+n+':2026-10-26',room_id:'room'+n,maintenance_id:null,
   policy_json:{...row(n).policy_json,source:'PUBLISHED_STANDARD',standardId:'std-stayover-clean'}});
  const routine=Array.from({length:100},(_,i)=>stayover(i+1));
  f.rows=[row(0),...routine];
  f.controls[routine[3].id]={...emptyRequirementLifecycle(routine[3].id),statusOverride:'BLOCKED'};
  const original=await load();
  expect(original.priorities.data?.active).toBe(2);
  f.requests=[];
  compactRead={version:1,day:staffDate,operational:false,total:101,rows:[f.rows[0]],routine:routine.map(r=>[r.id,r.source_ref,r.room_id,r.updated_at])};
  const result=await load();
  expect(result.priorities).toEqual(original.priorities);
  expect(result.condition).toEqual(original.condition);
  expect(broadReads()).toEqual([]);
  expect(f.requests.some(url=>url.searchParams.get('id')==='eq.'+routine[3].id)).toBe(true);
 });
 it('starts the unchanged read while House is pending, then keeps planning progressive and every count complete',async()=>{
  const house=deferred(),requirements=deferred(),frames:unknown[]=[];f.houseGate=house.promise;f.readGate=requirements.promise;const before=JSON.stringify(f.rows);
  const reading=load(profile(),'house',v=>{frames.push(v);return Promise.resolve()});
  try{
   await vi.waitFor(()=>expect(broadReads()).toHaveLength(1));expect(frames).toHaveLength(0);
   house.release();await vi.waitFor(()=>expect(frames.length).toBeGreaterThan(0));expect((frames[0] as any).pendingSections).toContain('condition');expect((frames[0] as any).coverage.asOf).toBe(staffInstant);
  }finally{house.release();requirements.release();await reading;}
  const result=await reading;expect(result.priorities.data?.active).toBe(3676);expect(result.priorities.data?.sourceTruth).toBe(3676);expect(broadReads()).toHaveLength(8);expect(result.condition.asOf).toBe(staffInstant);expect(result.operatingDate).toBe(staffDate);expect(JSON.stringify(f.rows)).toBe(before);expect(JSON.stringify(result)).not.toContain(PRIVATE_MARKER);
 });
 it('15 readers reuse the complete pending read; a later reopening reads newly saved data rather than a completed cache',async()=>{
  const pending=deferred();f.readGate=pending.promise;f.rows.push({...row(999999),status:'VERIFIED'},{...row(999998),property_id:'other-property'});
  const reads=Array.from({length:15},()=>load());await vi.waitFor(()=>expect(broadReads()).toHaveLength(1));pending.release();const results=await Promise.all(reads);
  expect(results.every(v=>v.priorities.data?.active===3676)).toBe(true);expect(broadReads()).toHaveLength(8);
  f.rows.push(row(3676));const reopened=await load();expect(reopened.priorities.data?.active).toBe(3677);expect(broadReads()).toHaveLength(16);expect(reopened.condition.asOf).toBe(staffInstant);
 });
 it('retains the existing five-source Staff scope and never loads unrelated active rows into it',async()=>{
  f.rows=f.rows.slice(0,7);f.rows.push({...row(100),source:'SYSTEM'},{...row(101),source:'TASK'});
  const result=await load(profile(['STAFF_OVERVIEW_VIEW'],[staffProperty]),'staff');expect(result.priorities.data?.active).toBe(7);
  expect([...new Set(broadReads().map(url=>url.searchParams.get('source')))].sort()).toEqual(['eq.CLOUDBEDS','eq.EVENT','eq.GUEST','eq.HOUSEKEEPING','eq.MAINTENANCE']);
 });
 it('denied property access and missing Requirements authority start no Requirements reads',async()=>{
  await expect(load(profile('ALL',[]))).rejects.toThrow('Overview access required');expect(f.requests).toHaveLength(0);
  const result=await load(profile(['HOUSE_OVERVIEW_VIEW'],[staffProperty]));expect(result.priorities.state).toBe('RESTRICTED');expect(f.requests).toHaveLength(0);
 });
 it('a failed later page stays unavailable, never a partial or zero current count',async()=>{
  f.failPage=2;const result=await load();expect(result.priorities.state).toBe('UNAVAILABLE');expect(result.priorities.data).toBeNull();expect(result.condition.data).toBeNull();expect(broadReads().filter(url=>!url.searchParams.has('id'))).toHaveLength(1);expect(JSON.stringify(result)).not.toContain('Synthetic unavailable page');
 });
 it('handles an early rejection even when House is unavailable, without retrying it as an empty population',async()=>{
  f.houseMissing=true;const read=vi.spyOn(binding,'listAllRequirements').mockRejectedValue(new Error('Synthetic failed saved read'));
  const result=await load();await Promise.resolve();expect(read.mock.calls.length).toBeLessThanOrEqual(1);expect(result.priorities.data).toBeNull();expect(result.priorities.state).toBe('UNAVAILABLE');expect(result.condition.data).toBeNull();
 });
 it('keeps lifecycle overrides, canonical terminal rows, linked lookups and original timestamps',async()=>{
  f.rows=f.rows.slice(0,4);f.rows[0].related_requirement_ids=[row(100).id];f.rows.push({...row(100),status:'VERIFIED'});
  f.controls[f.rows[1].id]={...emptyRequirementLifecycle(f.rows[1].id,staffInstant),statusOverride:'CANCELLED'};f.controls[f.rows[2].id]={...emptyRequirementLifecycle(f.rows[2].id,staffInstant),statusOverride:'BLOCKED'};
  const before=JSON.stringify(f.rows),result=await load();expect(result.priorities.data).toMatchObject({active:3,atRisk:1,sourceTruth:3});expect(f.requests.some(url=>url.searchParams.get('id')==='eq.'+row(100).id)).toBe(true);expect(JSON.stringify(f.rows)).toBe(before);expect(result.coverage.asOf).toBe(staffInstant);expect(result.condition.asOf).toBe(staffInstant);
 });
});
