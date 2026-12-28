import {describe,expect,it} from 'vitest';
import {attendanceDays,attendancePresets,attendanceWeeks,periodError,startsInWindow} from '@/domain/attendance-period';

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
