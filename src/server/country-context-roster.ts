import {readCloudbedsDobSnapshot,reconcileDobGuests} from "./cloudbeds-dob-snapshot";
import {getCloudbedsInHouseGuestRoster} from "./cloudbeds-inhouse-guest-roster";
import {dobGuestKey} from "./cloudbeds-dob";
import {reconcileCurrentDobProfiles,reconcileCurrentDobCoverage,type DobPopulation} from "./cloudbeds-dob-population";
import type {GuestNationalityTruth} from "./cloudbeds-nationalities";
import {getCloudbedsCountryContextForRoster} from "./cloudbeds-nationalities";
import type {GuestSignal} from "./cloudbeds-guest-intelligence";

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
  const identities=reconcileCurrentDobCoverage({population,guests:retained}).guests;
  const result=await getCloudbedsCountryContextForRoster(identities,new Set(identities.map(dobGuestKey)),evidence);
  result.countryContextGaps.rosterSource="CANONICAL_DOB_ROSTER";
  result.countryContextGaps.populationAuthority="DOB_CONTINUITY";
  result.countryContextGaps.identitySourceConfirmed=roster.populationComplete||result.identitySourceConfirmed;
  return result;
}
