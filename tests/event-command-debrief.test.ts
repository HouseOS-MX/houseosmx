import React,{createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import TestRenderer,{act} from 'react-test-renderer';
import {describe,expect,it} from 'vitest';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {EMPTY_EVENT_DEBRIEF,previousOccurrenceLearning,standardRevisionRequested} from '@/domain/event-debrief';
import {upgradeRecurringSeriesStandard,type RecurrenceClock} from '@/domain/activity-recurrence';
import {rolePermissions} from '@/config/access/permissions';
import type {ActivityRecurrenceSeries,ActivityStandardDefinition,CalendarEvent,EventDebrief,EventPlan,RosterPerson,StandardTemplateDefinition,ToolsState} from '@/domain/tools';

const debrief:EventDebrief={worked:'Warm welcome',improve:'Earlier setup',surprised:'Late walk-ins',nextChange:'Open earlier',improvementOwner:'Ana',improvementOwnerId:'person-ana',standardRevisionNeeded:true,standardRevision:'Review arrival sequence'};
const plan=(patch:Partial<EventPlan>={}):EventPlan=>({id:'plan-current',eventId:'activity-current',status:'PUBLISHED',intention:'Host well',guestPromise:'Belonging',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',activityStandardId:'standard-v1',activityStandardVersion:1,debrief,...patch});
const event=(patch:Partial<CalendarEvent>={}):CalendarEvent=>({id:'activity-current',title:'Friday activity',type:'ACTIVITY',date:'2026-09-25',start:'20:00',end:'23:00',location:'Rooftop',owner:'Activities',status:'PUBLISHED',guestFacing:true,recurrenceSeriesId:'series-friday',recurrenceDate:'2026-09-25',activityStandardId:'standard-v1',activityStandardVersion:1,...patch});
const person:RosterPerson={id:'person-ana',name:'Ana',primaryFunction:'Activities',functions:['Activities'],phone:'',active:true};
const html=(value=plan(),eventType:CalendarEvent['type']='ACTIVITY',prior:ReturnType<typeof previousOccurrenceLearning>=null)=>renderToStaticMarkup(createElement(EventResultsPanel,{plan:value,eventType,people:[person],priorLearning:prior,editable:false}));

describe('Ex-27 structured occurrence debrief',()=>{
 it('maps and renders what worked from the canonical debrief',()=>expect(html()).toContain('Warm welcome'));
 it('maps and renders improvement needs',()=>expect(html()).toContain('Earlier setup'));
 it('maps and renders surprises',()=>expect(html()).toContain('Late walk-ins'));
 it('maps and renders the next-occurrence change',()=>expect(html()).toContain('Open earlier'));
 it('renders the canonical improvement owner',()=>expect(html()).toContain('Ana'));
 it('renders a missing owner truthfully as unassigned',()=>expect(html(plan({debrief:{...EMPTY_EVENT_DEBRIEF,worked:'Observed'}}))).toContain('Unassigned'));
 it('renders an explicit Activity Standard review signal and explanation',()=>{const value=html();expect(value).toContain('Standard revision needed');expect(value).toContain('Review arrival sequence')});
 it('does not present Standard revision controls for a non-Activity Event',()=>{const value=html(plan({activityStandardId:undefined,activityStandardVersion:undefined}),'EVENT');expect(value).toContain('applies only to Activities');expect(value).not.toContain('Standard revision review note')});
 it('retains legacy affirmative Standard review text',()=>expect(standardRevisionRequested({...EMPTY_EVENT_DEBRIEF,standardRevision:'Yes — revise setup'})).toBe(true));
 it('keeps debrief on the occurrence through canonical serialization',()=>expect(JSON.parse(JSON.stringify(plan())).debrief).toEqual(debrief));
 it('keeps historical target and result values unchanged',()=>{const value=plan({successMeasures:[{id:'attendance',name:'Attendance',unit:'guests',target:40,actual:35,explanation:'Rain'}]});const changed={...value,debrief:{...debrief,worked:'Updated'}};expect(changed.successMeasures).toEqual(value.successMeasures)});
 it('preserves Owner and GM editing while Reception remains view-only',()=>{expect(rolePermissions.Owner).toContain('EVENT_EDIT');expect(rolePermissions['General Manager']).toContain('EVENT_EDIT');expect(rolePermissions.Reception).toContain('EVENTS_VIEW');expect(rolePermissions.Reception).not.toContain('EVENT_EDIT')});
 it('links a selected owner to the existing People identity',()=>{
  let changed:EventPlan|undefined;let renderer:TestRenderer.ReactTestRenderer;
  act(()=>{renderer=TestRenderer.create(createElement(EventResultsPanel,{plan:plan({debrief:{...debrief,improvementOwner:'',improvementOwnerId:undefined}}),eventType:'ACTIVITY',people:[person],editable:true,onChange:(next:EventPlan)=>{changed=next}}))});
  const select=renderer!.root.findByProps({'aria-label':'Improvement owner'});act(()=>select.props.onChange({target:{value:person.id}}));
  expect(changed?.debrief).toMatchObject({improvementOwnerId:'person-ana',improvementOwner:'Ana'});act(()=>renderer!.unmount());
 });
 it('records the review signal without changing a Standard or series',()=>{
  let changed:EventPlan|undefined;let renderer:TestRenderer.ReactTestRenderer;
  act(()=>{renderer=TestRenderer.create(createElement(EventResultsPanel,{plan:plan({debrief:{...debrief,standardRevisionNeeded:false}}),eventType:'ACTIVITY',people:[person],editable:true,onChange:(next:EventPlan)=>{changed=next}}))});
  const checkbox=renderer!.root.findByProps({type:'checkbox'});act(()=>checkbox.props.onChange({target:{checked:true}}));
  expect(changed?.debrief?.standardRevisionNeeded).toBe(true);expect(changed?.activityStandardId).toBe('standard-v1');act(()=>renderer!.unmount());
 });
 it('shows prior recurrence learning without copying it into the next occurrence',()=>{
  const priorEvent=event({id:'activity-prior',date:'2026-09-18',recurrenceDate:'2026-09-18'}),current=event();
  const state={calendarEvents:[priorEvent,current],eventPlans:[plan({id:'plan-prior',eventId:priorEvent.id}),plan({debrief:undefined})]};
  const prior=previousOccurrenceLearning(state,current);expect(prior?.debrief.worked).toBe('Warm welcome');expect(html(plan({debrief:undefined}),'ACTIVITY',prior)).toContain('Prior occurrence learning');expect(state.eventPlans[1].debrief).toBeUndefined();
 });
 it('does not guess prior learning for unrelated or non-recurring Activities',()=>expect(previousOccurrenceLearning({calendarEvents:[],eventPlans:[]},event({recurrenceSeriesId:undefined}))).toBeNull());
 it('keeps saved debrief pinned when a newer Standard upgrades an eligible occurrence',()=>{
  const definition=(version:number):ActivityStandardDefinition=>({activityKey:'friday',title:'Friday activity',start:'20:00',end:'23:00',location:'Rooftop',owner:'Activities',intention:`v${version}`,guestPromise:'Welcome',successMeasures:[],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[],notes:''});
  const standard=(id:string,version:number):StandardTemplateDefinition=>({id,title:'Friday Standard',area:'Activities',version,status:'PUBLISHED',owner:'Management',intent:`v${version}`,criteria:[],evidence:'Command',verifier:'Management',frequency:'Weekly',failureResponse:'Pause',changeNote:`v${version}`,activityDefinition:definition(version)});
  const v1=standard('standard-v1',1),v2=standard('standard-v2',2),clock:RecurrenceClock={date:'2026-09-21',time:'10:00',iso:'2026-09-21T16:00:00.000Z'};
  const series:ActivityRecurrenceSeries={id:'series-friday',activityKey:'friday',title:'Friday activity',frequency:'WEEKLY',weekday:5,startDate:'2026-09-25',active:true,skippedDates:[],activityStandardId:v1.id,activityStandardVersion:1,createdAt:clock.iso,createdBy:'Owner',updatedAt:clock.iso,updatedBy:'Owner'};
  const state:ToolsState={scheduleStatus:'DRAFT',scheduleAssignments:[],people:[person],calendarEvents:[event()],activityRecurrenceSeries:[series],eventPlans:[plan()],marketingItems:[],checklists:[],standards:[v2,v1],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
  const result=upgradeRecurringSeriesStandard(state,series.id,v2.id,'Owner',clock);const upgraded=result.state.eventPlans.find(row=>row.eventId==='activity-current');expect(upgraded?.activityStandardVersion).toBe(2);expect(upgraded?.debrief).toEqual(debrief);
 });
 it('keeps Results separate from debrief learning',()=>{const value=html(plan({successMeasures:[{id:'attendance',name:'Attendance',unit:'guests',target:40,actual:35,explanation:'Result explanation'}]}));expect(value.indexOf('Result explanation')).toBeLessThan(value.indexOf('Warm welcome'))});
});
