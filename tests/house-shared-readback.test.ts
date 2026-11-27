import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {readSharedHouseResponse} from '@/server/house-shared-readback';
import {getSharedDocument} from '@/server/house-store';
import {masterAccessProfile} from '@/config/access/permissions';
import {seedRuntime} from '@/simulator/seed';
import {projectHouseState} from '@/server/shared-state-policy';

const auth=vi.hoisted(()=>({user:{id:'synthetic-owner',userCode:'81',displayName:'Synthetic owner',role:'Owner',active:true,createdAt:'2026-01-01T00:00:00Z'},profile:null as any}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>auth.profile,permissionDenied:(p:string)=>Response.json({error:p},{status:403})}));
vi.mock('@/server/house-store',async original=>({...await original<any>(),sessionUser:async()=>auth.user}));
vi.mock('@/server/person-model',()=>({canonicalPersonForUser:async()=>({id:'synthetic-person'})}));
import {GET,PUT} from '@/app/api/shared/[scope]/route';

let sourceCount=0,revision:number,clock:string,bytes:number,broad:number,reads:number,metadataFault:string|null;
let state:Record<string,any>,hold:Promise<void>|null,release:(()=>void)|undefined;
let broadOverride:(()=>unknown)|null;
const context={params:Promise.resolve({scope:'house'})};
const envelope=()=>({scope:'house',revision,updatedAt:clock,updatedBy:'Synthetic',state:structuredClone(state)});
const stale=()=>PUT(new Request('https://isolated.invalid/api/shared/house',{method:'PUT',body:JSON.stringify({expectedRevision:0,state:{publishedRoster:{assignments:[]}}})}),context);
const get=()=>GET(new Request('https://isolated.invalid/api/shared/house'),context);

beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-27T18:00:00Z'));
 vi.stubEnv('SUPABASE_URL',`https://source-${++sourceCount}.synthetic.invalid`);vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');
 auth.profile=masterAccessProfile;revision=9;clock='2026-11-27T17:00:00Z';bytes=0;broad=0;reads=0;metadataFault=null;hold=null;release=undefined;broadOverride=null;
 state={...structuredClone(seedRuntime),operatingDate:'2026-11-27',guestCases:[],tasks:[],auditTrail:Array.from({length:550},(_,i)=>({id:'history-'+i,record:'preserved',type:'HISTORY',actor:'Synthetic',time:'10:00'}))};
 vi.stubGlobal('fetch',vi.fn(async(input:string,init:RequestInit={})=>{
  const url=new URL(input);expect(url.hostname.endsWith('.synthetic.invalid')).toBe(true);expect(!init.method||init.method==='GET').toBe(true);
  let value:unknown;
  if(url.pathname.endsWith('/houseos_get_operational_house')){
   broad++;const captured=broadOverride?broadOverride():envelope();if(hold)await hold;value=captured;
  }else if(url.pathname.endsWith('/houseos_shared_documents')){
   reads++;if(metadataFault==='failure')return Response.json({message:'Synthetic unavailable'},{status:400});
   if(metadataFault==='missing')value=[];
   else {
    const row:Record<string,unknown>={scope:'house',revision:metadataFault==='invalid'?NaN:revision,updated_at:clock,updated_by:'Synthetic'};
    for(const key of (url.searchParams.get('select')||'').split(',')){const match=key.match(/^(field\d+):state_json->(.+)$/);if(match)row[match[1]]=state[match[2]]??null;}
    value=[row];
   }
  }else throw Error('Unexpected source path');
  const body=JSON.stringify(value);bytes+=Buffer.byteLength(body);return new Response(body,{headers:{'content-type':'application/json'}});
 }));
});
afterEach(()=>{release?.();vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks()});

it('keeps the complete legacy409 envelope but repeated stale initialization and recovery use one broad read',async()=>{
 const expected=projectHouseState(state,masterAccessProfile,{id:auth.user.id,personId:'synthetic-person'});
 for(let i=0;i<20;i++){
  const response=await stale();expect(response.status).toBe(409);const value=await response.json();expect(value.error).toBe('Shared state changed on another device.');expect(value.current).toMatchObject({scope:'house',revision:9,updatedAt:clock});expect(value.current.state).toEqual(expected);
  expect((await (await get()).json()).state).toEqual(expected);
 }
 expect(broad).toBe(1);expect(reads).toBe(40);expect(state.auditTrail).toHaveLength(550);
});
it('fresh metadata is required even within retention; original clocks never become retrieval time',async()=>{
 await readSharedHouseResponse();vi.setSystemTime(new Date('2026-11-27T18:00:10Z'));
 const result=await readSharedHouseResponse();expect(result.readSource).toBe('REVISION_REVALIDATED');expect(result.document?.updatedAt).toBe(clock);expect(broad).toBe(1);expect(reads).toBe(2);
});
it('does not lend the response snapshot to full canonical before-image readers',async()=>{
 await readSharedHouseResponse();await getSharedDocument('house');await getSharedDocument('house');expect(broad).toBe(3);
});
it('returns detached objects on initial, cached and concurrent reads',async()=>{
 hold=new Promise<void>(resolve=>{release=resolve});const first=readSharedHouseResponse(),second=readSharedHouseResponse();
 await vi.waitFor(()=>expect(broad).toBe(1));release!();const [a,b]=await Promise.all([first,second]);
 (a.document!.state as any).auditTrail.length=0;expect((b.document!.state as any).auditTrail).toHaveLength(550);
 const c=await readSharedHouseResponse();expect((c.document!.state as any).auditTrail).toHaveLength(550);expect(broad).toBe(1);
});
it('revalidates a changed source revision and never serves a prior cached state as current',async()=>{
 await readSharedHouseResponse();revision=10;clock='2026-11-27T17:01:00Z';state.rooms={synthetic:'BLOCKED'};
 const result=await readSharedHouseResponse();expect(result.document).toMatchObject({revision:10,updatedAt:clock,state:{rooms:{synthetic:'BLOCKED'}}});expect(broad).toBe(2);
});
it.each(['missing','invalid','failure','older','changed-clock'])('fails closed on %s metadata without a broad fallback',async fault=>{
 await readSharedHouseResponse();if(fault==='older')revision=8;else if(fault==='changed-clock')clock='2026-11-27T17:02:00Z';else metadataFault=fault;
 await expect(readSharedHouseResponse()).rejects.toThrow();expect(broad).toBe(1);
});
it('does not publish a full read under metadata of a newer version or changed same-revision clock',async()=>{
 const bad=envelope();revision=10;broadOverride=()=>bad;
 await expect(readSharedHouseResponse()).rejects.toThrow('older');expect(broad).toBe(1);
 revision=9;clock='2026-11-27T17:05:00Z';await expect(readSharedHouseResponse()).rejects.toThrow('backwards');expect(broad).toBe(1);
});
it('newer metadata cannot accept an older coalesced full read or let that read populate the cache',async()=>{
 hold=new Promise<void>(resolve=>{release=resolve});const old=readSharedHouseResponse();await vi.waitFor(()=>expect(broad).toBe(1));
 hold=null;revision=10;clock='2026-11-27T17:01:00Z';const newer=readSharedHouseResponse();const rejected=expect(newer).rejects.toThrow('older');
 await vi.waitFor(()=>expect(reads).toBe(2));release!();expect((await old).document?.revision).toBe(9);await rejected;
 const current=await readSharedHouseResponse();expect(current.document?.revision).toBe(10);expect(current.readSource).toBe('CANONICAL');expect(broad).toBe(2);
 expect((await readSharedHouseResponse()).readSource).toBe('REVISION_REVALIDATED');
});
it('retention expiry requires a fresh full source but does not change its original clock',async()=>{
 await readSharedHouseResponse();vi.setSystemTime(new Date('2026-11-27T18:01:01Z'));const value=await readSharedHouseResponse();expect(value.readSource).toBe('CANONICAL');expect(value.document?.updatedAt).toBe(clock);expect(broad).toBe(2);
});
it('a different project/property never reuses the retained snapshot',async()=>{
 await readSharedHouseResponse();vi.stubEnv('SUPABASE_URL','https://changed.synthetic.invalid');state.rooms={other:'UNKNOWN'};expect((await readSharedHouseResponse()).document?.state).toMatchObject({rooms:{other:'UNKNOWN'}});expect(broad).toBe(2);
 vi.stubEnv('CLOUDBEDS_PROPERTY_ID','different-property');await readSharedHouseResponse();expect(broad).toBe(3);
});
it('a denied property sees neither cached state nor source reads',async()=>{
 await readSharedHouseResponse();auth.profile={...masterAccessProfile,properties:[]};const before={reads,broad};expect((await get()).status).toBe(403);expect((await stale()).status).toBe(403);expect({reads,broad}).toEqual(before);
});
it('a restricted authorized actor receives their own projection after another Owner primes the cache',async()=>{
 state.rooms={synthetic:'BLOCKED'};await readSharedHouseResponse();auth.profile={...masterAccessProfile,permissions:['OPERATIONS_VIEW']};
 const value=await (await stale()).json();expect(value.current.state.rooms).toEqual(state.rooms);expect(value.current.state).not.toHaveProperty('auditTrail');expect(value.current.state).not.toHaveProperty('payments');expect(broad).toBe(1);
});
it('missing source without prior evidence remains absent, not an invented zeroed document',async()=>{
 metadataFault='missing';expect((await readSharedHouseResponse()).document).toBeNull();expect(broad).toBe(0);
});
it('oversized sources remain complete and uncached, never clipped',async()=>{
 state.auditTrail=[{id:'oversized',record:'x'.repeat(33*1024*1024)}];const a=await readSharedHouseResponse(),b=await readSharedHouseResponse();expect((a.document?.state as any).auditTrail[0].record.length).toBe(33*1024*1024);expect(b.readSource).toBe('CANONICAL');expect(broad).toBe(2);
});
it('concurrent readers apply their own freshly captured authorization after the shared raw read',async()=>{
 hold=new Promise<void>(resolve=>{release=resolve});const owner=stale();await vi.waitFor(()=>expect(broad).toBe(1));
 auth.profile={...masterAccessProfile,permissions:['OPERATIONS_VIEW']};const restricted=stale();await vi.waitFor(()=>expect(reads).toBe(2));release!();
 const [a,b]=await Promise.all([owner,restricted]);expect((await a.json()).current.state.auditTrail).toHaveLength(550);expect((await b.json()).current.state).not.toHaveProperty('auditTrail');expect(broad).toBe(1);
});
it('bounds pending version reads without starting an unbounded full-read fan-out',async()=>{
 hold=new Promise<void>(resolve=>{release=resolve});const all:Array<Promise<unknown>>=[];
 for(let i=0;i<8;i++){revision=9+i;all.push(readSharedHouseResponse().catch(error=>error));await vi.waitFor(()=>expect(reads).toBe(i+1));}
 revision=17;await expect(readSharedHouseResponse()).rejects.toThrow('busy');expect(broad).toBe(1);release!();await Promise.all(all);
});
it('reduces actual managed response bytes for a representative retained audit without hiding or deleting it',async()=>{
 state.auditTrail[0].record='x'.repeat(9_538_704);const expected=JSON.stringify(envelope());
 for(let i=0;i<12;i++)expect(JSON.stringify((await readSharedHouseResponse()).document)).toBe(expected);
 const afterBytes=bytes;expect(broad).toBe(1);expect(reads).toBe(12);
 bytes=0;broad=0;for(let i=0;i<12;i++)await getSharedDocument('house');const beforeBytes=bytes;
 expect(broad).toBe(12);expect(afterBytes).toBeLessThan(beforeBytes/10);
 console.log(JSON.stringify({basis:'Isolated actual managed transport,12equal House reads,550retained audit rows/9.5MB field; response bytes not billed egress',beforeBytes,afterBytes,beforeFull:12,afterFull:1}));
});
it('a full read newer than metadata advances the source floor instead of allowing later metadata downgrade',async()=>{
 const newer={...envelope(),revision:10,updatedAt:'2026-11-27T17:01:00Z'};broadOverride=()=>newer;
 expect((await readSharedHouseResponse()).document?.revision).toBe(10);
 await expect(readSharedHouseResponse()).rejects.toThrow('backwards');expect(broad).toBe(1);
 revision=10;clock=newer.updatedAt;expect((await readSharedHouseResponse()).readSource).toBe('REVISION_REVALIDATED');
});
it('a source switch during the full read cannot return or cache another source as the original one',async()=>{
 hold=new Promise<void>(resolve=>{release=resolve});const reading=readSharedHouseResponse();const rejected=expect(reading).rejects.toThrow('source changed');await vi.waitFor(()=>expect(broad).toBe(1));
 vi.stubEnv('SUPABASE_URL','https://switched.synthetic.invalid');release!();await rejected;hold=null;await readSharedHouseResponse();expect(broad).toBe(2);
});
