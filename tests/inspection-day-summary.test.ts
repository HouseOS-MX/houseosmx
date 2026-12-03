import {describe,it,expect} from 'vitest';
import {completedBedInspections} from '@/domain/inspection-day-summary';
import {createTurnoverAcceptanceRecord,TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import type {CloudbedsWorkState} from '@/domain/cloudbeds-work';

const date='2026-12-02',now=Date.parse('2026-12-03T03:30:00Z');
const saved=(at='2026-12-02T20:00:00Z'):CloudbedsWorkState=>({status:'VERIFIED',evidence:[],acceptance:createTurnoverAcceptanceRecord(TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id),'Synthetic inspector',at)});
const key=(id:string)=>`turnover-${date}-${id}`;

describe('saved operating-day inspections, independent of turnover membership',()=>{
 it('counts all fourteen complete saved beds without a live queue or occupancy input',()=>{
  const work=Object.fromEntries(Array.from({length:14},(_,n)=>[key('bed-'+n),saved()]));
  const before=JSON.stringify(work);expect(completedBedInspections(work,date,now)).toBe(14);expect(JSON.stringify(work)).toBe(before);
 });
 it.each(['OPEN','IN_PROGRESS','SUBMITTED','REJECTED'] as const)('does not count %s as completed',status=>{
  expect(completedBedInspections({[key('bed')]:{...saved(),status}},date,now)).toBe(0);
 });
 it('excludes incomplete, invalid, future, wrong-day and non-bed records',()=>{
  const work:Record<string,CloudbedsWorkState>={
   [key('complete')]:saved(),[key('partial')]:{...saved(),acceptance:{...saved().acceptance!,criteria:[]}},
   [key('missing')]:{status:'VERIFIED',evidence:[]},[key('invalid')]:saved('invalid'),
   [key('future')]:saved('2026-12-03T04:00:00Z'),[key('prior')]:saved('2026-12-02T12:59:59Z'),
   ['turnover-2026-12-01-bed']:saved(),['arrival-ready-'+date+'-bed']:saved(),[key('')]:saved(),
  };
  expect(completedBedInspections(work,date,now)).toBe(1);
 });
 it('uses the existing 07:00 Mexico City operating boundary, not midnight',()=>{
  const at=Date.parse('2026-12-03T12:59:59Z');
  expect(completedBedInspections({[key('bed')]:saved('2026-12-03T06:01:00Z')},date,at)).toBe(1);
  expect(completedBedInspections({[key('bed')]:saved('2026-12-03T13:00:00Z')},date,at+1)).toBe(0);
 });
 it('keeps invalid date/clock distinct from a confirmed empty document',()=>{
  expect(completedBedInspections({},date,now)).toBe(0);
  expect(completedBedInspections({},date,NaN)).toBeNull();
  expect(completedBedInspections({},'unknown',now)).toBeNull();
 });
});
