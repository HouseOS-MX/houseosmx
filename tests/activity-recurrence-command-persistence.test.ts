import {mkdtempSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {recurrenceSeries,recurrenceState} from './fixtures/recurring-activity';
import {applyActivityRecurrenceCommand} from '@/domain/activity-recurrence-command';
import type {ToolsState} from '@/domain/tools';

const session=vi.hoisted(()=>({token:''}));
const storage=vi.hoisted(()=>({save:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:session.token})})}));
vi.mock('next/server',()=>({after:()=>{}}));
vi.mock('@/server/house-store',async importOriginal=>{const actual=await importOriginal<typeof import('@/server/house-store')>();storage.save.mockImplementation(actual.saveSharedDocument);return {...actual,saveSharedDocument:storage.save};});
import {GET,PATCH} from '@/app/api/shared/[scope]/route';
import {createSession,createUser,getSharedDocument,storageMode} from '@/server/house-store';
import {saveSharedDocument as seed} from '@/server/house-db';
import {setUserAccessAssignment} from '@/server/access-assignments';

const context={params:Promise.resolve({scope:'tools'})},property='8335835769864192';
let owner:Awaited<ReturnType<typeof createUser>>,staff:typeof owner;
const series=()=>({...recurrenceSeries(),id:'beer-continuation',weekday:4,startDate:'2026-11-05',endDate:'2027-03-25'});
const read=async()=>{const document=await getSharedDocument('tools');return {...document!,state:document!.state as ToolsState};};
const toolsWrites=()=>storage.save.mock.calls.filter(([scope])=>scope==='tools');
const patch=(input:unknown)=>PATCH(new Request('https://isolated.invalid/api/shared/tools',{method:'PATCH',body:JSON.stringify(input)}),context);
beforeAll(async()=>{
 for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL'])vi.stubEnv(key,'');
 vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'houseos-recurring-command-')),'isolated.sqlite'));vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);expect(storageMode()).toBe('sqlite');
 owner=await createUser('Synthetic recurrence Owner','Owner','1842','81');staff=await createUser('Synthetic recurrence staff','Reception','2843','82');
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-04T16:00:00Z'));
});
beforeEach(async()=>{
 const current=await getSharedDocument('tools'),state=recurrenceState();state.standards[0].activityDefinition!.notes='Synthetic plan detail. '.repeat(1100);
 state.messageTemplates=[{id:'unrelated-template',body:'x'} as never];
 (state.messageTemplates[0] as unknown as {body:string}).body='x'.repeat(4_494_562-Buffer.byteLength(JSON.stringify(state))+1);
 expect(Buffer.byteLength(JSON.stringify(state))).toBe(4_494_562);expect(seed('tools',state,current?.revision||0,'Synthetic fixture').ok).toBe(true);
 session.token=(await createSession(owner.id)).token;await setUserAccessAssignment(owner.id,{permissions:'ALL',properties:[property]},'Synthetic setup');storage.save.mockClear();
});
afterAll(()=>{vi.useRealTimers();vi.unstubAllEnvs();});
describe('authenticated compact command → canonical atomic persistence → streamed readback',()=>{
 it('saves a platform-sized proposal through a sub-2KB command, then reads all plans back',async()=>{
  const before=await read(),command={action:'SAVE',series:series()},legacy=applyActivityRecurrenceCommand(before.state,command,owner.displayName);
  expect(Buffer.byteLength(JSON.stringify({state:legacy.state,expectedRevision:before.revision}))).toBeGreaterThan(4_718_592);
  const input={recurrence:command,expectedRevision:before.revision};expect(Buffer.byteLength(JSON.stringify(input))).toBeLessThan(2000);
  const response=await patch(input);expect(response.status).toBe(200);const receipt=await response.json();expect(receipt.recurrenceResult).toEqual({created:12,updated:0,archived:0});expect(receipt.revision).toBe(before.revision+1);expect(toolsWrites()).toHaveLength(1);const audit=(await getSharedDocument('audit-ledger'))!.state as {entries:Array<Record<string,unknown>>};expect(audit.entries.find(row=>row.scope==='tools')).toMatchObject({action:'UPDATE_SHARED_STATE',actorUserId:owner.id,beforeRevision:before.revision,afterRevision:receipt.revision});
  const saved=await read();expect(receipt.state).toEqual(saved.state);expect(saved.state.calendarEvents).toHaveLength(12);expect(saved.state.eventPlans).toHaveLength(12);expect(saved.state.activityRecurrenceSeries?.[0]).toMatchObject({createdBy:owner.displayName,endDate:'2027-03-25',generatedThrough:'2027-01-26'});
  for(const key of Object.keys(before.state).filter(key=>!['activityRecurrenceSeries','calendarEvents','eventPlans'].includes(key)))expect(saved.state[key as keyof ToolsState]).toEqual(before.state[key as keyof ToolsState]);
  session.token=(await createSession(owner.id)).token;const fresh=await GET(new Request('https://isolated.invalid/api/shared/tools'),context);expect(fresh.status).toBe(200);expect(await fresh.json()).toMatchObject({revision:saved.revision,state:saved.state});
 });
 it('rejects stale revision before generating or saving any portion',async()=>{const before=await read();const response=await patch({recurrence:{action:'SAVE',series:series()},expectedRevision:before.revision-1});expect(response.status).toBe(409);expect((await response.json()).current.revision).toBe(before.revision);expect(toolsWrites()).toHaveLength(0);expect((await read()).state).toEqual(before.state);});
 it('rejects a compare-and-swap race atomically with canonical readback',async()=>{const before=await read();storage.save.mockResolvedValueOnce({ok:false,current:before});const response=await patch({recurrence:{action:'SAVE',series:series()},expectedRevision:before.revision});expect(response.status).toBe(409);expect(toolsWrites()).toHaveLength(1);expect((await read()).state).toEqual(before.state);});
 it('rejects a new-ID retry without duplicate dates or a second saved revision',async()=>{const before=await read();expect((await patch({recurrence:{action:'SAVE',series:series()},expectedRevision:before.revision})).status).toBe(200);const saved=await read();const response=await patch({recurrence:{action:'SAVE',series:{...series(),id:'retry-new-id'}},expectedRevision:saved.revision});expect(response.status).toBe(400);expect((await response.json()).error).toContain('already has');expect((await read()).revision).toBe(saved.revision);expect(toolsWrites()).toHaveLength(1);});
 it('denies signed-out access before a write',async()=>{session.token='';expect((await patch({recurrence:{action:'SAVE',series:series()},expectedRevision:(await read()).revision})).status).toBe(401);expect(toolsWrites()).toHaveLength(0);});
 it('denies unprivileged staff',async()=>{session.token=(await createSession(staff.id)).token;expect((await patch({recurrence:{action:'SAVE',series:series()},expectedRevision:(await read()).revision})).status).toBe(403);expect(toolsWrites()).toHaveLength(0);});
 it('denies a wrong property',async()=>{await setUserAccessAssignment(owner.id,{permissions:'ALL',properties:['OTHER']},'Synthetic setup');expect((await patch({recurrence:{action:'SAVE',series:series()},expectedRevision:(await read()).revision})).status).toBe(403);expect(toolsWrites()).toHaveLength(0);});
 it('does not widen a scoped publisher into full Tools access',async()=>{await setUserAccessAssignment(owner.id,{permissions:['EVENT_PUBLISH','EVENTS_VIEW','EVENT_EDIT','EVENT_CREATE'],properties:[property]},'Synthetic setup');expect((await patch({recurrence:{action:'SAVE',series:series()},expectedRevision:(await read()).revision})).status).toBe(403);expect(toolsWrites()).toHaveLength(0);});
 it.each([{state:{}},{recurrence:{action:'DELETE'}},null])('rejects malformed intent %# without writing',async body=>{const response=await patch(body?{...body,expectedRevision:(await read()).revision}:null);expect(response.status).toBe(400);expect(toolsWrites()).toHaveLength(0);});
 it('bounds command size and rejects extra data rather than silently dropping it',async()=>{const response=await patch({recurrence:{action:'SAVE',series:{...series(),title:'x'.repeat(17000)}},expectedRevision:(await read()).revision});expect(response.status).toBe(413);expect(toolsWrites()).toHaveLength(0);});
 it('preserves metadata-only refresh without a full payload or write',async()=>{const response=await GET(new Request('https://isolated.invalid/api/shared/tools?metadata=1'),context);expect(response.status).toBe(200);expect(await response.json()).not.toHaveProperty('state');expect(toolsWrites()).toHaveLength(0);});
});
