import {BIRTHDAY_CONFIRMATION_MS} from './birthday-source';
import {birthdayCalendarDate} from './birthday-activation';
import type {BirthdayPresenceEvidence} from './birthday-presence';
export type BookedBirthday={preflightReady?:boolean;date:string;reservationID:string;guestID:string;guestName:string;birthdayDate:string;birthdayInDays:number;checkIn:string;checkOut:string;reservationStatus?:string;stayStatus:'Expected'|'Arriving'|'Arrival unconfirmed'|'In house';confirmedAt:string;reservationConfirmedAt:string;retained?:boolean};
export const terminalBirthdayStay=(status:string)=>['checked_out','checkedout','cancelled','canceled','no_show'].includes(status.trim().toLowerCase().replace(/[ -]/g,'_'));
/** Saved evidence only. Neither a screen read nor PMS presence renews DOB time. */
export function bookedBirthdayRows(rows:BookedBirthday[]|undefined,date:string,now=Date.now(),failed=false,presence?:BirthdayPresenceEvidence){
 return(rows??[]).flatMap(row=>{
  if(row.date!==date||row.birthdayDate<date||!row.guestID||!row.reservationID)return[];
  const at=Date.parse(row.confirmedAt),age=now-at;if(!Number.isFinite(age)||age<0)return[];
  const stays=presence?.date===date&&Date.parse(presence.asOf)>=Date.parse(row.reservationConfirmedAt)?presence.stays.filter(s=>s.reservationID===row.reservationID):[];
  if(stays.some(s=>terminalBirthdayStay(s.status)||s.checkIn&&row.birthdayDate<s.checkIn.slice(0,10)||s.checkOut&&row.birthdayDate>s.checkOut.slice(0,10)))return[];
  return[{...row,phase:failed||row.retained||age>BIRTHDAY_CONFIRMATION_MS||birthdayCalendarDate(row.confirmedAt)!==date?'LAST_CONFIRMED' as const:'CURRENT' as const}];
 });
}

/** A retained positive can sustain the candle without becoming a current count.
 * Use its original confirmation window and the same identity/presence exclusions. */
export function hasUnexpiredBookedBirthday(rows:BookedBirthday[]|undefined,date:string,now=Date.now(),presence?:BirthdayPresenceEvidence){
 return bookedBirthdayRows(rows,date,now,false,presence).some(row=>{
  const age=now-Date.parse(row.confirmedAt);
  const withinStay=row.checkIn<=row.birthdayDate&&row.birthdayDate<=row.checkOut;
  return withinStay&&birthdayCalendarDate(row.confirmedAt)===date&&age>=0&&age<=BIRTHDAY_CONFIRMATION_MS;
 });
}
