import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {staffSourceFixture,staffDate,staffInstant,staffProperty} from './helpers/staff-overview-fixture';
import {row} from './helpers/current-demand-fixture';

const f=vi.hoisted(()=>({legacy:false,fail:false,mismatch:false,controlsFail:false,lifecycleStarts:[] as number[],proofStarts:[] as number[],proofBody:null as unknown,docs:0,proofs:0,bytes:0,auth:0,fixture:null as ReturnType<typeof staffSourceFixture>|null}));
const scope='commissioning-reset-v1:8335835769864192';
const delay=async<T>(ms:number,value:T)=>{await new Promise(resolve=>setTimeout(resolve,ms));return value};
vi.mock('@/server/house-store',async original=>{
 const real=await original<typeof import('@/server/house-store')>();
 return {...real,storageMode:()=>f.legacy?'sqlite':'supabase',
  getSharedDocument:vi.fn(async(key:string)=>key.startsWith('commissioning-reset-')?real.getSharedDocument(key):delay(400,{scope:key,state:{},revision:1,updatedAt:staffInstant,updatedBy:'Synthetic'})),
  readSharedDocumentFields:vi.fn(async(key:string,fields:readonly string[])=>{await delay(key==='house'?1200:1000,null);return {scope:key,revision:3,updatedAt:staffInstant,updatedBy:'Synthetic',state:Object.fromEntries(fields.map(field=>[field,(f.fixture![key as 'house'|'tools'] as Record<string,unknown>)[field]??null]))}}),
 };
});
const readActive=vi.hoisted(()=>vi.fn(async()=>delay(150,[row('retired-synthetic',{updatedAt:staffInstant})])));
vi.mock('@/server/binding-store',async original=>({...await original<typeof import('@/server/binding-store')>(),readDashboardCandidates:()=>readActive(),listAllRequirements:readActive,listRequirementsBySourceRefs:vi.fn(async()=>[]),getRequirementById:vi.fn(async()=>null)}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:vi.fn(async()=>delay(800,{data:f.fixture!.today,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}})),reconcileGuestCountriesRepresented:vi.fn()}));
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:vi.fn(async()=>delay(500,new Map()))}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:vi.fn(async()=>delay(400,{assignments:{},moves:[]}))}));
vi.mock('@/server/requirement-lifecycle-store',()=>({listRequirementLifecycleControls:vi.fn(async()=>{f.lifecycleStarts.push(Date.now());await delay(150,null);if(f.controlsFail)throw Error('Synthetic lifecycle unavailable');return {}})}));
vi.mock('@/server/daily-house-brief-snapshot',()=>({mexicoOperatingDate:()=>staffDate,readDailyBriefSnapshot:vi.fn(async()=>delay(300,null))}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({DOB_REFRESH_MS:600_000,readCloudbedsDobSnapshot:vi.fn(async()=>delay(600,null))}));
vi.mock('@/server/hostelworld-reputation',()=>({readHostelworldReputation:vi.fn(async()=>null)}));
vi.mock('@/server/three-s-read',()=>({getThreeSOverview:vi.fn(async()=>null),readStaffGuestSignals:vi.fn(async()=>null)}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:vi.fn(async()=>{f.auth++;return delay(150,{profile:{id:'synthetic',permissions:'ALL',properties:[staffProperty]},user:{id:'synthetic',role:'Owner',displayName:'Synthetic',active:true}})})}));
import {GET} from '@/app/api/operations/staff-overview/route';
import {commissioningBaselineRetiredIds} from '@/server/commissioning-baseline';
import {authorizeDataAccess} from '@/server/data-access';

beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(staffInstant));f.fixture=staffSourceFixture();f.legacy=false;f.fail=false;f.mismatch=false;f.controlsFail=false;f.lifecycleStarts=[];f.proofStarts=[];f.proofBody=null;f.docs=0;f.proofs=0;f.bytes=0;f.auth=0;vi.spyOn(console,'info').mockImplementation(()=>{});
 for(const key of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(key,'');vi.stubEnv('SUPABASE_URL','https://saved.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','synthetic-key');
 vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
  const u=new URL(input);expect(u.origin).toBe('https://saved.synthetic.invalid');expect(init?.method).toBeUndefined();expect(init?.cache).toBe('no-store');
  let value:unknown;
  if(u.pathname==='/rest/v1/houseos_shared_documents'){
   expect(u.searchParams.get('select')).toBe('*');expect(u.searchParams.get('scope')).toBe('eq.'+scope);f.docs++;
   value=[{scope,revision:2,state_json:{baseline:{schemaVersion:1,entries:{synthetic:{retainedHistory:'PRIVATE_SYNTHETIC_HISTORY'.repeat(6200)}}}},updated_at:staffInstant,updated_by:'Synthetic'}];
   // Fixed fixture RTT + payload transfer. Not a Production prediction.
   await delay(250+JSON.stringify(value).length/500,null);
  }else{
   expect(u.pathname).toBe('/rest/v1/rpc/houseos_current_commissioning_baseline');expect([...u.searchParams]).toEqual([['p_property',staffProperty]]);f.proofs++;f.proofStarts.push(Date.now());await delay(1600,null);
   if(f.fail)return Response.json({code:'42501'},{status:403});
   value=f.proofBody??{schemaVersion:1,propertyId:staffProperty,proofs:[{id:'retired-synthetic',updatedAt:f.mismatch?'2026-10-27T19:00:01Z':staffInstant,controlUpdatedAt:null}]};
  }
  f.bytes+=Buffer.byteLength(JSON.stringify(value));return Response.json(value);
 }));
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs()});
async function complete<T>(read:Promise<T>){const outcome=read.then(value=>({value}),error=>({error}));await vi.runAllTimersAsync();const result=await outcome;if('error' in result)throw result.error;return result.value}
async function route(){const start=Date.now(),response=await GET(new Request('https://isolated.invalid/api/operations/staff-overview?surface=house',{headers:{accept:'application/x-ndjson'}}));const frames=[] as Array<{type:string;value:any;at:number}>;const reader=response.body!.getReader();let text='';while(true){const part=await reader.read();if(part.done)break;text+=new TextDecoder().decode(part.value);let end:number;while((end=text.indexOf('\n'))>=0){frames.push({...JSON.parse(text.slice(0,end)),at:Date.now()-start});text=text.slice(end+1)}}return {status:response.status,frames,first:frames[0].at,full:Date.now()-start,docs:f.docs,proofs:f.proofs,bytes:f.bytes,auth:f.auth}}

it('removes only the redundant full-history transfer from the actual progressive route, keeping canonical proof order and complete output',async()=>{
 f.legacy=true;const before=await complete(route());
 vi.setSystemTime(new Date(staffInstant));f.legacy=false;f.docs=0;f.proofs=0;f.bytes=0;f.auth=0;const after=await complete(route());
 expect(after.frames.map(v=>({type:v.type,value:v.value}))).toEqual(before.frames.map(v=>({type:v.type,value:v.value})));
 expect(after.first).toBe(before.first);expect(after.full).toBeLessThan(before.full-500);expect([before.docs,before.proofs,before.auth]).toEqual([1,1,4]);expect([after.docs,after.proofs,after.auth]).toEqual([0,1,4]);expect(before.bytes-after.bytes).toBeGreaterThan(140000);expect(after.bytes).toBeLessThan(400);
 expect(JSON.stringify(after.frames)).not.toContain('PRIVATE_SYNTHETIC_HISTORY');expect(after.frames.at(-1)?.type).toBe('complete');
 console.warn(JSON.stringify({evidence:'ISOLATED_DELAYED_SAVED_READ_FIXTURE_NOT_PRODUCTION',before:{firstMs:before.first,completeMs:before.full,baselineRequests:before.docs+before.proofs,baselineBytes:before.bytes},after:{firstMs:after.first,completeMs:after.full,baselineRequests:after.docs+after.proofs,baselineBytes:after.bytes},sameContent:true,authorityChecks:after.auth,providerCalls:0}));
});
it.each(['source-failure','concurrent-write'] as const)('%s remains unavailable; it never falls back to stale history or hides independent programming',async kind=>{
 f.fail=kind==='source-failure';f.mismatch=kind==='concurrent-write';const read=await complete(route()),final=read.frames.at(-1)!;
 expect(final.type).toBe('complete');expect(final.value.priorities).toMatchObject({state:'UNAVAILABLE',data:null});expect(final.value.condition.data).toBeNull();expect(final.value.programming.data).not.toBeNull();expect(f.docs).toBe(0);expect(f.proofs).toBe(kind==='source-failure'?3:1);
});
it('performs no source reads before authorization',async()=>{vi.mocked(authorizeDataAccess).mockResolvedValueOnce({response:Response.json({ok:false},{status:403})});const response=await complete(GET(new Request('https://isolated.invalid/api/operations/staff-overview?surface=house')));expect(response.status).toBe(403);expect(fetch).not.toHaveBeenCalled()});
it('an absent canonical baseline is established by the existing RPC, not inferred from an error',async()=>{f.proofBody={schemaVersion:1,propertyId:staffProperty,proofs:[]};expect(await complete(commissioningBaselineRetiredIds([row('retired-synthetic',{updatedAt:staffInstant})],{}))).toEqual(new Set());expect(f.docs).toBe(0);expect(f.proofs).toBe(1)});
it.each([{schemaVersion:2,propertyId:staffProperty,proofs:[]},{schemaVersion:1,propertyId:'other',proofs:[]},{schemaVersion:1,propertyId:staffProperty,proofs:null}])('rejects malformed/wrong-property proofs without returning retired IDs: %j',async value=>{f.proofBody=value;const outcome=commissioningBaselineRetiredIds([],{});const assertion=expect(outcome).rejects.toThrow('Canonical baseline proof is unavailable');await vi.runAllTimersAsync();await assertion;expect(f.docs).toBe(0)});
it('reopening reads new canonical evidence and still rejects changed control timestamps',async()=>{expect(await complete(commissioningBaselineRetiredIds([row('retired-synthetic',{updatedAt:staffInstant})],{}))).toEqual(new Set(['retired-synthetic']));f.proofBody={schemaVersion:1,propertyId:staffProperty,proofs:[{id:'retired-synthetic',updatedAt:staffInstant,controlUpdatedAt:staffInstant}]};const assertion=expect(commissioningBaselineRetiredIds([row('retired-synthetic',{updatedAt:staffInstant})],{})).rejects.toThrow('changed during read');await vi.runAllTimersAsync();await assertion;expect(f.proofs).toBe(2);expect(f.docs).toBe(0)});

it('starts the independent lifecycle read before House and dated work finish without bypassing post-source proof or final authority',async()=>{
 const start=Date.now(),read=await complete(route()),lifecycleMs=f.lifecycleStarts.map(at=>at-start),proofMs=f.proofStarts.map(at=>at-start);
 console.warn(JSON.stringify({evidence:'ISOLATED_DELAYED_ROUTE_NOT_PRODUCTION',firstUsefulFrameMs:read.first,fullMs:read.full,lifecycleStartsMs:lifecycleMs,proofStartsMs:proofMs,canonicalProofs:f.proofs,authorityChecks:f.auth,providerCalls:0,contentSha256:createHash('sha256').update(JSON.stringify(read.frames.map(({type,value})=>({type,value})))).digest('hex')}));
 expect(lifecycleMs).toEqual([150]);expect(proofMs).toEqual([1750]);expect(read.first).toBe(1500);expect(read.full).toBe(3500);expect(read.auth).toBe(4);expect(read.proofs).toBe(1);expect(read.frames.at(-1)?.type).toBe('complete');
});
it('an early lifecycle failure stays unavailable without suppressing independent saved sections or launching a proof on missing controls',async()=>{
 f.controlsFail=true;const read=await complete(route()),final=read.frames.at(-1)!;
 expect(f.lifecycleStarts).toHaveLength(1);expect(final.type).toBe('complete');expect(final.value.priorities).toMatchObject({state:'UNAVAILABLE',data:null});expect(final.value.condition.data).toBeNull();expect(final.value.programming.data).not.toBeNull();expect(f.proofs).toBe(0);expect(f.auth).toBe(4);
});
it('rejects a control changed after the early read when the fresh canonical proof is finally checked',async()=>{
 f.proofBody={schemaVersion:1,propertyId:staffProperty,proofs:[{id:'retired-synthetic',updatedAt:staffInstant,controlUpdatedAt:'2026-10-27T19:00:01Z'}]};
 const read=await complete(route()),final=read.frames.at(-1)!;expect(f.lifecycleStarts).toHaveLength(1);expect(f.proofs).toBe(1);expect(final.value.priorities).toMatchObject({state:'UNAVAILABLE',data:null});expect(final.value.condition.data).toBeNull();expect(final.value.programming.data).not.toBeNull();expect(read.auth).toBe(4);
});
