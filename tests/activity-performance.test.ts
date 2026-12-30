import {describe,expect,it} from 'vitest';
import {activityWindow,buildActivityReport,type ActivitySales} from '@/domain/activity-performance';
import type {CalendarEvent} from '@/domain/tools';

const event=(id:string,date:string,extra:Partial<CalendarEvent>={}):CalendarEvent=>({
 id,date,type:'ACTIVITY',status:'PUBLISHED',title:'Karaoke',start:'20:00',end:'22:00',owner:'Lead',location:'Bar',guestFacing:true,...extra,
});
const dec=(rows:CalendarEvent[],sales:ActivitySales,today='2027-01-03')=>buildActivityReport('month','2026-12-01',today,rows,sales);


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
  const sales:ActivitySales=new Map(rows.map((e,i)=>[e.date,[100,200,90,160,40][i]]));
  const result=dec(rows,sales);
  expect(result.rankings.map(r=>[r.name,r.kind,r.average])).toEqual([['Trivia','ACTIVITY',160],['Karaoke','ACTIVITY',130],['Karaoke','EVENT',40]]);
  expect(result.rankings[1]).toMatchObject({total:390,count:3,weekdays:[
   {day:'Wed',count:2,average:150},{day:'Thu',count:1,average:90}
  ]});
  expect(buildActivityReport('week','2026-12-17','2026-12-21',rows,sales).rankings[1]).toMatchObject({count:1,average:90});
 });
 it('ranks the selected nights by their mean, regardless of frequency, duration and sales outside the selected period',()=>{
  const rows=[
   event('before','2026-12-06'),event('a','2026-12-07'),event('b','2026-12-08'),event('c','2026-12-09'),
   event('d','2026-12-10',{title:'Trivia',end:'20:15'}),event('after','2026-12-14')
  ];
  const sales=new Map(rows.map((e,i)=>[e.date,[80000,10000,5000,15000,20000,90000][i]]));
  const report=buildActivityReport('week','2026-12-09','2027-01-03',rows,sales);
  expect(report.rankings).toMatchObject([
   {name:'Trivia',total:20000,average:20000,count:1},
   {name:'Karaoke',total:30000,average:10000,count:3}
  ]);
  expect(report.rankings[0]).not.toHaveProperty('perHour');
  expect(dec(rows,sales).rankings[0]).toMatchObject({name:'Karaoke',count:5,average:40000,total:200000});
 });
 it('counts an after-midnight start in the previous service month and weekday, retaining its original date',()=>{
  const rows=[event('midnight','2026-12-31',{start:'23:30',end:'00:15',endDate:'2027-01-01'}),
   event('early','2027-01-01',{title:'Night show',start:'00:15',end:'02:00'}),
   event('next','2027-01-01',{title:'Breakfast',start:'07:00',end:'08:00'})];
  const sales=new Map([['2026-12-31',1250.45],['2027-01-01',950]]);
  const month=dec(rows,sales);
  expect(month.rankings).toHaveLength(2);
  expect(month.rankings[1]).toMatchObject({name:'Night show',average:1250.45,count:1,weekdays:[{day:'Thu',count:1,average:1250.45}],
   events:[{serviceDate:'2026-12-31',date:'2027-01-01',shared:true,sales:1250.45}]});
  expect(buildActivityReport('month','2027-01-01','2027-01-04',rows,sales).rankings).toMatchObject([{name:'Breakfast',total:950}]);
 });
 it('deduplicates nights inside a title while retaining each event link and marking shared nights',()=>{
  const rows=[event('first','2026-12-06'),event('second','2026-12-06',{start:'19:30',end:'21:00'}),
   event('third','2026-12-07',{start:'06:59',end:'07:30'}),event('only','2026-12-13'),
   event('other','2026-12-06',{title:'DJ',type:'EVENT',start:'23:00',end:'02:00'})];
  const sales=new Map([['2026-12-06',150.10],['2026-12-13',100.11]]);
  const report=buildActivityReport('month','2026-12-01','2026-12-15',rows,sales,new Set(),undefined,true);
  expect(report.rankings[0]).toMatchObject({name:'DJ',count:1,total:150.1,events:[{shared:true}]});
  expect(report.rankings[1]).toMatchObject({name:'Karaoke',count:2,total:250.21,average:125.11,
   weekdays:[{day:'Sun',count:2,average:125.11}]});
  expect(report.rankings[1].events.map(e=>[e.eventId,e.shared])).toEqual([['second',true],['first',true],['third',true],['only',false]]);
  expect(report.excluded).toHaveLength(0);
 });
 it('ranks genuine zero sales and withholds missing, cancelled, draft, future and untimed dates',()=>{
  const rows=[event('zero','2026-12-01'),event('gap','2026-12-02'),event('today','2026-12-03'),
   event('later','2026-12-04'),event('unknown','2026-12-01',{start:'TBD'}),
   event('draft','2026-12-01',{status:'DRAFT'}),event('archived','2026-12-01',{recurrenceArchived:true}),event('cancelled','2026-12-01')];
  const report=buildActivityReport('month','2026-12-01','2026-12-03',rows,new Map([['2026-12-01',0]]),new Set(['cancelled']));
  expect(report.through).toBe('2026-12-02');
  expect(report.rankings[0]).toMatchObject({average:0,total:0,count:1});
  expect(report.excluded.map(r=>r.reason).sort()).toEqual(['Check times','Missing Bar sales','No go']);
 });
 it('deduplicates the same occurrence and rejects contradictory copies',()=>{
  const item=event('a','2026-12-01');
  expect(dec([item,item],new Map([[item.date,1]])).rankings[0].count).toBe(1);
  expect(()=>dec([item,{...item,start:'10:00'}],new Map())).toThrow(/conflicting/i);
 });
});
