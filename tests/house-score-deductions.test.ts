import {describe,expect,it} from 'vitest';
import {houseDayScore,houseOccupancyCredit,houseScoreLimit,type HouseScoreInput} from '@/domain/house-day-score';
import {STAFF_OVERVIEW_PROPERTY as property} from '@/domain/staff-overview';
import {readScoreRecord,scoreScope,scoreWriter,storedScoreRecord} from '@/server/house-score-record';

const day='2026-12-27',at=day+'T21:23:52-06:00';
const row=(area:HouseScoreInput['area'],key:string,credit:HouseScoreInput['credit'],units?:HouseScoreInput['units'],preflightCount?:number):HouseScoreInput=>
  ({area,key,label:key,detail:key,credit,...(units?{units}:{}),...(preflightCount?{preflightCount}:{})});
const ops=['walkthrough','morningHuddle','afternoonHuddle','housekeeping','handover','maintenance','exceptions'];
const evening:HouseScoreInput[]=[
  row('Rooms','occupancy',1),row('Bar','sales',1),row('Bar','opening',0),row('Bar','closing','PENDING'),
  row('Front Desk','dob','UNCONFIRMED'),row('Front Desk','followUp','NA'),row('Front Desk','birthday','NA',undefined,1),
  row('Activities','preflight',0,{missed:1,due:1},1),row('Activities','execution','UNCONFIRMED'),
  ...ops.map(key=>row('Operations',key,1)),row('Operations','inspections',25/31,{missed:6})
];
const live=(rows:HouseScoreInput[])=>houseDayScore(day,at,'LIVE',rows,3);
const read=(state:unknown)=>readScoreRecord({scope:scoreScope(day),revision:1,updatedAt:at,updatedBy:scoreWriter,state},day);
const losses=(rows:HouseScoreInput[])=>live(rows).items.filter(i=>i.lost).map(i=>[i.key,i.lost]);
describe('fixed deductions shared by the ring and closed report',()=>{
 it('replays the recorded mix, reserves report-only points and separates a confirmed birthday',()=>{
  const example=live(evening);
  expect(houseDayScore(day,at,'LIVE',evening,2).percent).toBe(85);
  expect(example).toMatchObject({percent:94,formula:3,partial:true});
  expect(example.assessed).toBeCloseTo(33.738095);
  expect(losses(evening)).toEqual([['opening',1],['preflight',2.5],['inspections',3]]);
  const confirmed=evening.map(i=>i.key==='birthday'?row('Front Desk','birthday',0,{missed:1},1):i);
  expect(live(confirmed).percent).toBe(91);
  expect(live(confirmed.map(i=>i.key==='dob'?{...i,credit:1}:i)).percent).toBe(91);
  const stored=storedScoreRecord({version:3,property,score:live(confirmed)});
  expect(read(stored)).toEqual({version:3,property,score:live(confirmed)});
  expect(read({...stored,fixedPercent:100})).toBeNull();
  expect(read({...stored,score:{...stored.score,items:stored.score.items.map(i=>i.key==='inspections'?{...i,units:{missed:-1}}:i)}})).toBeNull();
 });
 it('allocates only the scheduled share at each program start',()=>{
  const a=row('Activities','preflight',0,{missed:1,due:1},2);
  expect(live([a])).toMatchObject({assessed:1.25,items:[{lost:1.25}]});
  expect(live([{...a,credit:0.5,units:{missed:1,due:2}}])).toMatchObject({assessed:2.5,items:[{lost:1.25}]});
  expect(()=>live([{...a,units:{missed:2,due:1}}])).toThrow();
 });
 it('retains the true missed count and caps even on a busy day',()=>{
  for(const [key,missed,limit] of [['birthday',2,3.75],['inspections',31,10],['execution',11,2.5],
      ['followUp',7,3.75],['maintenance',5,2.5],['exceptions',3,2.5]] as const){
    const original=evening.find(i=>i.key===key)!;
    expect(live([{...original,credit:0,units:{missed},...(key==='birthday'?{preflightCount:2}:{})}]).items[0].lost).toBe(limit);
  }
  expect(()=>live([row('Operations','inspections',.25)])).toThrow();
  expect(live([row('Bar','sales',.7)]).items[0].lost).toBeCloseTo(2);
  expect(live([row('Front Desk','dob',.8)]).items[0].lost).toBeCloseTo(.75);
  expect(live([row('Rooms','occupancy',.5)]).items[0].lost).toBeCloseTo(25/14);
 });
 it('shares the exact maximum among all 17 rows without changing the report-only budget',()=>{
  const rows=evening.map(i=>{
   const credit=0;
   const missed=({opening:14,preflight:1,maintenance:2,exceptions:2,followUp:3,execution:10,inspections:20,birthday:2} as Record<string,number>)[i.key];
   return {...i,credit,...(i.key==='birthday'?{preflightCount:2}:{}),...(missed?{units:{missed,
    ...(i.key==='opening'?{reminder:1}:{}),...(i.key==='preflight'?{due:1}:{})}}:{})};
  });
  const result=houseDayScore(day,at,'CLOSED',rows,3);
  for(const item of result.items)expect(item.lost).toBeCloseTo(houseScoreLimit(item.key),10);
  expect(result.assessed).toBeCloseTo(25/7+20*2/3+3*3.75+5+20,10);
  expect(read(storedScoreRecord({version:3,property,score:result}))?.score).toEqual(result);
 });
});

describe('operating-day score',()=>{
 it('preserves fractional shortfalls in a verified reading and rejects invalid checksums',()=>{
  const score=houseDayScore(day,at,'LIVE',evening.map(i=>i.key==='occupancy'?{...i,credit:houseOccupancyCredit(82.76)}:i),4);
  expect(score.items[0].lost).toBe(7.24);
  expect(score).toMatchObject({formula:4,percent:86,checksAssessed:score.items.filter(i=>typeof i.credit==='number').length});
  const stored=storedScoreRecord({version:4,property,score});
  expect(read(stored)).toEqual({version:4,property,score});
  expect(read({...stored,servicePercent:99})).toBeNull();
  expect(read({...stored,serviceFormula:undefined})).toBeNull();
  expect(read({...stored,servicePercent:undefined})).toBeNull();
  expect(read({...stored,servicePercent:undefined,serviceFormula:undefined})?.version).toBe(3);
 });
 it('never makes the score negative or treats unconfirmed occupancy as empty',()=>{
  const score=houseDayScore(day,at,'LIVE',[row('Rooms','occupancy',0),row('Operations','inspections',0,{missed:29}),row('Bar','sales',0)],4);
  expect(score.percent).toBe(0);
  expect(score.items.slice(0,2).map(i=>i.lost)).toEqual([90,10]);
  expect(houseDayScore(day,at,'LIVE',[row('Rooms','occupancy','UNCONFIRMED')],4)).toMatchObject({percent:null,items:[{lost:0}]});
  for(const n of [NaN,-1,101,Infinity])expect(()=>houseOccupancyCredit(n)).toThrow();
 });
});
