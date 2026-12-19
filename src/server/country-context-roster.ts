import {readCloudbedsDobSnapshot,reconcileDobGuests} from "./cloudbeds-dob-snapshot";
import {getCloudbedsInHouseGuestRoster} from "./cloudbeds-inhouse-guest-roster";
import {dobGuestKey} from "./cloudbeds-dob";
import {reconcileCurrentDobProfiles,reconcileCurrentDobCoverage,type DobPopulation} from "./cloudbeds-dob-population";
import type {GuestNationalityTruth} from "./cloudbeds-nationalities";
import {currentCloudbedsGuestSignals,getCloudbedsCountryContextForRoster} from "./cloudbeds-nationalities";
import type {GuestSignal} from "./cloudbeds-guest-intelligence";

// A retained profile can share the reservation and dates of its replacement.
// Prefer the current guest feed only when it accounts for every PMS position
// on that stay and every ID survived the roster's departure checks.
function reconcileCountryMembership(retained:GuestSignal[],current:GuestSignal[],population:DobPopulation){
  const liveByStay=new Map<string,Set<string|null>>();
  for(const guest of currentCloudbedsGuestSignals(current,population.date)){
    const ids=liveByStay.get(guest.reservationID)??new Set<string|null>();
    ids.add(guest.guestID||null);
    liveByStay.set(guest.reservationID,ids);
  }
  const matched=new Map<string,number>();
  for(const guest of retained){
    if(guest.guestID&&liveByStay.get(guest.reservationID)?.has(guest.guestID)){
      matched.set(guest.reservationID,(matched.get(guest.reservationID)??0)+1);
    }
  }
  const complete=new Set(population.stays.filter(stay=>
    liveByStay.get(stay.reservationID)?.size===stay.guestCount&&matched.get(stay.reservationID)===stay.guestCount
  ).map(stay=>stay.reservationID));
  return retained.filter(guest=>!complete.has(guest.reservationID)||liveByStay.get(guest.reservationID)?.has(guest.guestID||null));
}

/** Identity comes from the same roster/continuity foundation as DOB, never from geography availability. */
export async function getDobRosterCountryContext(guests:GuestSignal[],date:string,population:DobPopulation,evidence:GuestNationalityTruth[]=[]){
  if(!population.authoritative||population.date!==date)throw new Error("Authoritative current PMS country population unavailable.");
  const expectedGuests=population.expectedGuests;
  const snapshot=await readCloudbedsDobSnapshot(date);
  const current=reconcileCurrentDobProfiles(guests);
  const seed=new Map((snapshot?.date===date?reconcileCurrentDobProfiles(snapshot.roster.guests):[]).map(guest=>[dobGuestKey(guest),guest]));
  for(const guest of current){const key=dobGuestKey(guest),prior=seed.get(key);const named=guest.guestName.toLowerCase()!=="guest"&&guest.guestName!==`Guest ${guest.guestID}`&&!guest.guestName.includes("@");seed.set(key,{...prior,...guest,birthDate:guest.birthDate||prior?.birthDate||null,guestName:named?guest.guestName:prior?.guestName||guest.guestName})}
  const memberships=new Set(population.stays.map(stay=>stay.reservationID));
  const currentSeed=[...seed.values()].filter(guest=>memberships.has(guest.reservationID));
  const roster=await getCloudbedsInHouseGuestRoster(currentSeed,date,expectedGuests);
  const retained=reconcileDobGuests({prior:currentSeed,current:roster.guests,evidence:roster.evidence,populationComplete:roster.populationComplete,departedGuestKeys:roster.departedGuestKeys,date,horizonEnd:snapshot?.horizonEnd??date,mode:"ROSTER"});
  // Reuse the existing current-membership boundary without changing DOB truth.
  // Retained identity is evidence, not permission to occupy a current PMS slot.
  const identities=reconcileCurrentDobCoverage({population,guests:reconcileCountryMembership(retained,current,population)}).guests;
  const result=await getCloudbedsCountryContextForRoster(identities,new Set(identities.map(dobGuestKey)),evidence);
  result.countryContextGaps.rosterSource="CANONICAL_DOB_ROSTER";
  result.countryContextGaps.populationAuthority="DOB_CONTINUITY";
  result.countryContextGaps.identitySourceConfirmed=roster.populationComplete||result.identitySourceConfirmed;
  return result;
}
