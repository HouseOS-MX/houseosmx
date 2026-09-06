import {guestMomentIsTerminal,guestMomentKey,type GuestMomentState} from "./guest-moments";

export type BirthdayBriefGuest={reservationID:string;guestID:string|null;guestName:string;checkIn:string|null;checkOut:string|null;birthdayDate:string|null;birthdayInDays:number|null};
/** A retained final disposition must never become a fresh delivery instruction. */
export function activeBriefBirthdays(date:string,guests:readonly BirthdayBriefGuest[],records:GuestMomentState){
 const next=new Date(date+"T12:00:00Z");next.setUTCDate(next.getUTCDate()+1);const nextDate=next.toISOString().slice(0,10);
 const map=new Map<string,BirthdayBriefGuest>();
 for(const guest of guests){
  const key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),record=records[key];
  if(record&&guestMomentIsTerminal(record))continue;
  if(guest.birthdayInDays!==0&&guest.birthdayInDays!==1)continue;
  if(guest.checkIn&&guest.checkIn.slice(0,10)>date||guest.checkOut&&guest.checkOut.slice(0,10)<date)continue;
  map.set(key,guest);
 }
 for(const record of Object.values(records)){
  if(record.kind!=="BIRTHDAY"||guestMomentIsTerminal(record))continue;
  const birthdayDate=record.birthdayDate?.slice(0,10);
  if(birthdayDate!==date&&birthdayDate!==nextDate)continue;
  const key=guestMomentKey(record.reservationID,record.guestID,record.guestName);
  if(!map.has(key))map.set(key,{reservationID:record.reservationID,guestID:record.guestID,guestName:record.guestName,checkIn:null,checkOut:null,birthdayDate,birthdayInDays:birthdayDate===date?0:1});
 }
 return [...map.values()].sort((a,b)=>(a.birthdayInDays??9)-(b.birthdayInDays??9)||a.guestName.localeCompare(b.guestName));
}
