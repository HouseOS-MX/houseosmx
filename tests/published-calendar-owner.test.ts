import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
const session=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>session.token?{value:session.token}:undefined})}));
let directory:string;
beforeEach(()=>{vi.resetModules();directory=mkdtempSync(join(tmpdir(),'houseos-owner-02-'));session.token='';for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','HOUSEOS_REQUIRE_MANAGED_DB','VERCEL'])vi.stubEnv(key,'');vi.stubEnv('CLOUDBEDS_PROPERTY_ID','8335835769864192');vi.stubEnv('HOUSEOS_DB_PATH',join(directory,'synthetic.sqlite'));vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Synthetic owner acceptance forbids provider network');}));});
afterEach(()=>{vi.restoreAllMocks();const dbs=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync;__houseOsBindingDb?:DatabaseSync};dbs.__houseOsDb?.close();dbs.__houseOsBindingDb?.close();delete dbs.__houseOsDb;delete dbs.__houseOsBindingDb;vi.unstubAllGlobals();vi.unstubAllEnvs();const target=resolve(directory);if(dirname(target)!==resolve(tmpdir())||!basename(target).startsWith('houseos-owner-02-'))throw Error('Unsafe synthetic cleanup target');rmSync(target,{recursive:true,force:true});});
const originalActor={actorUserId:'original-author',actorUserCode:'91',actorRole:'General Manager',actorName:'Original synthetic author'};
async function fixture(){
 const store=await import('@/server/house-store'),raw=await import('@/server/house-db'),user=await store.createUser('Synthetic executor','Owner','1234','81');session.token=(await store.createSession(user.id)).token;
 const state={calendarEvents:[{id:'synthetic-event',type:'EVENT',title:'Synthetic published celebration',date:'2026-10-23',start:'18:00',end:'23:59',location:'Synthetic rooftop',owner:'Prior synthetic owner',status:'PUBLISHED',eventLeadPersonId:'separate-lead',humanAttribution:{created:originalActor,updated:originalActor}},{id:'unrelated',type:'EVENT',status:'PUBLISHED',owner:'Other owner'}],eventPlans:[{id:'synthetic-plan',eventId:'synthetic-event',status:'PUBLISHED',departmentWork:[{id:'work-1',task:'Preserved synthetic work',status:'DONE',observation:'Preserved observation',observedBy:'Other operator'}],performance:{facts:{participants:{value:12,verification:'VERIFIED_MANUAL',actor:'Prior operator'}}},debrief:{worked:'Historical debrief'},history:[{status:'PUBLISHED'}]},{id:'other-plan',eventId:'unrelated',status:'PUBLISHED'}],people:[{id:'separate-lead',name:'Separate lead',active:true}],checklists:[],standards:[],scheduleAssignments:[{id:'protected-shift'}],payments:[{id:'protected-payment'}],historicalRecords:[{owner:'Historical wording'}]};
 raw.saveSharedDocument('tools',state,0,'SYSTEM · synthetic fixture');raw.saveSharedDocument('published-daily-house-brief:2026-10-23',{owner:'Historical wording',status:'PUBLISHED'},0,'SYSTEM · synthetic fixture');
 await (await import('@/server/binding-store')).listOperationalEvents({entityId:'synthetic-event'});
 const route=await import('@/app/api/events/[id]/calendar-owner/route');
 const body={eventId:'synthetic-event',propertyId:'8335835769864192',expectedRevision:1,expectedOwner:'Prior synthetic owner',replacementOwner:'Synthetic Jorge',reason:'Confirmed synthetic ownership correction'};
 const read=()=>route.GET(new Request('http://localhost/api/events/synthetic-event/calendar-owner'),{params:Promise.resolve({id:'synthetic-event'})});
 const save=(patch:Record<string,unknown>={})=>route.PATCH(new Request('http://localhost/api/events/synthetic-event/calendar-owner',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({...body,...patch})}),{params:Promise.resolve({id:'synthetic-event'})});
 return{store,raw,user,state,read,save,body};
}
describe('published Calendar Owner correction: authenticated route to durable storage',()=>{
 it('changes only owner business data and target updated attribution; preserves the exact plan, other collections and historical brief',async()=>{
  const f=await fixture(),beforeBrief=f.raw.getSharedDocument('published-daily-house-brief:2026-10-23');
  const response=await f.save();expect(response.status).toBe(200);const result=await response.json();expect(result).toMatchObject({ok:true,confirmed:true,owner:'Synthetic Jorge',status:'PUBLISHED',planStatus:'PUBLISHED',revision:2});
  const physical=f.raw.getSharedDocument('tools')!;const state=physical.state as any;
  const expected=structuredClone(f.state);expected.calendarEvents[0].owner='Synthetic Jorge';expected.calendarEvents[0].humanAttribution!.updated={actorUserId:f.user.id,actorUserCode:f.user.userCode,actorRole:'Owner',actorName:f.user.displayName};expect(state).toEqual(expected);
  expect(state.eventPlans).toEqual(f.state.eventPlans);expect(f.raw.getSharedDocument('published-daily-house-brief:2026-10-23')).toEqual(beforeBrief);
  expect(result.correction).toMatchObject({actor:f.user.displayName,oldOwner:f.body.expectedOwner,newOwner:f.body.replacementOwner,reason:f.body.reason,beforeRevision:1,afterRevision:2});expect(Number.isFinite(Date.parse(result.correction.occurredAt))).toBe(true);
  const events=await (await import('@/server/binding-store')).listOperationalEvents({entityId:'synthetic-event'});expect(events).toHaveLength(1);expect(events[0].payload).toMatchObject({actorUserId:f.user.id,actorName:f.user.displayName,changedBusinessFields:['owner']});
  // Generic Tools reads add policy projections. The owner writer must not persist them.
  expect(((await f.store.getSharedDocument('tools'))!.state as any).standards.length).toBeGreaterThan(0);expect(state.standards).toEqual([]);
 });
 it('survives fresh route reads and is visible to a second existing authorized manager identity',async()=>{
  const f=await fixture();expect((await f.save()).status).toBe(200);expect(await (await f.read()).json()).toMatchObject({owner:'Synthetic Jorge',revision:2,correction:{newOwner:'Synthetic Jorge'}});
  const second=await f.store.createUser('Second synthetic manager','General Manager','4321','82');session.token=(await f.store.createSession(second.id)).token;
  expect(await (await f.read()).json()).toMatchObject({owner:'Synthetic Jorge',status:'PUBLISHED',planStatus:'PUBLISHED',correction:{actor:f.user.displayName}});
 });
 it.each([{expectedRevision:0},{expectedRevision:2},{expectedOwner:'Someone else'},{eventId:'wrong-occurrence'},{propertyId:'other-property'},{replacementOwner:''},{reason:''},{status:'DRAFT'},{actor:'Kassia'}])('rejects invalid, stale, mismatched or forged requests %j without writes',async patch=>{
  const f=await fixture();const response=await f.save(patch);expect([400,403,409]).toContain(response.status);expect(f.raw.getSharedDocument('tools')!.revision).toBe(1);expect((f.raw.getSharedDocument('tools')!.state as any)).toEqual(f.state);expect(await (await import('@/server/binding-store')).listOperationalEvents({entityId:'synthetic-event'})).toEqual([]);
 });
 it('rejects unauthenticated callers, view-only users, missing publish permission and a different property grant',async()=>{
  const f=await fixture(),token=session.token;session.token='';expect((await f.save()).status).toBe(401);session.token=token;
  const access=await import('@/server/access-control'),base=await access.resolvedAccessProfileForUser(f.user);if(!base)throw Error('Missing fixture access');const spy=vi.spyOn(access,'resolvedAccessProfileForUser');
  for(const profile of [{...base,permissions:['EVENTS_VIEW']},{...base,permissions:['EVENT_EDIT']},{...base,properties:['other-property']}]){spy.mockResolvedValue(profile as any);expect((await f.save()).status).toBe(403);}
  expect(f.raw.getSharedDocument('tools')!.revision).toBe(1);
 });
 it.each(['event-draft','plan-draft','duplicate-event','duplicate-plan','missing-plan-id','archived','other-record-property'])('rejects unsafe canonical state: %s',async kind=>{
  const f=await fixture(),state:any=structuredClone(f.state);
  if(kind==='event-draft')state.calendarEvents[0].status='DRAFT';if(kind==='plan-draft')state.eventPlans[0].status='DRAFT';if(kind==='duplicate-event')state.calendarEvents.push(state.calendarEvents[0]);if(kind==='duplicate-plan')state.eventPlans.push(state.eventPlans[0]);if(kind==='missing-plan-id')delete state.eventPlans[0].id;if(kind==='archived')state.calendarEvents[0].briefArchive={archivedAt:'2026-10-01'};if(kind==='other-record-property')state.calendarEvents[0].propertyId='other-property';
  f.raw.saveSharedDocument('tools',state,1,'SYSTEM · synthetic invalid state');expect([403,409]).toContain((await f.save({expectedRevision:2})).status);expect(f.raw.getSharedDocument('tools')!.revision).toBe(2);
 });
 it('rolls back the owner and revision when the required audit insert fails after the Tools update',async()=>{
  const f=await fixture(),db=(globalThis as any).__houseOsDb as DatabaseSync;
  db.exec("CREATE TRIGGER synthetic_audit_failure BEFORE INSERT ON houseos_operational_events BEGIN SELECT RAISE(ABORT,'synthetic audit unavailable'); END;");
  const response=await f.save();expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false,outcome:'UNCONFIRMED'});expect(f.raw.getSharedDocument('tools')!.revision).toBe(1);expect(f.raw.getSharedDocument('tools')!.state).toEqual(f.state);expect(await (await import('@/server/binding-store')).listOperationalEvents({entityId:'synthetic-event'})).toEqual([]);
 });
 it('prevents duplicate corrections and preserves a competing canonical update',async()=>{
  const f=await fixture();const responses=await Promise.all([f.save(),f.save()]);expect(responses.map(r=>r.status).sort()).toEqual([200,409]);expect((await (await import('@/server/binding-store')).listOperationalEvents({entityId:'synthetic-event'}))).toHaveLength(1);
  expect((await f.save()).status).toBe(409);expect(f.raw.getSharedDocument('tools')!.revision).toBe(2);
  const state:any=structuredClone(f.raw.getSharedDocument('tools')!.state);state.eventPlans[0].departmentWork[0].observation='New competing operator observation';f.raw.saveSharedDocument('tools',state,2,'Other synthetic operator');expect((await f.save({expectedRevision:2,expectedOwner:'Synthetic Jorge',replacementOwner:'Another owner'})).status).toBe(409);expect(f.raw.getSharedDocument('tools')!.state).toEqual(state);
 });
 it('keeps the existing execution endpoint usable after correction without changing the plan',async()=>{
  const f=await fixture();expect((await f.save()).status).toBe(200);const route=await import('@/app/api/events/[id]/execution/route');const response=await route.GET(new Request('http://local.test'),{params:Promise.resolve({id:'synthetic-event'})});expect(response.status).toBe(200);expect((await response.json()).plan).toEqual(f.state.eventPlans[0]);
 });
});
