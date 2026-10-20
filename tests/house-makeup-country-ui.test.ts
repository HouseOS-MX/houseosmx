import React,{createElement,type ComponentProps} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {COUNTRY_CONTEXT_GAPS_OPEN,COUNTRY_CONTEXT_CONFIRMED} from "@/domain/country-context-gaps";
import OverviewPage from "@/app/operations/overview/page";
import GuestIntelligencePage from "@/app/operations/guest-intelligence/page";
import {DailyBriefNarrative} from "@/components/DailyBriefNarrative";
import {NationalityReportBody,NationalityReportHero} from "@/components/NationalityReport";
import {buildNationalityReport} from "@/server/nationality-report";
import {canonicalNationality} from "./helpers/nationality-report-fixture";
import {resolveNationalityRow,resolveResidenceCountryRow,summarizeGuestCountriesRepresented} from "@/server/cloudbeds-nationalities";

const mocks=vi.hoisted(()=>({guestData:null as any,brief:null as any}));
vi.mock("@/components/AccessGate",()=>({useAccessSession:()=>({profile:null,user:{id:"country-reader"}})}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>({state:{operatingDate:"2026-10-01",exceptions:[],eventPreflight:{},guestCases:[],roomControls:{}},addAudit:vi.fn()})}));
vi.mock("@/components/ToolsRuntime",()=>({useToolsRuntime:()=>({state:{maintenanceTickets:[],calendarEvents:[],eventPlans:[],scheduleAssignments:[],scheduleStatus:"DRAFT"}})}));
vi.mock("@/lib/use-overview-source",()=>({OVERVIEW_OPERATIONAL_REFRESH_MS:60000,OVERVIEW_FINANCIAL_REFRESH_MS:600000,useOverviewSource:()=>({value:null,state:"UNAVAILABLE",latestAttempt:null})}));
vi.mock("@/lib/overview-guest-intelligence-client",()=>({OVERVIEW_DOB_REFRESH_MS:600000,loadRetainedOverviewGuests:async()=>mocks.guestData,loadOverviewGuestIntelligence:async()=>mocks.guestData}));
vi.mock("@/lib/use-cloudbeds-work-state",()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:"UNAVAILABLE"}})}));
vi.mock("@/components/OverviewFinancialPulses",()=>({useOverviewFinancialPulse:()=>({}),OverviewHeroRevenuePulses:()=>null,OverviewFinancialPulses:()=>null}));
vi.mock("@/components/HouseGuestExperiencePulse",()=>({HouseGuestExperiencePulse:()=>null}));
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
 vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 vi.stubGlobal("window",{setInterval:vi.fn(()=>1),clearInterval:vi.fn()});
 vi.stubGlobal("setInterval",vi.fn(()=>1));vi.stubGlobal("clearInterval",vi.fn());
 mocks.guestData={ok:true,date:"2026-10-01",birthdays:[],upcomingBirthdays:[],birthdayHorizonDays:7,birthdayHorizonEnd:"2026-10-07",guests:[],returningGuests:[],guestCountriesRepresented:makeup,nationalities:{countries:[{code:"JP",name:"Japan",count:100}],representedGuests:100,unknownGuests:0,totalGuests:100},residenceCountries:{representedGuests:200},guestDataCoverage:{dobUnknown:3,nationalityUnresolved:99,residenceCountryUnknown:98}};
 mocks.brief={version:1,date:"2026-10-01",briefTime:"07:00",generatedAt:"2026-10-01T13:00:00Z",sourceSnapshotGeneratedAt:"2026-10-01T13:00:00Z",data:{today:null,turnover:null,guests:mocks.guestData,guestMoments:{},programming:[],coverage:[],exceptions:[]}};
 vi.stubGlobal("fetch",vi.fn(async(url:string)=>Response.json(url.includes("daily-brief/published")?{ok:true,brief:mocks.brief}:url.includes("guest-intelligence")?mocks.guestData:{})));
});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.unstubAllGlobals()});

describe("One operational country context",()=>{
 it("opens country gaps from the Overview count and adopts the confirmed modal country population",async()=>{
  const events=new EventTarget();Object.assign(events,{setInterval:vi.fn(()=>1),clearInterval:vi.fn()});vi.stubGlobal("window",events);
  const opened=vi.fn();events.addEventListener(COUNTRY_CONTEXT_GAPS_OPEN,opened);await mount(OverviewPage);
  const trigger=countryCard().findByProps({"aria-label":"Open country context gaps: 2 unresolved"});await act(async()=>trigger.props.onClick());
  expect(opened.mock.calls[0][0].detail).toEqual(makeup);
  const read=canonicalNationality(truths,13),report=buildNationalityReport(read);
  await act(async()=>{events.dispatchEvent(new CustomEvent(COUNTRY_CONTEXT_CONFIRMED,{detail:{report,context:read.data.guestCountriesRepresented}}))});
  expect(text(countryCard())).toContain("4 unresolved");
  expect(countryCard().findByProps({"aria-label":"Open country context gaps: 4 unresolved"})).toBeTruthy();
 });
 it("renders exactly equal Overview and Nationality Report metrics and country rows from one source state",async()=>{
  const source=canonicalNationality(truths),report=buildNationalityReport(source);
  mocks.guestData.guestCountriesRepresented=source.data.guestCountriesRepresented;
  await mount(OverviewPage);
  const overview=countryCard(),overviewCounts=overview.findAll(node=>node.type==="b"&&node.props["data-country-count"]!==undefined).map(node=>text(node));
  expect(text(overview)).toContain(`${report.summary.representedGuests} / ${report.summary.totalGuests} guests represented · ${report.summary.uniqueCountries} countries · ${report.summary.unresolvedGuests} unresolved`);
  for(const row of report.countries)expect(text(overview)).toContain(row.name);
  await act(async()=>{view!.unmount();view=create(createElement("div",null,createElement(NationalityReportHero,{report}),createElement(NationalityReportBody,{report,loading:false,error:"",operatingDate:source.data.date})))});
  const reportRows=view!.root.findByType("tbody").findAllByType("tr");
  expect(reportRows.slice(0,report.countries.length).map(row=>text(row.findAllByType("td")[1]))).toEqual(overviewCounts);
  const hero=view!.root.find(node=>node.props["data-nationality-summary"]);
  expect(hero.findAllByType("b").map(node=>text(node))).toEqual(["11","9","2","81.8%","8"]);
 });
 it("renders one Overview section, all country counts and unresolved without separate populations",async()=>{
  const output=await mount(OverviewPage);
  expect(view!.root.findAllByType("h3").filter(heading=>heading.children.join("")==="House makeup · countries represented")).toHaveLength(1);
  expect(output).toContain("9 / 11 guests represented · 8 countries · 2 unresolved");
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
  expect(await mount(OverviewPage)).toContain("2 unresolved · Last confirmed");
 });
 it("does not substitute a nationality-only population when the combined projection is missing",async()=>{
  delete mocks.guestData.guestCountriesRepresented;
  const output=await mount(OverviewPage);
  expect(output).toContain("Connecting to current guest country context");
  expect(output).not.toContain("Japan");
 });
 it("uses the same country projection on Guest Intelligence with one unresolved row",async()=>{
  const output=await mount(GuestIntelligencePage);
  expect(output).toContain("9 / 11 GUESTS REPRESENTED · 8 COUNTRIES · 2 UNRESOLVED");
  for(const country of makeup.countries)expect(output).toContain(country.name);
  expect(output.match(/Country not available/g)).toHaveLength(1);
  expect(output).not.toMatch(/explicit nationality|residence country|Japan/);
 });
 it("uses the same frozen country projection in the Daily Brief and retains DOB gaps",async()=>{
  const output=await mount(DailyBriefNarrative);
  expect(output).toContain("House makeup: 9 / 11 guests represented · 8 countries · 2 unresolved.");
  expect(output).toContain("3 dates of birth are still missing");
  expect(output).not.toMatch(/Nationality data quality|nationalities|residence countr|explicit nationality|Japan/);
 });
 it("shows unavailable for an older brief without country context instead of inventing a separate population",async()=>{
  delete mocks.brief.data.guests.guestCountriesRepresented;
  const output=await mount(DailyBriefNarrative);
  expect(output).toContain("country context was unavailable in the published morning picture");
  expect(output).not.toMatch(/nationalities|residence country|Japan/);
 });
});
