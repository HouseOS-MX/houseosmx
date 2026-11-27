import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import {luchaResultsRecoveryFixture,luchaRecoveryEventId,recoveryDebrief} from './fixtures/lucha-results-recovery';
import type {ToolsState} from '@/domain/tools';
import type {StoredUser} from '@/server/house-store';
const session=vi.hoisted(()=>({token:''}));
const archive=vi.hoisted(()=>vi.fn());
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:session.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/server/requirement-engine',()=>({getRequirementQueue:async()=>[]}));
vi.mock('@/server/binding-store',()=>({listOperationalEvents:async()=>[]}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:archive}));
import {GET,PATCH} from '@/app/api/events/[id]/command/route';
import {eventResultsSnapshot,type EventResultsSnapshot} from '@/domain/event-results-draft';
import {createSession,createUser,getSharedDocument,storageMode} from '@/server/house-store';
import {saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';
const date='2026-11-24',sourceAt='2026-11-25T13:15:00.000Z';
let manager:StoredUser,other:StoredUser,viewer:StoredUser;
const context=()=>({params:Promise.resolve({id:luchaRecoveryEventId})});
const confirm=(query='')=>GET(new Request('https://isolated.invalid/?view=save-confirmation'+query),context());
const read=async()=>{const doc=(await getSharedDocument('tools'))!;return {...doc,state:doc.state as ToolsState}};
const request=(results:EventResultsSnapshot,expectedResults:EventResultsSnapshot)=>PATCH(new Request('https://isolated.invalid/',{method:'PATCH',body:JSON.stringify({results,expectedResults})}),context());
const submit=async(edit?:(results:EventResultsSnapshot)=>void)=>{const before=await read(),plan=before.state.eventPlans[1],results=eventResultsSnapshot(plan);
 results.performance={...plan.performance,facts:{...plan.performance?.facts,
  FULL_NIGHT_BAR_REVENUE:{value:4200,verification:'VERIFIED_SOURCE',revenueSalesBasis:'NET_FINISHED_ORDER_SALES',source:`Parrot closed service-date report · ${date} · net finished-order sales · America/Mexico_City`,recordedAt:sourceAt},
  UNIQUE_EVENT_PARTICIPANTS:{value:24,verification:'VERIFIED_MANUAL',source:'Synthetic door count',actor:'Synthetic operator',recordedAt:sourceAt}}};
 edit?.(results);return request(results,eventResultsSnapshot(plan));};
beforeAll(async()=>{
 vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'closed-day-results-')),'isolated.sqlite'));
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(key,'');
 expect(storageMode()).toBe('sqlite');
 manager=await createUser('Synthetic Manager','General Manager','1234','91');other=await createUser('Synthetic Second Manager','General Manager','2345','92');viewer=await createUser('Synthetic Viewer','Reception','3456','93');
 for(const user of [manager,other])await setUserAccessAssignment(user.id,{permissions:'ALL',properties:['8335835769864192']},'Synthetic setup');
 await setUserAccessAssignment(viewer.id,{permissions:['EVENTS_VIEW'],properties:['8335835769864192']},'Synthetic setup');
});
beforeEach(async()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-25T19:00:00Z'));
 const state=luchaResultsRecoveryFixture();Object.assign(state.calendarEvents[1],{date,start:'TBD',end:'00:00',endDate:undefined});
 const prior=await getSharedDocument('tools');expect(seed('tools',state,prior?.revision||0,'Synthetic reset').ok).toBe(true);
 session.token=(await createSession(manager.id)).token;
 archive.mockReset().mockResolvedValue(new Map([[date,{date,revenue:4200,lastSyncAt:sourceAt}]]));
});
afterAll(()=>{vi.useRealTimers();(globalThis as any).__houseOsDb?.close();delete(globalThis as any).__houseOsDb;vi.unstubAllEnvs()});
it('confirms only the saved occurrence from one document revision without loading Bar evidence',async()=>{
 const before=await read();
 const result=await confirm();
 expect(result.status).toBe(200);
 expect(result.headers.get('cache-control')).toBe('no-store');
 expect(await result.json()).toEqual({ok:true,revision:before.revision,event:{id:luchaRecoveryEventId,date,status:before.state.calendarEvents[1].status,briefArchive:false},plan:before.state.eventPlans[1]});
 expect(archive).not.toHaveBeenCalled();
 expect(await read()).toEqual(before);
});
it('rejects partial receipt references and checks session authority before serving confirmation',async()=>{
 expect((await confirm('&saveRequestId=invalid')).status).toBe(400);
 session.token='';
 expect((await confirm()).status).toBe(401);
 expect(archive).not.toHaveBeenCalled();
});
it('never confirms an ambiguous saved plan',async()=>{
 const before=await read();
 before.state.eventPlans.push({...before.state.eventPlans[1],id:'another-plan-for-the-same-occurrence'});
 expect(seed('tools',before.state,before.revision,'Synthetic ambiguous fixture').ok).toBe(true);
 expect((await confirm()).status).toBe(503);
 expect(archive).not.toHaveBeenCalled();
});
it('saves attendance with a complete closed calendar-day Bar source even when Activity times are unspecified',async()=>{
 const before=await read(),response=await submit();expect(response.status).toBe(200);
 const after=await read();expect(after.revision).toBe(before.revision+1);
 expect(after.state.eventPlans[1].performance?.facts?.UNIQUE_EVENT_PARTICIPANTS).toMatchObject({value:24,actor:manager.displayName});
 expect(after.state.eventPlans[1].performance?.facts?.FULL_NIGHT_BAR_REVENUE).toMatchObject({value:4200,recordedAt:sourceAt});
 expect(after.state.calendarEvents).toEqual(before.state.calendarEvents);
 for(const key of Object.keys(before.state) as (keyof ToolsState)[])if(key!=='eventPlans')expect(after.state[key]).toEqual(before.state[key]);
 expect(after.state.eventPlans[0]).toEqual(before.state.eventPlans[0]);
 expect(after.state.eventPlans[1].departmentWork).toEqual(before.state.eventPlans[1].departmentWork);
 expect(after.state.eventPlans[1].successMeasures).toEqual(before.state.eventPlans[1].successMeasures);
 expect(archive).toHaveBeenCalledWith(date,date);
});
it('persists results and debrief together, then exposes the same source clock and attendance to a second authorized user',async()=>{
 expect((await submit(results=>{results.debrief={...recoveryDebrief}})).status).toBe(200);
 session.token=(await createSession(other.id)).token;
 const response=await GET(new Request('https://isolated.invalid/'),context()),body=await response.json();expect(response.status).toBe(200);
 expect(body.plan.performance.facts.UNIQUE_EVENT_PARTICIPANTS).toMatchObject({value:24,verification:'VERIFIED_MANUAL',actor:manager.displayName});
 expect(body.plan.performance.facts.FULL_NIGHT_BAR_REVENUE).toMatchObject({value:4200,recordedAt:sourceAt,actor:'SYSTEM · canonical Parrot report'});
 expect(body.plan.debrief.worked).toBe(recoveryDebrief.worked);expect(body.nightBarRevenue.fact.recordedAt).toBe(sourceAt);
});
it('finds a committed result after a lost response and rejects a stale replay without another revision',async()=>{
 const original=eventResultsSnapshot((await read()).state.eventPlans[1]);await submit();
 const committed=await read(),body=await (await GET(new Request('https://isolated.invalid/'),context())).json();
 expect(body.plan.performance.facts.UNIQUE_EVENT_PARTICIPANTS.value).toBe(24);
 expect((await request(eventResultsSnapshot(committed.state.eventPlans[1]),original)).status).toBe(409);expect(await read()).toEqual(committed);
});
it.each(['absent','failed'])('keeps all submitted fields unsaved when canonical Bar coverage is %s',async mode=>{
 if(mode==='absent')archive.mockResolvedValue(new Map());else archive.mockRejectedValue(new Error('Synthetic archive unavailable'));
 const before=await read(),response=await submit(results=>{results.debrief={...recoveryDebrief}});expect(response.status).toBe(503);
 expect((await response.json()).error).toContain('Your entries were not saved');expect(await read()).toEqual(before);
});
it('rejects a changed canonical Bar amount without discarding or partially committing attendance, then accepts the actual current amount',async()=>{
 archive.mockResolvedValue(new Map([[date,{date,revenue:4201,lastSyncAt:sourceAt}]]));
 const before=await read();expect((await submit()).status).toBe(400);expect(await read()).toEqual(before);
 expect((await submit(results=>{results.performance!.facts!.FULL_NIGHT_BAR_REVENUE!.value=4201})).status).toBe(200);
 expect((await read()).state.eventPlans[1].performance?.facts?.UNIQUE_EVENT_PARTICIPANTS?.value).toBe(24);
});
it('never upgrades manual or unknown Bar proof when the source is unavailable, while allowing independently verified attendance',async()=>{
 archive.mockResolvedValue(new Map());
 expect((await submit(results=>{results.performance!.facts!.FULL_NIGHT_BAR_REVENUE={verification:'UNKNOWN'}})).status).toBe(200);
 expect((await read()).state.eventPlans[1].performance?.facts?.FULL_NIGHT_BAR_REVENUE?.verification).toBe('UNKNOWN');
 expect((await submit(results=>{results.performance!.facts!.FULL_NIGHT_BAR_REVENUE={value:4200,verification:'VERIFIED_MANUAL',revenueSalesBasis:'NET_FINISHED_ORDER_SALES',source:'Synthetic verified ledger',actor:'Synthetic operator',recordedAt:sourceAt}})).status).toBe(200);
 expect((await read()).state.eventPlans[1].performance?.facts?.FULL_NIGHT_BAR_REVENUE).toMatchObject({verification:'VERIFIED_MANUAL',actor:manager.displayName});
});
it('uses only the explicit event-date calendar sales even for overnight staff timing and preserves the event',async()=>{
 const before=await read();Object.assign(before.state.calendarEvents[1],{start:'22:00',end:'02:00',endDate:'2026-11-25'});
 expect(seed('tools',before.state,before.revision,'Synthetic overnight fixture').ok).toBe(true);const original=(await read()).state.calendarEvents;
 expect((await submit()).status).toBe(200);expect((await read()).state.calendarEvents).toEqual(original);
 expect(archive.mock.calls).toEqual([[date,date]]);
});
it.each(['viewer','no session'])('denies %s before reading Bar evidence or writing results',async actor=>{
 session.token=actor==='viewer'?(await createSession(viewer.id)).token:'';const before=await read();
 expect((await submit()).status).toBe(actor==='viewer'?403:401);expect(archive).not.toHaveBeenCalled();expect(await read()).toEqual(before);
});
it('requires the same property authority before reading Bar evidence',async()=>{
 await setUserAccessAssignment(other.id,{permissions:'ALL',properties:['different-property']},'Synthetic wrong property');session.token=(await createSession(other.id)).token;
 const before=await read();expect((await submit()).status).toBe(403);expect(archive).not.toHaveBeenCalled();expect(await read()).toEqual(before);
 expect((await confirm()).status).toBe(403);
 await setUserAccessAssignment(other.id,{permissions:'ALL',properties:['8335835769864192']},'Synthetic restore');
});
it('retains an explicitly complete canonical zero rather than treating missing source as zero',async()=>{
 archive.mockResolvedValue(new Map([[date,{date,revenue:0,lastSyncAt:sourceAt}]]));
 expect((await submit(results=>{results.performance!.facts!.FULL_NIGHT_BAR_REVENUE!.value=0})).status).toBe(200);
 expect((await read()).state.eventPlans[1].performance?.facts?.FULL_NIGHT_BAR_REVENUE).toMatchObject({value:0,verification:'VERIFIED_SOURCE',recordedAt:sourceAt});
});
it.each(['2026-11-25','2026-11-26','2026-02-30'])('rejects running, future or invalid calendar date %s before reading an archive',async serviceDate=>{
 const before=await read();before.state.calendarEvents[1].date=serviceDate;expect(seed('tools',before.state,before.revision,'Synthetic date fixture').ok).toBe(true);
 const original=await read();expect((await submit()).status).toBe(503);expect(archive).not.toHaveBeenCalled();expect(await read()).toEqual(original);
});
