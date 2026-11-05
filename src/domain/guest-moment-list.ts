import {birthdayMomentForGuest} from './birthday-activation-source';
import {projectBirthdayPresence} from './birthday-presence';
import type {BirthdaySnapshot} from './front-desk-birthdays';
import {guestMomentKey,type GuestMomentRecord} from './guest-moments';

/** Display membership only. A missing current row never creates a checkout or a disposition. */
export function guestMomentList(source:BirthdaySnapshot|null|undefined,records:readonly GuestMomentRecord[],date:string,view:'FRONT_DESK'|'BAR'){
 const evidence=source?.date===date?projectBirthdayPresence(source):null;
 const current=(evidence?.upcomingBirthdays??[]).filter(guest=>{
  const days=guest.birthdayInDays;
  if(days===null||!Number.isInteger(days)||days<0||days>3||!guest.birthdayDate)return false;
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
