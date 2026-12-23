import React,{createElement,type ComponentProps} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {COUNTRY_CONTEXT_GAPS_OPEN,COUNTRY_CONTEXT_CONFIRMED} from "@/domain/country-context-gaps";
import OverviewPage from "@/app/operations/overview/page";
import GuestIntelligencePage from "@/app/operations/guest-intelligence/page";
import {DailyBriefNarrative} from "@/components/DailyBriefNarrative";
import {NationalityReportBody} from "@/components/NationalityReport";
import {buildNationalityReport} from "@/server/nationality-report";
import {canonicalNationality} from "./helpers/nationality-report-fixture";
import {resolveNationalityRow,resolveResidenceCountryRow,summarizeGuestCountriesRepresented} from "@/server/cloudbeds-nationalities";
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {emptyOverviewSource} from "@/domain/overview-source-result";

const mocks=vi.hoisted(()=>({guestData:null as any,brief:null as any,financialData:null as any,guestPageAuthorized:false,briefAuthorized:false,serverCountry:null as any}));
// Retain the released Owner layout fixture and D's explicitly authorized Brief reader.
vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({profile:mocks.guestPageAuthorized||mocks.briefAuthorized?{id:"country-reader",permissions:mocks.briefAuthorized?["GUEST_VIEW","DAILY_BRIEFING"]:["GUEST_VIEW"],properties:"ALL"}:{id:"owner-reader",permissions:"ALL",properties:"ALL"},verification:"AUTHENTICATED",user:{id:mocks.guestPageAuthorized||mocks.briefAuthorized?"country-reader":"owner-reader",role:mocks.guestPageAuthorized||mocks.briefAuthorized?"Reception":"Owner",active:true}})}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>({state:{operatingDate:"2026-10-01",exceptions:[],eventPreflight:{},guestCases:[],roomControls:{}},addAudit:vi.fn()})}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>({state:{maintenanceTickets:[],calendarEvents:[],eventPlans:[],scheduleAssignments:[],scheduleStatus:"DRAFT"}})}));
vi.mock("@/lib/use-overview-source",()=>({OVERVIEW_OPERATIONAL_REFRESH_MS:60000,OVERVIEW_FINANCIAL_REFRESH_MS:600000,useOverviewSource:({url}:{url:string})=>({value:url.startsWith("/api/operations/staff-overview")?overviewOperationalFixture({date:mocks.guestData?.date||"2026-10-01",countries:mocks.serverCountry}):null,state:"CURRENT",latestAttempt:null})}));
vi.mock("@/lib/overview-guest-intelligence-client",async original=>({...await original<typeof import("@/lib/overview-guest-intelligence-client")>(),OVERVIEW_DOB_REFRESH_MS:600000,createGuestIntelligenceSessionReader:()=>({full:async()=>mocks.guestData,retained:async()=>mocks.guestData,dispose:vi.fn()}),loadRetainedOverviewGuests:async()=>mocks.guestData,loadOverviewGuestIntelligence:async()=>mocks.guestData}));
vi.mock("@/lib/use-cloudbeds-work-state",()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:"UNAVAILABLE"}})}));
vi.mock("@/components/OverviewFinancialPulses",async importOriginal=>({
 ...await importOriginal<typeof import("@/components/OverviewFinancialPulses")>(),
 useOverviewFinancialPulse:()=>({data:mocks.financialData,error:"",source:emptyOverviewSource()}),
 OverviewHeroRevenuePulses:()=>null,
}));
vi.mock("@/components/HouseGuestExperiencePulse",()=>({HouseGuestExperienceProvider:({children}:{children:React.ReactNode})=>children,HouseGuestExperiencePulse:()=>null,HouseGuestSignals:()=>null}));
vi.mock("next/link",()=>({default:({children,...props}:ComponentProps<"a">)=>createElement("a",props,children)}));

const countries=["MX","US","GB","CA","DE","FR","AU","NL"];
const truths=[...countries.map((code,index)=>({guestReference:`guest:${index}`,reservationReference:`reservation:${index}`,nationality:resolveNationalityRow({guestNationality:code}),residenceCountry:resolveResidenceCountryRow({guestCountry:code})})),
 {guestReference:"guest:residence",reservationReference:"reservation:residence",nationality:resolveNationalityRow({}),residenceCountry:resolveResidenceCountryRow({guestCountry:"MX"})},
 ...[1,2].map(index=>({guestReference:`guest:unknown-${index}`,reservationReference:`reservation:unknown-${index}`,nationality:resolveNationalityRow({}),residenceCountry:resolveResidenceCountryRow({})}))];
const makeup=summarizeGuestCountriesRepresented(truths);
let view:ReactTestRenderer|undefined;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const mount=async(component:React.ElementType)=>{await act(async()=>{view=create(createElement(component))});return text(view!.toJSON())};
const countryCard=()=>view!.root.findAllByType("section").find(section=>section.findAllByType("h3").some(heading=>text(heading)==="House makeup · countries represented"))!;

beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-01T18:00:00Z"));
 mocks.financialData=null;mocks.serverCountry=null;mocks.guestPageAuthorized=false;mocks.briefAuthorized=false;
 vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 vi.stubGlobal("window",{setInterval:vi.fn(()=>1),clearInterval:vi.fn(),setTimeout:vi.fn(()=>1),clearTimeout:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal("setInterval",vi.fn(()=>1));vi.stubGlobal("clearInterval",vi.fn());
 mocks.guestData={ok:true,date:"2026-10-01",birthdays:[],upcomingBirthdays:[],birthdayHorizonDays:7,birthdayHorizonEnd:"2026-10-07",guests:[],returningGuests:[],guestCountriesRepresented:makeup,nationalities:{countries:[{code:"JP",name:"Japan",count:100}],representedGuests:100,unknownGuests:0,totalGuests:100},residenceCountries:{representedGuests:200},guestDataCoverage:{dobUnknown:3,nationalityUnresolved:99,residenceCountryUnknown:98}};
 mocks.brief={version:1,date:"2026-10-01",briefTime:"07:00",generatedAt:"2026-10-01T13:00:00Z",sourceSnapshotGeneratedAt:"2026-10-01T13:00:00Z",data:{today:null,turnover:null,guests:mocks.guestData,guestMoments:{},programming:[],coverage:[],exceptions:[]}};
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>Response.json(url.includes("daily-brief/published")?{ok:true,brief:mocks.brief}:url.includes("guest-intelligence")?mocks.guestData:{})));
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.unstubAllGlobals();vi.useRealTimers()});

describe("One operational country context",()=>{
 it("places House map after House makeup, followed by the Owner plan and Bed and Bar panels",async()=>{
  const component={state:"ON_PACE",percent:110,currentRevenue:1100,comparisonRevenue:1000,currentDates:["2026-09-30"],comparisonDates:["2025-10-01"],basis:"Canonical completed dates",reason:"Completed-day comparison"};
  mocks.financialData={bed:{available:false,periods:[]},bar:{available:false,periods:[]},weeklyRevenuePerformance:{state:"ON_PACE",reason:"Canonical weekly comparison",week:{monday:"2026-09-28",sunday:"2026-10-04",completedDays:3,completedThrough:"2026-09-30"},bed:component,bar:component,provisional:{bedRevenue:321,bedState:"LIVE",barRevenue:123,barState:"LIVE"}}};
  await mount(OverviewPage);
  const sections=view!.root.findAllByType("section"),map=countryCard(),bed=view!.root.findByProps({"data-overview-slot":"bed"}).findByType("section"),bar=view!.root.findByProps({"data-overview-slot":"bar"}).findByType("section");
  const plans=sections.filter(section=>section.props["aria-label"]==="Business plan and progress");
  expect(plans).toHaveLength(1);
  const inventory=view!.root.findByProps({"data-overview-slot":"map"}).findAllByType("section");
  expect(inventory.length).toBeGreaterThan(0);
  expect(sections.indexOf(inventory[0])).toBe(sections.indexOf(map)+1);
  expect(sections.indexOf(plans[0])).toBe(sections.indexOf(map)+1+inventory.length);
  expect(sections.indexOf(bed)).toBe(sections.indexOf(plans[0])+1);
  expect(sections.indexOf(bar)).toBe(sections.indexOf(bed)+1);
  expect(view!.root.findAllByProps({"data-world-guest-map":true})).toHaveLength(1);
  expect(text(map)).toContain("The world under our roof.");
  expect(view!.root.findAllByType("h3").filter(heading=>text(heading)==="House makeup · countries represented")).toHaveLength(1);
  expect(view!.root.findAllByProps({"data-overview-slot":"weekly"})).toHaveLength(0);
  expect(view!.root.findAllByProps({id:"weekly-revenue-performance"})).toHaveLength(1);
  expect(view!.root.findAll(node=>node.props["data-weekly-revenue-performance"]!==undefined)).toHaveLength(0);
  expect(text(map)).toContain("View Gaps");
  expect(text(map)).toContain(`${makeup.representedGuests} / ${makeup.totalGuests}`);
  ['Operational oversight','House coverage','Cleaning coverage'].forEach(title=>expect(text(sections[sections.indexOf(map)-1])).toContain(title));expect(sections[sections.indexOf(map)-1].findAllByProps({'data-coverage-group':'cleaning'})).toHaveLength(1);
  expect(text(bed)).toContain("Bed Revenue Pulse");expect(text(bar)).toContain("Bar Pulse");
 });
 it("retains the single Owner plan between map and financial panels while weekly data is unavailable",async()=>{
  await mount(OverviewPage);
  const sections=view!.root.findAllByType("section"),map=countryCard(),bed=view!.root.findByProps({"data-overview-slot":"bed"}).findByType("section"),bar=view!.root.findByProps({"data-overview-slot":"bar"}).findByType("section");
  const plans=sections.filter(section=>section.props["aria-label"]==="Business plan and progress");
  expect(plans).toHaveLength(1);
  const inventory=view!.root.findByProps({"data-overview-slot":"map"}).findAllByType("section");
  expect(inventory.length).toBeGreaterThan(0);
  expect(sections.indexOf(inventory[0])).toBe(sections.indexOf(map)+1);
  expect(sections.indexOf(plans[0])).toBe(sections.indexOf(map)+1+inventory.length);
  expect(sections.indexOf(bed)).toBe(sections.indexOf(plans[0])+1);
  expect(sections.indexOf(bar)).toBe(sections.indexOf(bed)+1);
  expect(view!.root.findAllByProps({"data-world-guest-map":true})).toHaveLength(1);
  expect(view!.root.findAllByProps({"data-overview-slot":"weekly"})).toHaveLength(0);
  expect(text(bed)).toContain("Bed Revenue Pulse");expect(text(bar)).toContain("Bar Pulse");
 });
 it("opens country gaps from the Overview count and adopts the confirmed modal country population",async()=>{
  const events=new EventTarget();Object.assign(events,{setInterval:vi.fn(()=>1),clearInterval:vi.fn(),setTimeout:vi.fn(()=>1),clearTimeout:vi.fn()});vi.stubGlobal("window",events);
  const opened=vi.fn();events.addEventListener(COUNTRY_CONTEXT_GAPS_OPEN,opened);await mount(OverviewPage);
  const trigger=countryCard().findByProps({"aria-label":"Open country context gaps: 2 unresolved"});await act(async()=>trigger.props.onClick());
  expect(opened.mock.calls[0][0].detail).toEqual(makeup);
  const read=canonicalNationality(truths,13);read.data.date=mocks.guestData.date;read.data.asOf=new Date().toISOString();read.sync.syncedAt=read.data.asOf;const report=buildNationalityReport(read);
  await act(async()=>{events.dispatchEvent(new CustomEvent(COUNTRY_CONTEXT_CONFIRMED,{detail:{report,context:read.data.guestCountriesRepresented}}))});
  expect(text(countryCard())).toContain("4 unresolved");
  expect(countryCard().findByProps({"aria-label":"Open country context gaps: 4 unresolved"})).toBeTruthy();
 });
 it("renders exactly equal Overview and Nationality Report metrics and country rows from one source state",async()=>{
  const source=canonicalNationality(truths),report=buildNationalityReport(source);
  mocks.guestData.guestCountriesRepresented=source.data.guestCountriesRepresented;
  await mount(OverviewPage);
  const overview=countryCard(),overviewCounts=overview.findAll(node=>node.type==="b"&&node.props["data-country-count"]!==undefined).map(node=>text(node));
  expect(overview.findByProps({'aria-label':'House country context totals'}).findAllByType('dd').map(node=>text(node))).toEqual([
   `${report.summary.representedGuests} / ${report.summary.totalGuests}`,String(report.summary.uniqueCountries),String(report.summary.unresolvedGuests)
  ]);
  for(const row of report.countries)expect(text(overview)).toContain(row.name);
  await act(async()=>{view!.unmount();view=create(createElement("div",null,createElement(NationalityReportBody,{report,loading:false,error:"",operatingDate:source.data.date})))});
  const reportRows=view!.root.findByType("tbody").findAllByType("tr");
  expect(reportRows.slice(0,report.countries.length).map(row=>text(row.findAllByType("td")[1]))).toEqual(overviewCounts);
  const map=view!.root.findByProps({"data-world-guest-map":true});
  expect(map.findAllByType("dd").map(node=>text(node))).toEqual(["9 / 11","8","2"]);
 });
 it.each(['previous-calendar-day','other-property'])('ignores a delayed country confirmation for %s',async kind=>{
  const events=new EventTarget();Object.assign(events,{setInterval:vi.fn(()=>1),clearInterval:vi.fn(),setTimeout:vi.fn(()=>1),clearTimeout:vi.fn()});vi.stubGlobal('window',events);
  await mount(OverviewPage);const read=canonicalNationality(truths,13);read.data.date=mocks.guestData.date;read.data.asOf=new Date().toISOString();read.sync.syncedAt=read.data.asOf;const report=buildNationalityReport(read);
  report.metadata.operatingDate=mocks.guestData.date;if(kind==='previous-calendar-day')report.metadata.operatingDate='2026-09-30';else report.metadata.property.id='other-property';
  await act(async()=>{events.dispatchEvent(new CustomEvent(COUNTRY_CONTEXT_CONFIRMED,{detail:{report,context:read.data.guestCountriesRepresented}}))});
  expect(text(countryCard())).toContain('2 unresolved');expect(text(countryCard())).not.toContain('4 unresolved');
 });
 it("renders one Overview section, all country counts and unresolved without separate populations",async()=>{
  const output=await mount(OverviewPage);
  expect(view!.root.findAllByType("h3").filter(heading=>heading.children.join("")==="House makeup · countries represented")).toHaveLength(1);
  expect(output).not.toContain("9 / 11 guests represented · 8 countries · 2 unresolved");
  expect(output).not.toMatch(/House command · live context|Saved operational sources loaded/i);
  expect(countryCard().findByProps({'aria-label':'House country context totals'}).findAllByType('dd').map(node=>text(node))).toEqual(['9 / 11','8','2']);
  const card=countryCard();
  expect(card.findAll(node=>node.type==="b"&&node.props["data-country-count"]!==undefined).map(node=>node.children.join(""))).toEqual(makeup.countries.map(row=>String(row.count)));
  expect(card.findAllByProps({"data-world-guest-map":true})).toHaveLength(1);
  for(const country of makeup.countries)expect(output).toContain(country.name);
  expect(output).toContain("Unresolved");
  expect(output).not.toMatch(/Guests in house · nationality|RESIDENCE COUNTRY KNOWN|UNRESOLVED NATIONALITY|explicit nationality|residence country|Japan/);
 });
 it("preserves the same canonical country values after the Overview reloads",async()=>{
  await mount(OverviewPage);const before=text(countryCard());
  await act(async()=>view!.unmount());view=undefined;
  await mount(OverviewPage);expect(text(countryCard())).toBe(before);
 });
 it("labels retained country counts honestly without exposing provenance",async()=>{
  mocks.guestData.retained=true;
  await mount(OverviewPage);
  expect(countryCard().findByProps({'data-world-guest-map':true}).props['data-source-state']).toBe('RETAINED');
  expect(text(countryCard())).toContain('Last confirmed');
  expect(countryCard().findByProps({'aria-label':'House country context totals'}).findAllByType('dd').map(node=>text(node))).toEqual(['9 / 11','8','2']);
 });
 it("does not substitute a nationality-only population when the combined projection is missing",async()=>{
  delete mocks.guestData.guestCountriesRepresented;
  const output=await mount(OverviewPage);
  expect(output).toContain("Country population unavailable");
  expect(output).not.toContain("Japan");
 });
 it("uses the same country projection on Guest Intelligence with one unresolved row",async()=>{
  mocks.guestPageAuthorized=true;mocks.guestData.asOf="2026-10-01T15:00:00Z";mocks.guestData.nationalityConfirmedAt="2026-10-01T15:00:00Z";
  const output=await mount(GuestIntelligencePage);
  expect(output).toContain("9 / 11 GUESTS REPRESENTED · 8 COUNTRIES · 2 UNRESOLVED");
  for(const country of makeup.countries)expect(output).toContain(country.name);
  expect(output.match(/Country not available/g)).toHaveLength(1);
  expect(output).not.toMatch(/explicit nationality|residence country|Japan/);
 });
 it("uses the same frozen country projection in the Daily Brief and retains DOB gaps",async()=>{
  mocks.briefAuthorized=true;
  const output=await mount(DailyBriefNarrative);
  expect(output).toContain("House makeup: 9 / 11 guests represented · 8 countries · 2 unresolved.");
  expect(output).toContain("3 dates of birth are still missing");
  expect(output).not.toMatch(/Nationality data quality|nationalities|residence countr|explicit nationality|Japan/);
 });
 it("shows unavailable for an older brief without country context instead of inventing a separate population",async()=>{
  mocks.briefAuthorized=true;
  delete mocks.brief.data.guests.guestCountriesRepresented;
  const output=await mount(DailyBriefNarrative);
  expect(output).toContain("country context was unavailable in the published morning picture");
  expect(output).not.toMatch(/nationalities|residence country|Japan/);
 });
});

it('uses the newer canonical country population when the Owner client still holds an older confirmation',async()=>{mocks.serverCountry={...makeup,totalGuests:13,unknownGuests:4};mocks.guestData.nationalityConfirmedAt='2026-10-01T17:00:00Z';await mount(OverviewPage);expect(text(countryCard())).toContain('4 unresolved');expect(countryCard().findByProps({'aria-label':'Open country context gaps: 4 unresolved'})).toBeTruthy()});
