import {readFileSync} from "node:fs";
import {describe,expect,it} from "vitest";
import {currentCloudbedsGuestSignals,resolveNationalityRow,resolveResidenceCountryRow,summarizeGuestCountriesRepresented,type GuestNationalityTruth} from "@/server/cloudbeds-nationalities";
import {normalizeGuestCountry} from "@/server/cloudbeds-guest-intelligence";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import type {CanonicalNationalityPopulation} from "@/server/cloudbeds-nationality-audit";
import {evaluateNationalityThreeS} from "@/server/nationality-three-s";

const stamp="2026-09-26T15:00:00.000Z";
const guest=(id:string,nationality:Record<string,unknown>,residence:Record<string,unknown>):GuestNationalityTruth=>({
 guestReference:`guest:${id}`,
 reservationReference:`reservation:r-${id}`,
 nationality:resolveNationalityRow(nationality,stamp),
 residenceCountry:resolveResidenceCountryRow(residence,stamp),
});
const counts=(guests:GuestNationalityTruth[],key:"nationality"|"residenceCountry")=>guests.reduce((out,row)=>{out[row[key].state]++;out.total++;return out},{KNOWN:0,UNKNOWN:0,CONFLICT:0,INCOMPLETE:0,total:0});

describe("Guest countries represented projection",()=>{
 it("uses explicit nationality ahead of a known residence and counts the guest once",()=>{
  const result=summarizeGuestCountriesRepresented([guest("1",{guestNationality:"DE"},{guestCountry:"US"})]);
  expect(result).toMatchObject({representedGuests:1,unknownGuests:0,totalGuests:1,uniqueCountries:1,fromExplicitNationality:1,fromResidenceFallback:0,countries:[{code:"DE",name:"Germany",count:1}]});
 });

 it("uses explicit nationality when residence is blank",()=>{
  expect(summarizeGuestCountriesRepresented([guest("1",{guestNationality:"MX"},{})])).toMatchObject({representedGuests:1,fromExplicitNationality:1,fromResidenceFallback:0,countries:[{code:"MX",name:"Mexico",count:1}]});
 });

 it("counts a guest once when nationality and residence name the same country",()=>{
  expect(summarizeGuestCountriesRepresented([guest("1",{guestNationality:"US"},{guestCountry:"USA"})])).toMatchObject({representedGuests:1,totalGuests:1,uniqueCountries:1,fromExplicitNationality:1,fromResidenceFallback:0,countries:[{code:"US",name:"United States",count:1}]});
 });

 it("keeps checked-out, future and past stays out of current country context",()=>{
  const signal=(id:string,status:string,checkIn:string,checkOut:string):GuestSignal=>({reservationID:`r-${id}`,guestID:id,guestName:id,status,checkIn,checkOut,birthDate:null,birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:"MXN",stayCount:null,returning:null,lastStayDate:null,nationalityCode:"MX",nationalityName:"Mexico"});
  const current=currentCloudbedsGuestSignals([
   signal("current","checked_in","2026-09-30","2026-10-02"),
   signal("departure-today","checked_in","2026-09-30","2026-10-01"),
   signal("in-house","in house","2026-10-01","2026-10-02"),
   signal("checked-out","checked_out","2026-09-30","2026-10-01"),
   signal("future","checked_in","2026-10-02","2026-10-03"),
   signal("past","checked_in","2026-09-29","2026-09-30"),
   signal("arrival","confirmed","2026-10-01","2026-10-02"),
  ],"2026-10-01");
  expect(current.map(row=>row.guestID)).toEqual(["current","departure-today","in-house"]);
  expect(summarizeGuestCountriesRepresented(current.map(row=>guest(row.guestID!,{guestNationality:row.nationalityCode},{})))).toMatchObject({representedGuests:3,totalGuests:3,uniqueCountries:1,countries:[{code:"MX",name:"Mexico",count:3}]});
 });

 it("falls back to residence only when explicit nationality is not known",()=>{
  expect(summarizeGuestCountriesRepresented([guest("1",{},{guestCountry:"FR"})])).toMatchObject({representedGuests:1,fromExplicitNationality:0,fromResidenceFallback:1,countries:[{code:"FR",name:"France",count:1}]});
 });

 it("leaves a guest unresolved when neither fact is known",()=>{
  expect(summarizeGuestCountriesRepresented([guest("1",{}, {})])).toMatchObject({representedGuests:0,unknownGuests:1,totalGuests:1,uniqueCountries:0,fromExplicitNationality:0,fromResidenceFallback:0,countries:[]});
 });

 it("normalizes common country aliases into one canonical bucket",()=>{
  expect(normalizeGuestCountry("USA")).toEqual({code:"US",name:"United States"});
  const result=summarizeGuestCountriesRepresented([guest("1",{guestNationality:"USA"},{}),guest("2",{},{guestCountry:"US"}),guest("3",{guestNationality:"United States"},{})]);
  expect(result.countries).toEqual([{code:"US",name:"United States",count:3}]);
  expect(result.uniqueCountries).toBe(1);
 });

 it("keeps country totals internally consistent",()=>{
  const result=summarizeGuestCountriesRepresented([guest("1",{guestNationality:"MX"},{}),guest("2",{},{guestCountry:"DE"}),guest("3",{},{guestCountry:"MX"}),guest("4",{}, {})]);
  expect(result.countries.reduce((sum,row)=>sum+row.count,0)).toBe(result.representedGuests);
  expect(result.uniqueCountries).toBe(result.countries.length);
  expect(result.fromExplicitNationality+result.fromResidenceFallback).toBe(result.representedGuests);
  expect(result.representedGuests+result.unknownGuests).toBe(result.totalGuests);
 });

 it("counts residence once for country coverage and preserves raw nationality",()=>{
  const guests=[guest("1",{},{guestCountry:"US"}),guest("2",{guestNationality:"MX"},{guestCountry:"DE"})];
  const population:CanonicalNationalityPopulation={population:{date:"2026-09-26",expectedGuests:2,guests:[],freshness:"LIVE",asOf:stamp},currentEnumerated:2,guests,profiles:[],nationalityTruth:counts(guests,"nationality"),residenceCountryTruth:counts(guests,"residenceCountry")};
  const makeup=summarizeGuestCountriesRepresented(guests),nationality=evaluateNationalityThreeS(population,stamp);
  expect(makeup).toMatchObject({representedGuests:2,fromExplicitNationality:1,fromResidenceFallback:1});
  expect(nationality).toMatchObject({eligibleGuests:2,known:2,missing:0,coverage:1,fromResidenceFallback:1});
  expect(population.nationalityTruth).toMatchObject({KNOWN:1,UNKNOWN:1});
 });

 it("feeds the manual World at the Bar only an aggregate retained combined projection",()=>{
  const source=readFileSync(new URL("../src/server/assets/world-at-the-bar.html",import.meta.url),"utf8");
  expect(source).toContain("guest-intelligence?view=retained&projection=country-context");
  expect(source).not.toContain("/api/integrations/parrot/");
  expect(source).not.toContain("/api/integrations/cloudbeds/nationalities");
 });
});
