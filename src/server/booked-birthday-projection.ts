import {birthdayDateWithinStay} from './cloudbeds-guest-intelligence';
import {dobGuestKey} from './cloudbeds-dob';
import type {CloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {terminalBirthdayStay,type BookedBirthday} from '@/domain/booked-birthdays';
/** Named positive awareness is separate from the verified in-house denominator.
 * Only existing identity-bound DOB + booked-stay observations are projected. */
export function projectBookedBirthdays(snapshot:CloudbedsDobSnapshot):BookedBirthday[]{
 const validDay=(day:string)=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day+'T12:00:00Z'))&&new Date(day+'T12:00:00Z').toISOString().slice(0,10)===day;
 const rows=new Map<string,BookedBirthday>(),verified=new Set(snapshot.roster.verifiedMembershipGuestKeys??[]),excluded=new Set(snapshot.roster.excludedMembershipGuestKeys??[]);
 const removed=new Set(Object.entries(snapshot.roster.attemptEvidence??snapshot.roster.evidence??{}).filter(([,v])=>v==='DOB_ABSENT_CONFIRMED').map(([k])=>k));
 for(const slice of [snapshot.birthdays,snapshot.roster])for(const guest of slice.guests??[]){
  const key=dobGuestKey(guest),start=guest.checkIn?.slice(0,10),end=guest.checkOut?.slice(0,10),state=guest.status.trim().toLowerCase().replace(/[ -]/g,'_');
  if(!guest.guestID||!guest.reservationID||guest.reservationID==='unknown'||!guest.guestName||guest.guestName==='Guest'||/^Guest \d+$/.test(guest.guestName)||removed.has(key)||excluded.has(JSON.stringify([guest.reservationID,key]))||slice.evidence?.[key]!=='DOB_PRESENT'||terminalBirthdayStay(state)||!['checked_in','in_house','inhouse','confirmed','not_confirmed','not_checked_in'].includes(state))continue;
  if(!start||!end||!validDay(start)||!validDay(end)||end<start)continue;
  const birthdayDate=birthdayDateWithinStay(guest.birthDate,start,end,snapshot.date,snapshot.horizonEnd),dobAt=slice.observedAtByGuest?.[key],reservationAt=slice.membershipObservedAt;
  if(!birthdayDate||!dobAt||!reservationAt||!Number.isFinite(Date.parse(dobAt))||!Number.isFinite(Date.parse(reservationAt)))continue;
  // A newer profile correction wins even when it moves the birthday out of the window.
  const other=slice===snapshot.roster?snapshot.birthdays:snapshot.roster;
  const newer=other.observedAtByGuest?.[key];
  if(newer && Date.parse(newer)>=Date.parse(dobAt) &&
     (other.evidence?.[key]==='DOB_ABSENT_CONFIRMED' ||
      (other.evidence?.[key]==='DOB_PRESENT' && other.guests.some(row=>row.guestID===guest.guestID&&row.birthDate&&row.birthDate!==guest.birthDate))))continue;
  const id=JSON.stringify([guest.reservationID,guest.guestID,birthdayDate]),confirmedAt=dobAt<reservationAt?dobAt:reservationAt;
  const stayStatus=verified.has(JSON.stringify([guest.reservationID,key]))?'In house':
   start<snapshot.date?'Arrival unconfirmed':start===snapshot.date?'Arriving':'Expected';
  const row:BookedBirthday={date:snapshot.date,reservationID:guest.reservationID,guestID:guest.guestID,guestName:guest.guestName,birthdayDate,birthdayInDays:Math.round((Date.parse(birthdayDate+'T12:00:00Z')-Date.parse(snapshot.date+'T12:00:00Z'))/86400000),checkIn:start,checkOut:end,reservationStatus:state,stayStatus,confirmedAt,reservationConfirmedAt:reservationAt,retained:snapshot.refreshSucceeded===false};
  const prior=rows.get(id);if(!prior||row.confirmedAt>=prior.confirmedAt)rows.set(id,row);
 }
 return[...rows.values()].sort((a,b)=>a.birthdayDate.localeCompare(b.birthdayDate)||a.guestName.localeCompare(b.guestName));
}
