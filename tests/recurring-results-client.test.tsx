import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
import type {EventPlan} from '@/domain/tools';
import {acknowledgeEventResultsSave} from '@/domain/event-results-draft';
const runtime=vi.hoisted(()=>({id:'',plans:[] as EventPlan[],refresh:vi.fn()}));
vi.mock('next/navigation',()=>({useParams:()=>({id:runtime.id})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-editor',displayName:'Synthetic Editor'},profile:{permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:runtime.plans,calendarEvents:[]},refreshToolsConfirmed:runtime.refresh})}));
vi.mock('@/components/EventCommandExecution',()=>({EventCommandExecution:()=>null}));
import EventCommandPage from '@/app/operations/events/[id]/page';
let renderer:ReactTestRenderer|undefined,fetcher:ReturnType<typeof vi.fn>,store:ReturnType<typeof resultsFixture>,cache:Map<string,string>;
const deferred=<T,>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return {resolve,promise}};
const payload=(id=runtime.id)=>({ok:true,event:store.calendarEvents.find(e=>e.id===id),plan:store.eventPlans.find(p=>p.eventId===id),nightBarRevenue:{state:'UNKNOWN'},canEditDebrief:true,debriefPeople:[],approvedActions:[],requirements:[],requirementsState:'AVAILABLE',requirementCounts:null,marketing:[],history:[]});
const mount=async()=>{await act(async()=>{renderer=create(<EventCommandPage/>)});};
const text=()=>JSON.stringify(renderer?.toJSON());
const edit=async(value:string)=>{await act(async()=>renderer!.root.findByProps({'aria-label':'What worked?'}).props.onChange({target:{value}}));};
const save=()=>renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Save event results')!;
const replacePlan=(plan:EventPlan)=>{store.eventPlans=store.eventPlans.map(p=>p.id===plan.id?plan:p)};
beforeEach(()=>{
 store=resultsFixture();runtime.id=resultEventIds[0];runtime.plans=structuredClone(store.eventPlans);runtime.refresh=vi.fn(async()=>{runtime.plans=structuredClone(store.eventPlans)});
 cache=new Map();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{sessionStorage:{getItem:(k:string)=>cache.get(k)??null,setItem:(k:string,v:string)=>cache.set(k,v),removeItem:(k:string)=>cache.delete(k)}});
 fetcher=vi.fn(async(url:string,init?:RequestInit)=>{const id=decodeURIComponent(url.split('/')[3]);if(init?.method==='PATCH'){const body=JSON.parse(init.body as string),p=store.eventPlans.find(p=>p.eventId===id)!;replacePlan({...p,...body.results});return Response.json({ok:true,plan:store.eventPlans.find(row=>row.id===p.id&&row.eventId===id)})}return Response.json(payload(id))});
 vi.stubGlobal('fetch',fetcher);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});
describe('recurring occurrence identity and acknowledged drafts',()=>{
 it('ignores a delayed previous response and never saves to its occurrence',async()=>{
  const old=deferred<Response>(),current=deferred<Response>();fetcher.mockImplementationOnce(()=>old.promise).mockImplementationOnce(()=>current.promise);
  await mount();runtime.id=resultEventIds[1];await act(async()=>renderer!.update(<EventCommandPage/>));expect(text()).not.toContain('Save event results');
  await act(async()=>current.resolve(Response.json(payload(resultEventIds[1]))));await act(async()=>old.resolve(Response.json(payload(resultEventIds[0]))));
  await edit('Synthetic current occurrence');await act(async()=>save().props.onClick());
  expect(fetcher.mock.calls.find(([,init])=>init?.method==='PATCH')?.[0]).toBe('/api/events/'+resultEventIds[1]+'/command');
  expect(store.eventPlans[0].debrief!.worked).toBe('Existing synthetic learning');expect(store.eventPlans[1].debrief!.worked).toBe('Synthetic current occurrence');
 });
 it('hides the old form immediately during an occurrence transition and rejects an incorrect response id',async()=>{
  await mount();const pending=deferred<Response>();fetcher.mockImplementationOnce(()=>pending.promise);runtime.id=resultEventIds[1];await act(async()=>renderer!.update(<EventCommandPage/>));expect(text()).not.toContain('Save event results');
  await act(async()=>pending.resolve(Response.json(payload(resultEventIds[0]))));expect(text()).toContain('does not match the selected occurrence');expect(text()).not.toContain('Save event results');
 });
 it('retains newer typing and its recovery draft after the earlier response, then saves it on a second explicit save',async()=>{
  await mount();await edit('Synthetic submitted text');const pending=deferred<Response>();let accepted:EventPlan;
  fetcher.mockImplementationOnce(async(_url,init)=>{accepted={...store.eventPlans[0],...JSON.parse(init!.body as string).results};replacePlan(accepted);return pending.promise});
  await act(async()=>{save().props.onClick()});await edit('Synthetic newer typing');
  await act(async()=>pending.resolve(Response.json({ok:true,plan:accepted!})));
  expect(renderer!.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Synthetic newer typing');
  expect(text()).toContain('Newer edits remain unsaved');expect(cache.size).toBe(1);expect(store.eventPlans[0].debrief!.worked).toBe('Synthetic submitted text');
  await act(async()=>save().props.onClick());expect(text()).toContain('Canonical readback confirmed');expect(store.eventPlans[0].debrief!.worked).toBe('Synthetic newer typing');expect(cache.size).toBe(0);
 });
 it.each(['unavailable','different results','different occurrence'])('does not claim persistence or discard drafts after readback is %s',async reason=>{
  await mount();await edit('Synthetic pending confirmation');
  fetcher.mockImplementationOnce(async(_url,init)=>{const p={...store.eventPlans[0],...JSON.parse(init!.body as string).results};replacePlan(p);return Response.json({ok:true,plan:p})});
  fetcher.mockImplementationOnce(async()=>reason==='unavailable'?Response.json({ok:false},{status:503}):Response.json(reason==='different occurrence'?payload(resultEventIds[1]):{...payload(),plan:{...store.eventPlans[0],debrief:{...store.eventPlans[0].debrief,worked:'Newer canonical writer'}}}));
  await act(async()=>save().props.onClick());expect(text()).toContain('persistence confirmation is incomplete');expect(text()).not.toContain('Canonical readback confirmed');expect(cache.size).toBe(1);expect(renderer!.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Synthetic pending confirmation');
 });
 it('does not accept an incorrect occurrence in the save response',async()=>{await mount();await edit('Synthetic edit');fetcher.mockImplementationOnce(async()=>Response.json({ok:true,plan:store.eventPlans[1]}));await act(async()=>save().props.onClick());expect(text()).toContain('save response identifies a different occurrence');expect(cache.size).toBe(1)});
 it('retains newer edits field by field while using the saved authenticated provenance on unchanged facts',()=>{
  const original=resultsFixture().eventPlans[0],submitted=structuredClone(original),current=structuredClone(original),saved=structuredClone(original);
  current.debrief!.worked='Typed after submission';saved.performance!.facts!.AVERAGE_ATTENDANCE!.actor='Authenticated server actor';saved.performance!.facts!.AVERAGE_ATTENDANCE!.recordedAt='2026-10-16T12:00:00Z';
  const next=acknowledgeEventResultsSave({baseline:original,draft:current,conflict:false},submitted,saved);
  expect(next.draft.debrief!.worked).toBe('Typed after submission');expect(next.draft.performance).toEqual(saved.performance);expect(next.baseline).toEqual(saved);
 });
});
