import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
const session=vi.hoisted(()=>({id:'synthetic-reader',eventId:'',refresh:vi.fn()}));
vi.mock('next/navigation',()=>({useParams:()=>({id:session.eventId})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:session.id,role:'Owner',displayName:'Synthetic Reader'},profile:{permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:[],calendarEvents:[]},refreshToolsConfirmed:session.refresh})}));
import EventCommandPage from '@/app/operations/events/[id]/page';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {teamExperience,restoreTeamExperienceNavigation} from '@/lib/team-experience';
let renderer:ReactTestRenderer|undefined,state:ReturnType<typeof resultsFixture>,fetcher:ReturnType<typeof vi.fn>,cache:Map<string,string>,frames:Array<()=>void>;
const id=resultEventIds[0],version='a'.repeat(64),deferred=<T,>()=>{let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r});return{resolve,promise}};
const core=()=>({ok:true,revision:10,contextVersion:version,event:state.calendarEvents[0],plan:state.eventPlans[0],approvedActions:[],canEditDebrief:true,canExecuteAssignedActions:false,debriefPeople:[]});
const context=()=>({ok:true,revision:10,contextVersion:version,eventId:id,planId:state.eventPlans[0].id,date:state.calendarEvents[0].date,requirements:[],requirementsState:'AVAILABLE',requirementCounts:{open:0,critical:0,high:0,waitingVerification:0},marketing:[],nightBarRevenue:{serviceDate:state.calendarEvents[0].date,state:'UNKNOWN',basis:'NET_FINISHED_ORDER_SALES',explanation:'Synthetic canonical report unavailable'}});
const view=(url:string)=>new URL(url,'https://synthetic.invalid').searchParams.get('view');
const field=(label:string)=>renderer!.root.findByProps({'aria-label':label});
const button=(label:string)=>renderer!.root.findAllByType('button').find(row=>row.children.join('')===label)!;
const text=()=>JSON.stringify(renderer!.toJSON());
const mount=async()=>act(async()=>{renderer=create(<EventCommandPage/>)});
const edit=async(label:string,value:string)=>act(async()=>field(label).props.onChange({target:{value}}));
const historyReads=()=>fetcher.mock.calls.filter(([url])=>view(url)==='history');
const locked=()=>renderer!.root.findAllByType('div').some(node=>node.props.inert===true);
const paint=async()=>act(async()=>{frames.splice(0).forEach(frame=>frame());frames.splice(0).forEach(frame=>frame());});
beforeEach(()=>{
 teamExperience.reset();restoreTeamExperienceNavigation(false);frames=[];vi.stubGlobal('document',{visibilityState:'visible'});vi.stubGlobal('requestAnimationFrame',(frame:()=>void)=>{frames.push(frame);return frames.length;});
 state=resultsFixture();session.id='synthetic-reader';session.eventId=id;cache=new Map();session.refresh=vi.fn(async()=>{});vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval,clearInterval,sessionStorage:{getItem:(key:string)=>cache.get(key)??null,setItem:(key:string,value:string)=>cache.set(key,value),removeItem:(key:string)=>cache.delete(key)}});
 fetcher=vi.fn(async(url:string)=>Response.json(view(url)==='brief-context'?context():core()));vi.stubGlobal('fetch',fetcher);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;teamExperience.reset();restoreTeamExperienceNavigation(false);vi.unstubAllGlobals()});

it('opens an encoded handover occurrence once and keeps team briefings separate from the event reference',async()=>{
 const saved='weekly:salsa / 25%';
 session.eventId=encodeURIComponent(saved);
 state.calendarEvents[0].id=saved;state.eventPlans[0].eventId=saved;
 fetcher.mockImplementation(async(url:string)=>Response.json(view(url)==='brief-context'?{...context(),eventId:saved}:core()));
 await mount();
 expect(fetcher.mock.calls.map(([url])=>url)).toEqual([
  '/api/events/'+session.eventId+'/command?view=brief',
  '/api/events/'+session.eventId+'/command?view=brief-context&contextVersion='+version
 ]);
 expect(renderer!.root.findByProps({href:'#event-team-briefings'}).children).toContain('Team briefings');
 expect(renderer!.root.findByProps({id:'event-team-briefings'}).type).toBe('details');
 expect(renderer!.root.findByProps({href:'#event-brief'}).children).toContain('Event brief');
});

it('hard-gates first usable fields before a held supporting response, then retains early typing and zero history reads',async()=>{
 const held=deferred<Response>();fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?held.promise:Response.json(core()));await mount();expect(field('What worked?').props.readOnly).not.toBe(true);expect(button('Save event results').props.disabled).toBe(false);expect(text()).toContain('Requirements, Bar and marketing context are still loading');expect(historyReads()).toHaveLength(0);expect(fetcher.mock.calls.map(([url])=>view(url))).toEqual(['brief','brief-context']);
 await edit('What worked?','Synthetic early entered learning');await act(async()=>held.resolve(Response.json(context())));expect(field('What worked?').props.value).toBe('Synthetic early entered learning');expect(text()).not.toContain('context are still loading');expect(historyReads()).toHaveLength(0);
});
it('does not overwrite an early manual Bar fact when canonical context arrives; source adoption is explicit',async()=>{
 const held=deferred<Response>();fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?held.promise:Response.json(core()));await mount();await edit('BAR REVENUE FOR THE NIGHT value','123');await edit('BAR REVENUE FOR THE NIGHT verification','VERIFIED_MANUAL');await edit('BAR REVENUE FOR THE NIGHT source','Synthetic retained count');
 const late={...context(),nightBarRevenue:{serviceDate:state.calendarEvents[0].date,state:'VERIFIED_SOURCE',basis:'NET_FINISHED_ORDER_SALES',explanation:'Synthetic closed canonical report',fact:{value:456,verification:'VERIFIED_SOURCE',source:'Synthetic canonical net report',revenueSalesBasis:'NET_FINISHED_ORDER_SALES',recordedAt:'2026-10-09T04:00:00Z'}}};await act(async()=>held.resolve(Response.json(late)));
 expect(field('BAR REVENUE FOR THE NIGHT value').props.value).toBe(123);expect(field('BAR REVENUE FOR THE NIGHT source').props.value).toBe('Synthetic retained count');expect(text()).toContain('Your entered fact is retained');await act(async()=>button('Use canonical Bar report').props.onClick());expect(renderer!.root.findByType(EventResultsPanel).props.plan.performance.facts.FULL_NIGHT_BAR_REVENUE).toEqual(late.nightBarRevenue.fact);expect(renderer!.root.findAllByProps({'aria-label':'BAR REVENUE FOR THE NIGHT value'})).toHaveLength(0);expect(fetcher.mock.calls.filter(([,init])=>init?.method)).toHaveLength(0);
});
it('loads actual history only on explicit demand and keeps a failed history distinct from a successful empty result',async()=>{
 fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?Response.json(context()):view(url)==='history'?Response.json({ok:false},{status:503}):Response.json(core()));await mount();expect(historyReads()).toHaveLength(0);expect(text()).not.toContain('No permanent event history recorded yet.');await act(async()=>button('Load operational history').props.onClick());expect(historyReads()).toHaveLength(1);expect(button('Retry history')).toBeDefined();expect(text()).not.toContain('No permanent event history recorded yet.');
 fetcher.mockImplementation(async()=>Response.json({ok:true,revision:10,eventId:id,planId:state.eventPlans[0].id,date:state.calendarEvents[0].date,history:[]}));await act(async()=>button('Retry history').props.onClick());expect(text()).toContain('No permanent event history recorded yet.');
});
it.each(['contextVersion','eventId','date','planId','revision'] as const)('rejects mixed or stale supporting %s without resetting the form or inventing zero',async key=>{
 const held=deferred<Response>();fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?held.promise:Response.json(core()));await mount();await edit('What worked?','Synthetic retained before mismatch');const changed:any={...context(),[key]:key==='revision'?9:'different'};await act(async()=>held.resolve(Response.json(changed)));expect(field('What worked?').props.value).toBe('Synthetic retained before mismatch');expect(text()).toContain('Supporting context could not be confirmed');expect(text()).not.toContain('No marketing work is linked');
});
it('retains the saved form when supporting reads fail, but makes a fresh explicit denial read-only',async()=>{
 fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?Response.json({ok:false},{status:503}):Response.json(core()));await mount();expect(button('Save event results').props.disabled).toBe(false);await edit('What worked?','Synthetic retained form');fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?Response.json({ok:false,error:'Event access required.'},{status:403}):Response.json(core()));await act(async()=>button('Reload saved context').props.onClick());expect(text()).toContain('retained form is read-only');expect(renderer!.root.findAllByType('div').some(node=>node.props.inert===true)).toBe(true);expect(field('What worked?').props.value).toBe('Synthetic retained form');
});
it.each([401,403])('captures an empty/non-JSON supporting %s before decoding and keeps the retained editor read-only',async status=>{
 fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?new Response(status===401?'':'<h1>Denied</h1>',{status}):Response.json(core()));await mount();expect(locked()).toBe(true);expect(text()).toContain('Current brief access could not be confirmed');expect(text()).not.toContain('Unexpected token');expect(text()).not.toContain('Unexpected end');
});
it.each([401,403])('captures an empty/non-JSON core refresh %s before decoding',async status=>{
 fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?Response.json({ok:false},{status:503}):Response.json(core()));await mount();await edit('What worked?','Synthetic retained during denial');fetcher.mockImplementation(async()=>new Response('<html>Denied</html>',{status}));await act(async()=>button('Reload saved context').props.onClick());expect(locked()).toBe(true);expect(field('What worked?').props.value).toBe('Synthetic retained during denial');expect(text()).toContain('Revalidate your access before editing');expect(text()).not.toContain('Unexpected token');
});
it('latches a non-JSON history denial against a late supporting success until a fresh authorized core succeeds',async()=>{
 const held=deferred<Response>();fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?held.promise:view(url)==='history'?new Response('',{status:403}):Response.json(core()));await mount();await act(async()=>button('Load operational history').props.onClick());expect(locked()).toBe(true);await act(async()=>held.resolve(Response.json(context())));expect(locked()).toBe(true);
 fetcher.mockImplementation(async(url:string)=>Response.json(view(url)==='brief-context'?context():core()));await act(async()=>button('Reload saved context').props.onClick());expect(locked()).toBe(false);
});
it('does not let an older in-flight accepted save remove a known history denial',async()=>{
 const saveReply=deferred<Response>(),held=deferred<Response>();fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH'){state.eventPlans[0]={...state.eventPlans[0],...JSON.parse(String(init.body)).results};return saveReply.promise;}
  if(view(url)==='brief-context')return held.promise;if(view(url)==='history')return new Response('',{status:401});if(view(url)==='save-confirmation')return Response.json({ok:true,revision:11,event:state.calendarEvents[0],plan:state.eventPlans[0]});return Response.json(core());
 });await mount();await edit('What worked?','Synthetic accepted before denial');await act(async()=>{button('Save event results').props.onClick()});await act(async()=>button('Load operational history').props.onClick());expect(locked()).toBe(true);await act(async()=>saveReply.resolve(Response.json({ok:true,revision:11,plan:state.eventPlans[0]})));expect(locked()).toBe(true);await act(async()=>held.resolve(Response.json(context())));expect(locked()).toBe(true);expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);
});
it('records a timed OPEN started on a denied retained form as unavailable, while an early authorized core is usable',async()=>{
 const held=deferred<Response>();fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?held.promise:view(url)==='history'?new Response('',{status:403}):Response.json(core()));await mount();await act(async()=>teamExperience.configure(true,'SYNTHETIC_MOBILE'));await paint();expect(teamExperience.snapshot().samples.find(sample=>sample.flow==='BRIEF'&&sample.metric==='OPEN')?.outcome).toBe('CONFIRMED');
 await act(async()=>button('Load operational history').props.onClick());await act(async()=>{teamExperience.reset();teamExperience.configure(true,'SYNTHETIC_MOBILE')});await paint();expect(teamExperience.snapshot().samples.find(sample=>sample.flow==='BRIEF'&&sample.metric==='OPEN')?.outcome).toBe('UNAVAILABLE');await act(async()=>held.resolve(Response.json(context())));await paint();expect(locked()).toBe(true);expect(teamExperience.snapshot().samples.find(sample=>sample.flow==='BRIEF'&&sample.metric==='OPEN')?.outcome).toBe('UNAVAILABLE');
});
it('never applies an old identity’s late context to a later authorized reader',async()=>{
 const held=deferred<Response>();let calls=0;fetcher.mockImplementation(async(url:string)=>view(url)==='brief-context'?(++calls===1?held.promise:Response.json({...context(),contextVersion:'b'.repeat(64)})):Response.json({...core(),contextVersion:calls?'b'.repeat(64):version}));await mount();await edit('What worked?','Synthetic first-reader draft');session.id='synthetic-second-reader';await act(async()=>renderer!.update(<EventCommandPage/>));await act(async()=>held.resolve(Response.json({...context(),marketing:[{id:'old',eventId:id,title:'Old identity context'}]})));expect(field('What worked?').props.value).not.toBe('Synthetic first-reader draft');expect(text()).not.toContain('Old identity context');
});
it('never blends a previous occurrence’s late context into a different date, and makes no background history calls',async()=>{
 const held=deferred<Response>();fetcher.mockImplementation(async(url:string)=>{
  if(url.includes(encodeURIComponent(resultEventIds[1]))){const next={...core(),event:state.calendarEvents[1],plan:state.eventPlans[1],contextVersion:'b'.repeat(64)};return Response.json(view(url)==='brief-context'?{...context(),eventId:next.event.id,planId:next.plan.id,date:next.event.date,contextVersion:next.contextVersion,nightBarRevenue:{...context().nightBarRevenue,serviceDate:next.event.date}}:next)}
  return view(url)==='brief-context'?held.promise:Response.json(core());
 });await mount();session.eventId=resultEventIds[1];await act(async()=>renderer!.update(<EventCommandPage/>));await act(async()=>held.resolve(Response.json({...context(),marketing:[{id:'old',eventId:id,title:'Previous date context'}]})));expect(text()).not.toContain('Previous date context');expect(field('What worked?').props.value).toBe(state.eventPlans[1].debrief!.worked);expect(historyReads()).toHaveLength(0);
});
it('confirms a save before held context, rejects its late old frame, and finds the same canonical saved result on reopen',async()=>{
 const held=deferred<Response>();let saved=false;fetcher.mockImplementation(async(url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH'){state.eventPlans[0]={...state.eventPlans[0],...JSON.parse(String(init.body)).results};saved=true;return Response.json({ok:true,revision:11,plan:state.eventPlans[0]})}
  if(view(url)==='brief-context')return held.promise;if(view(url)==='save-confirmation')return Response.json({ok:true,revision:11,event:state.calendarEvents[0],plan:state.eventPlans[0]});return Response.json({...core(),revision:saved?11:10});
 });await mount();await edit('What worked?','Synthetic saved before slow context');await act(async()=>button('Save event results').props.onClick());
 // The click does not return the async save. Wait for its readback while
 // keeping the older supporting response unresolved.
 await vi.waitFor(async()=>{
  await act(async()=>{});
  expect(text()).toContain('Canonical readback confirmed');
 },{timeout:3000,interval:20});
 expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);await act(async()=>held.resolve(Response.json({...context(),marketing:[{id:'old',eventId:id,title:'Pre-save late context'}]})));expect(text()).not.toContain('Pre-save late context');expect(field('What worked?').props.value).toBe('Synthetic saved before slow context');await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(field('What worked?').props.value).toBe('Synthetic saved before slow context');expect(fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);
});
