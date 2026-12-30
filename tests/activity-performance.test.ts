import {describe,expect,it} from 'vitest';
import {activityWindow,buildActivityReport,type ActivitySales} from '@/domain/activity-performance';
import type {CalendarEvent} from '@/domain/tools';

const event=(id:string,date:string,extra:Partial<CalendarEvent>={}):CalendarEvent=>({
 id,date,type:'ACTIVITY',status:'PUBLISHED',title:'Karaoke',start:'20:00',end:'22:00',owner:'Lead',location:'Bar',guestFacing:true,...extra,
});
const dec=(rows:CalendarEvent[],sales:ActivitySales,today='2027-01-03')=>buildActivityReport('month','2026-12-01',today,rows,sales);
const sale=(net:number,minute=1200)=>({net,minute});

describe('Activity performance',()=>{
 it('uses Monday through Sunday across years and the correct leap month',()=>{
  expect(activityWindow('week','2027-01-03')).toEqual({start:'2026-12-28',end:'2027-01-03'});
  expect(activityWindow('month','2028-02-13')).toEqual({start:'2028-02-01',end:'2028-02-29'});
  expect(()=>activityWindow('week','2026-02-29')).toThrow();
 });
 it('ranks by average, not total, and compares actual weekdays after a move',()=>{
  const rows=[
   event('one','2026-12-02'),event('two','2026-12-09',{title:'  KARAOKE '}),
   event('three','2026-12-17',{recurrenceDate:'2026-12-16',recurrenceOverride:true,start:'19:30'}),
   event('four','2026-12-18',{title:'Trivia'}),event('other','2026-12-19',{type:'EVENT',title:'Karaoke'})
  ];
  const sales:ActivitySales=new Map(rows.map((e,i)=>[e.date,[sale([100,200,90,160,40][i])]]));
  const result=dec(rows,sales);
  expect(result.rankings.map(r=>[r.name,r.kind,r.average])).toEqual([['Trivia','ACTIVITY',160],['Karaoke','ACTIVITY',130],['Karaoke','EVENT',40]]);
  expect(result.rankings[1]).toMatchObject({total:390,count:3,perHour:60,weekdays:[
   {day:'Wed',count:2,average:150},{day:'Thu',count:1,average:90}
  ]});
  expect(buildActivityReport('week','2026-12-17','2026-12-21',rows,sales).rankings[1]).toMatchObject({count:1,average:90});
 });
 it('includes exact minutes across midnight in the starting month only',()=>{
  const rows=[event('midnight','2026-12-31',{start:'23:30',end:'00:15',endDate:'2027-01-01'})];
  const sales:ActivitySales=new Map([['2026-12-31',[sale(999,1409),sale(40.50,1410)]],['2027-01-01',[sale(19.50,14),sale(999,15)]]]);
  expect(dec(rows,sales).rankings[0]).toMatchObject({average:60,total:60,perHour:80,weekdays:[{day:'Thu',count:1,average:60}]});
  expect(buildActivityReport('month','2027-01-01','2027-01-04',rows,sales).rankings).toEqual([]);
  expect(dec(rows,sales,'2027-01-01').excluded[0].reason).toBe('Awaiting close');
  sales.delete('2027-01-01');
  expect(dec(rows,sales).rankings).toEqual([]);
  expect(dec([{...rows[0],end:'00:00'}],sales).rankings[0].total).toBe(40.50);
 });
 it('never counts overlapping sales twice, including a previous-month overnight booking',()=>{
  const rows=[event('past','2026-11-30',{start:'23:00',end:'01:00'}),event('first','2026-12-01',{start:'00:30',end:'02:00'}),
   event('adjacent','2026-12-01',{start:'02:00',end:'03:00'}),event('parallel','2026-12-02'),event('parallel-2','2026-12-02',{type:'EVENT'})];
  const result=dec(rows,new Map([['2026-12-01',[sale(30,120),sale(90,45)]],['2026-12-02',[sale(20)]]]));
  expect(result.rankings).toHaveLength(1);
  expect(result.rankings[0].total).toBe(30);
  expect(result.excluded.map(r=>r.reason)).toEqual(Array(3).fill('Overlapping events'));
 });
 it('ranks genuine zero sales and withholds missing, cancelled, draft, future and untimed dates',()=>{
  const rows=[event('zero','2026-12-01'),event('gap','2026-12-02'),event('today','2026-12-03'),
   event('later','2026-12-04'),event('unknown','2026-12-01',{start:'TBD'}),
   event('draft','2026-12-01',{status:'DRAFT'}),event('archived','2026-12-01',{recurrenceArchived:true}),event('cancelled','2026-12-01')];
  const report=buildActivityReport('month','2026-12-01','2026-12-03',rows,new Map([['2026-12-01',[]]]),new Set(['cancelled']));
  expect(report.through).toBe('2026-12-02');
  expect(report.rankings[0]).toMatchObject({average:0,total:0,count:1});
  expect(report.excluded.map(r=>r.reason).sort()).toEqual(['Check times','Missing Bar sales','No go']);
 });
 it('deduplicates the same occurrence and rejects contradictory copies',()=>{
  const item=event('a','2026-12-01');
  expect(dec([item,item],new Map([[item.date,[sale(1)]]])).rankings[0].count).toBe(1);
  expect(()=>dec([item,{...item,start:'10:00'}],new Map())).toThrow(/conflicting/i);
 });
});
