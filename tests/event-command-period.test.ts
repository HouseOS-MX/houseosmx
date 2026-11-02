import {describe,expect,it} from 'vitest';
import {eventCommandIsCurrent,filterEventCommandPeriod,nextEventCommandBoundary} from '@/domain/event-command-period';
import type {CalendarEvent} from '@/domain/tools';

const event=(patch:Partial<CalendarEvent>={}):CalendarEvent=>({id:'SYN-EVENT',title:'Synthetic event',type:'EVENT',date:'2026-11-02',start:'20:00',end:'23:00',location:'Synthetic rooftop',owner:'Activities',status:'PUBLISHED',guestFacing:false,...patch});
const now=new Date('2026-11-02T16:00:00Z'); // 10:00 Mexico City

describe('Event Command operating-date view',()=>{
 it('partitions past, today and future without changing order or source records',()=>{
  const rows=[event({id:'past',date:'2026-11-01'}),event({id:'today'}),event({id:'future',date:'2026-11-03'})],before=JSON.stringify(rows);
  expect(filterEventCommandPeriod(rows,'CURRENT',now).map(r=>r.id)).toEqual(['today','future']);
  expect(filterEventCommandPeriod(rows,'PAST',now).map(r=>r.id)).toEqual(['past']);
  expect(filterEventCommandPeriod(rows,'ALL',now)).toEqual(rows);expect(JSON.stringify(rows)).toBe(before);
 });
 it('keeps the entire current operating programme, including an earlier same-day event',()=>expect(eventCommandIsCurrent(event({start:'07:00',end:'08:00'}),now)).toBe(true));
 it('uses the 07:00 property boundary rather than midnight or the device date',()=>{
  const prior=event({date:'2026-11-01',start:'18:00',end:'20:00'});
  expect(eventCommandIsCurrent(prior,new Date('2026-11-02T12:59:59Z'))).toBe(true);
  expect(eventCommandIsCurrent(prior,new Date('2026-11-02T13:00:00Z'))).toBe(false);
 });
 it.each([undefined,'2026-11-01','2026-11-02'])('retains an overnight event with endDate %s while it continues after 07:00',endDate=>{
  const row=event({date:'2026-11-01',endDate,start:'23:00',end:'11:00'});
  expect(eventCommandIsCurrent(row,now)).toBe(true);
  expect(eventCommandIsCurrent(row,new Date('2026-11-02T17:00:00Z'))).toBe(false);
 });
 it('keeps overnight events through calendar midnight before the operating boundary',()=>expect(eventCommandIsCurrent(event({date:'2026-11-01',start:'22:00',end:'02:00'}),new Date('2026-11-02T07:00:00Z'))).toBe(true));
 it('handles explicit multi-day events through their end without rewriting their dates',()=>{
  const row=event({date:'2026-10-31',endDate:'2026-11-03',end:'14:00'}),before=JSON.stringify(row);
  expect(eventCommandIsCurrent(row,now)).toBe(true);
  expect(eventCommandIsCurrent(row,new Date('2026-11-03T20:00:00Z'))).toBe(false);expect(JSON.stringify(row)).toBe(before);
 });
 it('handles month and year rollover in overnight windows',()=>{
  expect(eventCommandIsCurrent(event({date:'2026-10-31',start:'22:00',end:'10:00'}),new Date('2026-11-01T15:00:00Z'))).toBe(true);
  expect(eventCommandIsCurrent(event({date:'2026-12-31',start:'22:00',end:'10:00'}),new Date('2027-01-01T15:00:00Z'))).toBe(true);
 });
 it('does not depend on the timezone offset used to express the same instant',()=>{
  const row=event({date:'2026-11-01',start:'22:00',end:'11:00'});
  for(const stamp of ['2026-11-02T16:00:00Z','2026-11-02T10:00:00-06:00','2026-11-03T01:00:00+09:00'])expect(eventCommandIsCurrent(row,new Date(stamp))).toBe(true);
 });
 it('does not invent an active interval from invalid historical dates/times',()=>{
  for(const patch of [{end:'unknown'},{date:'2026-10-32'},{endDate:'2026-10-30'}])expect(eventCommandIsCurrent(event({date:'2026-11-01',...patch}),now)).toBe(false);
 });
 it('uses the same date rules for drafts, activities and published Events',()=>{
  for(const status of ['DRAFT','IN_REVIEW','PUBLISHED'] as const)for(const type of ['ACTIVITY','EVENT'] as const)expect(eventCommandIsCurrent(event({status,type,date:'2026-11-01',end:'11:00',start:'23:00'}),now)).toBe(true);
 });
 it('schedules one local recheck at the next operating boundary or older active event end',()=>{
  expect(nextEventCommandBoundary([],now)).toBe(Date.parse('2026-11-03T13:00:00Z'));
  expect(nextEventCommandBoundary([],new Date('2026-11-02T12:59:00Z'))).toBe(Date.parse('2026-11-02T13:00:00Z'));
  expect(nextEventCommandBoundary([event({date:'2026-11-01',start:'23:00',end:'11:00'})],now)).toBe(Date.parse('2026-11-02T17:00:00Z'));
 });
});
