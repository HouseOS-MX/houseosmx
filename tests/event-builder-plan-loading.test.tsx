import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import EventBuilder from '@/app/tools/events/page';
import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';
import {saveRecurringSeries} from '@/domain/activity-recurrence';
import {boundaryClock,recurrenceSeries,recurrenceState} from './fixtures/recurring-activity';

const mocks=vi.hoisted(()=>({runtime:{} as any,query:new URLSearchParams(),profile:{permissions:'ALL'}}));
vi.mock('next/navigation',()=>({useSearchParams:()=>mocks.query,useRouter:()=>({replace:vi.fn()})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile,user:{id:'local-owner',displayName:'Local Owner'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>mocks.runtime}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/Wave2EventControlsBridge',()=>({Wave2EventControlsBridge:()=>null}));
vi.mock('@/components/EventLeadIdentityAssignment',()=>({EventLeadIdentityAssignment:()=>null}));

const event:CalendarEvent={id:'local-published-event',title:'Local published Event',date:'2026-10-23',type:'EVENT',status:'PUBLISHED',start:'19:00',end:'23:00',owner:'Management',location:'Local',promise:'Calendar promise retained',guestFacing:true};
const plan:EventPlan={id:'local-original-plan',eventId:event.id,status:'PUBLISHED',intention:'Original saved preparation',guestPromise:'Original saved promise',experienceStandards:['Original guest standard'],antiStandards:['Original exclusion'],decisionRules:['Original decision'],dependencies:['Original dependency'],contingencies:['Original contingency'],contentCapture:['Original capture'],closeConditions:['Original close'],notes:'Original planning note',debrief:{worked:'Historical debrief remains on the original plan',improve:'',surprised:'',nextChange:'',improvementOwner:'',standardRevision:''}};
const state=(withEvent=true,withPlan=true):ToolsState=>({scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{},people:[],calendarEvents:withEvent?[structuredClone(event)]:[],activityRecurrenceSeries:[],eventPlans:withPlan?[structuredClone(plan)]:[],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
let renderer:ReactTestRenderer|undefined;
const render=async()=>{await act(async()=>{renderer=create(<EventBuilder/>)});};
const update=async()=>{await act(async()=>renderer!.update(<EventBuilder/>));};
const text=()=>JSON.stringify(renderer!.toJSON());
const intention=()=>renderer!.root.findByProps({'aria-label':'Intention'});

beforeEach(()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 mocks.query=new URLSearchParams('event='+event.id);
 mocks.runtime={state:state(),sync:{status:'SYNCED',revision:12},saveEventPlanConfirmed:vi.fn(),saveStandardConfirmed:vi.fn(),generateMarketingForEvent:vi.fn(),applyActivityStandardToEvent:vi.fn(),cloneStandardVersion:vi.fn()};
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});

describe('Canonical Event brief loading and missing-plan truth',()=>{
 it('keeps the first confirmed plan save feedback visible and clears it on a different Event selection',async()=>{
  mocks.runtime.state=state(true,false);await render();
  mocks.runtime.saveEventPlanConfirmed.mockImplementation(async(next:EventPlan)=>{mocks.runtime.state={...mocks.runtime.state,eventPlans:[structuredClone(next)]};return structuredClone(next)});
  await act(async()=>intention().props.onChange({target:{value:'First saved preparation'}}));
  const save=renderer!.root.findAllByType('button').find(row=>row.children.join('')==='Save draft')!;
  await act(async()=>save.props.onClick());
  expect(text()).toContain('Event plan saved to shared state.');
  expect(mocks.runtime.saveEventPlanConfirmed).toHaveBeenCalledTimes(1);
  expect(mocks.runtime.state.eventPlans[0].intention).toBe('First saved preparation');
  const other={...event,id:'local-another-event',title:'Another synthetic Event'};
  mocks.runtime.state={...mocks.runtime.state,calendarEvents:[event,other]};await update();
  await act(async()=>renderer!.root.findByProps({'aria-label':'Event occurrence'}).props.onChange({target:{value:other.id}}));
  expect(text()).not.toContain('Event plan saved to shared state.');
  expect(intention().props.value).toBe('');
 });
 it('loads the existing published plan after delayed Tools hydration without a selection change',async()=>{
  mocks.runtime.state=state(false,false);mocks.runtime.sync.status='LOADING';await render();
  mocks.runtime.state=state();mocks.runtime.sync.status='SYNCED';await update();
  expect(intention().props.value).toBe(plan.intention);
  expect(text()).toContain('PUBLISHED');
  expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
 });
 it('loads a plan that arrives after its Event while preserving original IDs and history',async()=>{
  mocks.runtime.state=state(true,false);await render();
  mocks.runtime.state=state();await update();
  expect(intention().props.value).toBe(plan.intention);
  expect(mocks.runtime.state.eventPlans[0]).toEqual(plan);
  expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
 });
 it('distinguishes a published Calendar entry with no saved plan from a stored draft or verified linkage',async()=>{
  mocks.runtime.state=state(true,false);const before=JSON.stringify(mocks.runtime.state);await render();
  expect(text()).toContain('No saved Event Plan');
  expect(text()).toContain('UNSAVED PLAN');
  expect(renderer!.root.findAllByType('span').filter(row=>row.props.className?.includes('tool-status')).map(row=>row.children.join(''))).not.toContain('DRAFT');
  expect(renderer!.root.findAllByType('span').some(row=>row.children.join('').toLowerCase()==='linked')).toBe(false);
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);
  expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
 });
 it('does not overwrite an operator edit when the same saved plan is refreshed in the background',async()=>{
  await render();await act(async()=>intention().props.onChange({target:{value:'Unsaved local preparation'}}));
  mocks.runtime.state={...state(),eventPlans:[{...plan,notes:'A newer unrelated planning note'}]};await update();
  expect(intention().props.value).toBe('Unsaved local preparation');
  expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
 });
 it('reopens the same saved plan with its preparation and published state intact',async()=>{
  const before=JSON.stringify(mocks.runtime.state);await render();await act(async()=>renderer!.unmount());renderer=undefined;await render();
  expect(intention().props.value).toBe(plan.intention);expect(text()).toContain('PUBLISHED');
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);
 });
});


describe('Plan loading preservation at the Calendar boundary',()=>{
 it.each(['LOADING','OFFLINE','CONFLICT','SAVING','RESTRICTED'])('keeps the consequence badge honest for %s and loads the original plan after recovery',async(status)=>{
  mocks.runtime.state=state(true,false);mocks.runtime.sync.status=status;await render();
  const badge=()=>renderer!.root.findAllByProps({className:'row'}).find(row=>row.findAllByType('b').some(name=>name.children.join('')==='Event Command'))!.findByType('span').children.join('');
  expect(badge()).not.toContain('No saved plan');expect(badge().toLowerCase()).toContain(status.toLowerCase());
  mocks.runtime.state=state();mocks.runtime.sync.status='SYNCED';const before=JSON.stringify(mocks.runtime.state);await update();
  expect(badge()).toBe('Plan published');expect(intention().props.value).toBe(plan.intention);
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
 });
 it.each(['LOADING','OFFLINE'])('qualifies a retained saved plan while preserving unsaved edits across %s recovery',async(status)=>{
  await render();await act(async()=>intention().props.onChange({target:{value:'Unsaved preparation'}}));
  const before=JSON.stringify(mocks.runtime.state);mocks.runtime.sync.status=status;await update();
  const badge=()=>renderer!.root.findAllByProps({className:'row'}).find(row=>row.findAllByType('b').some(name=>name.children.join('')==='Event Command'))!.findByType('span').children.join('');
  expect(badge()).toContain('Plan published');expect(badge()).toContain('retained');expect(badge()).toContain(status.toLowerCase());
  expect(intention().props.value).toBe('Unsaved preparation');expect(text()).toContain('RETAINED');
  mocks.runtime.sync.status='SYNCED';await update();expect(badge()).toBe('Plan published');expect(intention().props.value).toBe('Unsaved preparation');
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
 });
 it('retains edits made while the first saved plan is being confirmed',async()=>{
  mocks.runtime.state=state(true,false);let finish!:(plan:EventPlan)=>void;
  mocks.runtime.saveEventPlanConfirmed.mockImplementation(()=>new Promise<EventPlan>(resolve=>{finish=resolve}));
  await render();await act(async()=>intention().props.onChange({target:{value:'Submitted preparation'}}));
  await act(async()=>{renderer!.root.findAllByType('button').find(row=>row.children.join('')==='Save draft')!.props.onClick()});
  const submitted=mocks.runtime.saveEventPlanConfirmed.mock.calls[0][0];
  await act(async()=>intention().props.onChange({target:{value:'Later unsaved preparation'}}));
  mocks.runtime.state={...state(true,false),eventPlans:[submitted]};await update();
  expect(intention().props.value).toBe('Later unsaved preparation');
  await act(async()=>finish(submitted));
  expect(intention().props.value).toBe('Later unsaved preparation');
 });
 it('separates the saved historical occurrence pin from a newer working Standard revision without rewriting either',async()=>{
  const historical=saveRecurringSeries(recurrenceState(),recurrenceSeries(),boundaryClock()).state;
  const pinned=historical.standards[0];historical.standards.push({...structuredClone(pinned),id:'local-draft-v4',version:4,status:'DRAFT'});
  mocks.runtime.state=historical;mocks.query=new URLSearchParams('event=ACT-rec-weekly-music-2026-10-03');
  const before=JSON.stringify(historical);await render();
  expect(text()).toContain('Saved occurrence plan: ');expect(text()).toContain('Standard v');expect(text()).toContain('Open the saved occurrence brief and debrief');
  expect(renderer!.root.findAllByType('a').find(row=>row.children.join('')==='Open the saved occurrence brief and debrief')!.props.href).toBe('/operations/events/ACT-rec-weekly-music-2026-10-03');
  expect(JSON.stringify(mocks.runtime.state)).toBe(before);expect(mocks.runtime.saveStandardConfirmed).not.toHaveBeenCalled();
 });
 it('keeps unsaved preparation if another user creates the canonical plan while this form is open',async()=>{
  mocks.runtime.state=state(true,false);await render();
  await act(async()=>intention().props.onChange({target:{value:'Preparation not yet saved'}}));
  mocks.runtime.state=state();await update();
  expect(intention().props.value).toBe('Preparation not yet saved');
  expect(text()).toContain('Your unsaved fields are retained');
  expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
 });
 it('does not label unavailable or still-loading source data as a confirmed missing plan',async()=>{
  mocks.runtime.state=state(true,false);mocks.runtime.sync.status='LOADING';await render();
  expect(text()).toContain('LOADING PLAN');expect(text()).not.toContain('No saved Event Plan is linked');
  mocks.runtime.sync.status='OFFLINE';await update();
  expect(text()).toContain('PLAN UNAVAILABLE');expect(text()).not.toContain('No saved Event Plan is linked');
 });
});

