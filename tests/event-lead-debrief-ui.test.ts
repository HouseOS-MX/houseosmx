import React,{createElement} from 'react';
import TestRenderer,{act} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi,type MockInstance} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import type {AccessProfile} from '@/config/access/permissions';
import {rolePermissions} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import type {EventPlan,RosterPerson} from '@/domain/tools';
const fixture=vi.hoisted(()=>({profile:null as AccessProfile|null,confirmed:vi.fn(),fetch:vi.fn(),pathname:'/operations/events/synthetic'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'lead',displayName:'Synthetic Lead',userCode:'21'},profile:fixture.profile})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:[],people:[],calendarEvents:[]},saveEventPlanConfirmed:fixture.confirmed,refreshToolsConfirmed:vi.fn()})}));
vi.mock('next/navigation',()=>({useParams:()=>({id:'synthetic'}),usePathname:()=>fixture.pathname}));
vi.mock('next/link',()=>({default:({children,...props}:React.AnchorHTMLAttributes<HTMLAnchorElement>)=>createElement('a',props,children)}));
vi.mock('@/components/EventCommandExecution',()=>({EventCommandExecution:()=>null}));
import EventCommandPage from '@/app/operations/events/[id]/page';
import {RouteAccessBoundary} from '@/components/RouteAccessBoundary';
const person:RosterPerson={id:'person',name:'Synthetic Lead',active:true,primaryFunction:'Activities',functions:[],phone:''};
const plan:EventPlan={id:'plan',eventId:'synthetic',status:'PUBLISHED',intention:'',guestPromise:'',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',successMeasures:[{id:'target',name:'Attendance',unit:'people',metric:'manual',target:40,explanation:''}]};
// Full legacy response, not an incomplete progressive-core lookalike.
const payload=(canEditDebrief=true,value=plan)=>({ok:true,revision:1,event:{id:'synthetic',title:'Synthetic Event',type:'EVENT',owner:person.name,status:'PUBLISHED',date:'2026-09-25',start:'20:00',end:'22:00',location:'Test'},plan:value,nightBarRevenue:{state:'UNKNOWN',basis:'NET_FINISHED_ORDER_SALES',serviceDate:'2026-09-25',explanation:'Synthetic canonical report unavailable'},canEditDebrief,debriefPeople:[person],approvedActions:[],requirements:[],requirementsState:'AVAILABLE',history:[],marketing:[],requirementCounts:{open:0,critical:0,high:0,waitingVerification:0}});
let renderer:TestRenderer.ReactTestRenderer;
const text=()=>JSON.stringify(renderer.toJSON());
const button=()=>renderer.root.findAllByType('button').find(row=>['Save event debrief','Save event results'].includes(row.props.children));
async function mount(){await act(async()=>{renderer=TestRenderer.create(createElement(EventCommandPage))})}
const realDigest=crypto.subtle.digest.bind(crypto.subtle);
let hashGates:Array<()=>void>=[],hashSpy:MockInstance<typeof crypto.subtle.digest>;
// A void click does not await SHA-256, dispatch, canonical readback or feedback.
// Hold every real hash until this bounded wait explicitly advances the save.
async function submit(message:string){
 await act(async()=>{button()!.props.onClick()});expect(text()).toContain('Saving…');expect(fixture.fetch.mock.calls.filter(([,init]:any[])=>init?.method==='PATCH')).toHaveLength(0);
 await vi.waitFor(async()=>{await act(async()=>{hashGates.splice(0).forEach(release=>release())});expect(text()).toContain(message);expect(text()).not.toContain('Saving…');expect(renderer.root.findAllByType('button').some(row=>row.props.children==='Checking…')).toBe(false);});
 expect(fixture.fetch.mock.calls.filter(([,init]:any[])=>init?.method==='PATCH')).toHaveLength(1);
}

beforeEach(()=>{vi.resetAllMocks();hashGates=[];hashSpy=vi.spyOn(crypto.subtle,'digest').mockImplementation(async(...args)=>{await new Promise<void>(resolve=>hashGates.push(resolve));return realDigest(...args)});fixture.profile={id:'lead',label:'lead',mode:'USER',permissions:[],properties:['8335835769864192']};fixture.pathname='/operations/events/synthetic';fixture.fetch.mockImplementation(()=>Promise.resolve(Response.json(payload())));vi.stubGlobal('fetch',fixture.fetch);vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const cache=new Map<string,string>();vi.stubGlobal('window',{sessionStorage:{getItem:(key:string)=>cache.get(key)??null,setItem:(key:string,value:string)=>cache.set(key,value),removeItem:(key:string)=>cache.delete(key)}})});
afterEach(async()=>{await act(async()=>{hashGates.splice(0).forEach(release=>release())});hashSpy.mockRestore();vi.unstubAllGlobals();});

describe('C assigned lead Event Command controls and feedback',()=>{
 it('allows the specific command through the boundary without granting Events navigation',()=>{const content=createElement(RouteAccessBoundary,null,createElement('p',null,'Command'));expect(renderToStaticMarkup(content)).toContain('Command');fixture.pathname='/operations/events';expect(renderToStaticMarkup(content)).toContain('Access restricted')});
 it('keeps property denial in the page boundary',()=>{fixture.profile!.properties=[];expect(renderToStaticMarkup(createElement(RouteAccessBoundary,null,'Command'))).toContain('Access restricted')});
 it('allows debrief fields but leaves target Results read only',async()=>{await mount();expect(renderer.root.findByProps({'aria-label':'What worked?'}).type).toBe('textarea');expect(renderer.root.findAllByProps({'aria-label':'Attendance actual'})).toHaveLength(0);expect(button()?.props.children).toBe('Save event debrief');act(()=>renderer.unmount())});
 it('saves to the event command API and renders the returned canonical plan',async()=>{
  await mount();act(()=>renderer.root.findByProps({'aria-label':'What worked?'}).props.onChange({target:{value:'Saved learning'}}));
  const debrief=renderer.root.findByProps({'aria-label':'What worked?'}).props.value;
  const saved={...plan,debrief:{worked:debrief,improve:'',surprised:'',nextChange:'',improvementOwner:'',standardRevision:''}};
  fixture.fetch.mockResolvedValueOnce(Response.json({ok:true,revision:1,plan:saved})).mockResolvedValueOnce(Response.json({ok:true,revision:1,event:payload().event,plan:saved}));await submit("Debrief saved.");
  expect(fixture.confirmed).not.toHaveBeenCalled();expect(fixture.fetch.mock.lastCall?.[0]).toBe('/api/events/synthetic/command?view=save-confirmation');
  const request=fixture.fetch.mock.calls.find(([,init]:any[])=>init?.method==='PATCH')?.[1];expect(request.method).toBe('PATCH');expect(JSON.parse(request.body)).toMatchObject({requestId:expect.any(String),occurrenceDate:'2026-09-25',debrief:{worked:'Saved learning'},expectedPlan:plan});expect(fixture.fetch.mock.calls.filter(([,init]:any[])=>init?.method==='PATCH')).toHaveLength(1);
  expect(text()).toContain('Debrief saved.');expect(renderer.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Saved learning');
  act(()=>renderer.unmount());fixture.fetch.mockResolvedValueOnce(Response.json(payload(true,saved)));await mount();expect(renderer.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Saved learning');act(()=>renderer.unmount());
 });
 it.each([403,409,503])('shows a rejected %s save and retains the entered debrief without success feedback',async status=>{await mount();act(()=>renderer.root.findByProps({'aria-label':'What worked?'}).props.onChange({target:{value:'Keep my entry'}}));fixture.fetch.mockResolvedValueOnce(Response.json({ok:false,error:'Nothing was saved.'},{status}));await submit("Nothing was saved.");expect(text()).toContain('Nothing was saved.');expect(text()).not.toContain('Debrief saved.');expect(renderer.root.findByProps({'aria-label':'What worked?'}).props.value).toBe('Keep my entry');act(()=>renderer.unmount())});
 it('keeps an equivalent unassigned viewer read only',async()=>{fixture.fetch.mockResolvedValueOnce(Response.json(payload(false)));await mount();expect(button()).toBeUndefined();expect(renderer.root.findAllByProps({'aria-label':'What worked?'})).toHaveLength(0);act(()=>renderer.unmount())});
 it('retains Owner Results authority through the scoped command save',async()=>{fixture.profile!.permissions=expandPermissionCompatibility(rolePermissions.Owner);await mount();expect(button()?.props.children).toBe('Save event results');act(()=>renderer.root.findByProps({'aria-label':'Attendance actual'}).props.onChange({target:{value:'12'}}));const saved={...plan,successMeasures:plan.successMeasures!.map(row=>({...row,actual:12}))};fixture.fetch.mockResolvedValueOnce(Response.json({ok:true,revision:1,plan:saved})).mockResolvedValueOnce(Response.json({ok:true,revision:1,event:payload().event,plan:saved}));await submit("Results saved.");expect(fixture.confirmed).not.toHaveBeenCalled();expect(fixture.fetch).toHaveBeenCalledTimes(3);const request=fixture.fetch.mock.calls.find(([,init]:any[])=>init?.method==='PATCH')?.[1];expect(JSON.parse(request.body)).toMatchObject({requestId:expect.any(String),occurrenceDate:'2026-09-25',results:{successMeasures:saved.successMeasures},expectedResults:{successMeasures:plan.successMeasures}});expect(fixture.fetch.mock.lastCall?.[0]).toBe('/api/events/synthetic/command?view=save-confirmation');expect(text()).toContain('Results saved.');act(()=>renderer.unmount())});
});
