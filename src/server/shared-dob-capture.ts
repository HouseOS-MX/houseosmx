import type {CloudbedsTodaySnapshot} from './cloudbeds';
import type {GuestSignal} from './cloudbeds-guest-intelligence';
import {dobGuestKey,enrichCloudbedsGuestDobs,type DobEvidence} from './cloudbeds-dob';
import {isCurrentDobGuest} from './cloudbeds-dob-population';
import {terminalBirthdayStay} from '@/domain/booked-birthdays';
import {birthdayCalendarDate} from '@/domain/birthday-activation';

// Booking-level DOB capture is independent of individual check-in and birthday
// eligibility. Never append a companion to the physical in-house roster.
export type CompanionDob=Pick<GuestSignal,'reservationID'|'guestID'|'checkIn'|'checkOut'|'birthDate'>&{
 date:string; evidence:DobEvidence; observedAt?:string
};
export const companionKey=(g:Pick<GuestSignal,'reservationID'|'guestID'|'checkIn'|'checkOut'>)=>
 JSON.stringify([g.reservationID,g.guestID,g.checkIn?.slice(0,10),g.checkOut?.slice(0,10)]);

export async function collectCompanionDobs(today:CloudbedsTodaySnapshot,profiles:GuestSignal[],active:GuestSignal[],excluded:string[],previous:CompanionDob[]=[]){
 const current=new Set(active.map(dobGuestKey)),blocked=new Set(excluded);
 const candidates:GuestSignal[]=[];
 const {date}=today;
 for(const stay of today.inHouse){
  const {reservationID:id,guestCount:n}=stay;
  if(!id||id==='unknown'||!stay.status||!isCurrentDobGuest(stay)||stay.guestCountEstimated||!Number.isSafeInteger(n)||n<2||
     !stay.checkIn||!stay.checkOut||stay.checkIn.slice(0,10)>date||stay.checkOut.slice(0,10)<date||
     today.inHouse.filter(s=>s.reservationID===id).length!==1)continue;
  const rows=profiles.filter(g=>g.reservationID===id);
  const ids=new Set([...active.filter(g=>g.reservationID===id),...rows.filter(isCurrentDobGuest)].map(dobGuestKey));
  if(ids.size>n)continue;
  for(const g of rows){
   if(!g.guestID||!g.guestName.trim()||/^Guest(?: \d+)?$/i.test(g.guestName)||!isCurrentDobGuest(g)||current.has(dobGuestKey(g))||
      g.checkIn?.slice(0,10)!==stay.checkIn.slice(0,10)||g.checkOut?.slice(0,10)!==stay.checkOut.slice(0,10)||
      blocked.has(JSON.stringify([id,dobGuestKey(g)]))||
      profiles.some(other=>other.guestID===g.guestID&&other!==g&&(isCurrentDobGuest(other)||other.reservationID===id&&terminalBirthdayStay(other.status))))continue;
   candidates.push(g);
  }
 }
 if(!candidates.length)return [];
 const result=await enrichCloudbedsGuestDobs(candidates,{date,revalidateCurrent:true});
 const prior=new Map(previous.filter(p=>p.date===date).map(p=>[companionKey(p),p]));
 return result.guests.map((g):CompanionDob=>{
  const key=dobGuestKey(g),observedAt=result.observedAt?.[key],old=prior.get(companionKey(g));
  const evidence=observedAt&&birthdayCalendarDate(observedAt)===date?result.evidence[key]:'UNCONFIRMED';
  if(evidence==='UNCONFIRMED'&&old)return old;
  const {reservationID,guestID,checkIn,checkOut}=g;
  return {date,reservationID,guestID,checkIn,checkOut,observedAt,evidence,birthDate:evidence==='DOB_PRESENT'?g.birthDate:null};
 });
}
