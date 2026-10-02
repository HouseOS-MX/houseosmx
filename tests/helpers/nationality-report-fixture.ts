import type {CanonicalNationalityPopulation} from "@/server/cloudbeds-nationality-audit";
import {incompleteGuestGeographyTruth,resolveNationalityRow,resolveResidenceCountryRow,type GuestNationalityTruth,type GuestTruthCounts} from "@/server/cloudbeds-nationalities";

export const nationalityDate="2026-10-02",nationalityStamp="2026-10-02T15:00:00.000Z";
export const nationalityGuest=(id:string,fields:unknown={}):GuestNationalityTruth=>({
  guestReference:`guest:${id}`,reservationReference:`reservation:${id}`,
  nationality:resolveNationalityRow(fields,nationalityStamp),
  residenceCountry:resolveResidenceCountryRow({guestCountry:"US"},nationalityStamp),
});
export function canonicalNationality(guests:GuestNationalityTruth[],enumerated=guests.length):CanonicalNationalityPopulation{
  const counts=(key:"nationality"|"residenceCountry"):GuestTruthCounts=>guests.reduce((out,guest)=>{out[guest[key].state]++;out.total++;return out},{KNOWN:0,UNKNOWN:0,CONFLICT:0,INCOMPLETE:0,total:0});
  return{population:{date:nationalityDate,expectedGuests:guests.length,guests:[],freshness:"LIVE",asOf:nationalityStamp},currentEnumerated:enumerated,guests,profiles:[],nationalityTruth:counts("nationality"),residenceCountryTruth:counts("residenceCountry")};
}
export function nationalityFixture(){
  const incomplete={...nationalityGuest("incomplete"),nationality:incompleteGuestGeographyTruth(nationalityStamp)};
  return canonicalNationality([
    nationalityGuest("mx1",{guestNationality:"MX"}),nationalityGuest("mx2",{nationality:"Mexico"}),
    nationalityGuest("de",{guestNationalityCode:"DE"}),nationalityGuest("gb",{nationality:"United Kingdom"}),
    nationalityGuest("residence-only",{guestCountry:"US",country:"US",guestName:"Private Person",email:"private@example.test"}),
    nationalityGuest("conflict",{guestNationality:"MX",nationality:"CA"}),incomplete,
  ]);
}
