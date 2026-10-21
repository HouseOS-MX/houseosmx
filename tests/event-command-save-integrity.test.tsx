import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
import type {EventPlan} from '@/domain/tools';
const runtime=vi.hoisted(()=>({plans:[] as EventPlan[],refresh:vi.fn()}));
vi.mock('next/navigation',()=>({useParams:()=>({id:resultEventIds[0]})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-integrity-editor',displayName:'Synthetic Editor'},profile:{permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:runtime.plans,calendarEvents:[]},refreshToolsConfirmed:runtime.refresh})}));
import EventCommandPage from '@/app/operations/events/[id]/page';
let renderer:ReactTestRenderer|undefined,store:ReturnType<typeof resultsFixture>,revision:number;
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return{resolve,promise}};
const current=()=>store.eventPlans[0];
const payload=()=>({ok:true,revision,event:store.calendarEvents[0],plan:current(),nightBarRevenue:{state:'UNKNOWN'},canEditDebrief:true,debriefPeople:[],approvedActions:[],requirements:[],requirementsState:'AVAILABLE',requirementCounts:null,marketing:[],history:[]});
const button=(text:string)=>renderer!.root.findAllByType('button').find(b=>b.children.join('')===text)!;
const input=(label:string)=>renderer!.root.findByProps({'aria-label':label});
const mount=async()=>act(async()=>{renderer=create(<EventCommandPage/>)});
beforeEach(()=>{store=resultsFixture();revision=10;runtime.plans=structuredClone(store.eventPlans);runtime.refresh=vi.fn(async()=>{runtime.plans=structuredClone(store.eventPlans)});vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval,clearInterval,sessionStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}});});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});

it('does not erase confirmed Results when an earlier checklist response arrives late',async()=>{
 const delayed=deferred<Response>();
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH'){
   const body=JSON.parse(String(init.body));revision++;
   if(url.endsWith('/execution')){store.eventPlans[0]={...current(),departmentWork:current().departmentWork!.map(a=>({...a,...body.patch}))};const response=Response.json({ok:true,revision,plan:structuredClone(current())});void delayed.promise;return delayed.promise.then(()=>response);}
   store.eventPlans[0]={...current(),...body.results};return Response.json({ok:true,revision,plan:current()});
  }
  return Response.json(payload());
 }));
 await mount();await act(async()=>input('Operational observation for Synthetic setup').props.onChange({target:{value:'Synthetic execution accepted first'}}));
 await act(async()=>{button('Save action update').props.onClick()});
 await act(async()=>input('What worked?').props.onChange({target:{value:'Synthetic confirmed Results'}}));
 await act(async()=>button('Save event results').props.onClick());
 expect(input('What worked?').props.value).toBe('Synthetic confirmed Results');
 await act(async()=>delayed.resolve(Response.json({ok:true})));
 expect(current().debrief!.worked).toBe('Synthetic confirmed Results');
 expect(input('What worked?').props.value).toBe('Synthetic confirmed Results');
});

it('uses the fresh occurrence action rather than a lagging Tools cache in its CAS request',async()=>{
 store.eventPlans[0]={...current(),departmentWork:current().departmentWork!.map(a=>({...a,observation:'Fresh canonical observation'}))};
 let expected:unknown;
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='PATCH'){expected=JSON.parse(String(init.body)).expectedAction;return Response.json({ok:false,error:'Synthetic conflict'},{status:409})}return Response.json(payload())}));
 await mount();await act(async()=>input('Operational observation for Synthetic setup').props.onChange({target:{value:'Synthetic legitimate update'}}));
 await act(async()=>button('Save action update').props.onClick());
 expect(expected).toEqual(current().departmentWork![0]);
 expect(input('Operational observation for Synthetic setup').props.value).toBe('Synthetic legitimate update');
});

it('does not claim Day Sheet persistence when its independent canonical readback is unavailable',async()=>{
 let accepted=false;
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='PATCH'){accepted=true;revision++;return Response.json({ok:true,revision,plan:current()})}return accepted?Response.json({ok:false,error:'Synthetic readback unavailable'},{status:503}):Response.json(payload())}));
 await mount();await act(async()=>input('Operational observation for Synthetic setup').props.onChange({target:{value:'Synthetic retained until confirmed'}}));
 await act(async()=>button('Save action update').props.onClick());
 const text=JSON.stringify(renderer!.toJSON());expect(text).toContain('confirmation');expect(text).not.toContain('Action update saved to the canonical');
 expect(input('Operational observation for Synthetic setup').props.value).toBe('Synthetic retained until confirmed');
});

it('rejects a delayed earlier readback after a newer Results revision is displayed',async()=>{
 const delayed=deferred<Response>();let delayRead=false;
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH'){
   const body=JSON.parse(String(init.body));revision++;
   if(url.endsWith('/execution')){store.eventPlans[0]={...current(),departmentWork:current().departmentWork!.map(a=>({...a,...body.patch}))};delayRead=true;return Response.json({ok:true,revision,plan:current()});}
   store.eventPlans[0]={...current(),...body.results};return Response.json({ok:true,revision,plan:current()});
  }
  if(delayRead){delayRead=false;const captured=Response.json(payload());return delayed.promise.then(()=>captured);}
  return Response.json(payload());
 }));
 await mount();await act(async()=>input('Operational observation for Synthetic setup').props.onChange({target:{value:'Earlier accepted task'}}));
 await act(async()=>{button('Save action update').props.onClick()});
 await act(async()=>input('What worked?').props.onChange({target:{value:'Newer revision must remain'}}));
 await act(async()=>button('Save event results').props.onClick());
 await act(async()=>delayed.resolve(Response.json({ok:true})));
 expect(input('What worked?').props.value).toBe('Newer revision must remain');
});

it.each([400,403,409,'network'] as const)('retains the Day Sheet draft after %s without a success claim',async failure=>{
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='PATCH'){if(failure==='network')throw Error('Synthetic network failure');return Response.json({ok:false,error:'Synthetic rejection '+failure},{status:failure})}return Response.json(payload())}));
 await mount();await act(async()=>input('Operational observation for Synthetic setup').props.onChange({target:{value:'Synthetic retained rejection draft'}}));
 await act(async()=>button('Save action update').props.onClick());
 expect(input('Operational observation for Synthetic setup').props.value).toBe('Synthetic retained rejection draft');
 expect(JSON.stringify(renderer!.toJSON())).not.toContain('Action update saved to the canonical');
});

it.each(['wrong occurrence','older revision','changed action'])('does not accept a Day Sheet readback with %s',async failure=>{
 let accepted=false;
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH'){accepted=true;revision++;return Response.json({ok:true,revision,plan:current()});}
  const body=payload();
  if(accepted){if(failure==='wrong occurrence')body.event=store.calendarEvents[1];else if(failure==='older revision')body.revision--;else body.plan={...current(),departmentWork:current().departmentWork!.map(a=>({...a,observation:'Another authorized writer'}))};}
  return Response.json(body);
 }));
 await mount();await act(async()=>input('Operational observation for Synthetic setup').props.onChange({target:{value:'Synthetic preserved confirmation draft'}}));
 await act(async()=>button('Save action update').props.onClick());
 expect(JSON.stringify(renderer!.toJSON())).toContain('confirmation is incomplete');
 expect(input('Operational observation for Synthetic setup').props.value).toBe('Synthetic preserved confirmation draft');
});

it('blocks repeated same-render Day Sheet submissions before the first response',async()=>{
 const pending=deferred<Response>();const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>init?.method==='PATCH'?pending.promise:Response.json(payload()));vi.stubGlobal('fetch',fetcher);
 await mount();const submit=button('Save action update').props.onClick;
 await act(async()=>{submit();submit()});
 expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);
 await act(async()=>pending.resolve(Response.json({ok:false,error:'Synthetic unavailable'},{status:503})));
});
