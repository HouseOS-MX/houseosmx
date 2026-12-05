import type {CloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {readSharedDocumentFields} from './house-store';
import {dobGuestKey} from './cloudbeds-dob';
import type {GuestSignal} from './cloudbeds-guest-intelligence';

const normalizedName=(name:string)=>name.trim().replace(/\s+/g,' ').toLowerCase();

function unresolvedArrivals(snapshot:CloudbedsDobSnapshot) {
 const excluded=new Set(snapshot.roster.excludedMembershipGuestKeys);
 return (snapshot.roster.guests??[]).filter(guest=>
  !guest.birthDate && guest.guestID && guest.reservationID && guest.reservationID!=='unknown' &&
  guest.guestName?.trim().includes(' ') && !/^guest \d+$/i.test(guest.guestName) &&
  ['checked_in','in_house','inhouse'].includes(guest.status?.toLowerCase().replace(/[ -]/g,'_')) &&
  guest.checkIn?.slice(0,10)===snapshot.date && (guest.checkOut?.slice(0,10)??'')>=snapshot.date &&
  !excluded.has(JSON.stringify([guest.reservationID,dobGuestKey(guest)])));
}

/** A same-name change of profile is a prompt for staff to verify, never a DOB identity match. */
export async function readBirthdayDeskVerification(snapshot:CloudbedsDobSnapshot):Promise<string[]|null> {
 const arrivals=unresolvedArrivals(snapshot);
 if(!arrivals.length)return [];
 const field='data.guests.upcomingBirthdays';
 try {
  const brief=await readSharedDocumentFields('published-daily-house-brief:'+snapshot.date,['date',field]);
  if(!brief)return [];
  const state=brief.state as Record<string,unknown>;
  const rows=state[field];
  if(state.date!==snapshot.date||!Array.isArray(rows))return null;
  const names=new Set<string>();
  for(const entry of rows){
   const guest=entry as Partial<GuestSignal>|null;
   if(!guest?.guestName||!guest.guestID||!guest.reservationID||!guest.birthdayToday||
      guest.birthdayDate!==snapshot.date||guest.birthDate?.slice(5,10)!==snapshot.date.slice(5)||
      guest.checkOut?.slice(0,10)!==snapshot.date)continue;
   if(arrivals.some(arrival=>normalizedName(arrival.guestName)===normalizedName(guest.guestName!) &&
      arrival.guestID!==guest.guestID && arrival.reservationID!==guest.reservationID))names.add(guest.guestName);
  }
  return [...names];
 }catch{return null;}
}
