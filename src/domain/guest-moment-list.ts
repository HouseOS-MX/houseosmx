import {birthdayMomentForGuest,type BirthdaySourceGuest} from './birthday-activation-source';
import {projectBirthdayPresence} from './birthday-presence';
import type {BirthdaySnapshot} from './front-desk-birthdays';
import {guestMomentKey,type GuestMomentRecord} from './guest-moments';
import {bookedBirthdayRows} from './booked-birthdays';
import {assessBirthdaySource,BIRTHDAY_CONFIRMATION_MS} from './birthday-source';
import {birthdayCalendarDate} from './birthday-activation';

export function birthdayPlanningKey(guest:BirthdaySourceGuest,records:readonly GuestMomentRecord[]){
 const match=birthdayMomentForGuest(guest,records);
 if(match.record)return match.record.key;
 const base=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName);
 return records.some(r=>r.key===base)?`${base}:${guest.birthdayDate}`:base;
}

/** Qualify this exact occurrence, never renew a different row from a newer clock. */
export function birthdayPlanningEvidence(source:BirthdaySnapshot|null|undefined,guest:{reservationID:string;guestID:string|null;birthdayDate:string|null},now=Date.now(),purpose:'in-house'|'pre-arrival'='in-house'){
 if(!source||source.date!==birthdayCalendarDate(new Date(now).toISOString())||source.dobSync?.status==='FAILED'||!guest.guestID||!guest.birthdayDate)return null;
 const days=Math.round((Date.parse(guest.birthdayDate+'T12:00:00Z')-Date.parse(source.date+'T12:00:00Z'))/86400000);
 if(!Number.isInteger(days)||days<0||!Number.isInteger(source.birthdayHorizonDays)||days>source.birthdayHorizonDays)return null;
 const fresh=(at:string|null|undefined)=>Boolean(at&&Number.isFinite(Date.parse(at))&&now-Date.parse(at)>=0&&now-Date.parse(at)<=BIRTHDAY_CONFIRMATION_MS&&birthdayCalendarDate(at)===source.date);
 const same=(row:{reservationID:string;guestID:string|null;birthdayDate:string|null})=>row.reservationID===guest.reservationID&&row.guestID===guest.guestID&&row.birthdayDate===guest.birthdayDate;
 const preArrival=purpose==='pre-arrival';
 const eligible=(row:BirthdaySourceGuest)=>Boolean(row.checkIn&&row.checkOut&&
  (preArrival?row.status.toLowerCase()==='confirmed'&&row.checkIn.slice(0,10)>=source.date:row.status.toLowerCase().replace(/[ -]/g,'_')==='checked_in'&&row.checkIn.slice(0,10)<=source.date)&&source.date<=row.checkOut.slice(0,10)&&row.checkIn.slice(0,10)<=guest.birthdayDate!&&guest.birthdayDate!<=row.checkOut.slice(0,10));
 const current=projectBirthdayPresence(source).upcomingBirthdays?.find(same),check=source.dobSync?.todayCheck;
 if(preArrival&&current&&current.status.toLowerCase().replace(/[ -]/g,'_')!=='confirmed')return null;
 // Saved-only delivery can be marked retained while its independent current-guest
 // check is still valid. An older booked row must not veto that exact positive.
 if(days<=1&&current&&eligible(current)&&check?.scope==='VERIFIED_CURRENT_GUESTS'&&assessBirthdaySource(source,source.date,now).phase==='CURRENT'&&fresh(check.confirmedAt))return {guest:current,observedAt:check.confirmedAt!};
 const booked=bookedBirthdayRows(source.bookedBirthdays,source.date,now,false,source.birthdayPresence).find(same);
 if(preArrival&&booked&&booked.stayStatus!=='In house'){
  // A draft uses an established birthday and a currently confirmed booking.
  // The birthday observation keeps its own date and cannot authorize execution.
  const presence=source.birthdayPresence;
  const stays=presence?.date===source.date&&fresh(presence.asOf)&&Date.parse(presence.asOf)>=Date.parse(booked.reservationConfirmedAt)
   ?presence.stays.filter(stay=>stay.reservationID===booked.reservationID):[];
  const confirmed=stays.length?stays.every(stay=>stay.status.toLowerCase()==='confirmed'&&stay.checkIn?.slice(0,10)===booked.checkIn&&stay.checkOut?.slice(0,10)===booked.checkOut)
   :booked.reservationStatus==='confirmed'&&fresh(booked.reservationConfirmedAt);
  const row={...booked,status:'confirmed'};
  if(confirmed&&eligible(row))return {guest:row,observedAt:booked.confirmedAt};
 }
 if(!preArrival&&booked?.phase==='CURRENT'&&booked.stayStatus==='In house'&&fresh(booked.reservationConfirmedAt)){
  const row={...booked,status:'checked_in'};
  if(eligible(row))return {guest:row,observedAt:booked.confirmedAt};
 }
 // Legacy saved snapshots have one horizon clock. Do not apply it to newer
 // current-only or per-guest booked projections.
 const at=source.dobSync?.horizonConfirmedAt??source.dobSync?.lastConfirmedAt;
 return !source.retained&&!source.bookedBirthdays&&check?.scope!=='VERIFIED_CURRENT_GUESTS'&&current&&eligible(current)&&fresh(at)?{guest:current,observedAt:at!}:null;
}
export const birthdayPlanningCurrent=(source:BirthdaySnapshot|null|undefined,guest:{reservationID:string;guestID:string|null;birthdayDate:string|null},now=Date.now())=>Boolean(birthdayPlanningEvidence(source,guest,now));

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
 const history=records.filter(record=>!record.celebrationForKey&&(Boolean(record.completion)||!currentRecords.has(record.key))).sort((a,b)=>(b.birthdayDate||'').localeCompare(a.birthdayDate||'')||a.key.localeCompare(b.key));
 return {current,history};
}
