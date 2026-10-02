import {incompleteGuestGeographyTruth,resolveNationalityRow,resolveResidenceCountryRow,summarizeGuestCountriesRepresented,type GuestNationalityTruth,type GuestTruthCounts} from "@/server/cloudbeds-nationalities";
import {summarizeGuestNationalities} from "@/server/cloudbeds-guest-intelligence";
import type {NationalityReportSource} from "@/server/nationality-report";

export const nationalityDate="2026-10-02",nationalityStamp="2026-10-02T15:00:00.000Z";
export const nationalityGuest=(id:string,fields:unknown={},residence:unknown={guestCountry:"US"}):GuestNationalityTruth=>({
  guestReference:`guest:${id}`,reservationReference:`reservation:${id}`,
  nationality:resolveNationalityRow(fields,nationalityStamp),
  residenceCountry:resolveResidenceCountryRow(residence,nationalityStamp),
});
export function canonicalNationality(guests:GuestNationalityTruth[],totalGuests=guests.length):NationalityReportSource{
  const counts=(key:"nationality"|"residenceCountry"):GuestTruthCounts=>guests.reduce((out,guest)=>{out[guest[key].state]++;out.total++;return out},{KNOWN:0,UNKNOWN:0,CONFLICT:0,INCOMPLETE:0,total:0});
  const summary=(key:"nationality"|"residenceCountry")=>summarizeGuestNationalities(guests.map(guest=>({nationalityCode:guest[key].value?.code??null,nationalityName:guest[key].value?.name??null})));
  const context=summarizeGuestCountriesRepresented(guests);
  return{data:{ok:true,date:nationalityDate,asOf:nationalityStamp,nationalities:summary("nationality"),residenceCountries:summary("residenceCountry"),guestCountriesRepresented:{...context,totalGuests,unknownGuests:context.unknownGuests+totalGuests-guests.length},nationalityTruth:counts("nationality"),residenceCountryTruth:counts("residenceCountry"),diagnostics:{source:"canonical-fallback",candidates:guests.length,directNationalities:0,profileLookups:guests.length,reservationLookups:0,emptyProfiles:0,lookupFailures:0,countryFallbacks:0}},sync:{domain:"guest-nationalities-current-v6",source:"CLOUDBEDS_PMS",scope:"canonical:8335835769864192:guest-nationalities-current-v6",revision:12,syncedAt:nationalityStamp,serviceDate:nationalityDate,freshness:"LIVE",ageMs:0,attempts:1}};
}
export function nationalityFixture(){
  const incomplete={...nationalityGuest("incomplete",{},{}),nationality:incompleteGuestGeographyTruth(nationalityStamp)};
  return canonicalNationality([
    nationalityGuest("mx1",{guestNationality:"MX"}),nationalityGuest("mx2",{nationality:"Mexico"}),
    nationalityGuest("de",{guestNationalityCode:"DE"}),nationalityGuest("gb",{nationality:"United Kingdom"}),
    nationalityGuest("residence-only",{guestName:"Private Person",email:"private@example.test"}),
    nationalityGuest("conflict",{guestNationality:"MX",nationality:"CA"}),incomplete,
  ]);
}
