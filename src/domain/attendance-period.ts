import type {AttendanceWeek} from './time-clock';
import {addScheduleDays,timeMinutes,weekStartForDate} from './schedule-roster';

export type AttendancePeriod={from:string;to:string};
export const attendanceDays=({from,to}:AttendancePeriod)=>(Date.parse(to)-Date.parse(from))/86400000+1;
const validDay=(v:string)=>/^[1-9]\d{3}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function periodError(period:AttendancePeriod){
 if(!validDay(period.from)||!validDay(period.to))return 'Choose a valid start and end date.';
 if(period.from>period.to)return 'Choose an end date on or after the start date.';
 if(attendanceDays(period)>366)return 'Select up to 366 days at a time.';
 return '';
}

export function attendanceWeeks(period:AttendancePeriod){
 const error=periodError(period);
 if(error)throw Error(error);
 const first=weekStartForDate(period.from),last=weekStartForDate(period.to);
 const weeks=[first];
 while(weeks[weeks.length-1]<last)weeks.push(addScheduleDays(weeks[weeks.length-1],7));
 return weeks;
}

export function attendancePresets(today:string){
 const monday=weekStartForDate(today),month=today.slice(0,8)+'01',prev=addScheduleDays(month,-1);
 const yesterday=addScheduleDays(today,-1);
 return {
  'Today':{from:today,to:today},
  'Yesterday':{from:yesterday,to:yesterday},
  'Last 7 days':{from:addScheduleDays(today,-6),to:today},
  'This week':{from:monday,to:addScheduleDays(monday,6)},
  'Last week':{from:addScheduleDays(monday,-7),to:addScheduleDays(monday,-1)},
  'Month to date':{from:month,to:today},
  'Last month':{from:prev.slice(0,8)+'01',to:prev},
 };
}

// The dates always refer to the shift's scheduled start day in Mexico City.
export function startsInWindow(start:string,after:string,before:string){
 const value=timeMinutes(start),low=timeMinutes(after)??0,high=timeMinutes(before)??1439;
 if(value===null)return false;
 return low<=high?value>=low&&value<=high:value>=low||value<=high;
}

type AttendanceRow=AttendanceWeek['rows'][number];

// Names can change between the saved arrival and today's schedule.
export function attendanceStaff(rows:readonly Pick<AttendanceRow,'personId'|'name'>[]){
 const names=new Map(rows.map(row=>[row.personId,row.name]));
 const staff=Array.from(names,([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
 return staff.map(({id,name},i)=>{
  const duplicate=staff[i-1]?.name===name||staff[i+1]?.name===name;
  return {id,label:duplicate?name+' · '+id.slice(-6):name};
 });
}

// Status buttons narrow the table, but the period totals always cover the selected staff and hours.
export function attendanceSummary<T extends Pick<AttendanceRow,'personId'|'start'|'status'|'late'>>(
 rows:readonly T[],personId:string,after:string,before:string
){
 const shifts=rows.filter(row=>(!personId||row.personId===personId)&&startsInWindow(row.start,after,before));
 const late=shifts.filter(row=>row.status==='Late');
 return {shifts,lateCount:late.length,lateMinutes:late.reduce((total,row)=>total+(row.late??0),0)};
}
