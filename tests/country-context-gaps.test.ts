import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {getCloudbedsInHouseNationalitySummary,projectCountryContextGaps,resolveNationalityRow,resolveResidenceCountryRow} from "@/server/cloudbeds-nationalities";
import {buildCountryContextGaps} from "@/server/country-context-gaps";
import {buildNationalityReport} from "@/server/nationality-report";
import {canonicalNationality,nationalityDate,nationalityGuest} from "./helpers/nationality-report-fixture";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";

const row=(id:string,fields:Record<string,unknown>={})=>({guestID:id,reservationID:`R-${id}`,guestName:`Alex ${id}`,status:"in_house",checkIn:"2026-10-01",checkOut:nationalityDate,...fields});
const seed=(id:string,fields:Record<string,unknown>={})=>({...row(id),nationality:resolveNationalityRow(fields),residenceCountry:resolveResidenceCountryRow(fields)});
const reservations=(rows:Record<string,unknown>[])=>rows.map(row=>({reservationID:row.reservationID??'R-join',status:'checked_in',numberOfGuests:row.status==='checked_out'?0:1,guestList:[row]}));
beforeEach(()=>{vi.stubEnv("CLOUDBEDS_API_KEY","unit-test-only");vi.stubGlobal("fetch",vi.fn(async(url:URL)=>Response.json(String(url).includes("getReservations")?{data:[]}:{data:{}})))});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});

describe("Canonical country-context gap population",()=>{
 it("uses nationality first and excludes residence fallback from the gap list",async()=>{
  const rows=[row("nationality",{guestNationality:"MX",guestCountry:"US"}),row("residence",{guestCountry:"FR"}),row("gap"),row("gap"),row("departed",{status:"checked_out"}),row("past",{checkOut:"2026-10-01"}),row("future",{checkIn:"2026-10-03"}),row("no-identity",{guestID:"unidentified",guestName:"Guest"})];
  vi.stubGlobal("fetch",vi.fn(async(url:URL)=>Response.json(String(url).includes("getReservations")?{data:reservations(rows)}:{data:{}})));
  const result=await getCloudbedsInHouseNationalitySummary([],nationalityDate);
  expect(result.guestCountriesRepresented).toMatchObject({totalGuests:4,representedGuests:2,unknownGuests:2,fromExplicitNationality:1,fromResidenceFallback:1,countries:[{code:"FR",name:"France",count:1},{code:"MX",name:"Mexico",count:1}]});
  expect(result.countryContextGaps.guests).toEqual([{guestName:"Alex gap",reservationID:"R-gap",checkIn:"2026-10-01",checkOut:nationalityDate,nationality:"MISSING",residenceCountry:"MISSING"}]);
  expect(result.nationalityTruth.KNOWN).toBe(1);
 });
 it("does not resurrect fallback profiles after a verified empty reservation list",async()=>{
  const signals=[row("today"),row("departed",{status:"checked_out"}),row("future",{checkIn:"2026-10-03"}),row("past",{checkOut:"2026-10-01"})] as unknown as GuestSignal[];
  const result=await getCloudbedsInHouseNationalitySummary(signals,nationalityDate);
  expect(result.countryContextGaps.guests.map(guest=>guest.reservationID)).toEqual([]);
 });
 it("never falls back to a contradictory departed provider row",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:reservations([row("departed",{status:"checked_out"})])})));
  expect((await getCloudbedsInHouseNationalitySummary([row("departed")] as unknown as GuestSignal[],nationalityDate)).countryContextGaps.guests).toEqual([]);
 });
 it("distinguishes unavailable/conflicting evidence from confirmed missing fields",()=>{
  const result=projectCountryContextGaps([{...seed("conflict",{guestNationality:"US",nationality:"MX"}),residenceCountry:{...resolveResidenceCountryRow({}),state:"INCOMPLETE"}}]);
  expect(result.guests[0]).toMatchObject({nationality:"UNAVAILABLE",residenceCountry:"UNAVAILABLE"});
 });
 it("does not invent rows for source positions, nameless guests or placeholder identities",()=>{
  expect(projectCountryContextGaps([{...seed("1"),guestName:null},{...seed("2"),reservationID:null},{...seed("3"),guestName:"Guest 3"}]).guests).toEqual([]);
 });
 it("joins minimal identity metadata from the same current guest generation",async()=>{
  vi.stubGlobal("fetch",vi.fn(async(url:URL)=>Response.json(String(url).includes("getReservations")?{data:reservations([row("join")])}:{data:{}})));
  const result=await getCloudbedsInHouseNationalitySummary([row("join")] as unknown as GuestSignal[],nationalityDate);
  expect(result.countryContextGaps.guests[0]).toMatchObject({guestName:"Alex join",reservationID:"R-join",checkOut:nationalityDate});
 });
});

describe("Country-context detail canonical projection",()=>{
 const source=()=>{const read=canonicalNationality([nationalityGuest("known",{nationality:"MX"},{}),nationalityGuest("residence",{},{country:"FR"}),nationalityGuest("gap",{},{})],5);read.data.countryContextGaps=projectCountryContextGaps([seed("known",{nationality:"MX"}),seed("residence",{country:"FR"}),seed("gap")]);return read};
 it("reconciles Overview, Report and Modal without recalculating country evidence",()=>{
  const read=source(),detail=buildCountryContextGaps(read,{}, {status:"ACTIVE"}),report=buildNationalityReport(read);
  expect(detail.context).toEqual(read.data.guestCountriesRepresented);
  expect(detail.report).toMatchObject({summary:report.summary,countries:report.countries});
  expect(detail.context.unknownGuests).toBe(report.summary.unresolvedGuests);
  expect(detail).toMatchObject({identifiableUnresolved:1,shortfall:2});
  expect(detail.guests[0].checkInActor).toBe("Check-in attribution unavailable");
 });
 it("uses the existing canonical actor and history states with no actor guesses",()=>{
  const detail=buildCountryContextGaps(source(),{"R-gap":{reservationID:"R-gap",checkedInAt:null,actorType:"user",actorID:"123",actorName:"Pat Front Desk",attribution:"CAPTURED_USER"}}, {status:"ACTIVE"});
  expect(detail.guests[0]).toMatchObject({checkInActor:"Pat Front Desk",attribution:"CAPTURED_USER"});
  const history=buildCountryContextGaps(source(),{"R-gap":{reservationID:"R-gap",checkedInAt:null,actorType:null,actorID:null,actorName:null,attribution:"HISTORY_NOT_CAPTURED"}}, {status:"ACTIVE"});
  expect(history.guests[0].checkInActor).toBe("History not captured");
 });
 it("whitelists only allowed detail fields and suppresses audit email fallback",()=>{
  const read=source();Object.assign(read.data.countryContextGaps!.guests[0],{guestID:"private-id",birthDate:"1990-01-01",email:"private@example.test",phone:"123",passportNumber:"ABC",balance:123,address:"Street",raw:{secret:true}});
  const detail=buildCountryContextGaps(read,{"R-gap":{reservationID:"R-gap",checkedInAt:null,actorType:"user",actorID:"123",actorName:"private@example.test",attribution:"CAPTURED_USER"}},{status:"ACTIVE"});
  expect(Object.keys(detail.guests[0]).sort()).toEqual(["guestName","reservationID","checkIn","checkOut","nationality","residenceCountry","checkInActor","attribution"].sort());
  expect(detail.guests[0].checkInActor).toBe("Staff name unavailable");
  expect(JSON.stringify(detail)).not.toMatch(/private@|private-id|passport|birthDate|phone|balance|Street|secret/);
 });
 it.each(["absent","inconsistent"])("retains aggregate counts with %s detail rather than showing zero",kind=>{
  const read=source();if(kind==="absent")delete read.data.countryContextGaps;else read.data.countryContextGaps!.representedGuests=0;
  expect(buildCountryContextGaps(read,null,{status:"UNAVAILABLE"})).toMatchObject({detailStatus:"UNAVAILABLE",context:{unknownGuests:3},identifiableUnresolved:null,shortfall:null,guests:[]});
 });
 it("fails closed on an aggregate population mismatch",()=>{const read=source();read.data.guestCountriesRepresented.unknownGuests=100;expect(()=>buildCountryContextGaps(read,null,{status:"UNAVAILABLE"})).toThrow(/does not reconcile/)});
});
