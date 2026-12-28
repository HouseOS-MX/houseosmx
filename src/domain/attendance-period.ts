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
