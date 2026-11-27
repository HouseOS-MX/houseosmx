import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
import type {EventPlan} from '@/domain/tools';
import {acknowledgeEventResultsSave,reviewEventResultsDraft,resolveEventResultsConflict} from '@/domain/event-results-draft';
const runtime=vi.hoisted(()=>({id:'',plans:[] as EventPlan[],refresh:vi.fn()}));
vi.mock('next/navigation',()=>({useParams:()=>({id:runtime.id})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-editor',displayName:'Synthetic Editor'},profile:{permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:runtime.plans,calendarEvents:[]},refreshToolsConfirmed:runtime.refresh})}));
vi.mock('@/components/EventCommandExecution',()=>({EventCommandExecution:()=>null}));
import EventCommandPage from '@/app/operations/events/[id]/page';
let renderer:ReactTestRenderer|undefined,fetcher:ReturnType<typeof vi.fn>,store:ReturnType<typeof resultsFixture>,cache:Map<string,string>;
const deferred=<T,>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return {resolve,promise}};
const payload=(id=runtime.id)=>({ok:true,revision:1,event:store.calendarEvents.find(e=>e.id===id),plan:store.eventPlans.find(p=>p.eventId===id),nightBarRevenue:{state:'UNKNOWN',basis:'NET_FINISHED_ORDER_SALES',serviceDate:store.calendarEvents.find(e=>e.id===id)!.date,explanation:'Synthetic canonical report unavailable'},canEditDebrief:true,debriefPeople:[],approvedActions:[],requirements:[],requirementsState:'AVAILABLE',requirementCounts:{open:0,critical:0,high:0,waitingVerification:0},marketing:[],history:[]});
const confirmation=(id=runtime.id)=>{const {event,plan}=payload(id);return {ok:true,revision:1,event:{id:event!.id,date:event!.date,status:event!.status},plan}};
const expectUnconfirmedDraft=()=>{expect([...cache.keys()].filter(key=>!key.includes(':pending:v1:'))).toHaveLength(1);expect([...cache.keys()].filter(key=>key.includes(':pending:v1:'))).toHaveLength(1);expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);expect(save().props.disabled).toBe(true)};
const mount=async()=>{await act(async()=>{renderer=create(<EventCommandPage/>)});};
const text=()=>JSON.stringify(renderer?.toJSON());
const edit=async(value:string)=>{await act(async()=>renderer!.root.findByProps({'aria-label':'What worked?'}).props.onChange({target:{value}}));};
const save=()=>renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Save event results')!;
const replacePlan=(plan:EventPlan)=>{store.eventPlans=store.eventPlans.map(p=>p.id===plan.id?plan:p)};
// Observe committed feedback, not completion of a void React click handler.
const observe=async(assertion:()=>void)=>vi.waitFor(async()=>{await act(async()=>{});assertion()});
const feedback=async(message:string)=>observe(()=>{expect(text()).toContain(message);expect(save()).toBeDefined();expect(renderer!.root.findAllByType('button').some(button=>button.children.join('')==='Checking…')).toBe(false)});
const submit=async(message:string)=>{await act(async()=>save().props.onClick());await feedback(message)};
beforeEach(()=>{
 store=resultsFixture();runtime.id=resultEventIds[0];runtime.plans=structuredClone(store.eventPlans);runtime.refresh=vi.fn(async()=>{runtime.plans=structuredClone(store.eventPlans)});
 cache=new Map();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{sessionStorage:{getItem:(k:string)=>cache.get(k)??null,setItem:(k:string,v:string)=>cache.set(k,v),removeItem:(k:string)=>cache.delete(k)}});
 fetcher=vi.fn(async(url:string,init?:RequestInit)=>{const id=decodeURIComponent(url.split('/')[3]);if(init?.method==='PATCH'){const body=JSON.parse(init.body as string),p=store.eventPlans.find(p=>p.eventId===id)!;replacePlan({...p,...body.results});return Response.json({ok:true,revision:1,plan:store.eventPlans.find(row=>row.id===p.id&&row.eventId===id)})}return Response.json(url.includes('?view=save-confirmation')?confirmation(id):payload(id))});
 vi.stubGlobal('fetch',fetcher);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});
describe('recurring occurrence identity and acknowledged drafts',()=>{
 it('ignores a delayed previous response and never saves to its occurrence',async()=>{
  const old=deferred<Response>(),current=deferred<Response>();fetcher.mockImplementationOnce(()=>old.promise).mockImplementationOnce(()=>current.promise);
  await mount();runtime.id=resultEventIds[1];await act(async()=>renderer!.update(<EventCommandPage/>));expect(text()).not.toContain('Save event results');
  await act(async()=>current.resolve(Response.json(payload(resultEventIds[1]))));await act(async()=>old.resolve(Response.json(payload(resultEventIds[0]))));
  await edit('Synthetic current occurrence');await submit('Canonical readback confirmed');
  expect(fetcher.mock.calls.find(([,init])=>init?.method==='PATCH')?.[0]).toBe('/api/events/'+resultEventIds[1]+'/command');
  expect(store.eventPlans[0].debrief!.worked).toBe('Existing synthetic learning');expect(store.eventPlans[1].debrief!.worked).toBe('Synthetic current occurrence');
 });
 it('hides the old form immediately during an occurrence transition and rejects an incorrect response id',async()=>{
  await mount();const pending=deferred<Response>();fetcher.mockImplementationOnce(()=>pending.promise);runtime.id=resultEventIds[1];await act(async()=>renderer!.update(<EventCommandPage/>));expect(text()).not.toContain('Save event results');
  await act(async()=>pending.resolve(Response.json(payload(resultEventIds[0]))));expect(text()).toContain('The response does not identify the authorized saved brief.');expect(text()).not.toContain('Save event results');
 });
 it('retains newer typing and its recovery draft after the earlier response, then saves it on a second explicit save',async()=>{
  await mount();await edit('Synthetic submitted text');const pending=deferred<Response>();let accepted:EventPlan;
  fetcher.mockImplementationOnce(async(_url,init)=>{accepted={...store.eventPlans[0],...JSON.parse(init!.body as string).results};replacePlan(accepted);return pending.promise});
  await act(async()=>{save().props.onClick()});await edit('Synthetic newer typing');
  await observe(()=>expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1));
  await act(async()=>pending.resolve(Response.json({ok:true,revision:1,plan:accepted!})));await feedback('Newer edits remain unsaved');
  expect(renderer!.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Synthetic newer typing');
  expect(text()).toContain('Newer edits remain unsaved');expect(cache.size).toBe(1);expect(store.eventPlans[0].debrief!.worked).toBe('Synthetic submitted text');
  await submit('Canonical readback confirmed');expect(text()).toContain('Canonical readback confirmed');expect(store.eventPlans[0].debrief!.worked).toBe('Synthetic newer typing');expect(cache.size).toBe(0);
 });
 it.each(['unavailable','different results','different occurrence'])('does not claim persistence or discard drafts after readback is %s',async reason=>{
  await mount();await edit('Synthetic pending confirmation');
  fetcher.mockImplementationOnce(async(_url,init)=>{const p={...store.eventPlans[0],...JSON.parse(init!.body as string).results};replacePlan(p);return Response.json({ok:true,revision:1,plan:p})});
  fetcher.mockImplementationOnce(async(url,init)=>{expect(url).toBe('/api/events/'+runtime.id+'/command?view=save-confirmation');expect(init?.method??'GET').toBe('GET');return reason==='unavailable'?Response.json({ok:false},{status:503}):Response.json(reason==='different occurrence'?confirmation(resultEventIds[1]):{...confirmation(),plan:{...store.eventPlans[0],debrief:{...store.eventPlans[0].debrief,worked:'Newer canonical writer'}}})});
  await submit('persistence confirmation is incomplete');expect(text()).toContain('persistence confirmation is incomplete');expect(text()).not.toContain('Canonical readback confirmed');expectUnconfirmedDraft();expect(renderer!.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Synthetic pending confirmation');
 });
 it('does not accept an incorrect occurrence in the save response',async()=>{await mount();await edit('Synthetic edit');fetcher.mockImplementationOnce(async()=>Response.json({ok:true,revision:1,plan:store.eventPlans[1]}));await submit('save response identifies a different occurrence');expect(text()).toContain('save response identifies a different occurrence');expectUnconfirmedDraft()});
 it('retains newer edits field by field while using the saved authenticated provenance on unchanged facts',()=>{
  const original=resultsFixture().eventPlans[0],submitted=structuredClone(original),current=structuredClone(original),saved=structuredClone(original);
  current.debrief!.worked='Typed after submission';saved.performance!.facts!.AVERAGE_ATTENDANCE!.actor='Authenticated server actor';saved.performance!.facts!.AVERAGE_ATTENDANCE!.recordedAt='2026-10-16T12:00:00Z';
  const next=acknowledgeEventResultsSave({baseline:original,draft:current,conflict:false},submitted,saved);
  expect(next.draft.debrief!.worked).toBe('Typed after submission');expect(next.draft.performance).toEqual(saved.performance);expect(next.baseline).toEqual(saved);
 });
 it('loads the latest canonical results after 409, retains separate draft fields and succeeds on explicit retry',async()=>{
  await mount();await edit('Synthetic retained local learning');
  fetcher.mockImplementationOnce(async()=>{const latest=structuredClone(store.eventPlans[0]);latest.debrief!.improve='Synthetic other operator improvement';replacePlan(latest);return Response.json({ok:false,error:'Occurrence results changed; nothing was saved.'},{status:409})});
  await submit('Nothing was saved by this comparison');expect(text()).toContain('Nothing was saved by this comparison');expect(text()).not.toContain('Canonical readback confirmed');
  expect(renderer!.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Synthetic retained local learning');
  expect(renderer!.root.findByProps({'aria-label':'What needs improvement?'}).props.value).toBe('Synthetic other operator improvement');
  await submit('Canonical readback confirmed');expect(text()).toContain('Canonical readback confirmed');expect(store.eventPlans[0].debrief!.worked).toBe('Synthetic retained local learning');expect(store.eventPlans[0].debrief!.improve).toBe('Synthetic other operator improvement');expect(cache.size).toBe(0);
 });
 it('requires an explicit same-field choice, retains it over refresh, and never automatically retries the write',async()=>{
  runtime.id=resultEventIds[1];const conflictError='These occurrence results changed while you were editing. Your entries were not saved; review the newer results before retrying.';
  await mount();await edit('Synthetic retained conflicting text');fetcher.mockImplementationOnce(async()=>{const latest=structuredClone(store.eventPlans[1]);latest.debrief!.worked='Synthetic other saved text';replacePlan(latest);return Response.json({ok:false,error:conflictError},{status:409})});
  await submit(conflictError);expect(text()).toContain(conflictError);expect(save().props.disabled).toBe(true);expect(text()).toContain('Synthetic other saved text');expect(text()).toContain('Synthetic retained conflicting text');expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);expect(fetcher.mock.calls.find(([,init])=>init?.method==='PATCH')?.[0]).toBe('/api/events/'+resultEventIds[1]+'/command');
  await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(save().props.disabled).toBe(true);expect(renderer!.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Synthetic retained conflicting text');
  await act(async()=>renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Compare with latest saved results')!.props.onClick());await feedback('Latest saved results loaded.');expect(save().props.disabled).toBe(true);expect(renderer!.root.findAllByType('button').some(b=>b.children.join('')==='Keep my entry for What worked?')).toBe(true);
  await act(async()=>renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Keep my entry for What worked?')!.props.onClick());
  expect(save().props.disabled).toBe(false);await submit('Canonical readback confirmed');expect(text()).toContain('Canonical readback confirmed');expect(cache.size).toBe(0);
 });
 it('keeps the draft when latest comparison fails or returns another occurrence, then permits a fresh comparison',async()=>{
  await mount();await edit('Synthetic retained during outage');fetcher.mockImplementationOnce(async()=>Response.json({ok:false,error:'Conflict'},{status:409})).mockImplementationOnce(async()=>Response.json(payload(resultEventIds[1])));
  await submit('Latest saved results could not be read');expect(text()).toContain('Latest saved results could not be read');expect(save().props.disabled).toBe(true);expect(cache.size).toBe(1);
  await act(async()=>renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Compare with latest saved results')!.props.onClick());await feedback('Latest saved results loaded.');expect(save().props.disabled).toBe(false);expect(renderer!.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Synthetic retained during outage');
 });
 it('recovers a two-day-old same-user draft instead of silently deleting it',async()=>{
  const p=store.eventPlans[0],draft=structuredClone(p);draft.debrief!.worked='Synthetic retained two-day brief';cache.set('houseos:event-results-draft:v1:synthetic-editor:'+p.eventId,JSON.stringify({planId:p.id,savedAt:Date.now()-2*86400000,baseline:p,draft}));await mount();expect(renderer!.root.findByProps({'aria-label':'What worked?'}).props.value).toBe(draft.debrief!.worked);expect(cache.size).toBe(1);
 });
 it('keeps a fact value and verification/source atomic and retains canonical attribution during reconciliation',()=>{
  const baseline=store.eventPlans[0],draft=structuredClone(baseline),latest=structuredClone(baseline);draft.performance!.facts!.AVERAGE_ATTENDANCE!.value=26;latest.performance!.facts!.AVERAGE_ATTENDANCE!.source='Other verified source';
  const review=reviewEventResultsDraft({baseline,draft,conflict:true},latest);expect(review.conflicts?.map(row=>row.key)).toEqual(['fact.AVERAGE_ATTENDANCE']);
  expect(review.draft.performance!.facts!.AVERAGE_ATTENDANCE!.source).toBe('Synthetic historical count');
  const saved=resolveEventResultsConflict(review,'fact.AVERAGE_ATTENDANCE','saved');expect(saved.draft.performance!.facts!.AVERAGE_ATTENDANCE).toEqual(latest.performance!.facts!.AVERAGE_ATTENDANCE);expect(saved.conflict).toBe(false);
 });
 it('adopts saved Bar revenue/metadata without erasing a separate participation draft',()=>{
  const baseline=store.eventPlans[0],draft=structuredClone(baseline),latest=structuredClone(baseline);draft.performance!.facts!.AVERAGE_ATTENDANCE!.value=26;
  latest.performance!.facts!.FULL_NIGHT_BAR_REVENUE={value:6000,verification:'VERIFIED_SOURCE',source:'Synthetic canonical net report',actor:'Synthetic source',recordedAt:'2026-10-17T12:00:00Z',revenueSalesBasis:'NET_FINISHED_ORDER_SALES'};
  (latest.performance!.facts as Record<string,unknown>).humanAttribution={updated:{actorUserId:'synthetic-other',actorName:'Synthetic Other'}};
  const reviewed=reviewEventResultsDraft({baseline,draft,conflict:true},latest);expect(reviewed.conflict).toBe(false);expect(reviewed.draft.performance!.facts!.AVERAGE_ATTENDANCE!.value).toBe(26);expect(reviewed.draft.performance!.facts!.FULL_NIGHT_BAR_REVENUE).toEqual(latest.performance!.facts!.FULL_NIGHT_BAR_REVENUE);expect((reviewed.draft.performance!.facts as Record<string,unknown>).humanAttribution).toEqual((latest.performance!.facts as Record<string,unknown>).humanAttribution);
 });
 it('does not apply stale actuals to a changed target definition or restore a removed target',()=>{
  const baseline=structuredClone(store.eventPlans[0]);baseline.successMeasures=[{id:'synthetic-target',name:'Synthetic target',unit:'people',metric:'manual',target:20,actual:10,explanation:''}];const draft=structuredClone(baseline),latest=structuredClone(baseline);draft.successMeasures![0].actual=12;latest.successMeasures![0].unit='MXN';
  const review=reviewEventResultsDraft({baseline,draft,conflict:true},latest);expect(review.conflicts?.[0].allowLocal).toBe(false);expect(resolveEventResultsConflict(review,'measure.synthetic-target','local')).toEqual(review);expect(resolveEventResultsConflict(review,'measure.synthetic-target','saved').draft.successMeasures).toEqual(latest.successMeasures);
  latest.successMeasures=[];const removed=reviewEventResultsDraft({baseline,draft,conflict:true},latest);expect(removed.conflicts?.[0]).toMatchObject({key:'removed.synthetic-target',allowLocal:false,local:{actual:12}});expect(removed.draft.successMeasures).toEqual([]);
 });
});
