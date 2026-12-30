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
type ClockEvent={at:string;device:string;requestId:string};
// Legacy arrivals have no out field. New arrivals explicitly await a manual out (null).
export type Punch=Shift&{at:string;arrival:string;late:number;device:string;requestId?:string;out?:ClockEvent|null};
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
 // Only associate an early arrival to the next published shift.
 const match=current[0]??shifts.find(s=>s.day===day||s.start-minute<=120);
 if(!match||current.some(s=>s.start!==match.start||s.end!==match.end))return null;
 return match;
}
export function newPunch(s:Shift,device:string,at:Date,requestId:string):Punch{
 const {time,minute}=localClock(at);
 return {...s,device,at:at.toISOString(),arrival:time,late:Math.max(0,minute-s.start),requestId,out:null};
}
export const matchingPunch=(p:Punch,s:Shift)=>p.personId===s.personId&&p.day===s.day&&(p.id===s.id||(p.start===s.start&&p.end===s.end));

export type Direction='in'|'out';
type Decision=
 | {duplicate:Direction;punch:Punch;waitSeconds?:number}
 | {action:'in';shift:Shift}
 | {action:'out';punch:Punch}
 | {error:string;choice?:{inStart:string;outEnd:string;alreadyOut?:string}};

// A late departure records the actual time only. It never changes the scheduled shift or approves pay.
const lateOutMinutes=4*60;
export function resolvePunch(shifts:Shift[],punches:Punch[],personId:string,now:Date,requestId:string,direction?:Direction):Decision{
 const mine=punches.filter(p=>p.personId===personId);
 for(const p of mine){
  if(p.requestId===requestId)return {duplicate:'in',punch:p};
  if(p.out?.requestId===requestId)return {duplicate:'out',punch:p};
 }
 const last=mine.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
 const {minute}=localClock(now);
 const shift=findShift(shifts,personId,now);
 const adjacent=last&&shift&&shift.start===last.end&&shift.start<=minute;
 if(last){
  const elapsed=now.getTime()-Date.parse(last.out?.at??last.at);
  // The duplicate guard must not force a late arrival at an immediate handoff.
  if(elapsed>=0&&elapsed<60_000&&last.out&&adjacent&&!mine.some(p=>matchingPunch(p,shift))){
   if(direction==='in')return {action:'in',shift};
   if(!direction)return {error:'Confirm the next clock-in.',choice:{inStart:shift.from,outEnd:last.to,alreadyOut:localClock(new Date(last.out.at)).time}};
  }
  if(elapsed<60_000)return {duplicate:last.out?'out':'in',punch:last,waitSeconds:Math.ceil((60_000-elapsed)/1000)};
 }
 const current=shifts.filter(s=>s.personId===personId&&s.start<=minute&&minute<s.end);
 if(!shift&&current.length)return {error:'Published shifts overlap. Ask a manager to check the schedule.'};

 // A later shift supersedes a missed departure, except at a shared handoff between adjacent shifts.
 const open=last&&!last.out&&(minute<last.end||(last.out===null&&minute<=last.end+lateOutMinutes))
  &&(adjacent||!shifts.some(s=>s.personId===personId&&s.start>=last.end&&s.start<=minute&&!matchingPunch(last,s)));
 if(open&&!adjacent&&current.some(s=>!matchingPunch(last,s)))return {error:'Shift times overlap. Ask a manager to check the schedule.'};
 const ambiguous=open&&shift&&!matchingPunch(last,shift)&&minute>=last.end&&shift.start-minute<=120;
 if(ambiguous&&!direction)return {error:'Choose which shift to record.',choice:{inStart:shift.from,outEnd:last.to}};
 if(direction&&!ambiguous)return {error:'The shift changed. Enter your code again to check the current shift.'};
 if(open&&direction!=='in')return {action:'out',punch:last};
 if(shift){
  const prior=mine.find(p=>matchingPunch(p,shift));
  if(!prior)return {action:'in',shift};
  if(prior.out)return {duplicate:'out',punch:prior};
  return {error:'This shift already has a clock-in. Ask a manager to check the schedule.'};
 }
 if(last?.out&&minute<=last.end+lateOutMinutes)return {duplicate:'out',punch:last};
 return {error:'No matching published shift. Check the code or ask a manager.'};
}

function departureDetails(p:Punch|undefined,minute:number):{
 outStatus?:'Open'|'Missing'|'Recorded'|'Automatic';departure?:string;departureDay?:string;autoOut?:string
}{
 if(!p)return {};
 if(p.out){
  const {day,time}=localClock(new Date(p.out.at));
  return {outStatus:'Recorded',departure:time,departureDay:day};
 }
 if(minute<p.end)return {outStatus:'Open'};
 return p.out===undefined?{outStatus:'Automatic',autoOut:p.to}:{outStatus:'Missing'};
}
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
   late:punch?.late,status,...departureDetails(punch,minute)};
 })};
}
export type AttendanceWeek=ReturnType<typeof attendanceWeek>;
