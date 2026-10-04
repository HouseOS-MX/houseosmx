import * as React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {executionPlanError} from '@/domain/event-execution-plan';
import {recurringPlanFromStandard} from '@/domain/activity-recurrence';
import type {AccessProfile} from '@/config/access/permissions';
import type {ToolsState} from '@/domain/tools';
import {recurrenceState} from './fixtures/recurring-activity';

const owner:AccessProfile={id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'};
const actor={id:'owner',displayName:'Owner',userCode:'01'};
const mocks=vi.hoisted(()=>({state:null as ToolsState|null,commit:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:owner,user:actor})}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:()=>({state:mocks.state,sync:{status:'SYNCED',revision:1,pendingOffline:false},commit:mocks.commit})}));
let api:ReturnType<typeof useToolsRuntime>,renderer:ReactTestRenderer|undefined,before:ToolsState;
function Probe(){api=useToolsRuntime();return null;}
const clone=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
function draftState():ToolsState{
 const state=recurrenceState(),v3=state.standards[0],v5=clone(v3);
 v5.id='standard-v5';v5.version=5;
 v5.activityDefinition!.departmentWork.push({id:'blank',task:'',department:'Operations',status:'OPEN'});
 state.standards.push(v5);
 state.calendarEvents.push({id:'current',title:'Weekly music',type:'ACTIVITY',date:'2026-10-03',start:'20:00',end:'23:00',location:'Bar',owner:'Activities',status:'DRAFT',guestFacing:true,activityStandardId:v3.id,activityStandardVersion:3});
 state.calendarEvents.push({...state.calendarEvents[0],id:'history',date:'2026-09-25',status:'PUBLISHED'});
 state.eventPlans.push(recurringPlanFromStandard('history',v3));
 return state;
}
beforeEach(async()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);before=draftState();mocks.state=clone(before);
 mocks.commit.mockImplementation(async(update:(state:ToolsState)=>ToolsState)=>{const next=update(mocks.state!);const error=sharedToolsDenial(mocks.state,next,owner,actor);if(error)throw new Error(error);mocks.state=clone(next);return next;});
 await act(async()=>{renderer=create(React.createElement(ToolsRuntimeProvider,null,React.createElement(Probe)));});
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;mocks.commit.mockReset();vi.unstubAllGlobals();});
const apply=()=>api.applyActivityStandardToEvent('current','standard-v5');

describe('Apply an existing published Activity Standard to an existing draft',()=>{
 it('inherits the exact published legacy actions and target definitions without changing v5 or history',async()=>{
  await apply();const plan=mocks.state!.eventPlans.find(row=>row.eventId==='current')!;
  expect(executionPlanError(plan)).toBe('Non-execution actions require an explicit exclusion reason.');
  expect(sharedToolsDenial(before,mocks.state,owner,actor)).toBeNull();
  expect(plan).toEqual(recurringPlanFromStandard('current',before.standards[1]));
  expect(mocks.state!.standards).toEqual(before.standards);expect(mocks.state!.calendarEvents).toHaveLength(2);
  expect(mocks.state!.calendarEvents.find(row=>row.id==='history')).toEqual(before.calendarEvents[1]);
  expect(mocks.state!.eventPlans.find(row=>row.eventId==='history')).toEqual(before.eventPlans[0]);
  expect(mocks.state!.activityRecurrenceSeries).toEqual(before.activityRecurrenceSeries);
  expect(mocks.state!.calendarEvents[0]).toMatchObject({id:'current',status:'PUBLISHED',activityStandardId:'standard-v5',activityStandardVersion:5});
 });
 it('remaps action dependencies to the occurrence IDs',async()=>{await apply();const rows=mocks.state!.eventPlans.find(row=>row.eventId==='current')!.departmentWork!;expect(rows[1].dependencyIds).toEqual([rows[0].id]);});
 it('reapplying does not duplicate Events, Standards, plans or marketing',async()=>{await apply();const once=clone(mocks.state);await apply();expect(mocks.state).toEqual(once);});
 it('does not inherit exceptions into a second plan for the same occurrence',async()=>{await apply();const prior=clone(mocks.state!),next=clone(prior);const duplicate=recurringPlanFromStandard('current',next.standards[1]);next.eventPlans.find(row=>row.eventId==='current')!.id='existing-plan';prior.eventPlans.find(row=>row.eventId==='current')!.id='existing-plan';next.eventPlans.push(duplicate);expect(sharedToolsDenial(prior,next,owner,actor)).not.toBeNull();});
 it('retains existing execution observations, blocked reasons, results and debrief',async()=>{
  const previous=recurringPlanFromStandard('current',before.standards[0]);previous.status='DRAFT';
  previous.departmentWork![1]={...previous.departmentWork![1],status:'BLOCKED',blockedReason:'Awaiting host',observation:'Reported',observedBy:'Owner',observedAt:'2026-10-03T16:00:00Z'};
  previous.performance={participants:20};previous.debrief={summary:'Keep the recorded summary'} as never;
  mocks.state!.eventPlans.push(previous);await apply();const plan=mocks.state!.eventPlans.find(row=>row.eventId==='current')!;
  expect(plan.departmentWork![1]).toMatchObject(previous.departmentWork![1]);expect(plan.performance).toMatchObject({participants:20});expect(plan.debrief).toEqual(previous.debrief);
 });
 it.each(['EVENT_EDIT','EVENT_PUBLISH','TOOLS_MARKETING'] as const)('keeps %s authority required',async permission=>{await apply();const permissions=['EVENT_EDIT','EVENT_PUBLISH','TOOLS_MARKETING'].filter(row=>row!==permission) as AccessProfile['permissions'];expect(sharedToolsDenial(before,mocks.state,{...owner,permissions},actor)).toContain(permission);});
 it.each(['excluded task','new exclusion','blank action','target','plan pin','date','recurrence','standard content','standard unpublished','wrong family'] as const)('rejects forged %s instead of bypassing validation',async kind=>{
  await apply();const next=clone(mocks.state!),plan=next.eventPlans.find(row=>row.eventId==='current')!,standard=next.standards[1];
  if(kind==='excluded task')plan.departmentWork![0].task='Unapproved task';
  if(kind==='new exclusion')plan.departmentWork![1].executionRequired=false;
  if(kind==='blank action')plan.departmentWork!.push({id:'forged',task:'',department:'Operations',status:'OPEN'});
  if(kind==='target')plan.successMeasures![0].target=999;
  if(kind==='plan pin')plan.activityStandardVersion=6;
  if(kind==='date')next.calendarEvents[0].date='2026-10-04';
  if(kind==='recurrence')next.calendarEvents[0].recurrenceSeriesId='forged';
  if(kind==='standard content')standard.activityDefinition!.intention='Client-forged definition';
  if(kind==='standard unpublished'){before.standards[1].status='DRAFT';standard.status='DRAFT';}
  if(kind==='wrong family'){before.standards[1].activityDefinition!.activityKey='another-activity';standard.activityDefinition!.activityKey='another-activity';}
  expect(sharedToolsDenial(before,next,owner,actor)).not.toBeNull();
 });
});
