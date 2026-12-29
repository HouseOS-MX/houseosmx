import {HOUSE_OCCUPANCY_TARGET,HOUSE_SCORE_START,HOUSE_SCORE_WEIGHTS,houseScoreLimit,type HouseDayScore,type HouseScoreItem} from './house-day-score';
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
  dailyScores?:HouseDayScore[];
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
export function bandPoints(value:Value,i:number,date=HOUSE_SCORE_START){
  const [,low,high]=bands[i];
  const occupancy=i===0||i===1||i===4;
  return !known(value)?null:value>high||(occupancy&&date>=HOUSE_SCORE_START&&value===high)?10:value>=low?5:0;
}
export function gameMet(day:ScoreDay){
  return day.net===null||day.net>=barDailyGoal(day.date)||!day.drinks||day.entries===null?null:day.entries*10>=day.drinks*9;
}
// The ring total is historical. Sales and DOB retain their closed report
// sources. From formula 4, the saved occupancy shortfall goes directly to House.
type Loss={label:string;points:number};
const fixedChecks=(day:HouseDayScore|null)=>day?.formula===3||day?.formula===4;
function occupancyLoss(day:HouseDayScore|null){
  if(day?.formula!==4)return undefined;
  const rows=day.items.filter(i=>i.area==='Rooms'&&i.key==='occupancy');
  const item=rows[0];
  if(rows.length!==1||typeof item.credit!=='number'||!(item.credit>=0&&item.credit<=1)||
     !Number.isFinite(item.lost)||item.lost<0||item.lost>HOUSE_OCCUPANCY_TARGET)return null;
  return item.lost;
}

// Reuse the exact deduction at close, including any per-check cap. Historical
// scores used a changing denominator, so only their raw credits are comparable.
function savedCredit(item:HouseScoreItem,fixed:boolean){
  if(typeof item.credit!=='number'||!(item.credit>=0&&item.credit<=1))return null;
  if(!fixed)return item.credit;
  const limit=houseScoreLimit(item.key);
  return limit>0&&item.lost>=0&&item.lost<=limit?1-item.lost/limit:null;
}

// The summary and each seven-day table use the same rules on their own dates.
export function roomResults(days:ScoreDay[],dailyScores?:HouseDayScore[]){
  const history=days.map(({date})=>{
    const candidates=dailyScores?.filter(row=>row.date===date&&row.status==='CLOSED');
    const before=date<HOUSE_SCORE_START;
    const result=!before&&candidates?.length===1?candidates[0]:null;
    return {date,before,result,occupancy:occupancyLoss(result)};
  });
  const eligible=history.filter(row=>!row.before);
  const direct=history.filter(row=>row.occupancy!==undefined);
  // Divide by all closed days. Earlier days contribute their original room
  // deduction instead, in proportion to their share of this report.
  const occupancy=direct.length?{
    days:direct.length,earlier:history.length-direct.length,
    lost:eligible.some(row=>!row.result)||direct.some(row=>row.occupancy===null)?null:
      total(direct.map(row=>row.occupancy!))/(10*history.length)
  }:null;
  // A confirmed unsold night has no ADR. Missing evidence on a sold night
  // must never narrow the denominator and award a partial-period score.
  const roomRows=bands.map((_,i)=>days.flatMap((d,index)=>{
    if(i===0&&history[index].occupancy!==undefined)return [];
    if(i===5&&d.privateStay?.sold===0&&d.mix?.[1]?.sold===0)return [];
    return [bandPoints(d.rooms[i],i,d.date)];
  }));
  const roomScores=roomRows.map(combine);
  const roomCount=roomRows.flat().filter(known).length;
  return {history,occupancy,roomCount,roomScores};
}

function dailyResults({history,occupancy}:ReturnType<typeof roomResults>){
  const eligible=history.filter(row=>!row.before);
  const average=combine(eligible.map(({result})=>result&&!result.partial?result.percent:null));
  // Undefined denotes an explicit exemption. Missing or pending evidence
  // withholds the measure rather than improving it by dropping a day.
  function measure(area:HouseScoreItem['area'],key?:string,parts?:Loss[],days=eligible):Value|undefined{
    const deductions=new Map<string,Loss>();
    const marks:number[]=[];
    for(const {result} of days){
      if(!result)return null;
      const checks=result.items.filter(row=>row.area===area&&(key?row.key===key:row.key!=='sales'));
      if(!checks.length||new Set(checks.map(c=>c.key)).size!==checks.length)return null;
      if(area==='Bar'&&(!checks.some(c=>c.key==='opening')||!checks.some(c=>c.key==='closing')))return null;
      const applicable=checks.filter(c=>c.credit!=='NA');
      if(!applicable.length)continue;
      let mark=0;
      for(const check of applicable){
        const credit=savedCredit(check,fixedChecks(result));
        if(credit===null)return null;
        mark+=10*credit;
        if(!parts||credit===1)continue;
        // A day's weight is shared only by checks due that day.
        const portion=deductions.get(check.key)??{label:check.label,points:0};
        if(check.key==='maintenance'&&check.label==='Overdue repairs')portion.label=check.label;
        portion.points+=10*(1-credit)/applicable.length;
        deductions.set(check.key,portion);
      }
      marks.push(mark/applicable.length);
    }
    if(parts&&marks.length)for(const row of deductions.values())parts.push({...row,points:row.points/marks.length});
    return !days.length?null:marks.length?mean(marks):undefined;
  }
  const barLosses:Loss[]=[],opsLosses:Loss[]=[];
  const fixed=eligible.filter(d=>fixedChecks(d.result));
  const earlier=eligible.filter(d=>!fixedChecks(d.result));
  function operations(){
    if(!fixed.length)return measure('Operations',undefined,opsLosses);
    // Keep each field's budget fixed. A day without occupied turnovers must
    // neither dilute an inspection loss nor transfer points to other checks.
    const losses:Loss[]=[];
    let applicable=false;
    for(const key of ['walkthrough','morningHuddle','afternoonHuddle','housekeeping','handover','inspections','maintenance','exceptions']){
      const field:Loss[]=[];
      const mark=measure('Operations',key,field,fixed);
      if(mark===null)return null;
      if(mark===undefined)continue;
      applicable=true;
      const share=houseScoreLimit(key)/HOUSE_SCORE_WEIGHTS.Operations;
      for(const loss of field)losses.push({...loss,points:loss.points*share*fixed.length/eligible.length});
    }
    if(!applicable)return null;
    // A selection spanning the rule change preserves the former daily weights.
    if(earlier.length){
      const prior:Loss[]=[];
      if(measure('Operations',undefined,prior,earlier)==null)return null;
      for(const loss of prior)losses.push({...loss,points:loss.points*earlier.length/eligible.length});
    }
    for(const loss of losses){
      const existing=opsLosses.find(row=>row.label===loss.label);
      if(existing)existing.points+=loss.points;
      else opsLosses.push(loss);
    }
    return 10-total(opsLosses.map(loss=>loss.points));
  }
  return {history,average,occupancy,barLosses,opsLosses,fixedDays:fixed.length,earlierDays:earlier.filter(d=>d.result).length,
    partial:!eligible.length||eligible.length!==history.length||average===null,
    checklist:measure('Bar',undefined,barLosses),birthday:measure('Front Desk','birthday'),followUp:measure('Front Desk','followUp'),
    preflight:measure('Activities','preflight'),execution:measure('Activities','execution'),operations:operations()};
}
export function scorecard(source:ScoreSource,independent=source.independent){
  const {days}=source,{journey,social}=independent;
  const rooms=roomResults(days,source.dailyScores);
  const daily=source.to>=HOUSE_SCORE_START?dailyResults(rooms):null;
  const selected=barReportDates(source.from,source.to,source.today);
  const knownSales=days.filter(d=>known(d.net)),misses=knownSales.filter(d=>d.net!<barDailyGoal(d.date));
  const met=knownSales.length-misses.length,covered=misses.filter(d=>gameMet(d)!==null);
  const sales=ratio(met,knownSales.length),gameHits=covered.filter(d=>gameMet(d)).length;
  // The counter denominator is every missed night. Missing evidence cannot narrow it.
  const game=!days.length||knownSales.length!==days.length||covered.length!==misses.length?null:
    misses.length?ratio(gameHits,misses.length):10;
  const {roomCount,roomScores,occupancy}=rooms;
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
  type Metric=[label:string,score:Value|undefined,breakdown?:Loss[],share?:number];
  // Every displayed loss uses the same denominator as the corresponding mark.
  function area(name:keyof typeof HOUSE_SCORE_WEIGHTS,partial:boolean,...inputs:Metric[]){
    const metrics=inputs.filter((m):m is [string,Value,Loss[]?,number?]=>m[1]!==undefined);
    const weight=daily?HOUSE_SCORE_WEIGHTS[name]:20;
    const unconfirmed=metrics.flatMap(([label,mark])=>mark===null?[label]:[]);
    // Keep each of the six remaining room measures at 25/7. No synthetic
    // occupancy mark and no reallocation of its share to the other measures.
    const direct=name==='Rooms'&&occupancy;
    const denominator=direct?bands.length:metrics.length;
    const losses=metrics.flatMap(([label,mark,parts,share=1])=>mark===null||mark>=10?[]:
      (parts??[{label,points:10-mark}]).map(loss=>({...loss,points:loss.points*weight*share/(100*denominator)})));
    const score=direct?(unconfirmed.length?null:10-total(losses.map(loss=>loss.points))*100/weight):combine(metrics.map(m=>m[1]));
    return {name,score,partial:partial||unconfirmed.length>0,weight,unconfirmed,losses,
      lost:score===null?null:(10-score)*weight/100};
  }
  // A published plan can require zero promotions. Its preflight, execution
  // and debrief still count. Missing plans cannot imply an exemption.
  const promotionExempt=!!daily&&events.length>0&&days.every(d=>d.activities)&&events.every(e=>e.required===0);
  const areas=[
    area('Rooms',false,...bands.map<Metric>(([label],i)=>i===0&&occupancy?
      ['Earlier occupancy',occupancy.earlier?roomScores[i]:undefined,undefined,occupancy.earlier/days.length]:[label,roomScores[i]])),
    area('Bar',knownSales.length!==days.length||covered.length!==misses.length,
      ['Sales targets',sales],['Counter usage',game],['Opening and closing',daily?.checklist,daily?.barLosses]),
    area('Front Desk',days.some(d=>!d.dob||d.dob.partial),
      ['DOB capture',dob],['Guest Journeys',journeys],['Birthday care',daily?.birthday],['Follow-ups',daily?.followUp]),
    area('Activities',days.some(d=>!d.activities)||events.some(e=>e.required===null),
      ['Promotions',promotionExempt?undefined:promotions],['Debriefs',debrief],['Preflights',daily?.preflight],['Execution',daily?.execution]),
    area('Social',ranks.length!==social?.length||reviewAverage===null,['Social density',rank],['Hostelworld',reviewAverage])
  ];
  if(daily)areas.push(area('Operations',false,['Daily checks',daily.operations??null,daily.opsLosses]));
  const subtotal=areas.every(a=>known(a.score))?total(areas.map(a=>a.score!*a.weight))/100:null;
  const house=subtotal===null||occupancy?.lost===null?null:Math.max(0,subtotal-(occupancy?.lost??0));
  return {house,subtotal,areas,daily,promotionExempt,reviewDays,reviewCount,reviewAverage,socialScore,
    partial:house===null||days.length!==selected.length||!!daily?.partial||areas.some(a=>a.partial),
    open:selected.slice(days.length),met,knownSales:knownSales.length,sales,game,gameHits,covered:covered.length,misses:misses.length,
    roomCount,roomScores,profiles,captured,dob,journeys,required,logged,events:events.length,filed,promotions,debrief,firsts,rank,scans:ranks.length};
}
