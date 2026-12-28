import {cookies} from 'next/headers';
import {hasPropertyAccess} from '@/config/access/permissions';
import {resolvedAccessProfileForUser} from './access-control';
import {clockAccounts,getSharedDocument,readSharedDocumentFields,readSharedDocumentFieldsMany,saveSharedDocument,sessionUser,type StoredUser} from './house-store';
import {attendanceWeek,clockPeople,clockShifts,DEVICE,findShift,localClock,matchingPunch,newPunch,type Punch} from '@/domain/time-clock';
import type {RosterPerson,ScheduleAssignment} from '@/domain/tools';
import {attendanceWeeks,type AttendancePeriod} from '@/domain/attendance-period';
import {weekStartForDate} from '@/domain/schedule-roster';
const property=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
export const configScope='time-clock-config-v1:'+property;
const weekly=(week:string)=>'time-clock-week-v1:'+property+':'+week;
export const answer=(data:object,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export const failure=(error:string,status=400)=>answer({error},status);
export const unavailable=()=>failure('Time Clock is unavailable. Check the connection and try again.',503);
export async function identity(device=false){
 const store=await cookies();
 return sessionUser(store.get('houseos_session')?.value,device);
}
export async function manager(){
 const user=await identity();
 if(!user)return null;
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,property))return null;
 return {user,profile};
}
export function localPost(req:Request){
 const origin=req.headers.get('origin');
 return req.headers.get('content-type')?.split(';')[0]==='application/json'&&(!origin||origin===new URL(req.url).origin||(req.headers.get('sec-fetch-site')==='same-origin'&&new URL(origin).host===req.headers.get('host')))
  &&!['cross-site','same-site'].includes(req.headers.get('sec-fetch-site')||'');
}
export async function roster(){
 const [doc,users]=await Promise.all([readSharedDocumentFields('tools',['people','scheduleAssignments']),clockAccounts()]);
 const raw=doc?.state as {people?:RosterPerson[];scheduleAssignments?:ScheduleAssignment[]}|undefined;
 if(!Array.isArray(raw?.people)||!Array.isArray(raw.scheduleAssignments))throw Error('Missing published schedule source');
 const people=clockPeople(raw.people,users);
 return {people,shifts:clockShifts(raw.scheduleAssignments,people),device:users.find(u=>u.role===DEVICE&&u.displayName===DEVICE)};
}
async function records(week:string){
 const doc=await getSharedDocument(weekly(week));
 const rows=(doc?.state as {punches?:Punch[]})?.punches;
 if(doc&&!Array.isArray(rows))throw Error('Unreadable week');
 return {rev:doc?.revision||0,rows:rows||[]};
}
export async function enabledAt(){
 const doc=await getSharedDocument(configScope);
 const at=(doc?.state as {enabledAt?:string})?.enabledAt;
 if(doc&&(!at||!Number.isFinite(Date.parse(at))))throw Error('Invalid clock activation');
 return at;
}
export async function report(period:AttendancePeriod){
 const weeks=attendanceWeeks(period);
 const [source,logs,enabled]=await Promise.all([
  roster(),readSharedDocumentFieldsMany(weeks.map(weekly),['punches']),enabledAt()
 ]);
 const now=new Date();
 const rows=weeks.flatMap(week=>{
  const doc=logs.get(weekly(week));
  const punches=(doc?.state as {punches?:Punch[]})?.punches;
  if(doc&&!Array.isArray(punches))throw Error('Unreadable week');
  return attendanceWeek(week,source.shifts,punches??[],now,enabled).rows;
 }).filter(row=>row.day>=period.from&&row.day<=period.to);
 return {...period,week:weeks[0],last:period.to,today:localClock(now).day,enabled:!!enabled,rows};
}
// Short device-level throttle. The keypad never lists staff or stores submitted codes.
async function throttle(device:string,now:Date){
 const key='time-clock-limit-v1:'+device,stamp=now.getTime();
 for(let i=0;i<5;i++){
  const doc=await getSharedDocument(key);
  const recent=((doc?.state as {times:number[]})?.times??[]).filter(n=>n>stamp-60000);
  if(recent.length>=20)return false;
  const saved=await saveSharedDocument(key,{times:[...recent,stamp]},doc?.revision||0,DEVICE);
  if(saved.ok)return true;
 }
 throw Error('Clock busy');
}
export async function clockIn(account:StoredUser,code:string){
 const now=new Date();
 if(!await throttle(account.id,now))return failure('Too many entries. Try again in a minute.',429);
 const [source,activated]=await Promise.all([roster(),enabledAt()]);
 if(!activated||source.device?.id!==account.id||!source.device.active)return failure('Time Clock is not active.',403);
 const persons=source.people.filter(p=>p.code===code);
 const person=persons.length===1?persons[0]:null;
 const shift=person&&findShift(source.shifts,person.id,now);
 if(!shift||!person)return failure('No matching published shift. Check the code or ask a manager.',409);
 const week=weekStartForDate(shift.day);
 const receipt=(p:Punch,duplicate:boolean)=>answer({duplicate,arrival:p.arrival,day:localClock(new Date(p.at)).day,end:p.to});
 for(let i=0;i<6;i++){
  const {rows,rev}=await records(week);
  const existing=rows.find(p=>matchingPunch(p,shift));
  if(existing)return receipt(existing,true);
  const punch=newPunch(shift,account.id,now);
  const saved=await saveSharedDocument(weekly(week),{punches:[...rows,punch]},rev,DEVICE);
  if(saved.ok){
   const confirmed=(saved.document.state as {punches:Punch[]}).punches.find(p=>matchingPunch(p,shift));
   if(!confirmed||confirmed.at!==punch.at)throw Error('Unconfirmed clock-in');
   return receipt(confirmed,false);
  }
 }
 throw Error('Concurrent clock-in');
}
