import React,{createElement} from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {COUNTRY_CONTEXT_CONFIRMED,openCountryContextGaps,type CountryContextGaps} from "@/domain/country-context-gaps";
import {NationalityReportBody,NationalityReportHero} from "@/components/NationalityReport";
import {CountryContextGapsDialog,NationalityUnknownBridge} from "@/components/NationalityUnknownBridge";
import {buildNationalityReport} from "@/server/nationality-report";
import {nationalityFixture} from "./helpers/nationality-report-fixture";
vi.mock("next/navigation",()=>({usePathname:()=>"/tools/reports"}));
vi.mock("react-dom",()=>({createPortal:(node:unknown)=>node}));
const text=(node:any):string=>Array.isArray(node)?node.map(text).join(""):typeof node==="string"?node:(node?.children??[]).map(text).join("");
let view:ReactTestRenderer|undefined,events:EventTarget;
const source=nationalityFixture(),report=buildNationalityReport(source),context=source.data.guestCountriesRepresented;
const detail=():CountryContextGaps=>({ok:true,report,context,detailStatus:"AVAILABLE",identifiableUnresolved:1,shortfall:0,tracking:{status:"ACTIVE"},guests:[{guestName:"Alex Example",reservationID:"R-TEST",checkIn:"2026-10-01",checkOut:"2026-10-04",nationality:"MISSING",residenceCountry:"UNAVAILABLE",checkInActor:"History not captured",attribution:"HISTORY_NOT_CAPTURED"}]});
const mount=async(node:React.ReactElement)=>{await act(async()=>{view=create(node)})};
beforeEach(()=>{vi.stubGlobal("React",React);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);events=new EventTarget();vi.stubGlobal("window",events);vi.stubGlobal("HTMLElement",class {});vi.stubGlobal("document",{body:{},activeElement:null});vi.stubGlobal("fetch",vi.fn(async()=>Response.json(detail())))});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
describe("One Country Context Gaps modal",()=>{
 it.each(["summary","table","row"])("opens the shared modal through the Report %s target",async target=>{
  const confirmed=vi.fn();events.addEventListener(COUNTRY_CONTEXT_CONFIRMED,confirmed);
  await mount(createElement(React.Fragment,null,createElement(NationalityReportHero,{report}),createElement(NationalityReportBody,{report,loading:false,error:"",operatingDate:report.metadata.operatingDate}),createElement(NationalityUnknownBridge)));
  await act(async()=>{if(target==="row")view!.root.findAllByType("tr").find(node=>node.props.onClick)!.props.onClick();else view!.root.findAllByType("button").find(node=>node.props["aria-label"]?.startsWith(target==="summary"?"Open country context gaps:":"Open country context gaps table:"))!.props.onClick({stopPropagation:vi.fn()})});
  expect(view!.root.findAllByProps({role:"dialog"})).toHaveLength(1);
  expect(text(view!.toJSON())).toContain("COUNTRY CONTEXT GAPS");expect(fetch).toHaveBeenCalledTimes(1);
  expect(confirmed.mock.calls[0][0].detail).toEqual({context,report:expect.objectContaining({summary:report.summary,countries:report.countries})});
  expect(view!.root.findByProps({"data-country-gap-metric":"Unresolved"}).findByType("b").children).toEqual([String(report.summary.unresolvedGuests)]);
 });
 it("keeps the originating aggregate on a detail request failure and on reopen",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>{throw new Error("network") }));await mount(createElement(NationalityUnknownBridge));
  await act(async()=>openCountryContextGaps(context));expect(text(view!.toJSON())).toContain("COUNTRY CONTEXT DETAIL UNAVAILABLE");
  expect(view!.root.findByProps({"data-country-gap-metric":"Unresolved"}).findByType("b").children).toEqual([String(context.unknownGuests)]);
  expect(view!.root.findByProps({"data-country-gap-metric":"Identifiable unresolved"}).findByType("b").children).toEqual(["N/A"]);
  await act(async()=>view!.root.findByProps({"aria-label":"Close country context gaps"}).props.onClick());expect(view!.toJSON()).toBeNull();
  await act(async()=>openCountryContextGaps(context));expect(fetch).toHaveBeenCalledTimes(2);
 });
 it("shows shortfall, minimal row identity, stay, missing states and historical actor",async()=>{
  const body=detail();body.context={...context,unknownGuests:3,totalGuests:context.representedGuests+3};body.shortfall=2;
  await mount(createElement(CountryContextGapsDialog,{context:body.context,detail:body,loading:false,error:null,onClose:vi.fn()}));
  const rendered=text(view!.toJSON());expect(rendered).toContain("2 additional in-house country-context gaps cannot yet be tied to an identifiable guest profile. The coverage total remains the source of truth.");
  for(const value of ["Alex Example","R-TEST","2026-10-01","2026-10-04","CURRENTLY IN HOUSE","Nationality: missing","Residence country: unavailable","History not captured"])expect(rendered).toContain(value);
  expect(rendered).not.toMatch(/passport|email|phone|birthDate|payment|address|guestID/);
 });
 it("shows detail unavailable with honest unknown identifiable total",async()=>{const body=detail();body.detailStatus="UNAVAILABLE";body.identifiableUnresolved=null;body.shortfall=null;body.guests=[];await mount(createElement(CountryContextGapsDialog,{context,detail:body,loading:false,error:null,onClose:vi.fn()}));expect(text(view!.toJSON())).toContain("COUNTRY CONTEXT DETAIL UNAVAILABLE");expect(text(view!.toJSON())).toContain("N/A")});
 it("closes with Escape and displays changed source feedback",async()=>{const close=vi.fn(),body=detail();body.context={...context,unknownGuests:context.unknownGuests+1};await mount(createElement(CountryContextGapsDialog,{context,detail:body,loading:false,error:null,onClose:close}));expect(text(view!.toJSON())).toContain("originating card and this modal now use the same confirmed source");const event=new Event("keydown");Object.assign(event,{key:"Escape"});await act(async()=>{events.dispatchEvent(event)});expect(close).toHaveBeenCalledOnce()});
});
