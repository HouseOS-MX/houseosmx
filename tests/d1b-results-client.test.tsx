import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import fixture from './fixtures/d1b-mother-funkers.sanitized.json';
import type {EventPlan} from '@/domain/tools';
import {reconcileEventResultsDraft} from '@/domain/event-results-draft';
const runtime=vi.hoisted(()=>({plan:null as EventPlan|null,userId:'synthetic-editor',permissions:'ALL' as 'ALL'|string[],refresh:vi.fn()}));
vi.mock('next/navigation',()=>({useParams:()=>({id:'ACT-rec-1790989468592-2026-10-10'})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:runtime.userId,displayName:'Synthetic Editor'},profile:{permissions:runtime.permissions,properties:['8335835769864192']}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:runtime.plan?[runtime.plan]:[],calendarEvents:[]},refreshToolsConfirmed:runtime.refresh})}));
vi.mock('@/components/EventCommandExecution',()=>({EventCommandExecution:()=>null}));
import EventCommandPage from '@/app/operations/events/[id]/page';
let renderer:ReactTestRenderer|undefined,fetcher:ReturnType<typeof vi.fn>,cache:Map<string,string>,canonical:EventPlan;
const base=()=>structuredClone(fixture.eventPlans.find(p=>p.eventId==='ACT-rec-1790989468592-2026-10-10')!) as unknown as EventPlan;
// Complete legacy context is still an explicitly supported rolling response.
const payload=()=>({ok:true,revision:1,event:fixture.calendarEvents.find(e=>e.id===canonical.eventId),plan:canonical,nightBarRevenue:{state:'UNKNOWN',basis:'NET_FINISHED_ORDER_SALES',serviceDate:fixture.calendarEvents.find(e=>e.id===canonical.eventId)!.date,explanation:'Synthetic canonical report unavailable'},canEditDebrief:true,debriefPeople:[],approvedActions:[],requirements:[],requirementsState:'AVAILABLE',requirementCounts:{open:0,critical:0,high:0,waitingVerification:0},marketing:[],history:[],planPublished:true});
const confirmation=()=>({ok:true,revision:1,event:{id:canonical.eventId,date:payload().event!.date,status:payload().event!.status},plan:canonical});
const retainedDraft=()=>{
 expect([...cache.keys()].filter(key=>!key.includes(':pending:v1:'))).toHaveLength(1);
 expect([...cache.keys()].filter(key=>key.includes(':pending:v1:'))).toHaveLength(1);
};
const mount=async()=>{await act(async()=>{renderer=create(<EventCommandPage/>)});};
const edit=async(value='42')=>{await act(async()=>renderer!.root.findByProps({'aria-label':'Average attendance value'}).props.onChange({target:{value}}));};
const save=()=>renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Save event results')!;
const text=()=>JSON.stringify(renderer?.toJSON());
// Click handlers deliberately return void. Flush React and observe feedback;
// one act turn does not await native receipt hashing or the canonical readback.
const observe=async(assertion:()=>void)=>vi.waitFor(async()=>{await act(async()=>{});assertion()});
const feedback=async(message:string)=>observe(()=>{expect(text()).toContain(message);expect(save()).toBeDefined();expect(renderer!.root.findAllByType('button').some(button=>button.children.join('')==='Checking…')).toBe(false)});
const submit=async(message:string)=>{await act(async()=>save().props.onClick());await feedback(message)};
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done});return {promise,resolve}};
beforeEach(()=>{canonical=base();runtime.plan=canonical;runtime.userId='synthetic-editor';runtime.permissions='ALL';runtime.refresh=vi.fn(async()=>{runtime.plan=canonical});cache=new Map();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{sessionStorage:{getItem:(k:string)=>cache.get(k)??null,setItem:(k:string,v:string)=>cache.set(k,v),removeItem:(k:string)=>cache.delete(k)}});fetcher=vi.fn(async(url:string,init?:RequestInit)=>{if(!init?.method)return Response.json(url.includes('?view=save-confirmation')?confirmation():payload());const body=JSON.parse(init.body as string);canonical={...canonical,...body.results};return Response.json({ok:true,revision:1,plan:canonical});});vi.stubGlobal('fetch',fetcher);});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.restoreAllMocks();vi.unstubAllGlobals()});
describe('D1B result drafts and feedback',()=>{
 it.each(['confirmed','rejected'] as const)('keeps immediate Saving feedback through held receipt hashing and response until %s',async outcome=>{
  await mount();await edit();const hashing=deferred<void>(),response=deferred<Response>();
  const digest=crypto.subtle.digest.bind(crypto.subtle);
  vi.spyOn(crypto.subtle,'digest').mockImplementationOnce(async(algorithm,data)=>{await hashing.promise;return digest(algorithm,data)});
  fetcher.mockImplementationOnce(async(_url,init)=>{if(outcome==='confirmed')canonical={...canonical,...JSON.parse(init!.body as string).results};return response.promise});
  try{
   let returned:unknown;await act(async()=>{returned=save().props.onClick()});
   expect(returned).toBeUndefined();expect(text()).toContain('Saving…');expect(text()).not.toContain('Results saved.');expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(0);
   hashing.resolve();await observe(()=>expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1));
   expect(text()).toContain('Saving…');expect(text()).not.toContain('Results saved.');
   response.resolve(outcome==='confirmed'?Response.json({ok:true,revision:1,plan:canonical}):Response.json({ok:false,error:'Synthetic held denial'},{status:403}));
   await feedback(outcome==='confirmed'?'Canonical readback confirmed':'Synthetic held denial');
   expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);expect(renderer!.root.findByProps({'aria-label':'Average attendance value'}).props.value).toBe(42);
   if(outcome==='confirmed'){expect(text()).toContain('Results saved.');expect(cache.size).toBe(0)}else{expect(text()).not.toContain('Results saved.');expect(cache.size).toBe(1)}
  }finally{hashing.resolve();response.resolve(Response.json({ok:false,error:'Synthetic cleanup denial'},{status:403}));}
 });
 it('sends only results through PATCH, confirms save, refreshes canonical Tools and clears the recovered draft',async()=>{await mount();await edit();await submit('Results saved.');const request=fetcher.mock.calls.find(([,init])=>init?.method==='PATCH')!;expect(request[0]).toBe('/api/events/ACT-rec-1790989468592-2026-10-10/command');const body=JSON.parse(request[1]!.body as string);expect(Object.keys(body)).toEqual(['requestId','occurrenceDate','results','expectedResults']);expect(body.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);expect(body.occurrenceDate).toBe('2026-10-10');expect(body.results).not.toHaveProperty('departmentWork');expect(body.results).not.toHaveProperty('intention');expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);expect(fetcher.mock.lastCall?.[0]).toBe(request[0]+'?view=save-confirmation');expect(text()).toContain('Results saved.');expect(runtime.refresh).toHaveBeenCalledOnce();expect(cache.size).toBe(0)});
 it.each([400,401,403,409,503])('preserves entered facts and gives truthful feedback after HTTP %s',async status=>{await mount();await edit();fetcher.mockImplementationOnce(async()=>Response.json({ok:false,error:'Results not saved: synthetic failure.'},{status}));await submit('Results not saved: synthetic failure.');expect(text()).toContain('Results not saved: synthetic failure.');expect(text()).not.toContain('Results saved.');expect(renderer!.root.findByProps({'aria-label':'Average attendance value'}).props.value).toBe(42);if(status===503){retainedDraft();expect(text()).toContain('Save outcome unconfirmed');}else expect(cache.size).toBe(1);expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1)});
 it('restores an unsaved draft after refresh or an authentication-screen unmount for the same user and occurrence',async()=>{await mount();await edit();await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(renderer!.root.findByProps({'aria-label':'Average attendance value'}).props.value).toBe(42);expect(text()).toContain('Recovered your unsaved entries')});
 it('does not recover another authenticated user\'s draft',async()=>{await mount();await edit();await act(async()=>renderer!.unmount());renderer=undefined;runtime.userId='synthetic-second';await mount();expect(renderer!.root.findByProps({'aria-label':'Average attendance value'}).props.value).toBe('')});
 it('does not show success for a response without a persisted plan',async()=>{await mount();await edit();fetcher.mockImplementationOnce(async()=>Response.json({ok:true}));await submit('Results or debrief were not saved.');expect(text()).not.toContain('Results saved.');expect(text()).toContain('Results or debrief were not saved.');retainedDraft();expect(save().props.disabled).toBe(true);expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1)});
 it('distinguishes a persisted save from a subsequent view refresh failure',async()=>{runtime.refresh=vi.fn(async()=>{throw Error('Synthetic Tools unavailable')});await mount();await edit();await submit('Results persisted, but the shared view could not refresh');expect(text()).toContain('Results saved.');expect(text()).toContain('Results persisted, but the shared view could not refresh');expect(cache.size).toBe(0)});
 it('retains unsaved results across a concurrent task update without treating it as a results conflict',()=>{const p=base(),draft={...p,performance:{facts:{AVERAGE_ATTENDANCE:{value:42,verification:'UNKNOWN' as const}}}},incoming={...p,departmentWork:p.departmentWork!.map((a,i)=>i? a:{...a,status:'DONE' as const,observation:'Saved D1 action'})};const next=reconcileEventResultsDraft({draft,baseline:p,conflict:false},incoming);expect(next.draft.performance).toEqual(draft.performance);expect(next.draft.departmentWork).toEqual(incoming.departmentWork);expect(next.conflict).toBe(false)});
 it('preserves the draft and original comparison when another user changes results',()=>{const p=base(),draft={...p,performance:{facts:{AVERAGE_ATTENDANCE:{value:42,verification:'UNKNOWN' as const}}}},incoming={...p,performance:{facts:{AVERAGE_ATTENDANCE:{value:55,verification:'UNKNOWN' as const}}}};const next=reconcileEventResultsDraft({draft,baseline:p,conflict:false},incoming);expect(next.draft.performance).toEqual(draft.performance);expect(next.baseline).toEqual(p);expect(next.conflict).toBe(true)});
});
