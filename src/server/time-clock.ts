import {cookies} from 'next/headers';
import {hasPropertyAccess} from '@/config/access/permissions';
import {resolvedAccessProfileForUser} from './access-control';
import {clockAccounts,getSharedDocument,getSharedDocumentsRaw,readSharedDocumentFields,readSharedDocumentFieldsMany,saveSharedDocument,sessionUser,type StoredUser} from './house-store';
import {attendanceWeek,clockPeople,clockShifts,DEVICE,localClock,newPunch,resolvePunch,type Direction,type Punch} from '@/domain/time-clock';
import type {RosterPerson,ScheduleAssignment} from '@/domain/tools';
import {attendanceWeeks,type AttendancePeriod} from '@/domain/attendance-period';
import {addScheduleDays,weekStartForDate} from '@/domain/schedule-roster';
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
function records(doc?:{state:unknown}):Punch[]{
 if(!doc)return [];
 const rows=(doc.state as {punches?:Punch[]})?.punches;
 if(!Array.isArray(rows)||rows.some(p=>!p?.personId||!Number.isFinite(Date.parse(p.at))||
  (p.out!=null&&!(Date.parse(p.out.at)>=Date.parse(p.at)))))throw Error('Unreadable week');
 return rows;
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
  return attendanceWeek(week,source.shifts,records(logs.get(weekly(week))),now,enabled).rows;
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
function receipt(p:Punch,action:Direction,duplicate:boolean,waitSeconds?:number){
 const out=action==='out'&&p.out?localClock(new Date(p.out.at)):null;
 if(action==='out'&&!out)throw Error('Unconfirmed clock-out');
 return answer({action,duplicate,waitSeconds,arrival:p.arrival,day:localClock(new Date(p.at)).day,end:p.to,
  departure:out?.time,departureDay:out?.day});
}
export async function recordPunch(account:StoredUser,code:string,requestId:string,direction?:Direction){
 const now=new Date();
 if(!await throttle(account.id,now))return failure('Too many entries. Try again in a minute.',429);
 const [source,activated]=await Promise.all([roster(),enabledAt()]);
 if(!activated||source.device?.id!==account.id||!source.device.active)return failure('Time Clock is not active.',403);
 const persons=source.people.filter(p=>p.code===code);
 const person=persons.length===1?persons[0]:null;
 if(!person)return failure('No matching published shift. Check the code or ask a manager.',409);
 // Read across Monday for overnight departures, early arrivals and request retries.
 const {week,day}=localClock(now);
 const weeks=[addScheduleDays(week,-7),week];
 if(addScheduleDays(week,6)===day)weeks.push(addScheduleDays(week,7));
 for(let i=0;i<6;i++){
  const docs=await getSharedDocumentsRaw(weeks.map(weekly));
  const rows=weeks.flatMap(w=>records(docs.get(weekly(w))));
  const decision=resolvePunch(source.shifts,rows,person.id,now,requestId,direction);
  if('error' in decision)return answer(decision,409);
  if('duplicate' in decision)return receipt(decision.punch,decision.duplicate,true,decision.waitSeconds);
  const punch:Punch=decision.action==='in'?newPunch(decision.shift,account.id,now,requestId)
   :{...decision.punch,out:{at:now.toISOString(),device:account.id,requestId}};
  const scope=weekly(weekStartForDate(punch.day));
  const doc=docs.get(scope),prior=records(doc);
  const punches=decision.action==='in'?[...prior,punch]:prior.map(p=>p===decision.punch?punch:p);
  const saved=await saveSharedDocument(scope,{...doc?.state as object,punches},doc?.revision||0,DEVICE);
  if(saved.ok){
   const confirmed=records(saved.document).find(p=>p.personId===punch.personId&&p.id===punch.id&&p.at===punch.at);
   const event=decision.action==='in'?confirmed:confirmed?.out;
   if(!confirmed||event?.requestId!==requestId||event.at!==now.toISOString())throw Error('Unconfirmed punch');
   return receipt(confirmed,decision.action,false);
  }
 }
 throw Error('Concurrent punch');
}
