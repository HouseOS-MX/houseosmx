import {describe,expect,it} from 'vitest';
import {activityOutcomes} from '@/domain/activity-outcomes';
import type {BriefRecord} from '@/domain/event-board';
import type {CalendarEvent,EventActualFact,EventDepartmentWork,EventPlan} from '@/domain/tools';

const event:CalendarEvent={id:'a',title:'Party',date:'2026-12-28',start:'20:00',end:'02:00',
 location:'Rooftop',status:'PUBLISHED',type:'ACTIVITY',owner:'Lead',guestFacing:true,expectedAttendance:100};
const plan=(fields:Partial<EventPlan>={}):EventPlan=>({
 id:'saved',eventId:event.id,status:'PUBLISHED',intention:'',guestPromise:'',dependencies:[],contingencies:[],
 contentCapture:[],closeConditions:[],notes:'private',...fields});
const fact=(value:number):EventActualFact=>({value,source:'private',actor:'private',recordedAt:'2026-12-29T06:00:00Z',verification:'VERIFIED_MANUAL'});
const go=(at:string,value:'GO'|'NO GO'='GO'):BriefRecord=>({decision:{at,value,by:'private',note:'private'}});
const task=(id:string,status:EventDepartmentWork['status'],extra:Partial<EventDepartmentWork>={}):EventDepartmentWork=>({
 id,department:'Activities',task:'private',status,...extra
});
const answers={worked:'Welcome',improve:' Music ',surprised:'Weather',nextChange:'Open early',improvementOwner:'Bar lead',standardRevision:''};

describe('Activity outcomes',()=>{
 it('uses the exact occurrence and recorded participant facts, preserving zero and legacy counts',()=>{
   const p=plan({performance:{participants:25,guestsInHouse:50,spotsSold:10,facts:{
     UNIQUE_EVENT_PARTICIPANTS:fact(0),GUESTS_IN_HOUSE:fact(60)}}});
   expect(activityOutcomes(event,p,undefined)).toMatchObject({participants:0,participationRatePct:0});
   const old=plan({performance:{participants:25,guestsInHouse:50}});
   expect(activityOutcomes({...event,type:'EVENT'},old,undefined)).toMatchObject({participants:25,participationRatePct:50});
   expect(activityOutcomes({...event,id:'different'},p,undefined).participants).toBeNull();
   expect(activityOutcomes({...event,recurrenceArchived:true},p,undefined).participants).toBeNull();
 });
 it('never counts tickets, peak, expected, unconfirmed or absent attendance as participants',()=>{
   for(const p of [undefined,plan({performance:{spotsSold:40,facts:{PEAK_ATTENDANCE:fact(28)}}}),
      plan({performance:{participants:11,facts:{UNIQUE_EVENT_PARTICIPANTS:{...fact(20),verification:'UNKNOWN'}}}})]){
     expect(activityOutcomes(event,p,undefined)).toMatchObject({participants:null,participationRatePct:null});
   }
 });
 it('compares dated decisions with the local scheduled start, including equality and overnight UTC dates',()=>{
   const before=activityOutcomes(event,plan(),go('2026-12-28T19:59:59-06:00'));
   expect(before).toMatchObject({decision:'GO',decisionAt:'2026-12-29T01:59:59.000Z',beforeStart:true});
   expect(activityOutcomes(event,plan(),go('2026-12-29T02:00:00Z')).beforeStart).toBe(false);
   expect(activityOutcomes(event,plan(),go('2026-12-29T03:00:00Z')).beforeStart).toBe(false);
   expect(activityOutcomes({...event,start:'TBD'},plan(),go('2026-12-28T02:00:00Z','NO GO')))
     .toMatchObject({decision:'NO GO',beforeStart:null});
 });
 it('keeps missing, reopened, malformed and stale GO decisions unconfirmed',()=>{
   const extraChecks=[{id:'one',label:'Private',added:{at:'2026-12-28T18:00:00Z',by:'private',note:''}}];
   for(const data of [undefined,{},go('2026-12-28T20:00'),go('bad'),go('2026-12-28T05:30:00Z'),
       {...go('2026-12-29T01:00:00Z'),extraChecks}]){
     expect(activityOutcomes(event,plan(),data)).toMatchObject({decision:null,decisionAt:null,beforeStart:null});
   }
   expect(activityOutcomes(event,undefined,{...go('2026-12-27T13:00:00Z','NO GO'),extraChecks}))
     .toMatchObject({decision:'NO GO',beforeStart:true,execution:null});
 });
 it('uses Day Sheet totals, including unscheduled and dependency-blocked rows, without optional tasks',()=>{
   const departmentWork=[task('a','DONE',{scheduledAt:'2026-12-28T16:30'}),task('b','OPEN'),
     task('c','BLOCKED'),task('d','OPEN',{dependencyIds:['b']}),task('e','DONE',{executionRequired:false})];
   expect(activityOutcomes(event,plan({departmentWork}),undefined).execution).toEqual({done:1,blocked:2,total:4});
   for(const tasks of [undefined,[],[departmentWork[4]],[departmentWork[0],departmentWork[0]]])
     expect(activityOutcomes(event,plan({departmentWork:tasks}),undefined).execution).toBeNull();
 });
 it('separates filed debriefs from complete ones and returns only approved fields',()=>{
   const data=plan({debrief:{...answers,improvementOwnerId:'private',notes:'private'},
     performance:{notes:'private',facts:{UNIQUE_EVENT_PARTICIPANTS:fact(14)},eventRevenue:15000}});
   const outcome=activityOutcomes(event,data,go('2026-12-29T01:00:00Z'));
   expect(outcome.debrief).toEqual({worked:'Welcome',improve:'Music',surprised:'Weather',
     nextChange:'Open early',improvementOwner:'Bar lead',complete:true});
   expect(JSON.stringify(outcome)).not.toMatch(/private|15000/);
   expect(activityOutcomes(event,plan({debrief:{...answers,standardRevisionNeeded:true}}),undefined).debrief?.complete).toBe(false);
   expect(activityOutcomes(event,plan({debrief:{...answers,improvementOwner:''}}),undefined).debrief?.complete).toBe(false);
   const empty={...answers,worked:'',improve:'',surprised:'',nextChange:''};
   expect(activityOutcomes(event,plan({debrief:empty}),undefined).debrief).toBeNull();
   expect(activityOutcomes(event,plan({debrief:{...empty,notes:'private'}}),undefined).debrief?.complete).toBe(false);
 });
});
