import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {getCloudbedsCountryContextForRoster,resolveNationalityRow,resolveResidenceCountryRow} from "@/server/cloudbeds-nationalities";
import {dobGuestKey} from "@/server/cloudbeds-dob";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {buildCountryContextGaps} from "@/server/country-context-gaps";
import {canonicalNationality,nationalityGuest,nationalityStamp} from "./helpers/nationality-report-fixture";

const guest=(id:string,patch:Partial<GuestSignal>={}):GuestSignal=>({guestID:id,reservationID:`R-${id}`,guestName:`Alex ${id}`,checkIn:"2026-10-01",checkOut:"2026-10-02",status:"checked_in",birthDate:"1990-01-01",birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:999,currency:"MXN",stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null,...patch});
const keys=(rows:GuestSignal[])=>new Set(rows.map(dobGuestKey));
const request=(profileFields:Record<string,unknown>={})=>vi.fn(async(input:URL)=>{const url=new URL(String(input)),id=url.searchParams.get("guestID");return Response.json(url.pathname.endsWith("getGuest")?{data:{guestID:id,...profileFields}}:{data:{status:"checked_in",reservationID:url.searchParams.get("reservationID")}})});
beforeEach(()=>{vi.stubEnv("CLOUDBEDS_API_KEY","unit-test-only");vi.stubGlobal("fetch",request())});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()});
describe("Country context from DOB-quality guest identity",()=>{
 it("retains names, reservation and stay for DOB-identified unresolved guests, once per ID",async()=>{
  const one=guest("one"),result=await getCloudbedsCountryContextForRoster([one,one],keys([one]));
  expect(result.guestCountriesRepresented).toMatchObject({totalGuests:1,representedGuests:0,unknownGuests:1});
  expect(result.countryContextGaps).toMatchObject({enumeratedGuests:1,identifiableGuests:1,identitySourceConfirmed:true,guests:[{guestName:"Alex one",reservationID:"R-one",checkIn:"2026-10-01",checkOut:"2026-10-02",nationality:"MISSING",residenceCountry:"MISSING"}]});
  expect(JSON.stringify(result.countryContextGaps)).not.toMatch(/birthDate|1990|balance|999|guestID/);
 });
 it.each([{guestNationality:"MX",guestCountry:"US"},{guestCountry:"FR"}])("excludes resolved DOB roster guests using the existing extractors (%j)",async fields=>{
  vi.stubGlobal("fetch",request(fields));const result=await getCloudbedsCountryContextForRoster([guest("known")],keys([guest("known")]));expect(result.countryContextGaps.guests).toEqual([]);expect(result.guestCountriesRepresented.countries[0].code).toBe(fields.guestNationality??fields.guestCountry);
 });
 it("uses canonical country evidence by exact guest and reservation ID without name matching or repeated lookup",async()=>{
  const one=guest("one"),evidence={guestReference:"guest:one",reservationReference:"reservation:R-one",nationality:resolveNationalityRow({}),residenceCountry:resolveResidenceCountryRow({country:"FR"})};
  const result=await getCloudbedsCountryContextForRoster([one],new Set([dobGuestKey(one)]),[evidence]);expect(fetch).not.toHaveBeenCalled();expect(result.guestCountriesRepresented.fromResidenceFallback).toBe(1);
  await getCloudbedsCountryContextForRoster([{...one,guestID:"different"}],new Set(["g:different"]),[evidence]);expect(fetch).toHaveBeenCalled();
 });
 it("does not import nationality from another guest through a retained matching name",async()=>{
  const one=guest("one",{guestName:"Same Name",nationalityName:"Mexico"}),other=guest("other",{guestName:"Same Name"});
  const result=await getCloudbedsCountryContextForRoster([one,other],keys([one,other]));expect(result.countryContextGaps.guests).toHaveLength(2);
 });
 it("retains DOB-current guest identity when a geography response carries reservation-level checkout status",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:{status:"checked_out"}})));
  const result=await getCloudbedsCountryContextForRoster([guest("current"),guest("out",{status:"checked_out"})],keys([guest("current")]));expect(result.countryContextGaps.enumeratedGuests).toBe(1);expect(result.countryContextGaps.guests[0].guestName).toBe("Alex current");
 });
 it("does not remove a canonical DOB identity when country fields are unavailable",async()=>{
  vi.stubGlobal("fetch",request());const result=await getCloudbedsCountryContextForRoster([guest("retained")],keys([guest("retained")]));expect(result.countryContextGaps.guests).toHaveLength(1);
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:{}})));const missing=await getCloudbedsCountryContextForRoster([guest("retained")],keys([guest("retained")]));expect(missing.countryContextGaps).toMatchObject({identifiableGuests:1,identitySourceConfirmed:true,guests:[{guestName:"Alex retained",nationality:"MISSING",residenceCountry:"MISSING"}]});
 });
 it("marks missing ID country evidence unavailable without borrowing reservation geography",async()=>{
  const result=await getCloudbedsCountryContextForRoster([guest("idless",{guestID:null})],keys([guest("idless",{guestID:null})]));expect(result.countryContextGaps.guests[0]).toMatchObject({guestName:"Alex idless",nationality:"UNAVAILABLE",residenceCountry:"UNAVAILABLE"});
 });
 it("keeps genuine identity shortfall separate and reconciles total unresolved",async()=>{
  const result=await getCloudbedsCountryContextForRoster([guest("gap"),guest("anonymous",{guestName:"Guest",guestID:null})],keys([guest("gap"),guest("anonymous",{guestName:"Guest",guestID:null})]));
  const source=canonicalNationality([nationalityGuest("gap",{},{}),nationalityGuest("anonymous",{},{})],3);source.data.countryContextGaps=result.countryContextGaps;
  const detail=buildCountryContextGaps(source,{"R-gap":{reservationID:"R-gap",actorID:null,actorName:null,actorType:null,checkedInAt:null,attribution:"HISTORY_NOT_CAPTURED"}},{status:"ACTIVE"});
  expect(detail).toMatchObject({identifiableUnresolved:1,shortfall:2,population:{status:"PARTIAL",identifiableGuests:1,expectedGuests:3}});expect(detail.identifiableUnresolved!+detail.shortfall!).toBe(detail.report.summary.unresolvedGuests);expect(detail.guests[0].checkInActor).toBe("History not captured");
 });
 it("distinguishes complete identity population with incomplete country context from a partial source",async()=>{
  const result=await getCloudbedsCountryContextForRoster([guest("gap")],keys([guest("gap")])),source=canonicalNationality([nationalityGuest("gap",{},{})]);source.data.countryContextGaps=result.countryContextGaps;
  const detail=buildCountryContextGaps(source,null,{status:"ACTIVE"});expect(detail).toMatchObject({population:{status:"COMPLETE",identifiableGuests:1,expectedGuests:1},countryContextCompleteness:"PARTIAL",report:{metadata:{sourceStatus:"LIVE",populationCompleteness:"COMPLETE"}}});
 });
 it.each(["Alex two","Guest"])("fails detail reconciliation honestly when retained identities exceed the aggregate (%s)",async guestName=>{
  const result=await getCloudbedsCountryContextForRoster([guest("one"),guest("two",{guestName})],keys([guest("one"),guest("two",{guestName})])),source=canonicalNationality([nationalityGuest("one",{},{})]);source.data.diagnostics.candidates=2;source.data.countryContextGaps=result.countryContextGaps;
  expect(buildCountryContextGaps(source,null,{status:"ACTIVE"})).toMatchObject({detailStatus:"UNAVAILABLE",identifiableUnresolved:null,shortfall:null,population:{status:"PARTIAL",limitation:expect.stringContaining("more identities")}});
 });
});
