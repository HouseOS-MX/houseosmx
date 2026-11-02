import type {CloudbedsGuestIntelligence,GuestSignal} from '@/server/cloudbeds-guest-intelligence';

export const RETURNING_GUEST_BASIS='Completed prior stays linked to Cloudbeds guest IDs. Cloudbeds Repeat Guest Flag is not supplied by this source.';

// A reservation record is not a person. Keep unidentified records unknown and
// count an identified guest once without joining names, email or phone numbers.
export function summarizeReturningGuests(source:Pick<CloudbedsGuestIntelligence,'guests'|'returningGuestsStatus'|'returningGuestsBasis'>){
 // Retained snapshots from the former truncated-history calculation are not
 // evidence for this corrected definition. Normal source refresh upgrades them.
 if(source.returningGuestsBasis!=='COMPLETED_PRIOR_GUEST_ID_STAYS')return{guests:[] as GuestSignal[],unknown:source.guests.length,count:null,status:'UNAVAILABLE' as const};
 const people=new Map<string,GuestSignal>();
 source.guests.forEach((guest,index)=>{
  const key=guest.guestID?`id:${guest.guestID}`:`unknown:${index}`;
  const existing=people.get(key);
  if(!existing||guest.returning===true||(existing.returning===null&&guest.returning===false))people.set(key,guest);
 });
 const records=[...people.values()],guests=records.filter(g=>g.guestID&&g.returning===true);
 const unknown=records.filter(g=>!g.guestID||g.returning==null).length;
 const complete=source.returningGuestsStatus==='LIVE'&&unknown===0;
 return{guests,unknown,count:guests.length?guests.length:complete?0:null,status:complete?'LIVE' as const:guests.length||records.some(g=>g.guestID&&g.returning===false)?'PARTIAL' as const:'UNAVAILABLE' as const};
}
