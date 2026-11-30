import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import type {BarInventoryStandardState} from '@/domain/bar-inventory-standard';

const f=vi.hoisted(()=>({token:'',interleave:false,readbackDrift:false,readOnly:false,snapshot:null as any}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>f.token?{value:f.token}:undefined})}));
vi.mock('next/server',()=>({after:()=>undefined}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({id:'synthetic',mode:'USER',properties:['8335835769864192'],permissions:f.readOnly?['BAR_STOCK_VIEW']:['BAR_STOCK_VIEW','BAR_STANDARDS_EDIT']})}));
vi.mock('@/server/parrot',()=>({APAPACHO_PARROT_SUPPLY_CENTER:{uuid:'synthetic-center'},getParrotInventorySnapshot:vi.fn(async()=>structuredClone(f.snapshot))}));
// Keep the actual store/CAS/attribution pipeline; only inject a real competing
// local commit at its write boundary. No mocked save implementation or actor.
vi.mock('@/server/house-store',async()=>{
 const actual=await vi.importActual<typeof import('@/server/house-store')>('@/server/house-store');
 return {...actual,saveSharedDocument:async(...args:Parameters<typeof actual.saveSharedDocument>)=>{
  const raw=await import('@/server/house-db');
  if(f.interleave){f.interleave=false;const doc=raw.getSharedDocument(args[0])!;raw.saveSharedDocument(args[0],doc.state,doc.revision,'SYSTEM · synthetic concurrent change');}
  const result=await actual.saveSharedDocument(...args);
  if(f.readbackDrift&&result.ok){f.readbackDrift=false;const doc=raw.getSharedDocument(args[0])!,state=structuredClone(doc.state) as BarInventoryStandardState;state.history[1].publishedBy='Synthetic concurrent actor';raw.saveSharedDocument(args[0],state,doc.revision,'SYSTEM · synthetic readback drift');}
  return result;
 }};
});
const property='8335835769864192',scope=`bar-inventory-standard:${property}`,uuid='0b40af88-3bcd-4a40-8895-bd54553cf893',supplyId='IN-1793224742914';
const oldActor={actorName:'Synthetic original',actorRole:'Owner',actorUserId:'synthetic-original',actorUserCode:'OLD'};
const jsonb=(v:any):any=>Array.isArray(v)?v.map(jsonb):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,jsonb(v[k])])):v;
const threshold=(id=uuid)=>({supplyUuid:id,supplyId:id===uuid?supplyId:'synthetic-other',name:'Synthetic supply',unitLabel:'MILLILITER',minimum:20,ideal:35,updatedAt:'2026-11-01T12:00:00Z'});
const version=(id:number,createdAt:string,subject=uuid)=>({version:id,status:'PUBLISHED',thresholds:[threshold(subject)],createdAt,updatedAt:createdAt,publishedAt:createdAt,publishedBy:oldActor.actorName,humanAttribution:{publishedBy:oldActor,updated:oldActor},thresholdChange:{propertyId:property,supplyUuid:subject,supplyId:'synthetic-history',name:'Synthetic legacy',previousMinimum:null,previousIdeal:null,minimum:20,ideal:35,actor:oldActor.actorName,timestamp:createdAt,humanAttribution:{actor:oldActor,updated:oldActor}}});
let directory:string,store:typeof import('@/server/house-store'),raw:typeof import('@/server/house-db'),POST:typeof import('@/app/api/bar/inventory-standard/route').POST,userId:string;
beforeEach(async()=>{
 f.token='';f.interleave=false;f.readbackDrift=false;f.readOnly=false;
 directory=mkdtempSync(join(tmpdir(),'houseos-unit-preservation-'));
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_DB_PATH',join(directory,'isolated.sqlite'));vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Isolated unit confirmation forbids network');}));
 store=await import('@/server/house-store');raw=await import('@/server/house-db');
 const user=await store.createUser('Synthetic confirming Owner','Owner','1234','35');userId=user.id;f.token=(await store.createSession(user.id)).token;
 raw.saveSharedDocument('tools',{people:[{id:'synthetic-bound-person',authUserId:user.id,userCode:'35',name:'Synthetic confirming Owner',active:true,primaryFunction:'Front Desk',functions:['Front Desk']}]},0,'SYSTEM · synthetic fixture');
 const state={published:{...version(123,'2026-11-01T12:00:00Z'),thresholds:[threshold(),threshold('other')]},draft:{version:1,status:'DRAFT',thresholds:[],createdAt:'2026-09-02T00:00:00Z',updatedAt:'2026-09-30T00:00:00Z',humanAttribution:{updated:oldActor}},history:[version(1,'2026-10-02T00:00:00Z','legacy-a'),version(1,'2026-10-01T00:00:00Z','legacy-b')]};
 raw.saveSharedDocument(scope,jsonb(state),0,'SYSTEM · synthetic legacy preimage');
 raw.saveSharedDocument('bar-order:2026-12-01',{status:'DRAFT',history:[{operationId:'synthetic-existing',type:'GENERATE'}]},0,'SYSTEM · synthetic order');
 f.snapshot={source:'parrot',asOf:new Date().toISOString(),freshness:'LIVE',supplyCenter:{uuid:'synthetic-center'},coverage:{truncated:false},items:[{uuid,supplyId,presentationName:null,presentationUnit:'MILLILITER',recipeUnit:'MILLILITER',currentCountPresentation:27.02,currentCountRecipe:27020,presentationToRecipeMultiplier:1000,price:63}]};
 ({POST}=await import('@/app/api/bar/inventory-standard/route'));
});
afterEach(()=>{
 const dbs=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync;__houseOsBindingDb?:DatabaseSync};dbs.__houseOsDb?.close();dbs.__houseOsBindingDb?.close();delete dbs.__houseOsDb;delete dbs.__houseOsBindingDb;
 vi.unstubAllEnvs();vi.unstubAllGlobals();const target=resolve(directory);if(dirname(target)!==resolve(tmpdir())||!basename(target).startsWith('houseos-unit-preservation-'))throw Error('Unsafe synthetic cleanup');rmSync(target,{recursive:true,force:true});
});
const confirm=(revision=1)=>POST(new Request(`http://localhost/api/bar/inventory-standard?propertyId=${property}`,{method:'POST',body:JSON.stringify({action:'CONFIRM_UNIT',expectedRevision:revision,supplyUuid:uuid,unit:'BOTTLE',pricePerUnitConfirmed:false,actor:'forged request actor'})}));
const stateOf=(doc:ReturnType<typeof raw.getSharedDocument>)=>doc!.state as BarInventoryStandardState;
it('preserves both distinct legacy version-one entries through real attribution, appending the exact previous published record',async()=>{
 const before=raw.getSharedDocument(scope)!,old=stateOf(before),order=raw.getSharedDocument('bar-order:2026-12-01'),source=structuredClone(f.snapshot);
 expect((await confirm()).status).toBe(200);const saved=raw.getSharedDocument(scope)!,next=stateOf(saved);
 expect(next.history).toEqual([old.published,...old.history]);expect(next.published!.thresholds[1]).toEqual(old.published!.thresholds[1]);
 expect(next.published!.thresholds[0]).toMatchObject({...old.published!.thresholds[0],unitConfirmation:{unit:'BOTTLE',pricePerUnitConfirmed:false,actor:{actorUserId:userId,actorName:'Synthetic confirming Owner',actorRole:'Owner',actorPersonId:'synthetic-bound-person'}}});
 expect(next.published!.publishedBy).toBe('Synthetic confirming Owner');expect(next.published!.humanAttribution?.updated).toMatchObject({actorUserId:userId});
 expect(raw.getSharedDocument('bar-order:2026-12-01')).toEqual(order);expect(f.snapshot).toEqual(source);expect(fetch).not.toHaveBeenCalled();
});
it('preserves a JSONB-ordered untouched draft independently of duplicate history identities',async()=>{
 const d=raw.getSharedDocument(scope)!,s=stateOf(d);s.history=[version(2,'2026-10-02T00:00:00Z') as any];raw.saveSharedDocument(scope,jsonb(s),d.revision,'SYSTEM · isolated unique history');const before=stateOf(raw.getSharedDocument(scope));
 expect((await confirm(2)).status).toBe(200);expect(stateOf(raw.getSharedDocument(scope)).draft).toEqual(before.draft);expect(fetch).not.toHaveBeenCalled();
});
it('does not repeat a committed confirmation or stamp its original actor/time on a safe fresh-revision retry',async()=>{
 expect((await confirm()).status).toBe(200);const before=raw.getSharedDocument(scope);expect((await confirm(2)).status).toBe(200);expect(raw.getSharedDocument(scope)).toEqual(before);
});
it('retains a real competing CAS commit and never overwrites it',async()=>{
 const before=raw.getSharedDocument(scope)!;f.interleave=true;expect((await confirm()).status).toBe(409);const saved=raw.getSharedDocument(scope)!;expect(saved.revision).toBe(before.revision+1);expect(saved.state).toEqual(before.state);expect(fetch).not.toHaveBeenCalled();
});
it('rejects stale revisions and denied authority without changing attribution or source',async()=>{
 const before=raw.getSharedDocument(scope);expect((await confirm(0)).status).toBe(409);f.readOnly=true;expect((await confirm()).status).toBe(403);expect(raw.getSharedDocument(scope)).toEqual(before);expect(fetch).not.toHaveBeenCalled();
});
it('cannot report preservation success when independent canonical history readback has drifted',async()=>{
 f.readbackDrift=true;expect((await confirm()).status).toBe(503);expect(stateOf(raw.getSharedDocument(scope)).published!.thresholds[0].unitConfirmation?.actor.actorUserId).toBe(userId);
});
const quote=(patch:Record<string,unknown>={})=>POST(new Request(`http://localhost/api/bar/inventory-standard?propertyId=${property}`,{method:'POST',body:JSON.stringify({action:'CONFIRM_PRICE',expectedRevision:2,supplyUuid:uuid,bottleQuote:{amount:64.05,currency:'MXN',evidence:'Synthetic supplier quote: one 1L bottle'},...patch})}));
it('saves a separate quote through real authenticated attribution/CAS without changing source, draft, history or other supplies',async()=>{
 expect((await confirm()).status).toBe(200);const before=raw.getSharedDocument(scope)!,old=stateOf(before),order=raw.getSharedDocument('bar-order:2026-12-01'),source=structuredClone(f.snapshot);
 const response=await quote();expect(response.status).toBe(200);const saved=raw.getSharedDocument(scope)!,next=stateOf(saved);
 expect(saved.revision).toBe(before.revision+1);expect(next.history).toEqual([old.published,...old.history]);expect(next.draft).toEqual(old.draft);expect(next.published!.thresholds[1]).toEqual(old.published!.thresholds[1]);
 expect(next.published!.thresholds[0]).toMatchObject({...old.published!.thresholds[0],unitConfirmation:{unit:'BOTTLE',pricePerUnitConfirmed:false,bottleQuote:{amount:64.05,currency:'MXN',evidence:'Synthetic supplier quote: one 1L bottle'},actor:{actorUserId:userId,actorPersonId:'synthetic-bound-person'}}});
 expect(raw.getSharedDocument('bar-order:2026-12-01')).toEqual(order);expect(f.snapshot).toEqual(source);expect(fetch).not.toHaveBeenCalled();
 const original=raw.getSharedDocument(scope);expect((await quote({expectedRevision:3})).status).toBe(200);expect(raw.getSharedDocument(scope)).toEqual(original);
 expect((await confirm(3)).status).toBe(200);expect(raw.getSharedDocument(scope)).toEqual(original);
});
it.each([0,-1,64.051,Infinity,1_000_001,'64.05'])('rejects invalid quoted amount %s without any write',async amount=>{
 expect((await confirm()).status).toBe(200);const before=raw.getSharedDocument(scope);expect((await quote({bottleQuote:{amount,currency:'MXN',evidence:'Synthetic quote'}})).status).toBe(400);expect(raw.getSharedDocument(scope)).toEqual(before);
});
it('requires quote evidence, MXN, exact supply identity and original one-litre conversion',async()=>{
 expect((await confirm()).status).toBe(200);const before=raw.getSharedDocument(scope);
 for(const patch of [{bottleQuote:{amount:64.05,currency:'USD',evidence:'Synthetic'}},{bottleQuote:{amount:64.05,currency:'MXN',evidence:''}},{supplyUuid:'68946f30-c548-40f8-b9b4-e7f740730be4'}])expect((await quote(patch)).status).toBe(400);
 f.snapshot.items[0].presentationToRecipeMultiplier=750;expect((await quote()).status).toBe(409);f.snapshot.items[0].presentationToRecipeMultiplier=1000;
 f.snapshot.items[0].supplyId='different';expect((await quote()).status).toBe(409);expect(raw.getSharedDocument(scope)).toEqual(before);
});
it('does not save a quote before unit confirmation, for a read-only user, after revision drift, or after a competing CAS',async()=>{
 expect((await quote({expectedRevision:1})).status).toBe(409);expect((await confirm()).status).toBe(200);const before=raw.getSharedDocument(scope)!;
 f.readOnly=true;expect((await quote()).status).toBe(403);f.readOnly=false;expect((await quote({expectedRevision:1})).status).toBe(409);expect(raw.getSharedDocument(scope)).toEqual(before);
 f.interleave=true;expect((await quote()).status).toBe(409);expect(raw.getSharedDocument(scope)!.state).toEqual(before.state);
});
it('retains an uncertain quote after independent history readback fails without fabricating success',async()=>{
 expect((await confirm()).status).toBe(200);f.readbackDrift=true;expect((await quote()).status).toBe(503);expect(stateOf(raw.getSharedDocument(scope)).published!.thresholds[0].unitConfirmation?.bottleQuote?.amount).toBe(64.05);
});
