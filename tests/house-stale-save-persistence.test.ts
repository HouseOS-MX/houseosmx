import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {afterAll,beforeAll,beforeEach,afterEach,expect,it,vi,type MockInstance} from 'vitest';
import {seedRuntime} from '@/simulator/seed';
import {houseWriteBody} from '@/domain/house-write';
import {HOUSE_STALE_SAVE_HEADER,HOUSE_STALE_SAVE_CAPABILITY} from '@/domain/house-stale-save';
import {prepareHouseStateForWrite} from '@/server/shared-state-policy';
import {masterAccessProfile} from '@/config/access/permissions';
import {ProviderUnavailableError} from '@/server/provider-errors';

const session=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:session.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
import {GET,PUT} from '@/app/api/shared/[scope]/route';
import * as store from '@/server/house-store';
import {getSharedDocument as raw,saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';

const property='8335835769864192',context={params:Promise.resolve({scope:'house'})};
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const read=()=>raw('house')!;
const broadHouseCalls=()=>broad.mock.calls.filter(([scope])=>scope==='house');
const prepared=(value:unknown)=>prepareHouseStateForWrite(value,masterAccessProfile);
let owner:Awaited<ReturnType<typeof store.createUser>>,second:typeof owner,denied:typeof owner;
let broad:MockInstance<typeof store.getSharedDocument>,metadata:MockInstance<typeof store.getSharedDocumentMetadata>;
function seedHouse(date='2026-11-27'){
 const state={...structuredClone(seedRuntime),operatingDate:date,tasks:[],guestCases:[],auditTrail:Array.from({length:550},(_,i)=>({id:'synthetic-history-'+i,time:'11:00',type:'HISTORY',actor:'Synthetic',record:'Retained '+i})),publishedRoster:{weekStart:'2026-11-23',publishedAt:'2026-11-27T16:00:00Z',assignments:[]},developmentTaskArchive:[{operatingDate:'2026-11-20',archivedAt:'2026-11-21T13:00:00Z',tasks:[]}]};
 const db=new DatabaseSync(process.env.HOUSEOS_DB_PATH!);
 try{db.prepare('INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by').run('house',(raw('house')?.revision||0)+1,JSON.stringify(state),'2026-11-27T16:00:00Z','Synthetic history');}finally{db.close()}
}
const body=(revision=read().revision)=>houseWriteBody(prepared(read().state),{publishedRoster:{...(read().state as any).publishedRoster,publishedAt:'2026-11-27T17:00:00Z'}},revision);
const put=(text:string,capability=true)=>PUT(new Request('https://isolated.invalid/api/shared/house',{method:'PUT',headers:capability?{[HOUSE_STALE_SAVE_HEADER]:HOUSE_STALE_SAVE_CAPABILITY}:{},body:text}),context);

beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'house-stale-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 expect(store.storageMode()).toBe('sqlite');vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-27T18:00:00Z'));
 owner=await store.createUser('Synthetic owner','Owner','2468','81');second=await store.createUser('Synthetic second','Owner','1357','82');denied=await store.createUser('Synthetic denied','Cleaning','3579','83');
});
beforeEach(async()=>{
 seedHouse();if(!raw('tools'))expect(seed('tools',{people:[],scheduleAssignments:[],trainingProgress:[]},0,'Synthetic setup').ok).toBe(true);
 await setUserAccessAssignment(owner.id,{permissions:'ALL',properties:[property]},'Synthetic setup');
 await setUserAccessAssignment(second.id,{permissions:'ALL',properties:[property]},'Synthetic setup');
 await setUserAccessAssignment(denied.id,{permissions:[],properties:[property]},'Synthetic setup');
 session.token=(await store.createSession(owner.id)).token;
 broad=vi.spyOn(store,'getSharedDocument');metadata=vi.spyOn(store,'getSharedDocumentMetadata');
});
afterEach(()=>vi.restoreAllMocks());
afterAll(()=>{vi.useRealTimers();vi.unstubAllEnvs()});

it('rejects an authorized clearly stale opt-in save without broad House, current state, write, audit loss or clock substitution',async()=>{
 const before=read(),hash=digest(before),response=await put(body(before.revision-1)),receipt=await response.json();
 expect(response.status).toBe(409);expect(response.headers.get('cache-control')).toBe('no-store');
 expect(receipt).toMatchObject({conflict:'HOUSE_METADATA_V1',expectedRevision:before.revision-1,currentMetadata:{scope:'house',revision:before.revision,updatedAt:before.updatedAt}});
 expect(receipt).not.toHaveProperty('state');expect(receipt).not.toHaveProperty('current');expect(JSON.stringify(receipt)).not.toContain('synthetic-history');expect(Buffer.byteLength(JSON.stringify(receipt))).toBeLessThan(1024);
 expect(metadata).toHaveBeenCalledOnce();expect(broadHouseCalls()).toEqual([]);expect(digest(read())).toBe(hash);
});
it('preserves legacy stale current snapshots and status for older clients',async()=>{
 const before=read(),response=await put(body(before.revision-1),false),receipt=await response.json();
 expect(response.status).toBe(409);expect(receipt.current.revision).toBe(before.revision);expect(receipt.current.state.auditTrail).toEqual((before.state as any).auditTrail);expect(metadata).toHaveBeenCalledOnce();expect(broad).toHaveBeenCalledWith('house');
});
it('saves a legitimate current intent, preserves all history and actor attribution, and reopens for a second authorized reader',async()=>{
 const before=read(),response=await put(body()),receipt=await response.json();expect(response.status).toBe(200);expect(receipt.revision).toBe(before.revision+1);
 expect((read().state as any).auditTrail).toEqual((before.state as any).auditTrail);expect((read().state as any).developmentTaskArchive).toEqual((before.state as any).developmentTaskArchive);
 const ledger=(await store.getSharedDocument('audit-ledger'))!.state as any;expect(ledger.entries.find((x:any)=>x.scope==='house')).toMatchObject({actorUserId:owner.id,afterRevision:read().revision});
 session.token=(await store.createSession(second.id)).token;const reopened=await GET(new Request('https://isolated.invalid/api/shared/house'),context);
 expect(reopened.status).toBe(200);expect((await reopened.json()).state.publishedRoster.publishedAt).toBe('2026-11-27T17:00:00Z');
});
it('does not duplicate a committed write after a lost response/same original delivery',async()=>{
 const before=read(),request=body();expect((await put(request)).status).toBe(200);broad.mockClear();
 const replay=await put(request);expect(replay.status).toBe(409);expect((await replay.json()).conflict).toBe('HOUSE_METADATA_V1');expect(broadHouseCalls()).toEqual([]);expect(read().revision).toBe(before.revision+1);
});
it('catches a change between matching metadata and full read without applying the stale intent',async()=>{
 const original=store.getSharedDocumentMetadata,request=body(),before=read();
 metadata.mockImplementationOnce(async(scope:string)=>{const result=await original(scope);expect(seed('house',{...(read().state as object),rooms:{synthetic:'BLOCKED'}},read().revision,'Synthetic concurrent').ok).toBe(true);return result;});
 const response=await put(request),receipt=await response.json();expect(response.status).toBe(409);expect(receipt.current.revision).toBe(before.revision+1);expect((read().state as any).rooms.synthetic).toBe('BLOCKED');expect((read().state as any).publishedRoster.publishedAt).toBe((before.state as any).publishedRoster.publishedAt);
});
it('retains the final atomic revision check when another writer wins after the full read',async()=>{
 const original=store.saveSharedDocument,before=read();
 vi.spyOn(store,'saveSharedDocument').mockImplementationOnce(async(scope:string,state:unknown,revision:number,actor:string)=>{expect(seed('house',{...(read().state as object),rooms:{synthetic:'OCCUPIED'}},read().revision,'Synthetic concurrent').ok).toBe(true);return original(scope,state,revision,actor);});
 const response=await put(body()),receipt=await response.json();expect(response.status).toBe(409);expect(receipt.current.revision).toBe(before.revision+1);expect((read().state as any).rooms.synthetic).toBe('OCCUPIED');expect((read().state as any).auditTrail).toEqual((before.state as any).auditTrail);
});
it.each(['signed-out','property'])('denies %s before metadata or broad House',async kind=>{
 if(kind==='signed-out')session.token='';
 if(kind==='property')await setUserAccessAssignment(owner.id,{permissions:'ALL',properties:[]},'Synthetic denial');
 const before=digest(read()),response=await put(body(read().revision-1));expect([401,403]).toContain(response.status);expect(metadata).not.toHaveBeenCalled();expect(broadHouseCalls()).toEqual([]);expect(digest(read())).toBe(before);
});
it('grants no field write authority from a metadata conflict to a property-scoped user without field permissions',async()=>{
 session.token=(await store.createSession(denied.id)).token;const before=digest(read());
 // House metadata is already readable with property access; field-write
 // authority is still enforced by the original full valid-request guards.
 const stale=await put(body(read().revision-1));expect(stale.status).toBe(409);expect(broadHouseCalls()).toEqual([]);expect(await stale.json()).not.toHaveProperty('current');
 expect((await put(body())).status).toBe(403);expect(digest(read())).toBe(before);
});
it('fails closed on metadata outage without a full-download fallback',async()=>{
 metadata.mockRejectedValueOnce(new ProviderUnavailableError({code:'SUPABASE_ORIGIN_UNAVAILABLE',message:'Synthetic unavailable',requestId:'synthetic',durationMs:1}));expect((await put(body())).status).toBe(503);expect(broadHouseCalls()).toEqual([]);
});
it('keeps the genuine operating-day rollover barrier and canonical history',async()=>{
 seedHouse('2026-11-26');const before=read(),response=await put(body());expect(response.status).toBe(409);expect((await response.json()).conflict).toBe('HOUSE_METADATA_V1');expect((read().state as any).operatingDate).toBe('2026-11-27');expect((read().state as any).auditTrail).toHaveLength(551);expect((read().state as any).auditTrail.slice(1)).toEqual((before.state as any).auditTrail);
});
