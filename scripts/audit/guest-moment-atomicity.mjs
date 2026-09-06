// Real service + stores + SQLite; synthetic fixtures and no external network.
import {registerHooks} from 'node:module';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
const root=new URL('../../',import.meta.url),scratch=mkdtempSync(join(tmpdir(),'houseos-gm-atomic-'));
for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])delete process.env[key];
process.env.HOUSEOS_DB_PATH=join(scratch,'test.sqlite');
const fixtures={
 '@/config/properties/apapacho-live-policy':'export const withApapachoLivePolicy=x=>x;',
 '@/domain/runtime-state-compat':'export const withRuntimeStateCollections=x=>x;',
 '@/server/guest-birthday-preparation-control':'export const birthdayPreparationSourceRef=(...x)=>x.join(":");export const refreshBirthdayPreparationControls=async()=>({candidates:[],requirements:[],date:"2026-09-06"});'
};
registerHooks({resolve(specifier,context,next){
 if(fixtures[specifier])return{url:'data:text/javascript,'+encodeURIComponent(fixtures[specifier]),shortCircuit:true};
 if(specifier.startsWith('@/'))return{url:new URL('src/'+specifier.slice(2)+'.ts',root).href,shortCircuit:true};
 return next(specifier,context);
}});
const store=await import('../../src/server/house-store.ts');
const binding=await import('../../src/server/binding-store.ts');
const service=await import('../../src/server/guest-moment-service.ts');
const approvalDomain=await import('../../src/domain/approval.ts');
const {operationContext}=await import('../../src/server/operation-context.ts');
const {runGuestMomentTransaction}=await import('../../src/server/guest-moment-transaction.ts');
await store.getSharedDocument('house');binding.ensureLocalBindingSchema();
const db=new DatabaseSync(process.env.HOUSEOS_DB_PATH);
const base={key:'AUDIT-R:AUDIT-G',kind:'BIRTHDAY',reservationID:'AUDIT-R',guestID:'AUDIT-G',guestName:'Synthetic Guest',birthdayDate:'2026-09-08',operatingDate:'2026-09-06',createdAt:'2026-09-06T00:00:00Z',status:'OBSERVING',observations:[],personalizationRetention:'ALLOWED'};
const user={id:'synthetic-auditor',displayName:'Synthetic Auditor',role:'Owner'},profile={permissions:'ALL'};
const plan={key:base.key,fact:'Guest requested a quiet greeting.',recommendation:'Offer a greeting.',plan:'Front desk greets the guest.',owner:'Front Desk',readyBy:'2026-09-08T12:00:00Z',estimatedSpendMxn:100,work:[{function:'Front Desk',owner:'Front Desk',outcome:'Offer the agreed greeting.'}]};
const moment=async()=>(await store.getSharedDocument('guest-moments')).state[base.key];
const tasks=async()=>(await store.getSharedDocument('house')).state.tasks;
const approvals=async()=>(await store.getSharedDocument('approvals-v1'))?.state.approvals||[];
function snapshot(){return JSON.stringify({docs:db.prepare('select * from shared_documents order by scope').all(),requirements:db.prepare('select * from houseos_requirements order by id').all(),events:db.prepare('select * from houseos_operational_events order by id').all()});}
async function reset(){db.exec('drop trigger if exists injected_failure;delete from shared_documents;delete from houseos_requirements;delete from houseos_operational_events;');await store.saveSharedDocument('guest-moments',{[base.key]:structuredClone(base)},0,user.displayName);await store.saveSharedDocument('house',{tasks:[]},0,user.displayName);}
function failEvent(name){db.exec(`create trigger injected_failure before insert on houseos_operational_events when new.event_type='${name}' begin select raise(abort,'injected event failure');end;`);}

test('successful plan and delivery commit consistent moment, task, requirements and history',async()=>{await reset();await service.decideGuestMoment(plan,user,profile);assert.equal((await moment()).status,'AUTHORIZED');assert.equal((await tasks()).length,1);await service.completeGuestMoment({key:base.key,disposition:'COMPLETED',actualSpendMxn:0},user);assert.equal((await moment()).status,'COMPLETED');assert.equal((await tasks())[0].status,'VERIFIED');assert.ok((await binding.listRequirements()).every(r=>r.status==='VERIFIED'));assert.equal(db.prepare("select count(*) as n from houseos_operational_events where event_type='GUEST_MOMENT_COMPLETED'").get().n,1);});
test('plan event failure rolls back the complete operation',async()=>{await reset();const before=snapshot();failEvent('GUEST_MOMENT_PLAN_RECORDED');await assert.rejects(service.decideGuestMoment(plan,user,profile),/injected event failure/);assert.equal(snapshot(),before);});
test('completion failure leaves every document, requirement and event unchanged',async()=>{await reset();await service.decideGuestMoment(plan,user,profile);const before=snapshot();failEvent('GUEST_MOMENT_COMPLETED');await assert.rejects(service.completeGuestMoment({key:base.key,disposition:'COMPLETED',actualSpendMxn:0},user),/injected event failure/);assert.equal(snapshot(),before);});
test('work history failure rejects and rolls back instead of being swallowed',async()=>{await reset();const before=snapshot();failEvent('GUEST_MOMENT_WORK_CREATED');await assert.rejects(service.decideGuestMoment(plan,user,profile),/injected event failure/);assert.equal(snapshot(),before);});
test('failed final plan leaves no orphan approval',async()=>{await reset();const before=snapshot();failEvent('GUEST_MOMENT_PLAN_RECORDED');await assert.rejects(service.decideGuestMoment({...plan,estimatedSpendMxn:400},user,profile),/injected event failure/);assert.equal(snapshot(),before);assert.equal((await approvals()).length,0);});
test('replacement plan supersedes old approval and prevents its later approval',async()=>{await reset();const first=await service.decideGuestMoment({...plan,estimatedSpendMxn:400},user,profile);await new Promise(r=>setTimeout(r,2));await service.decideGuestMoment({...plan,estimatedSpendMxn:1100},user,profile);const old=(await approvals()).find(a=>a.id===first.approval.id);assert.equal(old.status,'SUPERSEDED');assert.equal(approvalDomain.approveApproval(old,{id:'gm',name:'GM'},new Date().toISOString()).status,'SUPERSEDED');assert.equal(approvalDomain.approvalIsOpen(old),false);});
test('failed revision keeps the old plan and approval intact',async()=>{await reset();await service.decideGuestMoment({...plan,estimatedSpendMxn:400},user,profile);const before=snapshot();failEvent('GUEST_MOMENT_PLAN_RECORDED');await assert.rejects(service.decideGuestMoment({...plan,estimatedSpendMxn:1100},user,profile));assert.equal(snapshot(),before);});
test('privacy opt-out and work removal roll back together on history failure',async()=>{await reset();await service.decideGuestMoment(plan,user,profile);const before=snapshot();failEvent('GUEST_MOMENT_PERSONALIZATION_RETENTION_OPT_OUT');await assert.rejects(service.optOutGuestMomentRetention(base.key,user),/injected event failure/);assert.equal(snapshot(),before);});
test('concurrent document change reruns the command from current state',async()=>{await reset();let tries=0;await runGuestMomentTransaction(user.displayName,async()=>{tries++;const doc=await store.getSharedDocument('house');if(tries===1)await operationContext.exit(()=>store.saveSharedDocument('house',{tasks:[],marker:'other device'},doc.revision,'Other'));await store.saveSharedDocument('house',{...doc.state,checked:true},doc.revision,user.displayName);});assert.equal(tries,2);assert.equal((await store.getSharedDocument('house')).state.marker,'other device');});
test('concurrent requirement change reruns against the current requirement',async()=>{await reset();await service.decideGuestMoment(plan,user,profile);const target=(await binding.listRequirements())[0];let tries=0;await runGuestMomentTransaction(user.displayName,async()=>{tries++;const row=await binding.getRequirementByKey(target.key),doc=await store.getSharedDocument('house');if(tries===1)await operationContext.exit(()=>binding.upsertRequirement({...row,observation:'Other device updated this',updatedAt:new Date().toISOString()}));await binding.upsertRequirement({...row,status:'CANCELLED'});await store.saveSharedDocument('house',{...doc.state,checked:true},doc.revision,user.displayName);});assert.equal(tries,2);assert.equal((await binding.getRequirementByKey(target.key)).observation,'Other device updated this');});
test('missing projected work rejects completion without partial changes',async()=>{await reset();await service.decideGuestMoment(plan,user,profile);const house=await store.getSharedDocument('house');await store.saveSharedDocument('house',{tasks:[]},house.revision,'Synthetic fault');const before=snapshot();await assert.rejects(service.completeGuestMoment({key:base.key,disposition:'COMPLETED',actualSpendMxn:0},user),/work is missing/);assert.equal(snapshot(),before);});
after(()=>{db.close();globalThis.__houseOsDb?.close();globalThis.__houseOsBindingDb?.close();rmSync(scratch,{recursive:true,force:true});});

