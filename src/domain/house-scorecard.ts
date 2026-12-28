import {shiftServiceDate} from './reporting-period';
import type {StayCharges} from './private-stay-rate';
import {barDailyGoal} from './bar-goals';
import {barReportDates,BAR_REPORT_PROPERTY} from './bar-performance-report';

import {ACCOMMODATION_DISPLAY_BANDS as thresholds} from './overview-kpi-performance';

export const bands=(['Occupancy','Dorm occupancy','Dorm ABR','Dorm RevPAB','Private occupancy','Private ADR','Private RevPAR'] as const)
  .map(k=>[k,thresholds[k].lower,thresholds[k].upper] as const);
type Value=number|null;
export type Journey={from:string;through:string;guests:number;reached:number};
export type Scan={date:string;house:Value;peers:Value[]};
export type Independent={journey:Journey|null;social:Scan[]|null;openBadge?:Scan|null};
type ReviewDay={date:string;count:number;totalTenths:number;scoresTenths?:number[]};
export const journeyGoalPct=5;
export type RoomMix={sold:Value;capacity:Value;revenue:Value};
export type ComparisonDay={date:string;rooms:Value[];net:Value;dob:ScoreDay['dob'];mix?:RoomMix[];paid?:Value;privateStay?:StayCharges|null};
export type Operations={
  date:string;staff:{shifts:number;byFunction:Record<string,number>;managers:string[];closers:string[];published:boolean;
    activityLabels:string[];unlinked:number;morningVolunteer:boolean}|null;
  checks:{huddle:number;ready:number;hand:number;note:string|null;filed:boolean|null}|null;
  turnover:{verified:number;logged:number}|null;brief:string|null;
};
export type Activity={tasks?:{done:number;total:number};title:string;filed:boolean;done:Value;required:Value;participants:Value;revenue:Value};
export type ScoreDay={
  privateStay?:StayCharges|null;
  mix?:RoomMix[];paid?:Value;date:string;rooms:Value[];net:Value;drinks:Value;entries:Value;
  dob:{guests:number;captured:number;partial:boolean}|null;
  activities:Activity[]|null;unlinkedShifts:Value;closing:boolean|null;
};
export type ScoreSource={
  experience?:import('./scorecard-service').GuestExperience;
  propertyId:string;from:string;to:string;today:string;created:string;days:ScoreDay[];
  independent:Independent;rating:{date:string;rating:number;freshness:string}|null;
  weeklyReviews?:ReviewDay[]|null;
  previous?:ComparisonDay[];operations?:Operations[];pending?:Pick<ScoreDay,'date'|'dob'|'activities'>[];
  openSales?:{date:string;at:string;amount:number}|null;
  reviews?:{date:string;count:number}[];signals?:{attention:number;topics:string[]}|null;
  complaints:{count:number;open:number;unplaced:number;openDates?:string[];otherOpen?:number}|null;
};
export function localDate(now:Date){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function reviewWeek(today:string){
  const to=shiftServiceDate(today,-((new Date(today+'T12:00Z').getUTCDay()+3)%7));
  return {from:shiftServiceDate(to,-6),to};
}
export function closedDates(from:string,to:string,now:Date){
  return barReportDates(from,to,localDate(now)).filter(date=>Date.parse(date+'T07:00:00-06:00')+86400000<=now.getTime());
}

const count=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const exact=(value:unknown,keys:string[])=>!!value&&typeof value==='object'&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const valid=(date:string,today:string)=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&date<today&&Number.isFinite(Date.parse(date))&&shiftServiceDate(date,0)===date;
// Only saved, closed Apapacho observations. Neither a public rating nor a local
// preview of PULSE badges supplies evidence of individual new reviews.
export function readWeeklyReviews(value:unknown,today:string):ReviewDay[]|null{
  const v=value as {version:number;propertyId:string;through:string;days:ReviewDay[]};
  if(!exact(v,['propertyId','version','through','days'])||v.version!==1||v.propertyId!==BAR_REPORT_PROPERTY||
    !valid(v.through,today)||!Array.isArray(v.days)||!v.days.length||v.days.length>31||
    v.days.some((r,i)=>!(exact(r,['date','count','totalTenths'])||(
      exact(r,['date','count','totalTenths','scoresTenths'])&&Array.isArray(r.scoresTenths)&&
      r.scoresTenths.length===r.count&&r.scoresTenths.every(n=>count(n)&&n<=100)&&
      r.scoresTenths.reduce((sum,n)=>sum+n,0)===r.totalTenths))||!valid(r.date,today)||
      r.date!==shiftServiceDate(v.through,i+1-v.days.length)||!count(r.count)||!count(r.totalTenths)||
      r.totalTenths>100*r.count))return null;
  return v.days;
}
// Narrow aggregate contract shared by the private saved reference and local file preview.
// Never accept a combined CDMX numerator or a precalculated rank/score.
export function readIndependent(value:unknown,today:string):Independent{
  const v=value as Independent & {version:number;propertyId:string};
  if(!(exact(v,['propertyId','version','journey','social'])||exact(v,['propertyId','version','journey','social','openBadge']))||v.version!==1||v.propertyId!==BAR_REPORT_PROPERTY)throw Error('Use an Apapacho scorecard file.');
  const {journey:j,social:s}=v;
  if(j!==null&&(!exact(j,['from','through','guests','reached'])||!valid(j.from,today)||!valid(j.through,today)||j.from>j.through||
    !count(j.guests)||!count(j.reached)||j.reached>j.guests))throw Error('Invalid Apapacho guest totals or window.');
  if(s!==null&&(!Array.isArray(s)||!s.length||s.length>31||s.some((r,i)=>
    !exact(r,['date','house','peers'])||!valid(r.date,today)||(i>0&&shiftServiceDate(s[i-1].date,1)!==r.date)||
    !Array.isArray(r.peers)||r.peers.length!==9||[r.house,...r.peers].some(n=>n!==null&&!count(n)))))
    throw Error('Use consecutive PULSE days and nine rival badges per day. Use null for missing scans.');
  const badge=v.openBadge;
  if(badge!=null&&(!exact(badge,['date','house','peers'])||(badge.date!==today&&!valid(badge.date,today))||!Array.isArray(badge.peers)||
    badge.peers.length!==9||[badge.house,...badge.peers].some(n=>n!==null&&!count(n))))throw Error('Invalid open scan.');
  return {journey:j,social:s,...(badge?.date===today?{openBadge:badge}:{})};
}
export function scanRank(row:Scan){
  const peers=row.peers.filter(count),house=row.house;
  const rank=house===null||!peers.length?null:1+peers.filter(n=>n>house).length;
  return {rank,tie:rank===1&&peers.some(n=>n===house),reported:peers.length+(house===null?0:1),best:peers.length?Math.max(...peers):null};
}
const known=(n:Value):n is number=>n!==null&&Number.isFinite(n);
const total=(xs:number[])=>xs.reduce((a,b)=>a+b,0);
const ratio=(x:number,y:number)=>y>0?Math.min(10,10*x/y):null;
function mean(xs:Value[]){const values=xs.filter(known);return values.length?total(values)/values.length:null;}
const combine=(xs:Value[])=>xs.every(known)?mean(xs):null;
export function bandPoints(value:Value,i:number){
  const [,low,high]=bands[i];
  return !known(value)?null:value>high?10:value>=low?5:0;
}
export function gameMet(day:ScoreDay){
  return day.net===null||day.net>=barDailyGoal(day.date)||!day.drinks||day.entries===null?null:day.entries*10>=day.drinks*9;
}
export function scorecard(source:ScoreSource,independent=source.independent){
  const {days}=source,{journey,social}=independent;
  const selected=barReportDates(source.from,source.to,source.today);
  const knownSales=days.filter(d=>known(d.net)),misses=knownSales.filter(d=>d.net!<barDailyGoal(d.date));
  const met=knownSales.length-misses.length,covered=misses.filter(d=>gameMet(d)!==null);
  const sales=ratio(met,knownSales.length),gameHits=covered.filter(d=>gameMet(d)).length;
  // The counter denominator is every missed night. Missing evidence cannot narrow it.
  const game=!days.length||knownSales.length!==days.length||covered.length!==misses.length?null:
    misses.length?ratio(gameHits,misses.length):10;
  // A confirmed unsold night has no ADR. Missing evidence on a sold night
  // must never narrow the denominator and award a partial-period score.
  const roomRows=bands.map((_,i)=>days.flatMap(d=>i===5&&d.privateStay?.sold===0&&d.mix?.[1]?.sold===0?[]:[bandPoints(d.rooms[i],i)]));
  const roomScores=roomRows.map(combine);
  const roomCount=roomRows.flat().filter(known).length;
  const profiles=total(days.map(d=>d.dob?.guests??0)),captured=total(days.map(d=>d.dob?.captured??0));
  const dob=ratio(captured,profiles),journeys=journey?ratio(journey.reached*100,journey.guests*journeyGoalPct):null;
  const events=days.flatMap(d=>d.activities??[]),filed=events.filter(e=>e.filed).length;
  const required=total(events.map(e=>e.required??0)),logged=total(events.map(e=>e.done??0));
  const promotions=ratio(logged,required),debrief=ratio(filed,events.length);
  const ranks=(social??[]).map(scanRank).filter(r=>r.rank!==null);
  const firsts=ranks.filter(r=>r.rank===1).length,rank=ratio(firsts,ranks.length);
  // A PULSE import can change density, never the dates used for guest reviews.
  const byDate=new Map(source.weeklyReviews?.map(row=>[row.date,row]));
  const reviewDays=days.map(({date})=>{
    const row=byDate.get(date);
    return {date,ratings:row?.scoresTenths?.map(n=>n/10),count:row?.count??null,average:row?.count?row.totalTenths/(10*row.count):null};
  });
  const matched=days.flatMap(({date})=>byDate.get(date)??[]);
  const reviewCount=matched.length&&matched.length===days.length?total(matched.map(d=>d.count)):null;
  const reviewAverage=reviewCount?total(matched.map(d=>d.totalTenths))/(10*reviewCount):null;
  const socialScore=combine([rank,reviewAverage]);
  const areas=[
    {name:'Rooms',score:combine(roomScores),partial:roomScores.some(x=>x===null)},
    {name:'Bar',score:combine([sales,game]),partial:knownSales.length!==days.length||covered.length!==misses.length},
    {name:'Front Desk',score:combine([dob,journeys]),partial:days.some(d=>!d.dob||d.dob.partial)},
    {name:'Activities',score:combine([promotions,debrief]),partial:days.some(d=>!d.activities)||events.some(e=>e.required===null)},
    {name:'Social',score:socialScore,partial:ranks.length!==social?.length||reviewAverage===null}
  ];
  const house=combine(areas.map(a=>a.score));
  return {house,areas,reviewDays,reviewCount,reviewAverage,socialScore,partial:days.length!==selected.length||areas.some(a=>a.partial||a.score===null),
    open:selected.slice(days.length),met,knownSales:knownSales.length,sales,game,gameHits,covered:covered.length,misses:misses.length,
    roomCount,roomScores,profiles,captured,dob,journeys,required,logged,events:events.length,filed,promotions,debrief,firsts,rank,scans:ranks.length};
}
