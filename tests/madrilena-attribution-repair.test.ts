import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import incident from './fixtures/madrilena-attribution-incident.json';
import {MADRILENA_REPAIR as r,repairStateHash,prepareMadrilenaAttributionRepair} from '@/server/madrilena-attribution-repair-proof';

const f=vi.hoisted(()=>({token:'',permissions:['BAR_STOCK_VIEW','BAR_STANDARDS_EDIT'],commitCalls:0,interleave:false,lostResponse:false,commitThrows:false,drift:false,receiptDown:false,reads:0}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>f.token?{value:f.token}:undefined})}));
vi.mock('next/server',()=>({after:()=>undefined}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({id:'synthetic',mode:'USER',properties:['8335835769864192'],permissions:f.permissions})}));
// Real authentication, attribution, SQLite CAS and atomic event insert; inject
// only failures/concurrent commits at the actual local transaction boundary.
vi.mock('@/server/house-db',async()=>{
 const raw=await vi.importActual<typeof import('@/server/house-db')>('@/server/house-db');
 return {...raw,saveRoomMoveDocuments:(...args:Parameters<typeof raw.saveRoomMoveDocuments>)=>{
  f.commitCalls++;
  if(f.interleave){f.interleave=false;const d=raw.getSharedDocument(args[0][0].scope)!;raw.saveSharedDocument(d.scope,{...(d.state as object),concurrent:'retained'},d.revision,'SYSTEM · synthetic concurrent write');}
  if(f.commitThrows)throw Error('Synthetic transport failure before commit');
  const out=raw.saveRoomMoveDocuments(...args);
  if(f.drift&&out.ok){const d=raw.getSharedDocument(args[0][0].scope)!;raw.saveSharedDocument(d.scope,{...(d.state as object),concurrent:'retained'},d.revision,'SYSTEM · synthetic concurrent write');}
  if(f.lostResponse&&out.ok)throw Error('Synthetic response lost after durable commit');
  return out;
 }};
});
vi.mock('@/server/binding-store',async()=>{
 const actual=await vi.importActual<typeof import('@/server/binding-store')>('@/server/binding-store');
 return {...actual,listOperationalEvents:async(...args:Parameters<typeof actual.listOperationalEvents>)=>{
  if(args[0]?.entityType===r.entityType){f.reads++;const raw=await import('@/server/house-db');if(f.receiptDown&&(raw.getSharedDocument(r.scope)?.revision??0)>135)throw Error('Synthetic receipt read unavailable');}
  return actual.listOperationalEvents(...args);
 }};
});
let directory:string,raw:typeof import('@/server/house-db'),store:typeof import('@/server/house-store'),GET:typeof import('@/app/api/bar/inventory-standard/route').GET,POST:typeof import('@/app/api/bar/inventory-standard/route').POST,user:import('@/server/house-store').StoredUser;
const url=`http://localhost/api/bar/inventory-standard?propertyId=${r.propertyId}&view=${r.view}`;
function fixture(){
 const u=incident.confirmation,published={version:124,status:'PUBLISHED',thresholds:[{supplyUuid:u.supplyUuid,supplyId:u.supplyId,minimum:20,ideal:35,name:'Jarabe Madrileña',unitLabel:'MILLILITER',updatedAt:'2026-11-13T19:40:06.773Z',unitConfirmation:{unit:u.unit,actor:u.actualServerActor,confirmedAt:u.confirmedAt,rawPresentationName:null,rawPresentationUnit:'MILLILITER',pricePerUnitConfirmed:false}}],publishedBy:'Mario',publishedAt:r.confirmedAt,humanAttribution:{publishedBy:u.actualServerActor}};
 return{published,draft:structuredClone(incident.captured.observedAfter.draft),history:[...Array.from({length:123},(_,i)=>({version:i+2,status:'PUBLISHED',thresholds:[],synthetic:'unrelated retained history',originalClock:'2026-11-01T00:00:00Z'})),structuredClone(incident.captured.observedAfter.historical)]};
}
beforeEach(async()=>{
 Object.assign(f,{token:'',permissions:['BAR_STOCK_VIEW','BAR_STANDARDS_EDIT'],commitCalls:0,interleave:false,lostResponse:false,commitThrows:false,drift:false,receiptDown:false,reads:0});
 directory=mkdtempSync(join(tmpdir(),'houseos-madrilena-repair-'));
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_DB_PATH',join(directory,'isolated.sqlite'));vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');
 vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Isolated repair forbids network');}));
 store=await import('@/server/house-store');raw=await import('@/server/house-db');
 user=await store.createUser('Synthetic executing Owner','Owner','1234','36');f.token=(await store.createSession(user.id)).token;
 raw.saveSharedDocument('tools',{people:[{id:'synthetic-executor-person',authUserId:user.id,userCode:'36',name:user.displayName,active:true,primaryFunction:'Front Desk',functions:['Front Desk']}]},0,'SYSTEM · synthetic fixture');
 const state=fixture();for(let rev=0;rev<135;rev++)raw.saveSharedDocument(r.scope,state,rev,'SYSTEM · synthetic incident postimage');
 raw.saveSharedDocument('bar-order:8335835769864192:2026-11-30',{status:'DRAFT',history:[{operationId:'synthetic-original'}]},0,'SYSTEM · synthetic order');
 ({GET,POST}=await import('@/app/api/bar/inventory-standard/route'));
});
afterEach(()=>{
 const g=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync;__houseOsBindingDb?:DatabaseSync};g.__houseOsDb?.close();g.__houseOsBindingDb?.close();delete g.__houseOsDb;delete g.__houseOsBindingDb;
 vi.unstubAllEnvs();vi.unstubAllGlobals();const target=resolve(directory);if(dirname(target)!==resolve(tmpdir())||!basename(target).startsWith('houseos-madrilena-repair-'))throw Error('Unsafe synthetic cleanup');rmSync(target,{recursive:true,force:true});
});
const command=()=>({action:'RESTORE_CAPTURED_ATTRIBUTION',requestId:r.id,reviewedHash:repairStateHash(raw.getSharedDocument(r.scope)!.state),actorUserId:user.id});
const submit=(body:Record<string,string>=command(),origin='http://localhost',suffix='')=>POST(new Request(url+suffix,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',origin},body:new URLSearchParams(body)}));
const events=async()=> (await import('@/server/binding-store')).listOperationalEvents({entityType:r.entityType,entityId:r.caseId});
const diff=(a:any,b:any,path=''):string[]=>a&&b&&typeof a==='object'&&typeof b==='object'? [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>diff(a[k],b[k],path+'/'+k)):Object.is(a,b)?[]:[path];
it('reviews saved state without a mutation/provider call and exposes only the exact governed form',async()=>{
 const before=raw.getSharedDocument(r.scope),res=await GET(new Request(url)),html=await res.text();
 expect(res.status).toBe(200);expect(res.headers.get('cache-control')).toBe('private, no-store');expect(res.headers.get('content-security-policy')).toContain("form-action 'self'");
 expect(html).toContain('Restore these 27 attribution fields');expect(html).toContain(r.id);expect(html).toContain(command().reviewedHash);expect(html).not.toContain('<script');expect(f.commitCalls).toBe(0);expect(raw.getSharedDocument(r.scope)).toEqual(before);expect(fetch).not.toHaveBeenCalled();
});
it('commits exactly 27 captured primitives atomically, preserves the real confirmation and records the actual executor separately',async()=>{
 const before=raw.getSharedDocument(r.scope)!,order=raw.getSharedDocument('bar-order:8335835769864192:2026-11-30'),cmd=command(),res=await submit(cmd),after=raw.getSharedDocument(r.scope)!;
 expect(res.status).toBe(200);expect(after.revision).toBe(136);expect(after.updatedBy).toBe(user.displayName);
 const state=after.state as ReturnType<typeof fixture>,prior=before.state as ReturnType<typeof fixture>;
 expect(state.draft).toEqual(incident.captured.before.draft);expect(state.history[123]).toEqual(incident.captured.before.historical);expect(state.published).toEqual(prior.published);expect(state.history.slice(0,123)).toEqual(prior.history.slice(0,123));expect(diff(before.state,after.state)).toHaveLength(27);
 const [event]=await events();expect(event).toMatchObject({id:r.id,actor:user.displayName,payload:{actor:{actorUserId:user.id,actorPersonId:'synthetic-executor-person',actorName:user.displayName,actorRole:'Owner'},fieldCount:27,beforeHash:cmd.reviewedHash,afterHash:repairStateHash(after.state),expectedRevision:135,committedRevision:136}});expect(event.occurredAt).not.toBe(r.confirmedAt);expect(raw.getSharedDocument('bar-order:8335835769864192:2026-11-30')).toEqual(order);expect(f.commitCalls).toBe(1);expect(fetch).not.toHaveBeenCalled();
});
it('replays the identical original command by receipt before stale-revision checks, without any second write',async()=>{
 const cmd=command();expect((await submit(cmd)).status).toBe(200);const after=raw.getSharedDocument(r.scope);expect((await submit(cmd)).status).toBe(200);expect(raw.getSharedDocument(r.scope)).toEqual(after);expect(await events()).toHaveLength(1);expect(f.commitCalls).toBe(1);
 const review=await GET(new Request(url));expect((await review.text())).not.toContain('<form');
});
it('recovers a lost response by one original-ID read and never retries the transaction',async()=>{
 f.lostResponse=true;expect((await submit()).status).toBe(200);expect(f.commitCalls).toBe(1);expect(await events()).toHaveLength(1);expect(raw.getSharedDocument(r.scope)?.revision).toBe(136);
});
it('reports UNKNOWN if receipt retrieval is unavailable after a possible commit; later original receipt read recovers it',async()=>{
 f.lostResponse=true;f.receiptDown=true;const res=await submit();expect(res.status).toBe(503);expect(await res.text()).toContain('unconfirmed');expect(f.commitCalls).toBe(1);f.receiptDown=false;const review=await GET(new Request(url));expect(review.status).toBe(200);expect(await review.text()).toContain('committed');expect(f.commitCalls).toBe(1);
});
it('never calls an uncommitted network failure a successful or safe-to-retry repair',async()=>{
 f.commitThrows=true;const before=raw.getSharedDocument(r.scope),res=await submit();expect(res.status).toBe(503);expect(await res.text()).toContain('do not submit again');expect(raw.getSharedDocument(r.scope)).toEqual(before);expect(await events()).toHaveLength(0);expect(f.commitCalls).toBe(1);
 const check=await GET(new Request(url+'&receipt=1'));expect(check.status).toBe(503);expect(await check.text()).not.toContain('<form');expect(f.commitCalls).toBe(1);
});
it('fails the CAS without overwriting a real concurrent commit or inserting the repair event',async()=>{
 f.interleave=true;const res=await submit();expect(res.status).toBe(409);expect((raw.getSharedDocument(r.scope)!.state as any).concurrent).toBe('retained');expect(await events()).toHaveLength(0);expect(f.commitCalls).toBe(1);
});
it('rolls back the document if the atomic audit insert fails',async()=>{
 await events();const g=globalThis as typeof globalThis&{__houseOsBindingDb:DatabaseSync};g.__houseOsBindingDb.prepare('INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,actor,payload_json) VALUES(?,?,?,?,?,?,?,?,?)').run(r.id,new Date().toISOString(),r.propertyId,'SYNTHETIC_COLLISION','TEST','UNRELATED','synthetic','Synthetic','{}');
 const before=raw.getSharedDocument(r.scope);expect((await submit()).status).toBe(503);expect(raw.getSharedDocument(r.scope)).toEqual(before);expect(await events()).toHaveLength(0);
});
it('does not claim exact readback after a subsequent concurrent drift, nor repeat the committed repair',async()=>{
 const cmd=command();f.drift=true;const res=await submit(cmd);expect(res.status).toBe(503);expect(await res.text()).toContain('Repair committed');expect((await submit(cmd)).status).toBe(503);expect(f.commitCalls).toBe(1);expect(await events()).toHaveLength(1);
});
it('rejects wrong hashes, extra/arbitrary patches, actor impersonation, wrong IDs and cross-site forms before a write',async()=>{
 const before=raw.getSharedDocument(r.scope);for(const cmd of [{...command(),reviewedHash:'0'.repeat(64)},{...command(),patch:'/history/0'},{...command(),actorUserId:'forged'},{...command(),requestId:'forged'}])expect([400,409]).toContain((await submit(cmd)).status);
 expect((await submit(command(),'https://other.example')).status).toBe(403);expect((await submit(command(),'http://localhost','&view=other')).status).toBe(400);expect(raw.getSharedDocument(r.scope)).toEqual(before);expect(f.commitCalls).toBe(0);
});
it('denies anonymous, non-Owner and missing permission/property before incident reads or mutation',async()=>{
 const token=f.token;f.token='';expect((await GET(new Request(url))).status).toBe(401);f.token=token;f.permissions=['BAR_STOCK_VIEW'];expect((await GET(new Request(url))).status).toBe(403);expect(f.reads).toBe(0);
 f.permissions=['BAR_STOCK_VIEW','BAR_STANDARDS_EDIT'];const other=await store.createUser('Synthetic manager','General Manager','1234','37');f.token=(await store.createSession(other.id)).token;expect((await GET(new Request(url))).status).toBe(403);expect(f.reads).toBe(0);expect((await GET(new Request(url.replace(r.propertyId,'other')))).status).toBe(400);expect(f.commitCalls).toBe(0);
});
it('stops on any altered affected postimage, duplicate business identity, confirmation or revision without writing',async()=>{
 const before=raw.getSharedDocument(r.scope)!;
 for(const mutate of [(d:any)=>d.revision++,(d:any)=>d.state.draft.humanAttribution.updated.actorName='Other',(d:any)=>d.state.history.push(structuredClone(d.state.history[123])),(d:any)=>d.state.history[123].thresholds[0].ideal=9,(d:any)=>d.state.published.thresholds[0].unitConfirmation.pricePerUnitConfirmed=true]){const d=structuredClone(before);mutate(d);expect(()=>prepareMadrilenaAttributionRepair(d,repairStateHash(d.state))).toThrow();}
 expect(raw.getSharedDocument(r.scope)).toEqual(before);expect(f.commitCalls).toBe(0);
});
it('runs the actual managed adapter and fixed service through existing Postgres CAS+audit SQL, including lost response, collision rollback and concurrent CAS',async()=>{
 const {PGlite}=await import('@electric-sql/pglite'),db=new PGlite();
 const migration=readFileSync('database/migrations/0024_house_operational_transport.sql','utf8'),sql=migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.houseos_commit_shared_documents'),migration.indexOf('end;$function$;')+'end;$function$;'.length);
 const original=raw.getSharedDocument(r.scope)!,hash=repairStateHash(original.state);
 try{
  await db.exec('create table houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);create table houseos_operational_events(id uuid primary key,occurred_at timestamptz,property_id text,event_type text,source text,source_ref text,entity_type text,entity_id text,requirement_id uuid,person_id text,actor text,correlation_id text,payload_json jsonb);');await db.exec(sql);
  for(const mode of ['lost-response','audit-collision','cas-conflict'] as const){
   await db.exec('truncate houseos_shared_documents,houseos_operational_events');
   await db.query('insert into houseos_shared_documents values($1,135,$2::jsonb,now(),$3)',[r.scope,JSON.stringify(original.state),'SYSTEM · synthetic captured postimage']);
   if(mode==='audit-collision')await db.query("insert into houseos_operational_events(id,entity_type,entity_id) values($1::uuid,'UNRELATED','synthetic')",[r.id]);
   let writes=0;
   const {withHumanAttribution,currentHumanAttribution}=await import('@/server/human-attribution-context');
   const outcome=await withHumanAttribution(async()=>{
    // Establish the real isolated session/Person before swapping only its storage
    // transport for a private local Postgres engine. No runtime credentials.
    await store.sessionUser(f.token);await currentHumanAttribution();
    vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_not_a_credential');
    vi.stubGlobal('fetch',vi.fn(async(input:unknown,init:RequestInit={})=>{
     const u=new URL(String(input));expect(u.origin).toBe('https://synthetic.invalid');
     if(u.pathname==='/rest/v1/houseos_shared_documents'){expect(u.searchParams.get('scope')).toBe('eq.'+r.scope);return Response.json((await db.query('select * from houseos_shared_documents where scope=$1',[r.scope])).rows);}
     if(u.pathname==='/rest/v1/houseos_operational_events'){expect(u.searchParams.get('entity_id')).toBe('eq.'+r.caseId);return Response.json((await db.query('select * from houseos_operational_events where entity_type=$1 and entity_id=$2',[r.entityType,r.caseId])).rows);}
     expect(u.pathname).toBe('/rest/v1/rpc/houseos_commit_shared_documents');expect(init.method).toBe('POST');writes++;
     const body=JSON.parse(String(init.body));expect(body.p_writes).toHaveLength(1);expect(body.p_writes[0].scope).toBe(r.scope);expect(body.p_events).toHaveLength(1);expect(body.p_events[0].payload.actor.actorUserId).toBe(user.id);
     if(mode==='cas-conflict')await db.query('update houseos_shared_documents set revision=136 where scope=$1',[r.scope]);
     let committed;try{committed=(await db.query<{result:unknown}>('select houseos_commit_shared_documents($1::jsonb,$2::jsonb,$3) result',[JSON.stringify(body.p_writes),JSON.stringify(body.p_events),body.p_updated_by])).rows[0].result;}catch{return Response.json({message:'Synthetic audit collision'},{status:400});}
     if(mode==='lost-response')throw new TypeError('Synthetic response lost after SQL commit');
     return Response.json(committed);
    }));
    const {restoreMadrilenaAttribution}=await import('@/server/madrilena-attribution-repair');return restoreMadrilenaAttribution({user,propertyId:r.propertyId,profile:{id:'synthetic',mode:'USER',properties:[r.propertyId],permissions:['BAR_STOCK_VIEW','BAR_STANDARDS_EDIT']} as any},{action:'RESTORE_CAPTURED_ATTRIBUTION',requestId:r.id,reviewedHash:hash,actorUserId:user.id});
   })();
   vi.stubEnv('SUPABASE_URL','');vi.stubEnv('SUPABASE_SECRET_KEY','');
   expect(writes).toBe(1);
   const saved=(await db.query<{state_json:unknown;revision:number}>('select state_json,revision from houseos_shared_documents where scope=$1',[r.scope])).rows[0];
   if(mode==='lost-response'){expect(outcome.status).toBe(200);expect(diff(original.state,saved.state_json)).toHaveLength(27);const e=(await db.query<{payload_json:any}>('select payload_json from houseos_operational_events')).rows[0];expect(e.payload_json.actor.actorUserId).toBe(user.id);expect(e.payload_json.afterHash).toBe(repairStateHash(saved.state_json));}
   else{expect(outcome.status).toBe(mode==='cas-conflict'?409:503);expect(saved.state_json).toEqual(original.state);expect((await db.query('select id from houseos_operational_events where entity_type=$1',[r.entityType])).rows).toHaveLength(0);}
  }
 }finally{await db.close();}
},30000);
