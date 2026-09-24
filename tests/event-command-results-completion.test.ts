import React,{createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {formatMeasureValue,measureActual,measureResultState,measureSourceDescription,measureVariance,updateResultMeasure} from '@/domain/event-execution-plan';
import {rolePermissions} from '@/config/access/permissions';
import {generateRecurringActivities,type RecurrenceClock} from '@/domain/activity-recurrence';
import type {ActivityRecurrenceSeries,ActivityStandardDefinition,EventPlan,EventSuccessMeasure,StandardTemplateDefinition,ToolsState} from '@/domain/tools';

const target=(patch:Partial<EventSuccessMeasure>={}):EventSuccessMeasure=>({id:'attendance',name:'Attendance',unit:'guests',metric:'manual',target:40,actual:35,actualVerification:'VERIFIED_MANUAL',actualSource:'Event lead count',actualActor:'Owner',actualRecordedAt:'2026-09-21T04:00:00.000Z',explanation:'Rain reduced walk-ins',successThreshold:'At least 40',planningAssumptions:'Dry weather',...patch});
const plan=(measures:EventSuccessMeasure[]= [target()]):EventPlan=>({id:'plan',eventId:'event',status:'PUBLISHED',intention:'Belonging',guestPromise:'A welcoming night',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],successMeasures:measures,performance:{participants:35,eventRevenue:12000,guestsInHouse:70,recordedAt:'2026-09-21T04:00:00.000Z',facts:{UNIQUE_EVENT_PARTICIPANTS:{value:35,verification:'VERIFIED_MANUAL',source:'Event lead count',actor:'Owner',recordedAt:'2026-09-21T04:00:00.000Z'},GUESTS_IN_HOUSE:{value:70,verification:'VERIFIED_SOURCE',source:'Cloudbeds in-house population',recordedAt:'2026-09-21T04:00:00.000Z'}}},debrief:{worked:'Team coordination',improve:'Earlier promotion',surprised:'Rain',nextChange:'Covered area',improvementOwner:'Activities',standardRevision:'No'},notes:''});
const html=(value:EventPlan,editable=false)=>renderToStaticMarkup(createElement(EventResultsPanel,{plan:value,editable,onChange:editable?()=>{}:undefined}));

describe('Event Command complete target results',()=>{
 it('shows one target to actual to variance to explanation result row',()=>{const value=html(plan());for(const text of ['Attendance','Target','Actual','Variance','Rain reduced walk-ins'])expect(value).toContain(text)});
 it('classifies a missed numeric target',()=>expect(measureResultState(40,35)).toBe('MISSED'));
 it('classifies an exactly met numeric target',()=>expect(measureResultState(40,40)).toBe('MET'));
 it('classifies an exceeded numeric target',()=>expect(measureResultState(40,41)).toBe('EXCEEDED'));
 it('keeps a missing actual explicitly unknown',()=>{expect(measureResultState(40,undefined)).toBe('UNKNOWN');expect(html(plan([target({actual:undefined})]))).toContain('UNKNOWN')});
 it('marks an actual without a planning target as not comparable',()=>expect(measureResultState(undefined,35)).toBe('NOT_COMPARABLE'));
 it('keeps zero distinct from unknown',()=>{expect(measureResultState(0,0)).toBe('MET');expect(formatMeasureValue(0,'guests')).toBe('0 guests')});
 it('formats currency and signed currency variance truthfully',()=>{expect(formatMeasureValue(12000,'MXN')).toContain('$12,000');expect(formatMeasureValue(500,'MXN',{signed:true})).toContain('+$500')});
 it('formats percentages without changing their meaning',()=>expect(formatMeasureValue(42.25,'%')).toBe('42.3%'));
 it('derives participant actual from the occurrence performance population',()=>expect(measureActual(target({metric:'participants',actual:999}),plan().performance)).toBe(35));
 it('derives participation rate from participants divided by guests in house',()=>expect(measureActual(target({metric:'participationRate'}),plan().performance)).toBe(50));
 it('does not attribute Bar or date revenue automatically',()=>expect(measureSourceDescription(target({metric:'eventRevenue'}))).toContain('No date or Bar revenue is attributed automatically'));
 it('keeps explanation edits on the canonical measure without changing its target',()=>expect(updateResultMeasure(target(),{actual:42,explanation:'Recovered'})).toMatchObject({target:40,actual:42,explanation:'Recovered'}));
 it('keeps result display and debrief distinct',()=>{const value=html(plan());expect(value).toContain('Target results');expect(value).toContain('Structured debrief');expect(value.indexOf('Rain reduced walk-ins')).toBeLessThan(value.indexOf('Team coordination'))});
 it('renders derived actuals as read-only values even for an authorized editor',()=>{const value=html(plan([target({metric:'participants'})]),true);expect(value).toContain('Derived from the verified unique event participants population');expect(value).not.toContain('aria-label="Attendance actual"')});
 it('renders manual actual entry only for authorized editing presentation',()=>{expect(html(plan(),true)).toContain('aria-label="Attendance actual"');expect(html(plan(),false)).not.toContain('aria-label="Attendance actual"')});
 it('preserves Owner and GM edit authority while Reception remains view-only',()=>{expect(rolePermissions.Owner).toContain('EVENT_EDIT');expect(rolePermissions['General Manager']).toContain('EVENT_EDIT');expect(rolePermissions.Reception).toContain('EVENTS_VIEW');expect(rolePermissions.Reception).not.toContain('EVENT_EDIT')});
 it('survives canonical save and refresh serialization',()=>{const value=plan([target({actual:38,explanation:'Saved result'})]);expect(html(JSON.parse(JSON.stringify(value)) as EventPlan)).toBe(html(value))});
 it('calculates actual minus target with positive and negative signs',()=>{expect(measureVariance(40,35)).toBe(-5);expect(measureVariance(40,45)).toBe(5)});
 it('uses the occurrence result target pinned to its Standard version',()=>{
  const definition=(version:number):ActivityStandardDefinition=>({activityKey:'friday',title:'Friday',start:'20:00',end:'23:00',location:'Rooftop',owner:'Activities',intention:`v${version}`,guestPromise:'Welcome',antiStandards:[],decisionRules:[],successMeasures:[target({target:version===1?40:60,actual:undefined,explanation:''})],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],departmentWork:[],notes:''});
  const standard=(id:string,version:number):StandardTemplateDefinition=>({id,title:'Friday Standard',area:'Activities',version,status:'PUBLISHED',owner:'Management',intent:`v${version}`,criteria:[],evidence:'Command',verifier:'Management',frequency:'Weekly',failureResponse:'Pause',changeNote:`v${version}`,activityDefinition:definition(version)});
  const v1=standard('std-v1',1),v2=standard('std-v2',2),clock:RecurrenceClock={date:'2026-09-21',time:'10:00',iso:'2026-09-21T16:00:00.000Z'},series:ActivityRecurrenceSeries={id:'series',activityKey:'friday',title:'Friday',frequency:'WEEKLY',weekday:5,startDate:'2026-09-25',active:true,skippedDates:[],activityStandardId:v1.id,activityStandardVersion:1,createdAt:clock.iso,createdBy:'Owner',updatedAt:clock.iso,updatedBy:'Owner'};
  const state:ToolsState={scheduleStatus:'DRAFT',scheduleAssignments:[],people:[],calendarEvents:[],activityRecurrenceSeries:[series],eventPlans:[],marketingItems:[],checklists:[],standards:[v2,v1],trainingPrograms:[],trainingProgress:[],messageTemplates:[],maintenanceTickets:[],exportHistory:[]};
  const occurrence=generateRecurringActivities(state,series.id,clock).state.eventPlans[0];expect(occurrence.activityStandardVersion).toBe(1);expect(html(occurrence)).toContain('40 guests');expect(html(occurrence)).not.toContain('60 guests');
 });
});
