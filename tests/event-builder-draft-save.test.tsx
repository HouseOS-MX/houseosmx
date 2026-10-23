import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import EventBuilder from '@/app/tools/events/page';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {preserveHumanAttribution} from '@/server/human-attribution-writer';
import type {AccessProfile} from '@/config/access/permissions';
import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';

const mocks=vi.hoisted(()=>({runtime:{} as any,query:new URLSearchParams(),profile:null as AccessProfile|null,replace:vi.fn()}));
vi.mock('next/navigation',()=>({useSearchParams:()=>mocks.query,useRouter:()=>({replace:mocks.replace})}));
vi.mock('next/link',()=>({default:({href,children,...rest}:any)=><a href={href} {...rest}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:mocks.profile})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>mocks.runtime}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/Wave2EventControlsBridge',()=>({Wave2EventControlsBridge:()=>null}));
vi.mock('@/components/EventLeadIdentityAssignment',()=>({EventLeadIdentityAssignment:()=>null}));

const event:CalendarEvent={id:'local-event',title:'Local synthetic Event',date:'2026-08-14',type:'EVENT',status:'PUBLISHED',start:'19:00',end:'23:00',location:'Local',owner:'Management',guestFacing:true};
const plan:EventPlan={id:'local-plan',eventId:event.id,status:'PUBLISHED',intention:'Saved intention',guestPromise:'Saved guest promise',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'Saved notes'};
const excluded={id:'local-excluded',department:'Operations' as const,task:'Historical excluded action',status:'OPEN' as const,executionRequired:false};
const state=():ToolsState=>({scheduleStatus:'DRAFT',scheduleAssignments:[],schedulePublications:{},people:[],calendarEvents:[structuredClone(event)],activityRecurrenceSeries:[],eventPlans:[structuredClone(plan)],marketingItems:[],checklists:[],standards:[],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]});
let renderer:ReactTestRenderer|undefined;
const render=async()=>{await act(async()=>{renderer=create(<EventBuilder/>)});};
const refresh=async()=>{await act(async()=>renderer!.update(<EventBuilder/>));};
const button=(name:string)=>renderer!.root.findAllByType('button').find(row=>row.children.join('')===name)!;
const intention=()=>renderer!.root.findByProps({'aria-label':'Intention'});
const text=()=>JSON.stringify(renderer!.toJSON());
const changeIntention=async(value='Unsaved intention')=>{await act(async()=>intention().props.onChange({target:{value}}));};
const save=async()=>{await act(async()=>button('Save draft').props.onClick());};
const actionInput=(placeholder:string)=>renderer!.root.findByProps({placeholder});
const seedExclusion=()=>{mocks.runtime.state.eventPlans[0]={...plan,departmentWork:[structuredClone(excluded)]};};
beforeEach(()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 mocks.query=new URLSearchParams('event=local-event');mocks.profile={id:'local-gm',label:'General Manager',mode:'USER',properties:['8335835769864192'],permissions:['TOOLS','TOOLS_EVENT_BUILDER','EVENT_EDIT','EVENT_PUBLISH']};
 mocks.runtime={state:state(),saveEventPlanConfirmed:vi.fn(async(next:EventPlan,expected:EventPlan|undefined)=>{
  const before=mocks.runtime.state,current=before.eventPlans.find((row:EventPlan)=>row.eventId===next.eventId);
  if(JSON.stringify(current)!==JSON.stringify(expected))throw Error('Event plan changed. Reload and review before saving; nothing was overwritten.');
  const after=preserveHumanAttribution(before,{...before,eventPlans:before.eventPlans.map((row:EventPlan)=>row.id===next.id?next:row)}) as ToolsState;
  const denied=sharedToolsDenial(before,after,mocks.profile!,{id:'local-gm',displayName:'Local GM',userCode:'82'});
  if(denied)throw Error(denied);
  mocks.runtime.state=JSON.parse(JSON.stringify(after));
  return mocks.runtime.state.eventPlans.find((row:EventPlan)=>row.id===next.id);
 }),generateMarketingForEvent:vi.fn(),saveStandardConfirmed:vi.fn(),cloneStandardVersion:vi.fn()};
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals();});

describe('Event Builder draft save and exclusion governance',()=>{
 it('saves an Event brief while another unchanged Activity has a JSONB-ordered attributed historical exclusion',async()=>{
  const actor={actorUserId:'local-original',actorName:'Local historical actor',actorUserCode:'83',actorRole:'Owner'};
  const historicalAction={...excluded,humanAttribution:{updated:actor},executionRequired:false};
  // JSONB puts the 16-character metadata key before executionRequired (17).
  delete (historicalAction as any).executionRequired;
  historicalAction.executionRequired=false;
  const otherEvent={...event,id:'local-other-activity',type:'ACTIVITY' as const};
  const otherPlan={...plan,id:'local-other-plan',eventId:otherEvent.id,departmentWork:[historicalAction]};
  mocks.runtime.state={...mocks.runtime.state,calendarEvents:[event,otherEvent],eventPlans:[plan,otherPlan]};
  const submitted={...mocks.runtime.state,eventPlans:[{...plan,intention:'Unsaved intention'},otherPlan]};
  expect(sharedToolsDenial(mocks.runtime.state,preserveHumanAttribution(mocks.runtime.state,submitted),mocks.profile!,{id:'local-gm',displayName:'Local GM',userCode:'82'})).toBeNull();
  await render();await changeIntention();await save();
  expect(text()).toContain('Event plan saved to shared state.');
  expect(mocks.runtime.state.eventPlans[0].intention).toBe('Unsaved intention');
  expect(mocks.runtime.state.eventPlans[1]).toEqual(otherPlan);
  expect(mocks.runtime.state.eventPlans[1].departmentWork[0].humanAttribution.updated).toEqual(actor);
 });
 it('saves unrelated brief edits with an unchanged historical exclusion and preserves published history',async()=>{
  seedExclusion();await render();await changeIntention();await save();
  expect(mocks.runtime.saveEventPlanConfirmed).toHaveBeenCalledTimes(1);
  expect(mocks.runtime.state.eventPlans[0]).toMatchObject({intention:'Unsaved intention',status:'PUBLISHED',departmentWork:[excluded]});
  expect(mocks.runtime.state.calendarEvents).toEqual([event]);expect(text()).toContain('saved to shared state');
 });
 it('saves an unrelated brief edit on the observed empty-action plan shape and survives independent reload',async()=>{
  await render();await changeIntention('Persisted intention');await save();await refresh();
  await act(async()=>renderer!.unmount());renderer=undefined;await render();
  expect(intention().props.value).toBe('Persisted intention');expect(mocks.runtime.state.eventPlans[0].departmentWork).toBeUndefined();
 });
 it('rejects a newly excluded action without a reason and retains all unsaved values across passive refresh',async()=>{
  await render();await changeIntention();await act(async()=>button('Add departmental action').props.onClick());
  await act(async()=>actionInput('Describe the action to complete').props.onChange({target:{value:'Local new excluded action'}}));
  const executionToggle=renderer!.root.findAllByType('input').find(row=>row.props.type==='checkbox'&&row.props.checked===true)!;
  await act(async()=>executionToggle.props.onChange({target:{checked:false}}));await save();
  expect(text()).toContain('Non-execution actions require an explicit exclusion reason.');expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
  mocks.runtime.state=structuredClone(mocks.runtime.state);mocks.query=new URLSearchParams('event=local-event');await refresh();
  expect(intention().props.value).toBe('Unsaved intention');expect(actionInput('Describe the action to complete').props.value).toBe('Local new excluded action');
  expect(actionInput('Why is this approved item not executable?').props.value).toBe('');expect(mocks.runtime.state.eventPlans[0]).toEqual(plan);
 });
 it('requires a reason when the operator actually edits a legacy excluded action',async()=>{
  seedExclusion();await render();await changeIntention();await act(async()=>actionInput('Describe the action to complete').props.onChange({target:{value:'Changed excluded action'}}));await save();
  expect(text()).toContain('Non-execution actions require an explicit exclusion reason.');expect(intention().props.value).toBe('Unsaved intention');expect(actionInput('Describe the action to complete').props.value).toBe('Changed excluded action');expect(mocks.runtime.saveEventPlanConfirmed).not.toHaveBeenCalled();
 });
 it('saves a deliberately excluded action with the operator-provided reason',async()=>{
  seedExclusion();await render();await act(async()=>actionInput('Why is this approved item not executable?').props.onChange({target:{value:'Synthetic action is outside this isolated occurrence scope'}}));await save();await refresh();
  expect(mocks.runtime.state.eventPlans[0].departmentWork[0].executionExclusionReason).toBe('Synthetic action is outside this isolated occurrence scope');expect(text()).toContain('saved to shared state');
 });
 it('retains unsaved brief text and a visible error when persistence rejects the save',async()=>{
  mocks.runtime.saveEventPlanConfirmed.mockRejectedValue(Error('Synthetic server validation rejection'));await render();await changeIntention();await save();
  mocks.runtime.state=structuredClone(mocks.runtime.state);await refresh();
  expect(intention().props.value).toBe('Unsaved intention');expect(text()).toContain('Synthetic server validation rejection');expect(text()).not.toContain('saved to shared state');expect(mocks.runtime.state.eventPlans[0]).toEqual(plan);
 });
 it('retains local edits and rejects a stale baseline rather than overwriting remote changes',async()=>{
  await render();await changeIntention();mocks.runtime.state={...mocks.runtime.state,eventPlans:[{...plan,notes:'Remote saved note'}]};await refresh();await save();
  expect(intention().props.value).toBe('Unsaved intention');expect(text()).toContain('Event plan changed');expect(mocks.runtime.state.eventPlans[0].notes).toBe('Remote saved note');
 });
 it('does not grant published-plan editing to a user without Event publication authority',async()=>{
  mocks.profile={...mocks.profile!,permissions:['TOOLS','TOOLS_EVENT_BUILDER','EVENT_EDIT']};await render();expect(button('Save draft')).toBeUndefined();expect(intention().props.readOnly).toBe(true);
 });
});
