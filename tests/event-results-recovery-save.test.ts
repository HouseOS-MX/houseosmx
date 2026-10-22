import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import {luchaResultsRecoveryFixture,luchaRecoveryEventId,recoveryDebrief,recoveryPlan} from './fixtures/lucha-results-recovery';
import type {EventPlan,ToolsState} from '@/domain/tools';
import type {StoredUser} from '@/server/house-store';
const session=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:session.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/server/requirement-engine',()=>({getRequirementQueue:async()=>[]}));
vi.mock('@/server/binding-store',()=>({listOperationalEvents:async()=>[]}));
vi.mock('@/server/event-night-bar-revenue',()=>({getEventNightBarRevenue:async()=>({state:'UNKNOWN',serviceDate:null,basis:'NET_FINISHED_ORDER_SALES',explanation:'Synthetic unavailable source'})}));
import {GET,PATCH} from '@/app/api/events/[id]/command/route';
import {PATCH as execution} from '@/app/api/events/[id]/execution/route';
import {eventResultsSnapshot} from '@/domain/event-results-draft';
import {eventResultsSaveIssues} from '@/domain/event-results-feedback';
import {authenticateUser,createSession,createUser,getSharedDocument,storageMode} from '@/server/house-store';
import {saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
let first:StoredUser,second:StoredUser,viewer:StoredUser;
const context=()=>({params:Promise.resolve({id:luchaRecoveryEventId})});
const read=async()=>{const d=(await getSharedDocument('tools'))!;return{...d,state:d.state as ToolsState}};
const plan=(state:ToolsState)=>state.eventPlans[1];
const login=async(u:StoredUser)=>{const verified=await authenticateUser(u.userCode,u.id===first.id?'1234':u.id===second.id?'2345':'3456');session.token=(await createSession(u.id,verified!)).token};
const patch=(body:unknown)=>PATCH(new Request('https://isolated.invalid/',{method:'PATCH',body:JSON.stringify(body)}),context());
const fact=()=>({value:24,verification:'VERIFIED_MANUAL' as const,source:'Synthetic count sheet',actor:'Synthetic entry',recordedAt:'2026-10-22T19:00:00Z'});
beforeAll(async()=>{
 vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'dsup04b-results-')),'isolated.sqlite'));
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(key,'');expect(storageMode()).toBe('sqlite');
 first=await createUser('Synthetic First Manager','General Manager','1234','81');second=await createUser('Synthetic Second Manager','General Manager','2345','82');viewer=await createUser('Synthetic Viewer','Reception','3456','83');
 for(const u of [first,second])await setUserAccessAssignment(u.id,{permissions:'ALL',properties:['8335835769864192']},'Synthetic setup');await setUserAccessAssignment(viewer.id,{permissions:['EVENTS_VIEW'],properties:['8335835769864192']},'Synthetic setup');
});
beforeEach(async()=>{const d=await getSharedDocument('tools');expect(seed('tools',luchaResultsRecoveryFixture(),d?.revision||0,'Synthetic reset').ok).toBe(true);await login(first)});
afterAll(()=>{(globalThis as any).__houseOsDb?.close();delete(globalThis as any).__houseOsDb;vi.unstubAllEnvs()});

it.each(['missing source','missing verification','invalid verification','missing basis'])('rejects %s without a partial commit and returns field-specific guidance',async reason=>{
 const before=await read(),p=plan(before.state),next=structuredClone(p),f:any=fact();
 if(reason==='missing source')f.source='';if(reason==='missing verification')delete f.verification;if(reason==='invalid verification')f.verification='NOT_REAL';
 next.performance!.facts={[reason==='missing basis'?'FULL_NIGHT_BAR_REVENUE':'AVERAGE_ATTENDANCE']:f};next.debrief={...recoveryDebrief};
 const response=await patch({results:eventResultsSnapshot(next),expectedResults:eventResultsSnapshot(p)});expect(response.status).toBe(400);const rejected=await response.json();expect(rejected.validationIssues.length).toBeGreaterThan(0);expect(rejected.validationIssues[0].field).toContain(reason==='missing basis'?'Bar revenue':'Average attendance');expect(await read()).toEqual(before);
});
it('allows explicit debrief-only then corrected Results saves, preserves all actions/history and survives fresh second-manager readback',async()=>{
 const before=await read(),p=plan(before.state);
 const debrief=await patch({debrief:recoveryDebrief,expectedPlan:p});expect(debrief.status).toBe(200);const receipt=await debrief.json();expect(receipt.plan.performance).toEqual(p.performance);expect(receipt.plan.departmentWork).toEqual(p.departmentWork);
 const latest=plan((await read()).state),results=eventResultsSnapshot(latest);results.performance={...latest.performance,facts:{AVERAGE_ATTENDANCE:fact()}};
 expect((await patch({results,expectedResults:eventResultsSnapshot(latest)})).status).toBe(200);
 await login(second);const fresh=await GET(new Request('https://isolated.invalid/'),context()),confirmed=await fresh.json();expect(fresh.status).toBe(200);expect(confirmed.plan.debrief.worked).toBe(recoveryDebrief.worked);expect(confirmed.plan.performance.facts.AVERAGE_ATTENDANCE).toMatchObject({value:24,actor:first.displayName});
 expect(confirmed.plan.departmentWork).toEqual(p.departmentWork);expect((await read()).state.eventPlans[0]).toEqual(before.state.eventPlans[0]);expect((await read()).state.standards).toEqual(before.state.standards);
});
it('retains debrief whole-plan CAS and Results snapshot CAS against concurrent updates',async()=>{
 const p=plan((await read()).state),action=p.departmentWork![0];expect((await execution(new Request('https://isolated.invalid/',{method:'PATCH',body:JSON.stringify({actionId:action.id,expectedAction:action,patch:{observation:'Synthetic later task update'}})}),context())).status).toBe(200);
 const before=await read();expect((await patch({debrief:recoveryDebrief,expectedPlan:p})).status).toBe(409);expect(await read()).toEqual(before);
 const latest=plan(before.state),r=eventResultsSnapshot(latest);r.debrief={...recoveryDebrief};expect((await patch({results:r,expectedResults:eventResultsSnapshot(latest)})).status).toBe(200);
 const saved=await read();expect((await patch({results:r,expectedResults:eventResultsSnapshot(latest)})).status).toBe(409);expect(await read()).toEqual(saved);
});
it('keeps both section paths denied to an unauthorized viewer',async()=>{
 await login(viewer);const before=await read(),p=plan(before.state);expect((await patch({debrief:recoveryDebrief,expectedPlan:p})).status).toBe(403);expect((await patch({results:eventResultsSnapshot(p),expectedResults:eventResultsSnapshot(p)})).status).toBe(403);expect(await read()).toEqual(before);
});
it('keeps unverified values explicitly unknown and handles malformed guidance input without throwing',()=>{
 const p=recoveryPlan();p.performance!.facts={AVERAGE_ATTENDANCE:{value:24,verification:'UNKNOWN'}};expect(eventResultsSaveIssues(p)).toEqual([]);
 for(const value of [null,{}, {performance:{facts:{AVERAGE_ATTENDANCE:{verification:'VERIFIED_MANUAL',source:5}}}}, {successMeasures:{bad:true}}])expect(()=>eventResultsSaveIssues(value as any)).not.toThrow();
});
it('does not force an unchanged legacy full-night fact to be rewritten while correcting another field',()=>{
 const p=recoveryPlan();p.performance!.facts={FULL_NIGHT_BAR_REVENUE:{...fact(),revenueSalesBasis:'GROSS_BEFORE_DISCOUNTS'}};
 expect(eventResultsSaveIssues(p,p)).toEqual([]);expect(eventResultsSaveIssues(p)).toHaveLength(1);
});
