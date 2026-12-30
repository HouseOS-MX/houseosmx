import {describe,expect,it} from 'vitest';
import {generateRecurringActivities} from '@/domain/activity-recurrence';
import {scoreProgramming} from '@/domain/house-score-programming';
import {evaluateEventReadiness} from '@/domain/event-readiness-three-s';
import {marketingArchived} from '@/domain/marketing-work';
import {openingBlockers,eventStage} from '@/domain/event-board';
import {scheduleActivitiesForDate} from '@/domain/schedule-activities';
import type {CalendarEvent,ToolsState} from '@/domain/tools';
import {changeCalendar,type CalendarChange} from '@/server/calendar-change';

const date='2026-12-29',now=new Date('2026-12-29T11:00:00-06:00');
const actor={actorUserId:'owner',actorRole:'Owner',actorName:'Demo',actorUserCode:'11'};
const input:CalendarChange={action:'party',date,id:'rec',lead:'lead',location:'Terrace',reason:'No tickets',start:'20:00',end:'02:00',confirmed:true};
const original:CalendarEvent={id:'rec',title:'Weekly activity',type:'ACTIVITY',status:'PUBLISHED',start:'16:30',end:'22:00',date,location:'Arena',owner:'Event Lead',guestFacing:true,
 recurrenceSeriesId:'series',recurrenceDate:date,activityStandardId:'src',activityStandardVersion:1};
const base={intention:'Welcome guests',guestPromise:'Join us',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:[
 {id:'task',owner:'Event Lead',task:'Host the activity',status:'DONE',phase:'DURING',department:'Activities',scheduledAt:date+'T20:00'}]};
const fixture=()=>({
 calendarEvents:[{...original},{...original,date:'2027-01-05',recurrenceDate:'2027-01-05',id:'next'}],
 eventPlans:[{...base,id:'old-plan',eventId:'rec',status:'PUBLISHED'}],people:[{id:'lead',authUserId:'account',name:'Named lead',active:true}],
 marketingItems:[{id:'notice',eventId:'rec',status:'DRAFT'}],scheduleAssignments:[{id:'shift',date,activityId:'rec',position:'Activity',function:'Activities',status:'PUBLISHED'}],
 activityRecurrenceSeries:[{id:'series',activityKey:'old',frequency:'WEEKLY',weekday:2,startDate:date,endDate:'2027-01-05',active:true,skippedDates:[],activityStandardId:'src',activityStandardVersion:1}],
 standards:['src','new'].map((id,i)=>({id,area:'Activities',status:'PUBLISHED',version:1,activityDefinition:{...base,activityKey:i?'new':'old',title:i?'Karaoke':'Weekly activity',owner:'Event Lead',location:'Bar',start:'20:00',end:'23:00'}}))
}) as unknown as ToolsState;

describe('one date only',()=>{
 it('archives the original, retains history and uses a fresh standby checklist with no transferred credit or charges',()=>{
  const initial=fixture(),snapshot=structuredClone(initial);
  const {state,replacement}=changeCalendar(initial,input,actor,now,'party');
  expect(initial).toEqual(snapshot);
  expect(state.calendarEvents[0]).toMatchObject({status:'ARCHIVED',recurrenceOverride:true,cancellation:{by:'Demo',reason:'No tickets',replacementId:'party'}});
  expect(replacement).toMatchObject({replacesId:'rec',status:'PUBLISHED',date,endDate:'2026-12-30',eventLeadPersonId:'lead',title:'Emergency Mexican Party'});
  expect(replacement?.recurrenceSeriesId).toBeUndefined();
  expect(state.eventPlans[0]).toEqual(snapshot.eventPlans[0]);
  expect(state.scheduleAssignments).toEqual(initial.scheduleAssignments);
  expect(state.calendarEvents[1]).toEqual(snapshot.calendarEvents[1]);
  const plan=state.eventPlans[1];
  expect(plan.guestAccess).toBe('HOUSE');expect(plan.departmentWork?.every(t=>t.status==='OPEN')).toBe(true);
  expect(openingBlockers(replacement!,plan)).toHaveLength(9);
  expect(eventStage(replacement!,plan.departmentWork!.at(-1)!)).toBe('after');
  expect(plan.departmentWork?.at(-2)?.scheduledAt).toBe('2026-12-30T02:00');
  expect(marketingArchived(state.marketingItems[0],state.calendarEvents[0])).toBe(true);
  expect(scheduleActivitiesForDate(state,date).map(r=>r.event?.id)).toEqual([undefined]);
  expect(evaluateEventReadiness({event:replacement!,plan,standards:state.standards,now})).toMatchObject({sourceComplete:true,authorityType:'APPROVED_EXECUTION_BRIEF'});
  const [preflight]=scoreProgramming(date,new Date(date+'T21:00:00-06:00'),{...state,checks:{'rec:readiness':true},readiness:{}});
  expect(preflight).toMatchObject({preflightCount:1,units:{missed:1,due:1}});
  expect(preflight.detail).not.toContain('Weekly activity');
  const generated=generateRecurringActivities(state,'series',{date,time:'11:00',iso:now.toISOString()}).state;
  expect(generated.calendarEvents.filter(row=>row.date===date&&row.status==='PUBLISHED')).toEqual([replacement]);
  expect(generated.calendarEvents.find(row=>row.id==='next')).toEqual(snapshot.calendarEvents[1]);
  expect(()=>changeCalendar(state,input,actor,now,'extra')).toThrow();
 });
 it('supports cancellation alone, without generating a party or an unearned score deduction',()=>{
  const {state}=changeCalendar(fixture(),{...input,action:'cancel'},actor,now,'unused');
  expect(state.eventPlans).toHaveLength(1);
  expect(scoreProgramming(date,now,{...state,checks:{},readiness:{}})[0].credit).toBe('NA');
 });
 it('can activate the standby brief alone and prevents duplicates',()=>{
  const alternate={...input,id:undefined,date:'2026-12-31'};
  const {state}=changeCalendar(fixture(),alternate,actor,now,'special');
  expect(state.calendarEvents[0].status).toBe('PUBLISHED');
  expect(()=>changeCalendar(state,alternate,actor,now,'again')).toThrow(/duplicate/);
 });
 it('can use an existing published standard instead, with new actions and no inherited results',()=>{
  const {state}=changeCalendar(fixture(),{...input,action:'standard',standardId:'new'},actor,now,'standard');
  expect(state.calendarEvents[2]).toMatchObject({title:'Karaoke',activityStandardId:'new',location:'Bar'});
  expect(state.eventPlans[1].departmentWork![0]).toMatchObject({task:'Host the activity',status:'OPEN'});
 });
 it.each([{id:'missing'},{confirmed:false},{reason:'  '},{start:'20:00',end:'20:00'},{start:'09:00'},{date:'2026-12-30'},{lead:'missing'},{location:''},{action:'standard' as const,standardId:'fake'}])('rejects invalid changes %o',patch=>{
  expect(()=>changeCalendar(fixture(),{...input,...patch},actor,now,'new')).toThrow();
 });
 it('rejects retired leads, recorded results and replacement of a finished event',()=>{
  const state=fixture();state.people[0].active=false;
  expect(()=>changeCalendar(state,input,actor,now,'new')).toThrow(/active/);
  expect(()=>changeCalendar(fixture(),input,actor,new Date(date+'T23:10:00-06:00'),'new')).toThrow(/history/);
  const saved=fixture();saved.eventPlans[0].performance={recordedAt:now.toISOString()};
  expect(()=>changeCalendar(saved,input,actor,now,'new')).toThrow(/outcome/);
 });
});
