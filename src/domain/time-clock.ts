import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {addScheduleDays,scheduleInterval,scheduleEndDate,timeMinutes,weekStartForDate} from './schedule-roster';
import {validAccessCode} from './user-code-policy';
import type {RosterPerson,ScheduleAssignment} from './tools';

export const DEVICE='Time Clock';
export const RESERVATION='Clock only';
export const clockIdentity=(role:string)=>role===DEVICE||role===RESERVATION;
export const clockLabel=(id:string)=>'Clock only · '+id;
export const canReadAttendance=(role:string,p:AccessProfile|null)=>!!p&&['Owner','General Manager','Operations Manager'].includes(role)&&hasPermission(p,'TOOLS_REPORTS');
type Account={id:string;displayName:string;userCode:string;active:boolean;role:string};
export type ClockPerson={id:string;name:string;code:string;kind:'House OS'|'Clock only'|'Unassigned'|'Check access'};
export function clockPeople(people:RosterPerson[],users:Account[]):ClockPerson[]{
 const eligible=people.filter(p=>p.active&&p.staffType!=='VOLUNTEER'&&p.id);
 return eligible.flatMap((p):ClockPerson[]=>{
  const auth=p.authUserId?users.find(u=>u.id===p.authUserId):undefined;
  if(auth?.role==='Volunteer')return [];
  const reserved=users.find(u=>u.role===RESERVATION&&!u.active&&u.displayName===clockLabel(p.id));
  const owner=p.authUserId?auth:reserved;
  const unique=owner&&validAccessCode(owner.userCode)&&users.filter(u=>u.userCode===owner.userCode).length===1
   &&people.filter(other=>other.id===p.id).length===1;
  const linked=auth&&auth.active&&!clockIdentity(auth.role)&&(!p.userCode||p.userCode===auth.userCode)
   &&people.filter(other=>other.authUserId===auth.id).length===1;
  const usable=unique&&(p.authUserId?linked:!!reserved);
  return [{id:p.id,name:p.name,code:usable?owner.userCode:'',
   kind:usable?(p.authUserId?'House OS':'Clock only'):!p.authUserId&&!reserved?'Unassigned':'Check access'}];
 });
}

const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function localClock(at:Date){
 const parts=Object.fromEntries(fmt.formatToParts(at).map(p=>[p.type,p.value]));
 const day=parts.year+'-'+parts.month+'-'+parts.day, time=parts.hour+':'+parts.minute;
 return {day,time,minute:Date.parse(day+'T00:00:00Z')/60000+timeMinutes(time)!,week:weekStartForDate(day)};
}
export type Shift={id:string;personId:string;name:string;day:string;from:string;to:string;endDay:string;start:number;end:number};
export type Punch=Shift&{at:string;arrival:string;late:number;device:string};
export function clockShifts(schedule:ScheduleAssignment[],people:ClockPerson[]){
 const byId=new Map(people.map(p=>[p.id,p]));
 const result:Shift[]=[];
 for(const a of schedule){
  const person=a.personId&&byId.get(a.personId);
  if(!person||a.status!=='PUBLISHED'||!a.id)continue;
  const range=scheduleInterval(a);
  if(!range)continue;
  result.push({id:a.id,personId:person.id,name:person.name,day:a.date,from:a.start,to:a.end,endDay:scheduleEndDate(a),...range});
 }
 return result;
}
export function findShift(rows:Shift[],personId:string,now:Date){
 const {minute,day}=localClock(now);
 const shifts=rows.filter(s=>s.personId===personId&&s.end>minute).sort((a,b)=>a.start-b.start||b.end-a.end);
 const current=shifts.filter(s=>s.start<=minute);
 // Only associate an early arrival to the next published shift. Never close an open shift by punching again.
 const match=current[0]??shifts.find(s=>s.day===day||s.start-minute<=120);
 if(!match||current.some(s=>s.start!==match.start||s.end!==match.end))return null;
 return match;
}
export function newPunch(s:Shift,device:string,at:Date):Punch{
 const {time,minute}=localClock(at);
 return {...s,device,at:at.toISOString(),arrival:time,late:Math.max(0,minute-s.start)};
}
export const matchingPunch=(p:Punch,s:Shift)=>p.personId===s.personId&&p.day===s.day&&(p.id===s.id||(p.start===s.start&&p.end===s.end));
export function attendanceWeek(week:string,shifts:Shift[],punches:Punch[],now:Date,enabledAt?:string){
 const last=addScheduleDays(week,6),{minute,day}=localClock(now);
 const since=enabledAt?localClock(new Date(enabledAt)).minute:Infinity;
 // A recorded punch keeps the published schedule at arrival, even after a later edit or reassignment.
 const rows:Shift[]=[...punches];
 for(const s of shifts){
  if(s.day<week||s.day>last||punches.some(p=>matchingPunch(p,s))||rows.some(r=>r.personId===s.personId&&r.start===s.start&&r.end===s.end))continue;
  rows.push(s);
 }
 return {week,last,today:day,enabled:!!enabledAt,rows:rows.sort((a,b)=>a.start-b.start||a.name.localeCompare(b.name)).map(s=>{
  const punch=punches.find(p=>matchingPunch(p,s));
  const status=punch?(punch.late?'Late':'On time'):s.start<since?'Not tracked':minute<s.start?'Upcoming':minute===s.start?'Due now':'Missing';
  return {personId:s.personId,name:s.name,day:s.day,start:s.from,end:s.to,overnight:s.endDay!==s.day,
   arrival:punch?.arrival,arrivalDay:punch?localClock(new Date(punch.at)).day:undefined,
   late:punch?.late,status,autoOut:punch&&minute>=punch.end?punch.to:undefined};
 })};
}
export type AttendanceWeek=ReturnType<typeof attendanceWeek>;
