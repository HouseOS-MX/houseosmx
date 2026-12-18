import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {staffSourceFixture,staffDate,staffInstant,staffProperty,PRIVATE_MARKER} from './helpers/staff-overview-fixture';
import {row} from './helpers/current-demand-fixture';
import type {AccessProfile} from '@/config/access/permissions';

const f=vi.hoisted(()=>({fixture:null as ReturnType<typeof staffSourceFixture>|null,slow:'reputation',fail:false,fast:false,toolsDelay:120,authCalls:0,denyAt:Infinity,denyStatus:403,authDelay:null as number|null,rows:4000,supportGate:null as Promise<void>|null}));
const wait=async<T>(ms:number,value:T)=>{await new Promise(r=>setTimeout(r,f.fast?0:ms));return value};
const support=async<T>(name:string,value:T)=>{if(f.slow===name&&f.supportGate)await f.supportGate;await wait(f.slow===name?2000:80,null);if(f.fail&&f.slow===name)throw Error(PRIVATE_MARKER);return value};
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:vi.fn(async(scope:string,fields:string[])=>wait(scope==='house'?100:f.toolsDelay,{scope,revision:7,updatedAt:staffInstant,updatedBy:'Synthetic',state:Object.fromEntries(fields.map(k=>[k,(f.fixture![scope as 'house'|'tools'] as Record<string,unknown>)[k]??null]))})),getSharedDocument:vi.fn(async(scope:string)=>wait(40,{scope,revision:7,updatedAt:staffInstant,updatedBy:'Synthetic',state:{}}))}));
const readActive=vi.hoisted(()=>vi.fn(async({source}:{source?:string})=>wait(70,!source||source==='MAINTENANCE'?Array.from({length:f.rows},(_,i)=>row('SYN-'+i,{source:'MAINTENANCE'})):[])));
vi.mock('@/server/binding-store',()=>({readDashboardCandidates:()=>readActive({}),listAllRequirements:readActive,listRequirementsBySourceRefs:vi.fn(async()=>[])}));
vi.mock('@/server/requirement-lifecycle-store',()=>({listRequirementLifecycleControls:vi.fn(async()=>wait(60,{}))}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:vi.fn(async(input:{requirements:Promise<unknown[]>})=>({current:await wait(60,await input.requirements),retainedRequirements:[],sourceEstablished:true}))}));
vi.mock('@/server/cloudbeds-sync',async original=>{const actual=await original<typeof import('@/server/cloudbeds-sync')>();return {...actual,reconcileGuestCountriesRepresented:vi.fn(actual.reconcileGuestCountriesRepresented),getCanonicalCloudbedsToday:vi.fn(async()=>wait(150,{data:f.fixture!.today,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}}))}});
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:vi.fn(async()=>{await support('canonical',null);return new Map([['guest-nationalities-current-v6',{data:f.fixture!.geography,sync:{syncedAt:staffInstant,ageMs:0,freshness:'LIVE'}}]])})}));
vi.mock('@/server/staff-overview-sources',async original=>({...await original<typeof import('@/server/staff-overview-sources')>(),readStaffCategoryOccupancy:vi.fn(async()=>support('occupancy',null))}));
vi.mock('@/server/room-move-store',()=>({getCloudbedsRoomMoveLedger:vi.fn(async()=>wait(40,{assignments:{},moves:[]}))}));
vi.mock('@/server/daily-house-brief-snapshot',()=>({mexicoOperatingDate:()=>staffDate,readDailyBriefSnapshot:vi.fn(async()=>support('previous',null))}));
vi.mock('@/server/cloudbeds-dob-snapshot',()=>({DOB_REFRESH_MS:600000,readCloudbedsDobSnapshot:vi.fn(async()=>support('dob',null))}));
vi.mock('@/server/hostelworld-reputation',()=>({readHostelworldReputation:vi.fn(async()=>support('reputation',null))}));
vi.mock('@/server/three-s-read',()=>({getThreeSOverview:vi.fn(async()=>support('signals',null)),readStaffGuestSignals:vi.fn(async()=>support('signals',null))}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:vi.fn(async()=>{f.authCalls++;const value=f.authCalls>=f.denyAt?{response:Response.json({error:'Synthetic denied'},{status:f.denyStatus})}:{user:{id:'SYN-OWNER',role:'Owner',displayName:'Synthetic',active:true},profile:{permissions:'ALL',properties:[staffProperty]}};await new Promise(r=>setTimeout(r,f.authDelay??(f.fast?0:25)));return value})}));
import {GET} from '@/app/api/operations/staff-overview/route';
import {loadStaffOverview} from '@/server/staff-overview';
import {readCanonicalDataMany} from '@/server/canonical-data';
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
import {getCanonicalCloudbedsToday,reconcileGuestCountriesRepresented} from '@/server/cloudbeds-sync';
import {readSharedDocumentFields} from '@/server/house-store';
import {readStaffCategoryOccupancy} from '@/server/staff-overview-sources';
import {readOperationalOverview,mergeOperationalProgress} from '@/lib/overview-operational-response';
import type {StaffOverview} from '@/domain/staff-overview';
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(staffInstant));vi.clearAllMocks();vi.spyOn(console,'info').mockImplementation(()=>{});f.fixture=staffSourceFixture();f.slow='reputation';f.fail=false;f.fast=false;f.toolsDelay=120;f.authCalls=0;f.denyAt=Infinity;f.denyStatus=403;f.authDelay=null;f.rows=4000;f.supportGate=null;vi.stubGlobal('fetch',vi.fn(()=>{throw Error('No provider in isolated source fixture')}))});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals()});
type Frame={type:string;key?:string;value:StaffOverview;at:number;bytes:number};
async function start(query='?sections=1'){const start=Date.now(),frames:Frame[]=[];let streamReader:ReadableStreamDefaultReader<Uint8Array>|undefined;const request=GET(new Request('http://isolated.invalid/api/operations/staff-overview'+query,{headers:{accept:'application/x-ndjson'}}));const done=request.then(async response=>{const reader=response.body!.getReader(),decoder=new TextDecoder();streamReader=reader;let text='';while(true){const part=await reader.read();if(part.done)break;text+=decoder.decode(part.value,{stream:true});let end;while((end=text.indexOf('\n'))>=0){const line=text.slice(0,end);frames.push({...JSON.parse(line),at:Date.now()-start,bytes:Buffer.byteLength(line+'\n')});text=text.slice(end+1)}}return frames});await vi.advanceTimersByTimeAsync(1000);return{frames,done,cancel:()=>streamReader?.cancel()}}
const compactFrames=(frames:Frame[])=>frames.filter(r=>r.type==='sections'&&r.value&&'key' in r.value);
const key=(frame:Frame)=>(frame.value as unknown as {key:string}).key;
const decode=(frames:Frame[])=>{const seen:StaffOverview[]=[],response=new Response(frames.map(({at,bytes,...r})=>JSON.stringify(r)+'\n').join(''),{headers:{'content-type':'application/x-ndjson'}});return readOperationalOverview(response,value=>seen.push(value)).then(value=>({value,seen}))};

it('does not hold ready priorities and countries behind an unrelated two-second reputation read',async()=>{const s=await start(),early=[...s.frames];await vi.runAllTimersAsync();await s.done;const ready=(key:'priorities'|'countries')=>s.frames.find(frame=>(frame as unknown as {value:{key?:string}}).value.key===key||!('key' in frame.value)&&frame.value?.[key]?.data!==null&&!frame.value?.pendingSections?.includes(key))?.at;const metrics={basis:'CONTROLLED_FAKE_CLOCK_ACTUAL_ROUTE_SOURCE_ASSEMBLY',sourceDelayMs:2000,rows:f.rows,prioritiesAt:ready('priorities'),countriesAt:ready('countries'),completeAt:s.frames.find(r=>r.type==='complete')?.at,frames:s.frames.map(r=>({type:r.type,at:r.at,bytes:r.bytes}))};mkdirSync('.isolated',{recursive:true});writeFileSync('.isolated/support-'+(process.env.SUPPORT_PROGRESS_BASIS||'after')+'.json',JSON.stringify(metrics,null,2));expect(early.some(r=>'key' in r.value)).toBe(true);expect(ready('priorities')).toBeLessThan(1000);expect(ready('countries')).toBeLessThan(1000);expect(s.frames.at(-1)?.value.priorities.data?.active).toBe(4000);expect(vi.mocked(readCanonicalDataMany)).toHaveBeenCalledTimes(1);expect(vi.mocked(getCurrentRequirementPopulation)).toHaveBeenCalledTimes(1);expect(vi.mocked(getCanonicalCloudbedsToday)).toHaveBeenCalledTimes(1);expect(vi.mocked(reconcileGuestCountriesRepresented)).toHaveBeenCalledTimes(1);expect(fetch).not.toHaveBeenCalled()});

it.each(['dob','occupancy','previous','signals'])('a held unrelated %s source cannot buffer either ready section',async slow=>{f.slow=slow;const s=await start();expect(compactFrames(s.frames).map(key).sort()).toEqual(['countries','priorities']);expect(s.frames.some(r=>r.type==='complete')).toBe(false);await vi.runAllTimersAsync();await s.done;const decoded=await decode(s.frames);expect(decoded.value).toEqual(s.frames.at(-1)?.value);expect(decoded.value.countries.asOf).toBe(staffInstant);expect(decoded.value.priorities.data?.active).toBe(4000);expect(decoded.seen.some(v=>v.countries.data?.totalGuests===3&&v.priorities.data?.active===4000)).toBe(true)});

it('an actually missing country dependency stays pending, then explicitly unavailable, without an empty/zero claim',async()=>{f.slow='canonical';f.fail=true;const s=await start();expect(compactFrames(s.frames).map(key)).toEqual(['priorities']);const early=await decode([...s.frames,{type:'complete',value:s.frames[0].value,at:0,bytes:0}]);expect(early.seen.every(v=>v.pendingSections?.includes('countries')&&v.countries.data===null)).toBe(true);await vi.runAllTimersAsync();await s.done;expect(s.frames.at(-1)?.value.countries).toMatchObject({state:'UNAVAILABLE',data:null,asOf:null});expect(s.frames.at(-1)?.value.priorities.data?.active).toBe(4000)});

it('failed reputation leaves the independent recorded sections intact and exposes no source payload',async()=>{f.fail=true;const s=await start();expect(compactFrames(s.frames)).toHaveLength(2);await vi.runAllTimersAsync();await s.done;expect(s.frames.at(-1)?.value.experience).toMatchObject({state:'UNAVAILABLE',data:null});expect(JSON.stringify(s.frames)).not.toContain(PRIVATE_MARKER);expect(s.frames.at(-1)?.value.countries.data?.totalGuests).toBe(3)});

it('a later core frame cannot overwrite already delivered countries, and each target is delivered once',async()=>{f.toolsDelay=1200;const s=await start();expect(compactFrames(s.frames).map(key)).toEqual(['countries']);await vi.runAllTimersAsync();await s.done;const decoded=await decode(s.frames);let delivered=false;for(const value of decoded.seen){if(!value.pendingSections?.includes('countries'))delivered=true;if(delivered){expect(value.countries.data?.totalGuests).toBe(3);expect(value.countries.asOf).toBe(staffInstant);expect(value.pendingSections).not.toContain('countries')}}expect(compactFrames(s.frames).map(key).sort()).toEqual(['countries','priorities']);expect(s.frames.at(-1)?.type).toBe('complete')});

it('keeps old-request/new-server frames exact in shape and completed output equal to the opt-in result',async()=>{const old=await start('');await vi.runAllTimersAsync();await old.done;expect(old.frames.map(r=>r.type)).toEqual(['sections','sections','complete']);expect(compactFrames(old.frames)).toEqual([]);const calls=f.authCalls;expect(calls).toBe(4);vi.setSystemTime(new Date(staffInstant));f.authCalls=0;const next=await start();await vi.runAllTimersAsync();await next.done;expect(next.frames.at(-1)?.value).toEqual(old.frames.at(-1)?.value);expect(f.authCalls).toBe(6);expect(vi.mocked(readCanonicalDataMany)).toHaveBeenCalledTimes(2);expect(vi.mocked(getCurrentRequirementPopulation)).toHaveBeenCalledTimes(2);expect(vi.mocked(readSharedDocumentFields)).toHaveBeenCalledTimes(4);expect(vi.mocked(readStaffCategoryOccupancy)).toHaveBeenCalledTimes(4);expect((await decode(old.frames)).value).toEqual(old.frames.at(-1)?.value)});

it('House JSON and progressive requests retain the existing contract even if the capability is supplied',async()=>{const s=await start('?surface=house&sections=1');await vi.runAllTimersAsync();await s.done;expect(compactFrames(s.frames)).toEqual([]);expect(f.authCalls).toBe(4);vi.setSystemTime(new Date(staffInstant));const request=GET(new Request('http://isolated.invalid/api/operations/staff-overview?surface=house'));await vi.runAllTimersAsync();expect(await(await request).json()).toEqual(s.frames.at(-1)?.value)});

it('does not spend optional frame auth when fast completed output wins the coalescing window',async()=>{f.fast=true;const s=await start();await vi.runAllTimersAsync();await s.done;expect(compactFrames(s.frames)).toEqual([]);expect(f.authCalls).toBe(4);expect(s.frames.at(-1)?.value.priorities.data?.active).toBe(4000)});
it('slow core authorization does not serialize the original frames or add a progress verification after sources completed',async()=>{f.fast=true;f.authDelay=400;const old=await start('');await vi.runAllTimersAsync();await old.done;const oldComplete=old.frames.at(-1)!.at;expect(f.authCalls).toBe(4);vi.setSystemTime(new Date(staffInstant));f.authCalls=0;const next=await start();await vi.runAllTimersAsync();await next.done;expect(compactFrames(next.frames)).toEqual([]);expect(f.authCalls).toBe(4);expect(next.frames.at(-1)!.at).toBe(oldComplete);expect(next.frames.at(-1)!.value).toEqual(old.frames.at(-1)!.value)});

it('late authorization denial suppresses optional data and prevents final confirmation',async()=>{f.denyAt=4;const s=await start();await vi.runAllTimersAsync();await s.done;expect(compactFrames(s.frames)).toEqual([]);expect(s.frames.at(-1)).toMatchObject({type:'error',status:403});expect(s.frames.some(r=>r.type==='complete')).toBe(false);await expect(decode(s.frames)).rejects.toMatchObject({status:403})});

it('adds at most two bounded aggregate frames for a representative large Requirements population',async()=>{const s=await start();await vi.runAllTimersAsync();await s.done;const frames=compactFrames(s.frames);expect(frames).toHaveLength(2);expect(new Set(frames.map(key)).size).toBe(2);expect(frames.reduce((n,r)=>n+r.bytes,0)).toBeLessThan(1200);expect(s.frames).toHaveLength(5);expect(f.authCalls).toBe(6);writeFileSync('.isolated/support-byte-budget.json',JSON.stringify({sourceRows:4000,extraFrameBytes:frames.reduce((n,r)=>n+r.bytes,0),maxExtraFrames:2,baselineAuth:4,actualAuth:f.authCalls,perCheckFixtureMs:25,extraAuthMaxMs:50,fullFrameBytes:s.frames.at(-1)?.bytes},null,2))});

it.each([401,403])('a known compact-frame %s reaches access-loss handling before an unrelated hung source completes',async status=>{let release!:()=>void;f.supportGate=new Promise(resolve=>release=resolve);f.denyAt=4;f.denyStatus=status;
 const s=await start();let ended=false;s.done.then(()=>ended=true);await Promise.resolve();
 try{expect(ended).toBe(true);expect(s.frames.at(-1)).toMatchObject({type:'error',status});expect(s.frames.at(-1)!.at).toBeLessThan(1000);await expect(decode(s.frames)).rejects.toMatchObject({status});expect(compactFrames(s.frames)).toEqual([])}finally{release();await vi.runAllTimersAsync();await s.done}
 expect(s.frames.filter(r=>r.type==='error')).toHaveLength(1);expect(s.frames.some(r=>r.type==='complete')).toBe(false);expect(s.frames.at(-1)?.type).toBe('error');expect(f.authCalls).toBe(4);
});

it('cancellation stops optional delivery and handles the later supporting completion without another terminal frame',async()=>{let release!:()=>void;f.supportGate=new Promise(resolve=>release=resolve);const s=await start();const before=s.frames.length,auth=f.authCalls;await s.cancel();await s.done;release();await vi.runAllTimersAsync();expect(s.frames).toHaveLength(before);expect(s.frames.some(r=>['error','complete'].includes(r.type))).toBe(false);expect(f.authCalls).toBe(auth);const logs=vi.mocked(console.info).mock.calls.map(([line])=>JSON.parse(String(line)));expect(logs.filter(r=>r.event==='overview_read_timing')).toEqual([expect.objectContaining({status:499})])});

it('includes the verified cohort with the first score, without waiting for the deferred report batch',async()=>{
 const domain='guest-journeys-rolling-30-v1';
 const report={from:'2026-09-21',through:'2026-10-20',uniqueCdmx:1200,reachedPuebla:20};
 vi.mocked(readCanonicalDataMany).mockResolvedValueOnce(new Map([[domain,{data:report,sync:{source:'CLOUDBEDS_GUEST_JOURNEYS_REPORT'}}]]) as Awaited<ReturnType<typeof readCanonicalDataMany>>);
 f.slow='canonical';
 const s=await start('?surface=house&sections=condition');
 const score=compactFrames(s.frames).find(frame=>key(frame)==='condition');
 await vi.runAllTimersAsync();await s.done;
 expect(score?.value).toMatchObject({section:{guestJourneys:report}});
 expect(s.frames.at(-1)?.value.condition.guestJourneys).toEqual(report);
 expect(vi.mocked(readCanonicalDataMany).mock.calls.filter(([domains])=>domains.includes(domain))).toHaveLength(1);
});
it('delivers the authorized House score before delayed supporting data and retains the same final controls',async()=>{f.slow='previous';const s=await start('?surface=house&sections=condition');await vi.runAllTimersAsync();await s.done;const parts=compactFrames(s.frames);expect(parts.map(key)).toEqual(['condition']);const final=s.frames.at(-1)!;expect(final.type).toBe('complete');expect(parts[0].at).toBeLessThan(final.at);expect(parts[0].value.section.data).toEqual(final.value.condition.data);expect(parts[0].value.section.state).toBe(final.value.condition.state);await decode(s.frames)});

it('starts the authorized House map before House Condition and never gates the score on slow inspection history',async()=>{
 const maps=await import('@/server/turnover-room-map');
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve});
 let mapStart=-1;
 const mapRead=vi.spyOn(maps,'readTurnoverRoomMap').mockImplementationOnce(async()=>{
  mapStart=Date.now()-Date.parse(staffInstant);
  await gate;
  throw Error(PRIVATE_MARKER);
 });
 try{
  const s=await start('?surface=house&sections=condition');
  const score=compactFrames(s.frames).find(frame=>key(frame)==='condition');
  release();
  await vi.runAllTimersAsync();await s.done;
  expect(mapRead).toHaveBeenCalledTimes(1);
  expect(mapStart).toBeGreaterThanOrEqual(0);
  expect(score).toBeDefined();
  expect(mapStart).toBeLessThan(score!.at);
  const last=s.frames.at(-1)!;
  expect(last.type).toBe('complete');
  expect(last.value.map.readinessUnavailable).toBe(true);
  expect(last.value.condition.data).toEqual((score!.value as unknown as {section:{data:unknown}}).section.data);
  expect(JSON.stringify(s.frames)).not.toContain(PRIVATE_MARKER);
 }finally{release();mapRead.mockRestore()}
});

it('rechecks the map if its current inspection window expires during the score read',async()=>{
 const maps=await import('@/server/turnover-room-map');
 const snapshot={ok:true as const,propertyId:staffProperty,date:staffDate,asOf:staffInstant,current:true,rooms:[],units:[]};
 const read=vi.spyOn(maps,'readTurnoverRoomMap')
  .mockResolvedValueOnce(snapshot)
  .mockResolvedValueOnce({...snapshot,current:false});
 try{
  const result=loadStaffOverview({permissions:'ALL',properties:[staffProperty]} as AccessProfile,
   {id:'SYN-OWNER',role:'Owner'} as Parameters<typeof loadStaffOverview>[1],{
    surface:'house',earlyCondition:true,onSection:async part=>{
     if(part.key==='condition')vi.setSystemTime(new Date(Date.parse(staffInstant)+301_000));
    }
   });
  await vi.runAllTimersAsync();
  const final=await result;
  expect(read).toHaveBeenCalledTimes(2);
  expect(final.map.readinessUnavailable).toBe(true);
 }finally{read.mockRestore()}
});
