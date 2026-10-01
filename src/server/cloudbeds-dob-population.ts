import {dobGuestKey} from "@/server/cloudbeds-dob";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";

/** DOB capture follows authoritative guest state, not scheduled stay boundaries. */
export function isCurrentDobGuest(guest:Pick<GuestSignal,"status">){
 const status=guest.status.trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_");
 return ["checked_in","in_house","inhouse"].includes(status);
}

export function reconcileCurrentDobProfiles(guests:GuestSignal[]):GuestSignal[]{
 const profiles=new Map<string,GuestSignal>();
 for(const guest of guests){
  if(!isCurrentDobGuest(guest))continue;
  const key=dobGuestKey(guest),prior=profiles.get(key);
  if(!prior){profiles.set(key,guest);continue}
  // The latest observed stay segment supplies context; duplicate/extension rows
  // cannot erase a confirmed DOB. Guest ID remains the strongest identity.
  const current=(guest.checkIn??"")>=(prior.checkIn??"")?guest:prior;
  profiles.set(key,{...current,birthDate:current.birthDate||guest.birthDate||prior.birthDate});
 }
 return [...profiles.values()];
}
