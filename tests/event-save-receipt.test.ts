import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import {luchaResultsRecoveryFixture,luchaRecoveryEventId,recoveryDebrief} from './fixtures/lucha-results-recovery';
import type {ToolsState} from '@/domain/tools';
const session=vi.hoisted(()=>({token:''}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:session.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/server/requirement-engine',()=>({getRequirementQueue:async()=>[]}));
vi.mock('@/server/event-night-bar-revenue',()=>({getEventNightBarRevenue:async()=>({state:'UNKNOWN',serviceDate:null,basis:'NET_FINISHED_ORDER_SALES',explanation:'Synthetic unavailable source'})}));
import {PATCH} from '@/app/api/events/[id]/command/route';
import * as store from '@/server/house-store';
import {saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
import {eventResultsSnapshot} from '@/domain/event-results-draft';
import {readEventSaveReceipt,eventSaveHash} from '@/server/event-save-receipt';
import {appendOperationalEvent,listOperationalEvents} from '@/server/binding-store';
let first:store.StoredUser,second:store.StoredUser;
const read=async()=>{const doc=(await store.getSharedDocument('tools'))!;return{...doc,state:doc.state as ToolsState}};
const patch=(body:unknown)=>PATCH(new Request('https://synthetic.invalid/',{method:'PATCH',body:JSON.stringify(body)}),{params:Promise.resolve({id:luchaRecoveryEventId})});
const login=async(user:store.StoredUser)=>{const proof=await store.authenticateUser(user.userCode,user.id===first.id?'1234':'2345');session.token=(await store.createSession(user.id,proof!)).token};
const command=async()=>{const p=(await read()).state.eventPlans[1];return{requestId:randomUUID(),results:{...eventResultsSnapshot(p),debrief:{...recoveryDebrief}},expectedResults:eventResultsSnapshot(p)}};
const receipt=async(body:Awaited<ReturnType<typeof command>>,user=first)=>{const d=await read();return readEventSaveReceipt({user,propertyId:'8335835769864192',eventId:luchaRecoveryEventId,eventDate:d.state.calendarEvents[1].date,plan:d.state.eventPlans[1],revision:d.revision,requestId:body.requestId,intentHash:eventSaveHash(body)})};
beforeAll(async()=>{
 vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'brief-request-')),'synthetic.sqlite'));
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(key,'');
 expect(store.storageMode()).toBe('sqlite');first=await store.createUser('Synthetic First','General Manager','1234','81');second=await store.createUser('Synthetic Second','General Manager','2345','82');
 for(const user of [first,second])await setUserAccessAssignment(user.id,{permissions:'ALL',properties:['8335835769864192']},'Synthetic setup');
});
beforeEach(async()=>{const d=await store.getSharedDocument('tools');expect(seed('tools',luchaResultsRecoveryFixture(),d?.revision||0,'Synthetic reset').ok).toBe(true);await login(first)});
afterAll(()=>{(globalThis as any).__houseOsDb?.close();delete(globalThis as any).__houseOsDb;vi.unstubAllEnvs()});

it('commits combined Results/debrief and its unique original receipt atomically; exact explicit retry cannot save twice',async()=>{
 const body=await command(),before=await read();const responses=await Promise.all([patch(body),patch(structuredClone(body))]);expect(responses.map(r=>r.status)).toEqual([200,200]);
 const after=await read();expect(after.revision).toBe(before.revision+1);expect(after.state.eventPlans[1].debrief!.worked).toBe(recoveryDebrief.worked);expect(after.state.eventPlans[0]).toEqual(before.state.eventPlans[0]);
 expect((await receipt(body)).status).toBe('CONFIRMED');expect(await listOperationalEvents({entityType:'EVENT_SAVE_REQUEST',entityId:body.requestId})).toHaveLength(1);
});
it('preserves unrelated Tools changes after a long edit without a global edit-time revision fence',async()=>{
 const body=await command(),d=await read(),other=structuredClone(d.state);other.eventPlans[0].notes='Independent confirmed edit';expect(seed('tools',other,d.revision,'Synthetic unrelated').ok).toBe(true);
 expect((await patch(body)).status).toBe(200);expect((await read()).state.eventPlans[0].notes).toBe('Independent confirmed edit');
});
it('never reapplies a committed original after an intervening edit or an ABA return to its earlier values',async()=>{
 const body=await command();expect((await patch(body)).status).toBe(200);const d=await read(),changed=structuredClone(d.state);changed.eventPlans[1]={...changed.eventPlans[1],...body.expectedResults};expect(seed('tools',changed,d.revision,'Synthetic later actor').ok).toBe(true);
 const before=await read(),retry=await patch(body);expect(retry.status).toBe(409);expect((await retry.json()).saveState).toBe('COMMITTED_CHANGED');expect(await read()).toEqual(before);expect((await receipt(body)).status).toBe('CHANGED');
});
it('fences a rejected original so a late command cannot overwrite an intervening edit',async()=>{
 const body=await command(),d=await read(),changed=structuredClone(d.state);changed.eventPlans[1].debrief={...recoveryDebrief,worked:'Newer independently saved work'};expect(seed('tools',changed,d.revision,'Synthetic later actor').ok).toBe(true);
 expect((await patch(body)).status).toBe(409);expect((await receipt(body)).status).toBe('REJECTED');const latest=await read();expect((await patch(body)).status).toBe(409);expect(await read()).toEqual(latest);
});
it('a deliberately retried rejection fences a still-running original; neither overwrites the intervening saved result',async()=>{
 const body=await command(),actual=store.commitEventSaveDocument;let entered!:()=>void,release!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve}),gate=new Promise<void>(resolve=>{release=resolve});
 const spy=vi.spyOn(store,'commitEventSaveDocument').mockImplementationOnce(async(...args)=>{entered();await gate;return actual(...args)});
 try{const original=patch(body);await started;const d=await read(),changed=structuredClone(d.state);changed.eventPlans[1].debrief={...recoveryDebrief,worked:'Later independent learning'};expect(seed('tools',changed,d.revision,'Synthetic later actor').ok).toBe(true);
  expect((await patch(body)).status).toBe(409);release();expect((await original).status).toBe(409);expect((await receipt(body)).status).toBe('REJECTED');expect((await read()).state.eventPlans[1].debrief!.worked).toBe('Later independent learning');
 }finally{release();spy.mockRestore()}
});
it('rolls back the whole Tools write if its mandatory unique receipt cannot be inserted',async()=>{
 const body=await command();await appendOperationalEvent({id:`event-save:${body.requestId}`,propertyId:'8335835769864192',eventType:'SYNTHETIC_COLLISION',source:'SYSTEM',entityType:'SYNTHETIC',entityId:'synthetic-other',actor:'SYSTEM synthetic setup',payload:{}});
 const before=await read();await expect(patch(body)).rejects.toThrow();expect(await read()).toEqual(before);expect((await receipt(body)).status).toBe('ABSENT');
});
it('binds a receipt to actual actor, property, exact occurrence and original payload, without exposing it to a second editor',async()=>{
 const body=await command();expect((await patch(body)).status).toBe(200);await expect(receipt(body,second)).rejects.toThrow('unavailable');await login(second);const before=await read();expect((await patch(body)).status).toBe(403);expect(await read()).toEqual(before);
 await login(first);await expect(receipt({...body,results:{...body.results,debrief:{...recoveryDebrief,worked:'Different intent'}}})).rejects.toThrow('unavailable');
});
it('classifies a verified-source pre-write failure as rejected and retains all Results/debrief without a receipt or partial commit',async()=>{
 const body=await command();body.results.performance={...body.results.performance,facts:{FULL_NIGHT_BAR_REVENUE:{value:123,verification:'VERIFIED_SOURCE',source:'Synthetic missing report',recordedAt:'2026-10-22T19:00:00Z',revenueSalesBasis:'NET_FINISHED_ORDER_SALES'}}};const before=await read(),r=await patch(body);
 expect(r.status).toBe(503);expect((await r.json()).saveState).toBe('REJECTED');expect(await read()).toEqual(before);expect((await receipt(body)).status).toBe('ABSENT');
});
it('supports assigned debrief receipt on the existing path and leaves legacy no-ID behavior unchanged',async()=>{
 const d=await read(),p=d.state.eventPlans[1],body={requestId:randomUUID(),debrief:recoveryDebrief,expectedPlan:p};expect((await patch(body)).status).toBe(200);const after=await read();expect((await patch(body)).status).toBe(200);expect(await read()).toEqual(after);
 const legacy={debrief:{...recoveryDebrief,worked:'Legacy edit'},expectedPlan:after.state.eventPlans[1]};expect((await patch(legacy)).status).toBe(200);expect((await read()).state.eventPlans[1].debrief!.worked).toBe('Legacy edit');
});
