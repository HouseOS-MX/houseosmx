import {describe,expect,it} from 'vitest';
import {coverageSchedule} from '@/domain/house-coverage';
import {operatingWeek} from '@/domain/schedule-responsibilities';
import {slotDayKey} from '@/domain/schedule-templates';
import {timedOpenings} from '@/domain/schedule-timed-openings';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';

const week='2026-12-14',date='2026-12-16';
const snapshot=operatingWeek({},week);
const first=snapshot.slots[0];
const slot={...first,start:'10:30',end:'12:00',headcount:2};
const cleaning={...slot,id:'hk',department:'Cleaning' as const,dailyHours:true as const,start:'',end:'',headcount:1};
const roster={...snapshot,slots:[slot,cleaning,{...slot,id:'off',weekdays:[1]},{...slot,id:'old',archived:true}],published:true};
const shift:ScheduleAssignment={id:'a',personId:'synthetic-a',person:'A',date,location:'Apapacho',function:slot.department,position:slot.name,start:slot.start,end:slot.end,status:'PUBLISHED',templateSlotId:slot.id,templateWeekId:roster.id};
const state:Partial<ToolsState>={scheduleAssignments:[shift,{...shift,id:'b',status:'DRAFT'}],scheduleTemplateWeeks:[roster],schedulePublications:{[week]:{weekStart:week,status:'PUBLISHED'}}};

describe('Dated schedule and coverage',()=>{
 it('excludes inactive days, archived and untimed positions but uses explicit daily hours',()=>{
  expect(timedOpenings(roster,date,[shift])).toEqual([expect.objectContaining({id:slot.id,remaining:1})]);
  const overrides={[slotDayKey('hk',date)]:{start:'10:00',end:'14:00'}};
  expect(timedOpenings({...roster,overrides},date,[shift]).map(r=>r.id)).toEqual(['hk',slot.id]);
 });
 it('counts drafts in planning only and never fills a slot with yesterday’s or archived work',()=>{
  const before=structuredClone(state);
  expect(timedOpenings(roster,date,state.scheduleAssignments!)).toEqual([]);
  expect(timedOpenings(roster,date,[{...shift,date:week},{...shift,status:'ARCHIVED'}])[0].remaining).toBe(2);
  expect(coverageSchedule(state,date,true).openings).toEqual(timedOpenings(roster,date,[shift]));
  expect(state).toEqual(before);
 });
 it('requires a published template, full scope, and saved assignments before declaring an opening',()=>{
  expect(coverageSchedule(state,date).openings).toBeUndefined();
  for(const patch of [{scheduleTemplateWeeks:[]},{scheduleAssignments:undefined},{schedulePublications:{}},{scheduleTemplateWeeks:[{...roster,published:false}]}]){
   expect(coverageSchedule({...state,...patch},date,true).openings).toBeUndefined();
  }
 });
});
