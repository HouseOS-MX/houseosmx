import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
const reader=vi.hoisted(()=>vi.fn());
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsNationalities:reader}));
import {buildNationalityReport,getNationalityReport} from "@/server/nationality-report";
import {evaluateNationalityThreeS} from "@/server/nationality-three-s";
import type {CanonicalNationalityPopulation} from "@/server/cloudbeds-nationality-audit";
import {NATIONALITY_REPORT_POLICY,nationalityCopySummary,nationalityCsvRows,nationalityJsonExport} from "@/domain/nationality-report";
import {canonicalNationality,nationalityDate,nationalityFixture,nationalityGuest,nationalityStamp} from "./helpers/nationality-report-fixture";

beforeEach(()=>{reader.mockReset();vi.useFakeTimers();vi.setSystemTime(nationalityStamp)});
afterEach(()=>vi.useRealTimers());
describe("Nationality Report shared country context",()=>{
  it("projects every Overview count and row from the same canonical object",()=>{
    const source=nationalityFixture(),context=source.data.guestCountriesRepresented;
    const report=buildNationalityReport(source,nationalityStamp);
    expect(report.summary).toEqual({totalGuests:context.totalGuests,representedGuests:context.representedGuests,unresolvedGuests:context.unknownGuests,coveragePct:6/7*100,uniqueCountries:context.uniqueCountries});
    expect(report.countries.map(({percentOfRepresented,...row})=>row)).toEqual(context.countries);
    expect(report.summary.totalGuests).toBe(report.summary.representedGuests+report.summary.unresolvedGuests);
    expect(report.metadata).toMatchObject({sourceTimestamp:source.data.asOf,sourceConfirmedAt:source.sync.syncedAt,sourceRevision:source.sync.revision});
  });
  it("uses nationality first without letting a different residence override it",()=>{
    const source=canonicalNationality([nationalityGuest("one",{guestNationality:"DE"},{guestCountry:"MX"})]);
    expect(buildNationalityReport(source).countries).toEqual([{code:"DE",name:"Germany",count:1,percentOfRepresented:100}]);
  });
  it("uses known residence only when nationality is unavailable",()=>{
    const source=canonicalNationality([nationalityGuest("one",{},{guestCountry:"MX"})]);
    expect(buildNationalityReport(source).summary.representedGuests).toBe(1);
    expect(buildNationalityReport(source).countries[0].name).toBe("Mexico");
    expect(source.data.nationalities.representedGuests).toBe(0);
  });
  it("keeps neither-known context unresolved without deriving country from private fields",()=>{
    const source=canonicalNationality([nationalityGuest("one",{guestName:"Mexican Name",phone:"+52 123",language:"es",email:"private@example.test"},{})]);
    expect(buildNationalityReport(source).summary).toEqual({totalGuests:1,representedGuests:0,unresolvedGuests:1,coveragePct:0,uniqueCountries:0});
    expect(buildNationalityReport(source).countries).toEqual([]);
  });
  it("counts a guest with nationality and residence exactly once",()=>{
    const source=canonicalNationality([nationalityGuest("one",{guestNationality:"MX"},{guestCountry:"MX"})]);
    expect(buildNationalityReport(source).summary).toMatchObject({totalGuests:1,representedGuests:1,unresolvedGuests:0});
    expect(buildNationalityReport(source).countries[0].count).toBe(1);
  });
  it("preserves the canonical conflict-to-known-residence fallback",()=>{
    const source=canonicalNationality([nationalityGuest("one",{guestNationality:"MX",nationality:"CA"},{guestCountry:"US"})]);
    expect(source.data.nationalityTruth.CONFLICT).toBe(1);
    expect(buildNationalityReport(source).countries[0].name).toBe("United States");
    expect(buildNationalityReport(source).summary.unresolvedGuests).toBe(0);
  });
  it("uses represented guests for shares and retains the canonical order",()=>{
    expect(buildNationalityReport(nationalityFixture()).countries).toEqual([{code:"MX",name:"Mexico",count:2,percentOfRepresented:2/6*100},{code:"US",name:"United States",count:2,percentOfRepresented:2/6*100},{code:"DE",name:"Germany",count:1,percentOfRepresented:1/6*100},{code:"GB",name:"United Kingdom",count:1,percentOfRepresented:1/6*100}]);
  });
  it("uses context coverage rather than the explicit-nationality-only count",()=>{
    const source=nationalityFixture();
    expect(source.data.nationalities.representedGuests).toBe(4);
    expect(buildNationalityReport(source).summary.coveragePct).toBe(6/7*100);
    expect(buildNationalityReport(source).metadata).toMatchObject({sourceStatus:"LIVE",populationCompleteness:"COMPLETE",enumeratedGuests:7,limitation:null});
  });
  it("agrees with guest country capture when residence fills the gap",()=>{
    const guests=[nationalityGuest("residence"),nationalityGuest("nationality",{guestNationality:"MX"})],source=canonicalNationality(guests);
    const population:CanonicalNationalityPopulation={population:{date:nationalityDate,expectedGuests:2,guests:[],freshness:"LIVE",asOf:nationalityStamp},currentEnumerated:2,guests,profiles:[],nationalityTruth:source.data.nationalityTruth,residenceCountryTruth:source.data.residenceCountryTruth};
    expect(buildNationalityReport(source).summary).toMatchObject({totalGuests:2,representedGuests:2,unresolvedGuests:0,coveragePct:100});
    expect(evaluateNationalityThreeS(population,nationalityStamp)).toMatchObject({known:2,missing:0,coverage:1,fromExplicitNationality:1,fromResidenceFallback:1,auditResult:"COMPLIANT"});
  });
  it("retains exactly the canonical shortfall and withholds full-population coverage",()=>{
    const source=canonicalNationality([nationalityGuest("one",{guestNationality:"MX"}),nationalityGuest("two")],5);
    const report=buildNationalityReport(source);
    expect(report.summary).toEqual({totalGuests:5,representedGuests:2,unresolvedGuests:3,coveragePct:null,uniqueCountries:2});
    expect(report.metadata).toMatchObject({sourceStatus:"PARTIAL",populationCompleteness:"PARTIAL",enumeratedGuests:2,limitation:expect.stringContaining("POPULATION PARTIAL · 2 of 5")});
    expect(report.countries.map(({percentOfRepresented,...row})=>row)).toEqual(source.data.guestCountriesRepresented.countries);
  });
  it("retains stale current-day evidence as partial without changing counts",()=>{
    const source=nationalityFixture();source.sync.freshness="STALE";
    expect(buildNationalityReport(source).metadata).toMatchObject({sourceStatus:"PARTIAL",populationCompleteness:"COMPLETE",limitation:expect.stringContaining("Last confirmed")});
    expect(buildNationalityReport(source).summary.representedGuests).toBe(6);
  });
  it("surfaces failed source evidence reads",()=>{
    const source=nationalityFixture();source.data.diagnostics.lookupFailures=1;
    expect(buildNationalityReport(source).metadata).toMatchObject({sourceStatus:"PARTIAL",limitation:expect.stringContaining("could not be refreshed")});
  });
  it("allows an established empty population without dividing by zero",()=>{
    expect(buildNationalityReport(canonicalNationality([])).summary).toEqual({totalGuests:0,representedGuests:0,unresolvedGuests:0,coveragePct:null,uniqueCountries:0});
  });
  it("fails closed when canonical counts do not reconcile",()=>{
    const source=nationalityFixture();source.data.guestCountriesRepresented.totalGuests=8;
    expect(()=>buildNationalityReport(source)).toThrow(/does not reconcile/);
  });
  it("never substitutes explicit-only or residence-only summaries when combined context is unavailable",()=>{
    const source=nationalityFixture();delete (source.data as any).guestCountriesRepresented;
    expect(()=>buildNationalityReport(source)).toThrow(/unavailable/);
  });
  it("preserves normalized free-text nationality without fabricating a code",()=>{
    expect(buildNationalityReport(canonicalNationality([nationalityGuest("one",{guestNationality:"Example nationality"})])).countries).toEqual([{code:null,name:"Example nationality",count:1,percentOfRepresented:100}]);
  });
  it("reads the exact canonical source used by Overview without calling Three S",async()=>{
    reader.mockResolvedValue(nationalityFixture());
    expect((await getNationalityReport()).summary.representedGuests).toBe(6);
    expect(reader).toHaveBeenCalledExactlyOnceWith();
  });
  it("refreshes the same source after day rollover and rejects yesterday as current",async()=>{
    const old=nationalityFixture();old.data.date="2026-10-01";
    reader.mockResolvedValueOnce(old).mockResolvedValueOnce(nationalityFixture());
    expect((await getNationalityReport()).metadata.operatingDate).toBe(nationalityDate);
    expect(reader).toHaveBeenLastCalledWith(true);
    reader.mockResolvedValue(old);
    await expect(getNationalityReport()).rejects.toThrow(/Current-day/);
  });
  it("propagates unavailable truth instead of inventing zero",async()=>{
    reader.mockRejectedValue(new Error("Canonical source unavailable"));
    await expect(getNationalityReport()).rejects.toThrow(/unavailable/);
  });
});
describe("Corrected aggregate exports",()=>{
  it("copies corrected counts, represented shares and the fallback policy",()=>{
    const text=nationalityCopySummary(buildNationalityReport(nationalityFixture()));
    expect(text).toContain("Nationality Report · Apapacho · 2026-10-02\nCurrent in-house country context");
    expect(text).toContain("Country context known: 6");expect(text).toContain("Mexico: 2 · 33.3%");
    expect(text).toContain("Unresolved country context: 1");expect(text).toContain(NATIONALITY_REPORT_POLICY);
    expect(text).not.toMatch(/Private Person|private@|guest:|reservation:|\\n|Nationality known/);
  });
  it("provides corrected CSV summary, country shares, policy and unresolved",()=>{
    const rows=nationalityCsvRows(buildNationalityReport(nationalityFixture()));
    expect(rows[0]).toEqual(["Metric","Value"]);expect(rows).toContainEqual(["Coverage","85.7%"]);
    expect(rows).toContainEqual(["Country","Guests","Percent of represented"]);expect(rows).toContainEqual(["Mexico",2,"33.3%"]);
    expect(rows).toContainEqual(["Policy",NATIONALITY_REPORT_POLICY]);expect(rows.at(-1)).toEqual(["Unresolved country context",1,"—"]);
  });
  it("whitelists corrected JSON and excludes all private fields and obsolete nationality labels",()=>{
    const report=buildNationalityReport(nationalityFixture());
    const withPrivate={...report,guestName:"Private Person",rawProviderPayload:{email:"private@example.test"},sourceData:{guestCases:[{phone:"123",birthDate:"private"}]},countries:report.countries.map(row=>({...row,guestID:"secret-id",passport:"private"}))};
    const exported=nationalityJsonExport(withPrivate,"Owner",nationalityStamp);
    expect(Object.keys(exported)).toEqual(["metadata","summary","countries","policy"]);
    expect(exported.summary).toEqual(report.summary);expect(exported.policy).toBe(NATIONALITY_REPORT_POLICY);
    expect(exported.metadata).toMatchObject({reportType:"NATIONALITY",generatedBy:"Owner",sourceRevision:12,populationCompleteness:"COMPLETE"});
    expect(Object.keys(exported.countries[0])).toEqual(["code","name","count","percentOfRepresented"]);
    expect(JSON.stringify(exported)).not.toMatch(/Private Person|private@|guestID|guestName|sourceData|rawProvider|phone|birthDate|passport|reservation:|knownNationality|uniqueNationalities|percentOfKnown/);
  });
});
