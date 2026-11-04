import {applyToolsDelta} from '@/domain/tools-write';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
import {applyActivityRecurrenceCommand} from '@/domain/activity-recurrence-command';
import * as React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {occurrenceId} from '@/domain/activity-recurrence';
import {recurrenceSeries,recurrenceState} from './fixtures/recurring-activity';
import type {ToolsState} from '@/domain/tools';

vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'},user:{id:'operator',displayName:'Owner',userCode:'01'}})}));
const sources=vi.hoisted(()=>({document:vi.fn(),requirements:vi.fn(),history:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:sources.document}));
vi.mock('@/server/requirement-engine',()=>({getRequirementQueue:sources.requirements}));
vi.mock('@/server/binding-store',()=>({listOperationalEvents:sources.history}));
vi.mock('@/server/event-night-bar-revenue',()=>({getEventNightBarRevenue:vi.fn().mockResolvedValue({state:'UNKNOWN'})}));
import {getEventCommand} from '@/server/event-command';

let current:ReturnType<typeof useToolsRuntime>,renderer:ReactTestRenderer|undefined,canonical:ToolsState,revision:number,fetchMock:ReturnType<typeof vi.fn>;
const clone=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
const envelope=()=>({scope:'tools',state:clone(canonical),revision,updatedAt:'2026-10-02T23:00:00Z',updatedBy:'Owner'});
function Probe(){current=useToolsRuntime();return null}
async function mount(){await act(async()=>{renderer=create(React.createElement(ToolsRuntimeProvider,null,React.createElement(Probe)))});}
async function tick(ms:number){await act(async()=>{await vi.advanceTimersByTimeAsync(ms)})}
async function transport(url:string,init?:RequestInit){
 if(init?.method==='PUT'||init?.method==='PATCH'){
  const body=JSON.parse(String(init.body));
  if(body.expectedRevision!==revision)return Response.json({error:'Conflict',current:envelope()},{status:409});
  const generated=body.recurrence?applyActivityRecurrenceCommand(canonical,body.recurrence,'Owner'):null;
  const next=generated?.state||(body.toolsDelta?applyToolsDelta(canonical,body.toolsDelta):body.state);
  const error=sharedToolsDenial(canonical,next,{id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'},{id:'operator',displayName:'Owner',userCode:'01'});
  if(error)return Response.json({error},{status:403});
  canonical=clone(next);revision++;return Response.json({...envelope(),...(generated?{recurrenceResult:{created:generated.created,updated:generated.updated,archived:generated.archived}}:{})});
 }
 return Response.json(url.includes('metadata=1')?{...envelope(),state:undefined}:envelope());
}
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-03T05:59:59Z'));vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const storage=new Map<string,string>(),win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)}});
 vi.stubGlobal('window',win);vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
 establishClientSecurity({id:'operator',role:'Owner'},{id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'});
 canonical=recurrenceState();revision=1;fetchMock=vi.fn(transport);vi.stubGlobal('fetch',fetchMock);
 canonical.standards[0].activityDefinition!.departmentWork.push({id:'blank',sourceActionId:'blank',department:'Operations',task:'',phase:'BEFORE',status:'OPEN'});
 sources.document.mockImplementation(async()=>({state:clone(canonical),revision}));sources.requirements.mockResolvedValue([]);sources.history.mockResolvedValue([]);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks()});

describe('actual recurring Activity runtime and canonical read lifecycle',()=>{
 it('confirms save before exposing dates, then survives polls, re-fetch and a fresh session',async()=>{
  await mount();let resolve!:(r:Response)=>void;const pending=new Promise<Response>(r=>resolve=r);
  fetchMock.mockImplementationOnce(()=>pending);
  let saved!:Promise<unknown>;await act(async()=>{saved=current.saveActivityRecurrence(recurrenceSeries())});
  expect(current.sync.status).toBe('SAVING');expect(current.state.calendarEvents).toHaveLength(0);expect(current.state.activityRecurrenceSeries).toHaveLength(0);
  const put=fetchMock.mock.calls.find(([,init])=>init?.method==='PATCH')!;
  await act(async()=>{resolve(await transport(String(put[0]),put[1]));await saved});
  const id=occurrenceId(recurrenceSeries().id,'2026-10-03');expect(current.sync.status).toBe('SYNCED');expect(current.state.calendarEvents.find(row=>row.id===id)?.status).toBe('PUBLISHED');
  await tick(10000);expect(current.state.calendarEvents.some(row=>row.id===id)).toBe(true);
  revision++;canonical.marketingItems.push({id:'unrelated',title:'Unrelated update',eventId:'other',status:'DRAFT'} as never);
  await tick(10000);expect(fetchMock.mock.calls.some(([url])=>url==='/api/shared/tools')).toBe(true);expect(current.state.calendarEvents.find(row=>row.id===id)?.activityStandardId).toBe('standard-v3');
  await act(async()=>renderer!.unmount());await mount();expect(current.state.calendarEvents.some(row=>row.id===id)).toBe(true);expect(current.state.eventPlans.find(row=>row.eventId===id)).toMatchObject({activityStandardId:'standard-v3',activityStandardVersion:3});
  await act(async()=>{await current.refreshActivityRecurrence(recurrenceSeries().id)});expect(current.state.calendarEvents.filter(row=>row.date==='2026-10-03')).toHaveLength(1);
 });
 it('opens the exact persisted date in Event Command with its own plan and approved Standard',async()=>{
  await mount();await act(async()=>{await current.saveActivityRecurrence(recurrenceSeries())});
  const id=occurrenceId(recurrenceSeries().id,'2026-10-03'),result=await getEventCommand(id),later=await getEventCommand(occurrenceId(recurrenceSeries().id,'2026-10-10'));
  expect(result?.event.date).toBe('2026-10-03');expect(result?.plan).toMatchObject({eventId:id,id:`plan-${id}`,activityStandardId:'standard-v3',activityStandardVersion:3});expect(result?.approvedActions).toEqual(canonical.standards[0].activityDefinition!.departmentWork);expect(later?.plan?.id).not.toBe(result?.plan?.id);
 });
 it('never exposes a transient actionable occurrence or retries a rejected save',async()=>{
  await mount();fetchMock.mockImplementationOnce(async()=>Response.json({error:'Permission required: EVENT_PUBLISH.'},{status:403}));
  await act(async()=>{await expect(current.saveActivityRecurrence(recurrenceSeries())).rejects.toThrow('EVENT_PUBLISH')});
  expect(current.state.calendarEvents).toHaveLength(0);expect(current.sync.message).toContain('not saved');await tick(30000);expect(fetchMock.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);
 });
 it('keeps published recurrence dates when a competing canonical revision rejects an edit',async()=>{
  await mount();await act(async()=>{await current.saveActivityRecurrence(recurrenceSeries())});revision++;
  await act(async()=>{await expect(current.saveActivityRecurrence({...recurrenceSeries(),skippedDates:['2026-10-03']})).rejects.toThrow('retry explicitly')});
  expect(current.state.calendarEvents.find(row=>row.date==='2026-10-03')?.status).toBe('PUBLISHED');expect(current.sync.message).toContain('not saved');
 });
});

describe('compact recurring save outcome and isolation',()=>{
 it('sends no full state and uses only one compact command',async()=>{
  await mount();fetchMock.mockClear();await act(async()=>{await current.saveActivityRecurrence(recurrenceSeries())});
  const writes=fetchMock.mock.calls.filter(([,init])=>init?.method==='PATCH');expect(writes).toHaveLength(1);
  const body=String(writes[0][1]!.body);expect(Buffer.byteLength(body)).toBeLessThan(2000);expect(JSON.parse(body)).not.toHaveProperty('state');expect(JSON.parse(body)).toMatchObject({expectedRevision:1,recurrence:{action:'SAVE'}});
 });
 it.each(['network','malformed','503'])('keeps %s outcome unconfirmed, exposes no dates and never retries',async kind=>{
  await mount();fetchMock.mockImplementationOnce(async()=>{if(kind==='network')throw new Error('connection lost');if(kind==='malformed')return new Response('truncated JSON');return Response.json({error:'Storage unavailable'},{status:503});});
  await act(async()=>{await current.saveActivityRecurrence(recurrenceSeries()).catch(()=>{});});expect(current.state.calendarEvents).toHaveLength(0);expect(current.sync.message).toContain('unconfirmed');
  await tick(30000);expect(fetchMock.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);
 });
 it('does not claim success for an incomplete canonical receipt',async()=>{
  await mount();fetchMock.mockImplementationOnce(async()=>Response.json({...envelope(),revision:2}));
  await act(async()=>{await expect(current.saveActivityRecurrence(recurrenceSeries())).rejects.toThrow('receipt is incomplete')});expect(current.sync.message).toContain('unconfirmed');expect(current.state.calendarEvents).toHaveLength(0);
 });
 it('discloses an audit warning on the confirmed saved result without retrying',async()=>{
  await mount();fetchMock.mockImplementationOnce(async(url,init)=>{const response=await transport(url,init);return Response.json({...await response.json(),auditWarning:'Synthetic audit append unavailable'});});
  await act(async()=>{expect(await current.saveActivityRecurrence(recurrenceSeries())).toMatchObject({created:12,auditWarning:'Synthetic audit append unavailable'})});expect(current.state.calendarEvents).toHaveLength(12);
 });
 it('does not accept a late save response after sign-out',async()=>{
  await mount();let resolve!:(response:Response)=>void;fetchMock.mockImplementationOnce(()=>new Promise<Response>(r=>resolve=r));
  let saved!:Promise<unknown>;await act(async()=>{saved=current.saveActivityRecurrence(recurrenceSeries()).catch(e=>e);});const call=fetchMock.mock.calls.find(([,init])=>init?.method==='PATCH')!;
  const response=await transport(String(call[0]),call[1]);clearClientSecurity();await act(async()=>{resolve(response);await saved;});expect(current.state.calendarEvents).toHaveLength(0);expect(current.sync.status).toBe('RESTRICTED');
 });
});

describe('ordinary Tools saves after the recurrence command',()=>{
 async function ready(){await mount();await act(async()=>{await current.saveActivityRecurrence(recurrenceSeries());});return current.state.eventPlans[0];}
 it('saves an ordinary plan edit with a record delta and preserves it after remount',async()=>{const plan=await ready();await act(async()=>{await current.saveEventPlanConfirmed({...plan,notes:'Ordinary edit'},plan)});const call=fetchMock.mock.calls.find(([,init])=>init?.method==='PUT')!,body=JSON.parse(String(call[1]!.body));expect(body).not.toHaveProperty('state');expect(body.toolsDelta.collections.eventPlans.upsert).toHaveLength(1);expect(current.state.eventPlans[0].notes).toBe('Ordinary edit');await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(current.state.eventPlans[0].notes).toBe('Ordinary edit');expect(current.state.calendarEvents).toHaveLength(12);});
 it.each(['network','truncated','503'])('labels %s as unconfirmed and never replays an ordinary plan save',async kind=>{const plan=await ready();fetchMock.mockImplementationOnce(async()=>{if(kind==='network')throw new Error('connection lost');if(kind==='truncated')return new Response('{');return Response.json({error:'storage unavailable'},{status:503});});await act(async()=>{await current.saveEventPlanConfirmed({...plan,notes:'unsure'},plan).catch(()=>{});});expect(current.sync.message).toContain('unconfirmed');expect(current.state.eventPlans[0].notes).toBe(plan.notes);await tick(30000);expect(fetchMock.mock.calls.filter(([,init])=>init?.method==='PUT')).toHaveLength(1);});
 it('recovers a saved ordinary edit whose response was lost, through readback with no second write',async()=>{const plan=await ready();fetchMock.mockImplementationOnce(async(url,init)=>{await transport(url,init);throw new Error('response lost after persistence')});await act(async()=>{await current.saveEventPlanConfirmed({...plan,notes:'Persisted before lost response'},plan).catch(()=>{});});expect(current.sync.message).toContain('unconfirmed');expect(canonical.eventPlans[0].notes).toBe('Persisted before lost response');await tick(10000);expect(current.state.eventPlans[0].notes).toBe('Persisted before lost response');expect(fetchMock.mock.calls.filter(([,init])=>init?.method==='PUT')).toHaveLength(1);});
 it.each([403,409])('restores authoritative state after ordinary rejection %s without replay',async status=>{const plan=await ready();fetchMock.mockImplementationOnce(async()=>Response.json({error:status===409?'Concurrent edit':'Permission denied'},{status}));await act(async()=>{await current.saveEventPlanConfirmed({...plan,notes:'rejected'},plan).catch(()=>{});});expect(current.sync.message).toContain('not saved');expect(current.state.eventPlans[0].notes).toBe(plan.notes);await tick(30000);expect(fetchMock.mock.calls.filter(([,init])=>init?.method==='PUT')).toHaveLength(1);});
 it('does not admit a late ordinary response after authority changes',async()=>{const plan=await ready();let resolve!:(r:Response)=>void;fetchMock.mockImplementationOnce(()=>new Promise<Response>(r=>resolve=r));let saving!:Promise<unknown>;await act(async()=>{saving=current.saveEventPlanConfirmed({...plan,notes:'late'},plan).catch(e=>e)});clearClientSecurity();await act(async()=>{resolve(Response.json(envelope()));await saving;});expect(current.sync.status).toBe('RESTRICTED');expect(current.state.eventPlans).not.toContainEqual(expect.objectContaining({notes:'late'}));});
});
