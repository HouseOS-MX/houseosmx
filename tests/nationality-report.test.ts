import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
const reader=vi.hoisted(()=>vi.fn());
vi.mock("@/server/nationality-three-s",()=>({readCurrentNationalityThreeS:reader}));
import {buildNationalityReport,getNationalityReport} from "@/server/nationality-report";
import {readCanonicalNationalityPopulation} from "@/server/cloudbeds-nationality-audit";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {NATIONALITY_REPORT_POLICY,nationalityCopySummary,nationalityCsvRows,nationalityJsonExport} from "@/domain/nationality-report";
import {canonicalNationality,nationalityDate,nationalityFixture,nationalityGuest,nationalityStamp} from "./helpers/nationality-report-fixture";

beforeEach(()=>{reader.mockReset();vi.useFakeTimers();vi.setSystemTime(nationalityStamp)});
afterEach(()=>vi.useRealTimers());
describe("Nationality Report canonical aggregate",()=>{
  it("reconciles known, unresolved, distinct countries and coverage to canonical truth",()=>{
    const report=buildNationalityReport(nationalityFixture(),nationalityStamp);
    expect(report.summary).toEqual({totalGuests:7,knownNationality:4,unresolvedNationality:3,coveragePct:4/7*100,uniqueNationalities:3});
    expect(report.summary.totalGuests).toBe(report.summary.knownNationality+report.summary.unresolvedNationality);
  });
  it("uses known guests as the share denominator and count then alphabetical sorting",()=>{
    const report=buildNationalityReport(nationalityFixture());
    expect(report.nationalities).toEqual([{code:"MX",name:"Mexico",count:2,percentOfKnown:50},{code:"DE",name:"Germany",count:1,percentOfKnown:25},{code:"GB",name:"United Kingdom",count:1,percentOfKnown:25}]);
  });
  it("does not use residence, address, names or contact information to fill missing nationality",()=>{
    const report=buildNationalityReport(canonicalNationality([nationalityGuest("one",{guestCountry:"US",country:"CA",guestName:"Mexican Name",phone:"+52 123",language:"es",email:"private@example.test"})]));
    expect(report.summary).toMatchObject({totalGuests:1,knownNationality:0,unresolvedNationality:1,coveragePct:0,uniqueNationalities:0});
    expect(report.nationalities).toEqual([]);
  });
  it("keeps canonical conflict and incomplete truth unresolved with an honest source limitation",()=>{
    const report=buildNationalityReport(nationalityFixture());
    expect(report.metadata).toMatchObject({sourceStatus:"PARTIAL",populationCompleteness:"COMPLETE"});
    expect(report.metadata.limitation).toContain("conflicting nationality");
    expect(report.metadata.limitation).toContain("lack complete identity");
  });
  it("keeps a nationality on an unresolved identity unresolved",()=>{
    const guest={...nationalityGuest("one",{guestNationality:"MX"}),guestReference:"guest-unresolved:1"};
    expect(buildNationalityReport(canonicalNationality([guest])).summary.knownNationality).toBe(0);
  });
  it("retains factual partial population counts and withholds full-population coverage",()=>{
    const report=buildNationalityReport({...nationalityFixture(),currentEnumerated:5});
    expect(report.summary).toMatchObject({totalGuests:7,knownNationality:4,unresolvedNationality:3,coveragePct:null});
    expect(report.metadata).toMatchObject({sourceStatus:"PARTIAL",populationCompleteness:"PARTIAL"});
    expect(report.metadata.limitation).toContain("POPULATION PARTIAL · 5 of 7");
  });
  it("retains stale current-day evidence as PARTIAL",()=>{
    const read=canonicalNationality([nationalityGuest("one",{guestNationality:"MX"})]);read.population.freshness="STALE";
    expect(buildNationalityReport(read).metadata).toMatchObject({sourceStatus:"PARTIAL",limitation:expect.stringContaining("Last confirmed")});
  });
  it("allows a genuinely established empty population without dividing by zero",()=>{
    expect(buildNationalityReport(canonicalNationality([])).summary).toEqual({totalGuests:0,knownNationality:0,unresolvedNationality:0,coveragePct:null,uniqueNationalities:0});
  });
  it("rejects a population that does not reconcile",()=>{
    const read=nationalityFixture();read.population.expectedGuests=8;
    expect(()=>buildNationalityReport(read)).toThrow(/does not reconcile/);
  });
  it("preserves existing normalized free-text nationality without fabricating a code",()=>{
    expect(buildNationalityReport(canonicalNationality([nationalityGuest("one",{guestNationality:"Example nationality"})])).nationalities).toEqual([{code:null,name:"Example nationality",count:1,percentOfKnown:100}]);
  });
  it("uses the existing canonical eligibility and deduplication, including checkout-today",async()=>{
    const signal=(id:string,status="checked_in",checkOut=nationalityDate):GuestSignal=>({reservationID:`r-${id}`,guestID:id,guestName:"Private fixture name",birthDate:null,checkIn:"2026-10-01",checkOut,status,birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null});
    const calls:string[]=[];
    const read=await readCanonicalNationalityPopulation({date:nationalityDate,expectedGuests:3,guests:[signal("one"),{...signal("one"),reservationID:"duplicate"},signal("two"),signal("out","checked_out"),{...signal("future"),checkIn:"2026-10-03"},{...signal("identity"),guestID:null}],freshness:"LIVE",asOf:nationalityStamp},{getGuest:async id=>{calls.push(id);return{data:{guestID:id,guestNationality:id==="one"?"MX":"DE",guestCountry:"US"}}}});
    const report=buildNationalityReport(read);
    expect(calls.sort()).toEqual(["one","two"]);
    expect(read.currentEnumerated).toBe(3);
    expect(report.summary).toMatchObject({totalGuests:3,knownNationality:2,unresolvedNationality:1,coveragePct:2/3*100});
    expect(report.nationalities.map(row=>row.name)).toEqual(["Germany","Mexico"]);
  });
  it("reads the same nationality Three S cache instead of introducing another provider source",async()=>{
    reader.mockResolvedValue({population:nationalityFixture()});
    expect((await getNationalityReport()).summary.totalGuests).toBe(7);
    expect(reader).toHaveBeenCalledExactlyOnceWith();
  });
  it("forces the existing reader after an operating-day rollover and never uses yesterday as current",async()=>{
    const old=nationalityFixture();old.population.date="2026-10-01";
    reader.mockResolvedValueOnce({population:old}).mockResolvedValueOnce({population:nationalityFixture()});
    expect((await getNationalityReport()).metadata.operatingDate).toBe(nationalityDate);
    expect(reader).toHaveBeenLastCalledWith(true);
    reader.mockResolvedValue({population:old});
    await expect(getNationalityReport()).rejects.toThrow(/Current-day/);
  });
  it("propagates unavailable canonical truth instead of inventing zero",async()=>{
    reader.mockRejectedValue(new Error("Canonical source unavailable"));
    await expect(getNationalityReport()).rejects.toThrow(/unavailable/);
  });
});
describe("Nationality aggregate exports",()=>{
  it("copies factual values, readable line breaks, known shares and the explicit-only policy",()=>{
    const text=nationalityCopySummary(buildNationalityReport(nationalityFixture()));
    expect(text).toContain("Nationality Report · Apapacho · 2026-10-02\n\nGuests in house: 7");
    expect(text).toContain("Mexico: 2 · 50.0%");
    expect(text).toContain("Unresolved nationality: 3");
    expect(text).toContain(NATIONALITY_REPORT_POLICY);
    expect(text).not.toMatch(/Private Person|private@|guest:|reservation:|\\n/);
  });
  it("provides CSV summary, distribution and unresolved without country assignment",()=>{
    const rows=nationalityCsvRows(buildNationalityReport(nationalityFixture()));
    expect(rows[0]).toEqual(["Metric","Value"]);
    expect(rows).toContainEqual(["Coverage","57.1%"]);
    expect(rows).toContainEqual(["Nationality","Guests","Percent of known"]);
    expect(rows).toContainEqual(["Mexico",2,"50.0%"]);
    expect(rows.at(-1)).toEqual(["Unresolved nationality",3,"—"]);
  });
  it("projects only aggregate JSON metadata, summary and nationality fields even with extraneous private data",()=>{
    const report=buildNationalityReport(nationalityFixture());
    const withPrivate={...report,guestName:"Private Person",rawProviderPayload:{email:"private@example.test"},sourceData:{guestCases:[{phone:"123"}]},nationalities:report.nationalities.map(row=>({...row,guestID:"secret-id"}))};
    const exported=nationalityJsonExport(withPrivate,"Owner",nationalityStamp);
    expect(Object.keys(exported)).toEqual(["metadata","summary","nationalities"]);
    expect(exported.metadata).toMatchObject({reportType:"NATIONALITY",operatingDate:nationalityDate,generatedAt:nationalityStamp,generatedBy:"Owner",populationCompleteness:"COMPLETE"});
    expect(Object.keys(exported.nationalities[0])).toEqual(["code","name","count","percentOfKnown"]);
    expect(JSON.stringify(exported)).not.toMatch(/Private Person|private@|guestID|guestName|sourceData|rawProvider|phone|birthDate|reservation:/);
  });
});
