import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {luchaResultsRecoveryFixture,luchaRecoveryEventId,recoveryDebrief} from './fixtures/lucha-results-recovery';
import type {EventPlan} from '@/domain/tools';
const runtime=vi.hoisted(()=>({userId:'synthetic-manager',plan:null as EventPlan|null,refresh:vi.fn()}));
vi.mock('next/navigation',()=>({useParams:()=>({id:'synthetic-lucha-2026-10-20'})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:runtime.userId,displayName:'Synthetic Manager'},profile:{permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:runtime.plan?[runtime.plan]:[],calendarEvents:[]},refreshToolsConfirmed:runtime.refresh})}));
vi.mock('@/components/EventCommandExecution',()=>({EventCommandExecution:()=>null}));
import EventCommandPage from '@/app/operations/events/[id]/page';
let renderer:ReactTestRenderer|undefined,canonical:EventPlan,fetcher:ReturnType<typeof vi.fn>,cache:Map<string,string>;
const payload=()=>({ok:true,revision:3,event:luchaResultsRecoveryFixture().calendarEvents[1],plan:canonical,nightBarRevenue:{state:'UNKNOWN'},canEditDebrief:true,debriefPeople:[{id:'synthetic-owner',name:'Synthetic Manager',active:true,primaryFunction:'Management',functions:[],phone:''}],approvedActions:[],requirements:[],requirementsState:'AVAILABLE',requirementCounts:null,marketing:[],history:[]});
const mount=async()=>act(async()=>{renderer=create(<EventCommandPage/>)});
const field=(label:string)=>renderer!.root.findByProps({'aria-label':label});
const button=(name:string)=>renderer!.root.findAllByType('button').find(b=>b.children.join('')===name)!;
const edit=async(label:string,value:string)=>act(async()=>field(label).props.onChange({target:{value}}));
const text=()=>JSON.stringify(renderer!.toJSON());
const requestBodies=()=>fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH').map(([,init])=>JSON.parse(init!.body as string));
beforeEach(()=>{
 canonical=luchaResultsRecoveryFixture().eventPlans[1];runtime.plan=canonical;runtime.userId='synthetic-manager';runtime.refresh=vi.fn(async()=>{runtime.plan=canonical});cache=new Map();
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{sessionStorage:{getItem:(k:string)=>cache.get(k)??null,setItem:(k:string,v:string)=>cache.set(k,v),removeItem:(k:string)=>cache.delete(k)}});
 fetcher=vi.fn(async(_url:string,init?:RequestInit)=>{if(!init?.method)return Response.json(payload());const body=JSON.parse(init.body as string);canonical=body.results?{...canonical,...body.results}:{...canonical,debrief:body.debrief};return Response.json({ok:true,revision:3,plan:canonical})});vi.stubGlobal('fetch',fetcher);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});

it('names missing provenance, keeps every entered section, and confirms only the corrected canonical save',async()=>{
 await mount();await edit('Average attendance value','24');await edit('Average attendance verification','VERIFIED_MANUAL');await edit('What worked?','Synthetic retained learning');
 await act(async()=>button('Save event results').props.onClick());
 expect(requestBodies()).toEqual([]);expect(text()).toContain('NOT SAVED');expect(text()).toContain('Average attendance');expect(text()).toContain('A verified fact requires a named source or observation method.');
 expect(field('Average attendance value').props.value).toBe(24);expect(field('What worked?').props.value).toBe('Synthetic retained learning');expect(cache.size).toBe(1);
 const link=renderer!.root.findAllByType('a').find(a=>a.props.href==='#event-fact-AVERAGE_ATTENDANCE-source');expect(link).toBeTruthy();
 await edit('Average attendance source','Synthetic count sheet');await act(async()=>button('Save event results').props.onClick());
 expect(canonical.performance!.facts!.AVERAGE_ATTENDANCE!.value).toBe(24);expect(canonical.debrief!.worked).toBe('Synthetic retained learning');expect(text()).toContain('Canonical readback confirmed for 2026-10-20');expect(cache.size).toBe(0);
});
it('shows closeout from saved canonical data even when a complete unsaved debrief is rejected',async()=>{
 await mount();for(const [key,label] of [['worked','What worked?'],['improve','What needs improvement?'],['surprised','What surprised us?'],['nextChange','What should change next time?']] as const)await edit(label,recoveryDebrief[key]);
 await edit('Improvement owner','synthetic-owner');await edit('Average attendance verification','VERIFIED_MANUAL');await act(async()=>button('Save event results').props.onClick());
 const closeout=renderer!.root.findByProps({'aria-label':'Event closeout'});expect(closeout.findAllByType('b').map(b=>b.children.join('')).slice(-2)).toEqual(['Missing','Missing']);expect(canonical.debrief).toBeUndefined();
 expect(text()).toContain('Closeout reflects saved information.');expect(text()).toContain('Unsaved Results or debrief entries');
});
it('explicitly saves only debrief while invalid Results and newer typing remain unsaved and recoverable',async()=>{
 await mount();await edit('Average attendance value','24');await edit('Average attendance verification','VERIFIED_MANUAL');await edit('What worked?','Synthetic valid debrief');
 await act(async()=>button('Save debrief only').props.onClick());
 const body=requestBodies()[0];expect(Object.keys(body)).toEqual(['debrief','expectedPlan']);expect(canonical.performance!.facts).toBeUndefined();expect(canonical.debrief!.worked).toBe('Synthetic valid debrief');
 expect(field('Average attendance value').props.value).toBe(24);expect(text()).toContain('Only debrief was submitted; any Results edits remain unsaved.');expect(cache.size).toBe(1);
 await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(field('Average attendance value').props.value).toBe(24);expect(field('What worked?').props.value).toBe('Synthetic valid debrief');
});
it('explicitly saves only Results without submitting or erasing the debrief draft',async()=>{
 await mount();await edit('Average attendance value','24');await edit('What worked?','Synthetic still unsaved debrief');await act(async()=>button('Save Results only').props.onClick());
 expect(requestBodies()[0].results.debrief).toBeUndefined();expect(canonical.debrief).toBeUndefined();expect(canonical.performance!.facts!.AVERAGE_ATTENDANCE!.value).toBe(24);expect(field('What worked?').props.value).toBe('Synthetic still unsaved debrief');expect(cache.size).toBe(1);expect(text()).toContain('Only Results were submitted');
});
it('points an unconfirmed full-night sales basis to its exact control and retains all typed values',async()=>{
 await mount();await edit('BAR REVENUE FOR THE NIGHT value','1000');await edit('BAR REVENUE FOR THE NIGHT verification','VERIFIED_MANUAL');await edit('BAR REVENUE FOR THE NIGHT source','Synthetic net ledger');await edit('What worked?','Synthetic kept debrief');
 await act(async()=>button('Save event results').props.onClick());expect(requestBodies()).toEqual([]);expect(text()).toContain('Confirm Net finished-order sales.');expect(renderer!.root.findAllByType('a').some(a=>a.props.href==='#event-fact-FULL_NIGHT_BAR_REVENUE-basis')).toBe(true);expect(field('BAR REVENUE FOR THE NIGHT value').props.value).toBe(1000);expect(field('What worked?').props.value).toBe('Synthetic kept debrief');
});
it('keeps newer typing when an earlier debrief-only receipt arrives and clears only acknowledged fields',async()=>{
 let release!:(response:Response)=>void;const pending=new Promise<Response>(resolve=>{release=resolve});
 await mount();await edit('Average attendance value','24');await edit('What worked?','Synthetic submitted learning');
 fetcher.mockImplementationOnce(async(_url:string,init:RequestInit)=>{const body=JSON.parse(init.body as string);canonical={...canonical,debrief:body.debrief};return pending});
 await act(async()=>{button('Save debrief only').props.onClick()});await edit('What worked?','Synthetic newer unsaved learning');await act(async()=>release(Response.json({ok:true,revision:3,plan:canonical})));
 expect(canonical.debrief!.worked).toBe('Synthetic submitted learning');expect(field('What worked?').props.value).toBe('Synthetic newer unsaved learning');expect(field('Average attendance value').props.value).toBe(24);expect(cache.size).toBe(1);expect(text()).toContain('Newer edits remain unsaved');
});
it('does not claim section success when a durable receipt cannot be confirmed by canonical readback',async()=>{
 await mount();await edit('What worked?','Synthetic retained until confirmed');let accepted=false;
 fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method){accepted=true;canonical={...canonical,debrief:JSON.parse(init.body as string).debrief};return Response.json({ok:true,revision:3,plan:canonical})}return accepted?Response.json({ok:false,error:'Synthetic unavailable readback'},{status:503}):Response.json(payload())});
 await act(async()=>button('Save debrief only').props.onClick());expect(text()).toContain('Save accepted, but persistence confirmation is incomplete.');expect(text()).not.toContain('Debrief saved.');expect(field('What worked?').props.value).toBe('Synthetic retained until confirmed');expect(cache.size).toBe(1);
});
it.each([400,401,403,409,503,'network'] as const)('preserves sections and distinguishes rejection from uncertainty for %s',async status=>{
 await mount();await edit('What worked?','Synthetic do not lose');fetcher.mockImplementationOnce(async()=>{if(status==='network')throw Error('Synthetic network loss');return Response.json({ok:false,error:'Synthetic failure '+status},{status})});
 await act(async()=>button('Save debrief only').props.onClick());expect(field('What worked?').props.value).toBe('Synthetic do not lose');expect(cache.size).toBe(1);expect(text()).not.toContain('Debrief saved.');
 expect(text()).toContain(status==='network'||status===503?'Save outcome unconfirmed':'NOT SAVED');
});
