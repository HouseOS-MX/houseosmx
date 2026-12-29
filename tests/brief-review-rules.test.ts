import {describe,expect,it} from 'vitest';
import {briefReviewRules} from '@/domain/brief-review-rules';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from '@/domain/tools';

const event:CalendarEvent={id:'a',title:'Late night',date:'2027-01-30',start:'18:00',end:'03:00',type:'EVENT',location:'Lobby',owner:'Lead',status:'PUBLISHED',guestFacing:true};
const prior='2027-01-29T13:00',early='2027-01-30T16:00',start='2027-01-30T18:00',midnight='2027-01-31T00:00';
const task=(id:string,scheduledAt?:string,patch:Partial<EventDepartmentWork>={}):EventDepartmentWork=>
 ({id,task:id,department:'Operations',owner:'Lead',status:'OPEN',scheduledAt,...patch});
const plan=(departmentWork:EventDepartmentWork[],patch:Partial<EventPlan>={}):EventPlan=>({
 id:'b',eventId:'a',status:'PUBLISHED',intention:'Community',guestPromise:'Meet the team',notes:'',departmentWork,
 dependencies:[],contingencies:['Call security if unsafe. Switch to the lounge for rain.'],contentCapture:[],closeConditions:[],...patch,
});
const review=(rows:EventDepartmentWork[],patch:Partial<EventPlan>={},e=event)=>briefReviewRules(e,plan(rows,patch));

describe('brief review · stage suggestions',()=>{
 it('flags only mismatches including manual choices, same-day work and overnight actions',()=>{
  const existing=plan([
   task('advance',prior,{stage:'flight'}),task('arrival',early,{phase:'DURING'}),task('open',start,{phase:'BEFORE'}),
   task('announce',midnight,{stage:'flight'}),task('close','2027-01-31T03:00',{phase:'AFTER'}),
   task('messages','2027-01-31T13:00',{phase:'AFTER'}),task('excluded',early,{executionRequired:false,stage:'live'}),
  ]);
  const before=structuredClone(existing);
  const review=briefReviewRules(event,existing);
  expect(review.map(r=>[r.target,r.rowId,r.suggestedStage])).toEqual([
   ['stage','advance','prep'],['stage','arrival','flight'],['stage','open','live'],['stage','announce','live']
  ]);
  expect(existing).toEqual(before);
  expect(briefReviewRules(event,existing)).toEqual(review);
 });
 it('understands relative preparation, CDMX midnight and actual calendar boundaries',()=>{
  const rows=[task('relative',undefined,{daysBefore:2,stage:'live'}),task('early',early,{phase:'BEFORE',stage:'flight'}),task('cue',midnight,{phase:'DURING'})];
  expect(review(rows)).toMatchObject([{suggestedStage:'prep',rowId:'relative'}]);
  expect(review(rows,{}, {...event,date:'2027-01-31',start:'00:00'})).toMatchObject([{rowId:'relative'},{rowId:'early',suggestedStage:'prep'}]);
  expect(briefReviewRules(undefined,plan(rows))).toEqual([]);
  expect(review(rows,{}, {...event,date:''})).toEqual([]);
 });
 it('reports the dependent action when its prerequisite comes later and ignores same-day relative uncertainty',()=>{
  const rows=[task('load',early,{dependencyIds:['delivery']}),task('delivery',start)];
  expect(review(rows)).toMatchObject([{target:'timing',rowId:'load',severity:'critical',message:expect.stringContaining('delivery')}]);
  expect(review([task('load',prior,{dependencyIds:['delivery']}),task('delivery',undefined,{daysBefore:1})])).toEqual([]);
  expect(review([rows[0],{...rows[1],scheduledAt:early}])).toEqual([]);
  expect(review([rows[0],{...rows[1],executionRequired:false}])).toEqual([]);
  expect(briefReviewRules(undefined,plan(rows))).toEqual([]);
 });
});

describe('brief review · promotion and timing',()=>{
 it.each([
  ['Prepare the announcement for guests.','Approve prices'],
  ['Publish the flyer.','Confirm the dinner menu and rates.'],
  ['Anunciar la fiesta.','Confirmar precios y menú'],
  ['Publicar el cartel','Fijar tarifas'],
 ])('connects “%s” to a later decision', (ad,confirm)=>{
  const rows=[task(ad,prior,{department:'Marketing'}),task(confirm,early)];
  expect(review(rows)).toMatchObject([{key:'promotion-order',target:'timing',rowId:confirm}]);
  expect(briefReviewRules(undefined,plan(rows))).toEqual([]);
  expect(review([{...rows[0],executionRequired:false},rows[1]])).toEqual([]);
  expect(review([rows[1],{...rows[0],scheduledAt:'2027-01-30T17:00'}])).toEqual([]);
  expect(review([...rows,task('Approve menu prices','2027-01-29T10:00')])).toEqual([]);
 });
 it('reports the outstanding menu deadline even if prices are already approved',()=>{
  const rows=[task('Set ticket prices','2027-01-29T10:00'),task('Publish poster',prior),task('Confirm menu',early)];
  expect(review(rows)).toMatchObject([{key:'promotion-order',rowId:'Confirm menu'}]);
  expect(review([...rows,task('Approve menu','2027-01-29T10:30')])).toEqual([]);
 });
 it('separates promotion from price rechecks and avoids a self-reference',()=>{
  const ad=task('Display confirmed prices',prior);
  expect(review([ad])).toEqual([]);
  expect(review([ad,task('Confirm DJ',early),task('Set up tables',early)])).toEqual([]);
  expect(review([ad,task('Confirm menu prices',early)])).toMatchObject([{rowId:'Confirm menu prices'}]);
 });
});

describe('brief review · guest promise and live timings',()=>{
 const countdown={guestPromise:'Join our midnight countdown'};
 it('rejects a mention before opening or at the wrong time and accepts the actual midnight cue after rollover',()=>{
  const rows=[task('Test countdown clock',early),task('Oversee countdown',start),task('Countdown',midnight,{executionRequired:false})];
  expect(review(rows,countdown)).toMatchObject([{key:'promise-countdown',target:'add'}]);
  expect(review([...rows,task('Lead the countdown',midnight)],countdown)).toEqual([]);
  expect(review([...rows,task('Lead the countdown','2027-01-30T23:55')],countdown)).toEqual([]);
  expect(review([...rows,task('Lead the countdown','2027-01-30T00:00')],countdown)).toHaveLength(1);
 });
 it('checks a promised clock against the matching action, independently of other service times',()=>{
  const p={guestPromise:'From dinner at 19:00 to a party atmosphere from 20:00.'};
  const rows=[task('Monitor dinner',start),task('Start dinner','2027-01-30T19:00'),task('Coordinate party',start)];
  expect(review(rows,p)).toMatchObject([{key:'promise-party',message:expect.stringContaining('20:00')}]);
  expect(review([...rows,task('Open party','2027-01-30T20:00')],p)).toEqual([]);
  expect(briefReviewRules(undefined,plan(rows.map(t=>({...t,phase:'DURING'})),p))).toEqual([]);
 });
 it('checks promised execution, even for an undated template, without imposing midnight on ordinary countdowns',()=>{
  const p={guestPromise:'Dinner and a countdown',experienceStandards:['DJ set']};
  const rows=[task('Confirm DJ',prior),task('Serve dinner',start,{phase:'DURING'}),task('Lead countdown',start,{phase:'DURING'})];
  expect(review(rows,p).map(i=>i.key)).toEqual(['promise-DJ']);
  expect(briefReviewRules(undefined,plan(rows,p)).map(i=>i.key)).toEqual(['promise-DJ']);
  expect(review([],{guestPromise:'No formal dinner. Music without a DJ.'})).toEqual([]);
 });
 it('matches Spanish promises, not excluded tasks or coverage after close',()=>{
  const rows=[task('Revisar cena',early),task('Recap de la cuenta regresiva','2027-01-31T13:00')];
  expect(review(rows,{guestPromise:'Cena y cuenta regresiva a la medianoche'}).map(i=>i.key)).toEqual(['promise-countdown','promise-dinner']);
 });
});

describe('brief review · emergency and backup planning',()=>{
 it.each([[],['TBD'],['Pendiente'],['None.'],['   '],['TBD','N/A']].map(contingencies=>({contingencies})))('requires actual contingencies',({contingencies})=>{
  expect(review([],{contingencies})).toMatchObject([{key:'backup',severity:'critical',target:'contingencies'}]);
 });
 it('distinguishes missing escalation from an unresolved outdoor backup',()=>{
  const e={...event,location:'Rooftop'};
  expect(review([],{contingencies:['Use spare equipment.']}).map(i=>i.key)).toEqual(['emergency']);
  expect(review([],{contingencies:['Call security. Rain plan if confirmed.']},e).map(i=>i.key)).toEqual(['weather']);
  expect(review([],{},e)).toEqual([]);
  expect(review([],{contingencies:['Si hay lluvia, el responsable llama a seguridad y cancela el evento.']},{...e,location:'Terraza'})).toEqual([]);
 });
});
