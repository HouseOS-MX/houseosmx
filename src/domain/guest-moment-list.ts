import {birthdayMomentForGuest,type BirthdaySourceGuest} from './birthday-activation-source';
import {projectBirthdayPresence} from './birthday-presence';
import type {BirthdaySnapshot} from './front-desk-birthdays';
import {guestMomentKey,type GuestMomentRecord} from './guest-moments';
import {bookedBirthdayRows} from './booked-birthdays';
import {BIRTHDAY_CONFIRMATION_MS} from './birthday-source';
import {birthdayCalendarDate} from './birthday-activation';

export function birthdayPlanningKey(guest:BirthdaySourceGuest,records:readonly GuestMomentRecord[]){
 const match=birthdayMomentForGuest(guest,records);
 if(match.record)return match.record.key;
 const base=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName);
 return records.some(r=>r.key===base)?`${base}:${guest.birthdayDate}`:base;
}

/** Planning uses the existing saved horizon; execution keeps its separate T-3 policy. */
export function birthdayPlanningCurrent(source:BirthdaySnapshot|null|undefined,guest:{reservationID:string;guestID:string|null;birthdayDate:string|null},now=Date.now()){
 if(!source||source.retained||source.dobSync?.status==='FAILED')return false;
 if(source.bookedBirthdays){return bookedBirthdayRows(source.bookedBirthdays,source.date,now,false,source.birthdayPresence).some(row=>row.phase==='CURRENT'&&row.reservationID===guest.reservationID&&row.guestID===guest.guestID&&row.birthdayDate===guest.birthdayDate)}
 const stamp=source.dobSync?.horizonConfirmedAt??source.dobSync?.lastConfirmedAt,age=now-Date.parse(stamp??'');
 return Boolean(guest.guestID&&age>=0&&age<=BIRTHDAY_CONFIRMATION_MS&&stamp&&birthdayCalendarDate(stamp)===source.date);
}

/** Display membership only. A missing current row never creates a checkout or a disposition. */
export function guestMomentList(source:BirthdaySnapshot|null|undefined,records:readonly GuestMomentRecord[],date:string,view:'FRONT_DESK'|'BAR'){
 const evidence=source?.date===date?projectBirthdayPresence(source):null;
 const booked=source?.date===date?bookedBirthdayRows(source.bookedBirthdays,date,Date.now(),false,source.birthdayPresence).map(row=>({...row,status:row.stayStatus==='In house'?'checked_in':'confirmed'})):[];
 const population:Array<BirthdaySourceGuest&{birthdayInDays:number|null}>=[...(evidence?.upcomingBirthdays??[])];
 for(const row of booked)if(!population.some(g=>g.reservationID===row.reservationID&&g.guestID===row.guestID&&g.birthdayDate===row.birthdayDate))population.push(row);
 const horizon=source?.birthdayHorizonDays??3;
 const current=population.filter(guest=>{
  const days=guest.birthdayInDays;
  if(days===null||!Number.isInteger(days)||days<0||days>horizon||!guest.birthdayDate)return false;
  const expected=new Date(`${date}T12:00:00Z`);expected.setUTCDate(expected.getUTCDate()+days);
  if(!Number.isFinite(expected.getTime())||guest.birthdayDate!==expected.toISOString().slice(0,10))return false;
  const status=(guest.status||'').toLowerCase().replace(/[ -]/g,'_');
  if(['checked_out','canceled','cancelled','no_show'].includes(status))return false;
  return view!=='BAR'||status==='checked_in'&&days<=1;
 }).sort((a,b)=>(a.birthdayInDays??99)-(b.birthdayInDays??99)||a.guestName.localeCompare(b.guestName));
 const currentRecords=new Set(current.flatMap(guest=>{
  const match=birthdayMomentForGuest(guest,records);
  const record=match.record??records.find(r=>r.key===guestMomentKey(guest.reservationID,guest.guestID,guest.guestName)&&r.birthdayDate===guest.birthdayDate);
  return record?[record.key]:[];
 }));
 const history=records.filter(record=>Boolean(record.completion)||!currentRecords.has(record.key)).sort((a,b)=>(b.birthdayDate||'').localeCompare(a.birthdayDate||'')||a.key.localeCompare(b.key));
 return {current,history};
}
