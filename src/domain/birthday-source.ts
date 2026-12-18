import {birthdayCalendarDate} from './birthday-activation';

export const BIRTHDAY_CONFIRMATION_MS=600_000;
export type BirthdaySourcePhase='CURRENT'|'LAST_CONFIRMED'|'INCOMPLETE'|'EXPIRED'|'UNAVAILABLE';
type Row={birthdayInDays:number|null;birthdayDate?:string|null;reservationID?:string;guestID?:string|null;guestName?:string};
export type TodayBirthdayEvidence={emptyTodayAsOf?:string;date:string;lastAttemptAt:string;confirmedAt:string|null;status:'COMPLETE'|'INCOMPLETE'|'FAILED';partialCoverage:boolean;scope?:'VERIFIED_CURRENT_GUESTS'};
export type BirthdayEvidenceInput={date:string;birthdays?:Row[];upcomingBirthdays?:Row[];retained?:boolean;dobSync?:{status?:string;lastConfirmedAt?:string|null;todayCheck?:TodayBirthdayEvidence;horizonConfirmedAt?:string|null;quality?:{birthdays?:{status:string;populationComplete:boolean;unresolved:number};roster?:{status:string}}};guestDataCoverage?:{birthdayAlertsComplete?:boolean|null;populationComplete?:boolean}};
export type BirthdayCounts={today:number|null;tomorrow:number|null;later:number|null;upcoming:number|null};
export type BirthdayLastConfirmed=BirthdayCounts&{date:string;asOf:string};
const unknown:BirthdayCounts={today:null,tomorrow:null,later:null,upcoming:null};
type CheckedBirthdaySource={date?:string;dobSync?:{todayCheck?:TodayBirthdayEvidence}};
/** A newer canonical attempt can withdraw a positive without renewing its confirmation. */
export function hasNewerBirthdayCheck(current:CheckedBirthdaySource|null,incoming:CheckedBirthdaySource,now=Date.now()){
 const next=incoming.dobSync?.todayCheck,prior=current?.dobSync?.todayCheck,at=Date.parse(next?.lastAttemptAt??''),before=Date.parse(prior?.lastAttemptAt??'');
 return next?.date===incoming.date&&(!current?.date||current.date===incoming.date)&&Number.isFinite(at)&&at<=now&&(!Number.isFinite(before)||at>before);
}
export function birthdayCountsLabel(counts:BirthdayCounts){
 if((counts.today??0)>0)return `${counts.today} birthday${counts.today===1?'':'s'} today`;
 if((counts.tomorrow??0)>0)return `${counts.tomorrow} birthday${counts.tomorrow===1?'':'s'} tomorrow`;
 if((counts.later??0)>0)return `${counts.later} upcoming birthday${counts.later===1?'':'s'}`;
 return counts.today===0?'No birthday alert':'Birthday data unavailable';
}

/** Shared calendar/quality/expiry policy. Transport completion never renews source authority. */
export function assessBirthdaySource(source:BirthdayEvidenceInput|null,date:string,now:number,failed=false){
 const result=(phase:BirthdaySourcePhase,message:string,asOf:string|null=null,counts=unknown,lastConfirmed:BirthdayLastConfirmed|null=null,verifiedEmptyToday=false)=>({phase,message,asOf,counts,lastConfirmed,...(verifiedEmptyToday?{verifiedEmptyToday}:{})});
 if(!source||source.date!==date)return result('UNAVAILABLE',source?'Birthday source calendar date does not match.':'Birthday source unavailable.');
 if(source.dobSync?.todayCheck){
  const check=source.dobSync.todayCheck,asOf=check.confirmedAt,age=now-Date.parse(asOf??'');
  if(check.date!==date)return result('UNAVAILABLE','Birthday check calendar date does not match.');
  if(!Array.isArray(source.birthdays)||!Array.isArray(source.upcomingBirthdays))return result('INCOMPLETE','Birthday check remains incomplete.',asOf);
  const rows=source.birthdays;
  if(rows.some(r=>!r||r.birthdayDate!==date||r.birthdayInDays!==0))return result('INCOMPLETE','Birthday check remains incomplete.',asOf);
  const nextDate=new Date(Date.parse(date+'T12:00:00Z')+86_400_000).toISOString().slice(0,10);
  if(check.scope==='VERIFIED_CURRENT_GUESTS'&&source.upcomingBirthdays.some(r=>!r||![0,1].includes(r.birthdayInDays??-1)||r.birthdayDate!==(r.birthdayInDays===0?date:nextDate)))return result('INCOMPLETE','Birthday check remains incomplete.',asOf);
  const count=new Set(rows.map(r=>JSON.stringify([r.reservationID,r.guestID??r.guestName]))).size;
  // A verified, fully matched roster proves today only. The wider scan keeps
  // its original status and clock, including any unresolved future dates.
  if(check.emptyTodayAsOf&&check.scope==='VERIFIED_CURRENT_GUESTS'&&check.status!=='FAILED'&&!failed&&
     source.dobSync?.status!=='FAILED'&&!count&&!source.upcomingBirthdays.some(g=>g.birthdayInDays===0)){
   const stamp=check.emptyTodayAsOf,elapsed=now-Date.parse(stamp);
   if(elapsed>=0&&elapsed<=BIRTHDAY_CONFIRMATION_MS&&birthdayCalendarDate(stamp)===date){
    const futureConfirmed=check.status==='COMPLETE'&&age>=0&&age<=BIRTHDAY_CONFIRMATION_MS&&asOf&&birthdayCalendarDate(asOf)===date;
    return result('CURRENT','No birthdays today. All current in-house guests have a verified date of birth.',stamp,
     {...unknown,today:0,tomorrow:futureConfirmed?source.upcomingBirthdays.filter(g=>g.birthdayInDays===1).length:null},null,true);
   }
  }
  const tomorrow=check.scope==='VERIFIED_CURRENT_GUESTS'?source.upcomingBirthdays.filter(r=>r.birthdayInDays===1).length:null;
  const last=(count||(tomorrow??0)>0)&&asOf&&Number.isFinite(age)&&age>=0&&birthdayCalendarDate(asOf)===date?{...unknown,today:count,tomorrow,date,asOf}:null;
  if(Number.isFinite(age)&&age>=0&&(age>BIRTHDAY_CONFIRMATION_MS||birthdayCalendarDate(asOf!)!==date))return result('EXPIRED','Birthday confirmation expired; current birthday check required.'+(check.partialCoverage?' Partial DOB coverage; additional birthdays may be unknown.':''),asOf,unknown,last);
  if(check.status==='FAILED'||failed)return result(last?'LAST_CONFIRMED':'UNAVAILABLE','Birthday check failed; current counts are unknown.'+(last?' Last confirmed birthdays retained with their original confirmation time.':'')+(check.partialCoverage?' Partial DOB coverage; additional birthdays may be unknown.':''),asOf,unknown,last);
  if(check.status!=='COMPLETE'||!Number.isFinite(age)||age<0)return result('INCOMPLETE','Birthday check remains incomplete; confirmed birthdays only. Partial DOB coverage; additional birthdays may be unknown.',asOf,Number.isFinite(age)&&age>=0&&(count>0||(tomorrow??0)>0)?{...unknown,today:count>0?count:null,tomorrow:(tomorrow??0)>0?tomorrow:null}:unknown,last);
  if(check.scope==='VERIFIED_CURRENT_GUESTS')return result('CURRENT',(count?'Confirmed birthdays today.':'No confirmed birthdays today.')+' Checked available DOBs for verified current guests.'+(check.partialCoverage?' Partial DOB coverage; missing DOBs or unidentified guest positions may hide additional birthdays.':''),asOf,{...unknown,today:count,tomorrow},last);
  const horizonAge=now-Date.parse(source.dobSync.horizonConfirmedAt??''),q=source.dobSync.quality?.birthdays;
  const horizonFresh=horizonAge>=0&&horizonAge<=BIRTHDAY_CONFIRMATION_MS&&birthdayCalendarDate(source.dobSync.horizonConfirmedAt!)===date;
  const horizonValid=q?.status==='COMPLETE'&&q.populationComplete&&q.unresolved===0&&horizonFresh;
  const future=source.upcomingBirthdays.filter(r=>(r.birthdayInDays??0)>0);
  const futureCount=(predicate:(r:Row)=>boolean)=>{const n=future.filter(predicate).length;return horizonFresh&&(n>0||horizonValid)?n:null;};
  const counts:BirthdayCounts={today:count,tomorrow:futureCount(r=>r.birthdayInDays===1),later:futureCount(r=>(r.birthdayInDays??0)>1),upcoming:horizonValid?count+future.length:null};
  const message=(count?'Confirmed birthdays today.':'No confirmed birthdays today.')+(horizonValid&&counts.upcoming===0?' No confirmed birthdays during stay in the next 7 days.':!horizonValid?' Seven-day birthday check is incomplete or expired.':'')+(check.partialCoverage?' Partial DOB coverage: some guests have no recorded DOB; additional birthdays may be unknown.':'');
  return result('CURRENT',message,asOf,counts,last);
 }
 const asOf=source.dobSync?.lastConfirmedAt??null,age=now-Date.parse(asOf??'');
 if(!Number.isFinite(age)||age<0)return result('INCOMPLETE','Birthday confirmation time is missing or invalid.');
 if(!Array.isArray(source.upcomingBirthdays)||!Array.isArray(source.birthdays))return result('INCOMPLETE','Birthday source evidence is incomplete.',asOf);
 const observed=[...source.upcomingBirthdays,...source.birthdays];
 if(observed.some(r=>!r||!Number.isInteger(r.birthdayInDays)||(r.birthdayInDays??-1)<0))return result('INCOMPLETE','Birthday source evidence is incomplete.',asOf);
 const rows=[...new Map(observed.map(r=>[JSON.stringify([r.reservationID,r.guestID??r.guestName,r.birthdayDate,r.birthdayInDays]),r])).values()];
 const q=source.dobSync?.quality?.birthdays;
 const complete=q?q.status==='COMPLETE'&&q.populationComplete&&q.unresolved===0:source.dobSync?.status==='COMPLETE'&&source.guestDataCoverage?.birthdayAlertsComplete===true&&source.guestDataCoverage.populationComplete!==false;
 const count=(predicate:(r:Row)=>boolean)=>{const n=rows.filter(predicate).length;return n||complete?n:null};
 const counts:BirthdayCounts={today:count(r=>r.birthdayInDays===0),tomorrow:count(r=>r.birthdayInDays===1),later:count(r=>(r.birthdayInDays??-1)>1),upcoming:rows.length||complete?rows.length:null};
 // Only positive obligations survive expiry. An old empty list is never proof of today's zero.
 const lastConfirmed=rows.length?{...counts,date,asOf:asOf!}:null;
 if(age>BIRTHDAY_CONFIRMATION_MS||birthdayCalendarDate(asOf!)!==date)return result('EXPIRED','Birthday confirmation expired; last confirmed birthdays only. Current counts are unknown.',asOf,unknown,lastConfirmed);
 if(!rows.length&&(failed||source.dobSync?.status==='FAILED'))return result('UNAVAILABLE','Birthday check failed; current counts are unknown.',asOf);
 if(!complete&&!rows.length)return result('INCOMPLETE','Incomplete birthday evidence cannot establish a zero count.',asOf);
 const partialCoverage=source.dobSync?.quality?.roster?.status==='PARTIAL'||source.guestDataCoverage?.populationComplete===false||source.guestDataCoverage?.birthdayAlertsComplete===false;
 const partial=!complete||partialCoverage;
 const phase=partial?'INCOMPLETE':failed||source.dobSync?.status==='FAILED'||source.retained?'LAST_CONFIRMED':'CURRENT';
 const message=(counts.today===0?'No confirmed birthdays today. ':'')+(complete&&counts.upcoming===0?'No confirmed birthdays during stay in the next 7 days. ':partial?'Confirmed birthdays only; additional birthdays may be unconfirmed.':'Confirmed birthday evidence complete.')+(partialCoverage?' Partial guest DOB coverage; zero does not prove every guest DOB is known.':'')+(failed||source.dobSync?.status==='FAILED'?' Latest birthday refresh unavailable; last confirmed evidence.':source.retained?' Last confirmed · refreshing.':'');
 return result(phase,message,asOf,counts,lastConfirmed);
}
