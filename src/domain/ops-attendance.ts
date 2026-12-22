import {dayInMexico} from './owner-interventions';
import {nameOf,opsPeople,totalMinutes,type Visit} from './ops-visits';
import {isDay} from './ops-day';
import {reportingDates} from './reporting-period';

export type Attendance=Pick<Visit,'personId'|'start'|'end'>;
export type AttendanceLog={today:string;visits:Attendance[]};

// Deliberately exclude field notes, evidence, account ids and checklist contents.
export function attendanceRow({personId,start,end}:Attendance):Attendance{
 if(!opsPeople.some(p=>p.personId===personId)||typeof start!=='string'||!Number.isFinite(Date.parse(start))||
    (end!==undefined&&(typeof end!=='string'||!Number.isFinite(Date.parse(end))||Date.parse(end)<Date.parse(start))))
  throw Error('Invalid OPS visit');
 return {personId,start,end};
}
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function attendance(log:AttendanceLog,from:string,to:string,person=''){
 if(!isDay(from)||!isDay(to)||to>log.today||from>to)throw Error('Choose a valid date range through today.');
 const days=reportingDates(from,to).reverse();
 const rows=log.visits.map(attendanceRow).filter(v=>!person||v.personId===person)
  .map(v=>({...v,date:dayInMexico(new Date(v.start))}))
  .filter(v=>from<=v.date&&v.date<=to)
  .sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))
  .map(v=>({...v,name:nameOf(v.personId),minutes:totalMinutes(v),arrival:clock.format(new Date(v.start)),
   departure:v.end?clock.format(new Date(v.end)):'',endDate:v.end?dayInMexico(new Date(v.end)):''}));
 const people=opsPeople.map(p=>{
  const visits=rows.filter(v=>v.personId===p.personId);
  return {name:p.name,visits:visits.length,days:new Set(visits.map(v=>v.date)).size,
   open:visits.filter(v=>!v.end).length,minutes:visits.reduce((n,v)=>n+v.minutes,0)};
 }).filter(p=>p.visits);
 return {people,days:days.map(date=>({date,rows:rows.filter(v=>v.date===date)})),visits:rows.length,
  open:rows.filter(v=>!v.end).length,minutes:rows.reduce((n,v)=>n+v.minutes,0)};
}
