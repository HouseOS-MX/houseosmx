import {readCloudbedsDobSnapshot,reconcileDobGuests} from "./cloudbeds-dob-snapshot";
import {getCloudbedsInHouseGuestRoster} from "./cloudbeds-inhouse-guest-roster";
import {dobGuestKey} from "./cloudbeds-dob";
import {reconcileCurrentDobProfiles} from "./cloudbeds-dob-population";
import type {GuestNationalityTruth} from "./cloudbeds-nationalities";
import {getCloudbedsCountryContextForRoster} from "./cloudbeds-nationalities";
import type {GuestSignal} from "./cloudbeds-guest-intelligence";

/** Identity comes from the same roster/continuity foundation as DOB, never from geography availability. */
export async function getDobRosterCountryContext(guests:GuestSignal[],date:string,expectedGuests:number,evidence:GuestNationalityTruth[]=[]){
  const snapshot=await readCloudbedsDobSnapshot(date);
  const current=reconcileCurrentDobProfiles(guests);
  const seed=new Map((snapshot?.date===date?reconcileCurrentDobProfiles(snapshot.roster.guests):[]).map(guest=>[dobGuestKey(guest),guest]));
  for(const guest of current){const key=dobGuestKey(guest),prior=seed.get(key);const named=guest.guestName.toLowerCase()!=="guest"&&guest.guestName!==`Guest ${guest.guestID}`&&!guest.guestName.includes("@");seed.set(key,{...prior,...guest,birthDate:guest.birthDate||prior?.birthDate||null,guestName:named?guest.guestName:prior?.guestName||guest.guestName})}
  const roster=await getCloudbedsInHouseGuestRoster([...seed.values()],date,expectedGuests);
  const identities=reconcileDobGuests({prior:[...seed.values()],current:roster.guests,evidence:roster.evidence,populationComplete:roster.populationComplete,departedGuestKeys:roster.departedGuestKeys,date,horizonEnd:snapshot?.horizonEnd??date,mode:"ROSTER"});
  const result=await getCloudbedsCountryContextForRoster(identities,new Set(current.map(dobGuestKey)),evidence);
  result.countryContextGaps.rosterSource="CANONICAL_DOB_ROSTER";
  result.countryContextGaps.populationAuthority="DOB_CONTINUITY";
  result.countryContextGaps.identitySourceConfirmed=roster.populationComplete||result.identitySourceConfirmed;
  return result;
}
