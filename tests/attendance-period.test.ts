import {describe,expect,it} from 'vitest';
import {attendanceDays,attendancePresets,attendanceWeeks,periodError,startsInWindow,attendanceStaff,attendanceSummary} from '@/domain/attendance-period';

describe('Attendance periods',()=>{
 it('selects only the storage weeks intersecting the inclusive shift dates',()=>{
  expect(attendanceWeeks({from:'2026-12-27',to:'2026-12-27'})).toEqual(['2026-12-21']);
  expect(attendanceWeeks({from:'2026-12-27',to:'2027-01-04'})).toEqual(['2026-12-21','2026-12-28','2027-01-04']);
  expect(attendanceDays({from:'2026-12-27',to:'2026-12-28'})).toBe(2);
  expect(attendanceWeeks({from:'2028-01-01',to:'2028-12-31'}).length).toBeLessThanOrEqual(54);
 });
 it('rejects reversed dates, silent rollover and overlong requests',()=>{
  for(const [from,to] of [['2026-12-28','2026-12-27'],['2026-02-29','2026-03-01'],['',''],['2026-01-01','2027-01-02']]){
   expect(periodError({from,to})).toBeTruthy();
   expect(()=>attendanceWeeks({from,to})).toThrow();
  }
 });
 it('keeps weeks Monday through Sunday and handles leap days and year boundaries',()=>{
  const jan=attendancePresets('2027-01-01');
  expect(jan['This week']).toEqual({from:'2026-12-28',to:'2027-01-03'});
  expect(jan['Last week']).toEqual({from:'2026-12-21',to:'2026-12-27'});
  expect(jan['Last month']).toEqual({from:'2026-12-01',to:'2026-12-31'});
  expect(attendancePresets('2028-03-01')['Last month']).toEqual({from:'2028-02-01',to:'2028-02-29'});
  expect(attendanceDays(jan['Last 7 days'])).toBe(7);
 });
 it('filters scheduled starts including overnight and open-ended windows',()=>{
  const times=['00:00','05:00','05:01','8:00','10:00','20:00','23:59'];
  const matching=(a:string,b:string)=>times.filter(t=>startsInWindow(t,a,b));
  expect(matching('','')).toEqual(times);
  expect(matching('08:00','10:00')).toEqual(['8:00','10:00']);
  expect(matching('20:00','05:00')).toEqual(['00:00','05:00','20:00','23:59']);
  expect(matching('20:00','')).toEqual(['20:00','23:59']);
  expect(matching('','00:00')).toEqual(['00:00']);
 });
});

describe('Attendance by staff member',()=>{
 const rows=[
  {personId:'first',name:'Alex',start:'08:00',late:9,status:'Late'},
  {personId:'second',name:'Alex',start:'07:00',late:20,status:'Late'},
  {personId:'first',name:'Alex',start:'20:00',late:3,status:'Late'},
  {personId:'first',name:'Alex',start:'08:00',late:0,status:'On time'},
  {personId:'first',name:'Alex',start:'08:00',late:undefined,status:'Missing'},
  {personId:'third',name:'Pat',start:'20:00',late:undefined,status:'Upcoming'}
 ];
 it('offers one option per person, including people with the same name or a renamed profile',()=>{
  const staff=attendanceStaff([{personId:'first',name:'Old name'},...rows]);
  expect(staff.map(p=>p.id)).toEqual(['first','second','third']);
  expect(staff[0].label).toContain('Alex');
  expect(staff[0].label).not.toBe(staff[1].label);
  expect(staff[2].label).toBe('Pat');
 });
 it('counts late arrivals once and sums recorded minutes without mixing staff',()=>{
  const summary=attendanceSummary(rows,'first','','');
  expect(summary).toMatchObject({lateCount:2,lateMinutes:12});
  expect(summary.shifts.map(s=>s.status)).toEqual(['Late','Late','On time','Missing']);
  expect(attendanceSummary(rows,'','','')).toMatchObject({lateCount:3,lateMinutes:32});
 });
 it('respects start time filters and overnight windows',()=>{
  expect(attendanceSummary(rows,'first','08:00','08:00')).toMatchObject({lateCount:1,lateMinutes:9});
  expect(attendanceSummary(rows,'first','20:00','05:00')).toEqual({shifts:[rows[2]],lateCount:1,lateMinutes:3});
 });
 it('keeps zeroes and never falls back to all staff for an empty selection result',()=>{
  expect(attendanceSummary(rows,'third','','')).toEqual({shifts:[rows[5]],lateCount:0,lateMinutes:0});
  expect(attendanceSummary(rows,'unknown','','')).toEqual({shifts:[],lateCount:0,lateMinutes:0});
  expect(attendanceSummary(rows,'first','21:00','23:59')).toEqual({shifts:[],lateCount:0,lateMinutes:0});
 });
});
