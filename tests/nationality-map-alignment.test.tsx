import React from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {readFileSync} from "node:fs";
import {NationalityReportBody} from "@/components/NationalityReport";
import {WorldGuestMap} from "@/components/WorldGuestMap";
import {COUNTRY_CONTEXT_GAPS_OPEN,reportCountryContext} from "@/domain/country-context-gaps";
import type {NationalityReport} from "@/domain/nationality-report";
import {worldGuestMapSample as sample} from "./fixtures/world-guest-map";

const snapshot=():NationalityReport=>({metadata:{reportType:"NATIONALITY",property:{id:"8335835769864192",name:"Apapacho"},operatingDate:"2026-10-20",generatedAt:"2026-10-20T18:00:00Z",sourceTimestamp:"2026-10-20T17:00:00Z",sourceConfirmedAt:"2026-10-20T17:05:00Z",sourceRevision:4,sourceStatus:"LIVE",populationCompleteness:"COMPLETE",enumeratedGuests:89,limitation:null},summary:{totalGuests:89,representedGuests:81,unresolvedGuests:8,coveragePct:81/89*100,uniqueCountries:21},countries:sample.countries.map(row=>({...row,percentOfRepresented:row.count/81*100}))});
let view:ReactTestRenderer|undefined,events:EventTarget;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const mount=async(report:NationalityReport|null,extra:Partial<React.ComponentProps<typeof NationalityReportBody>>={},mock?:any)=>{
 await act(async()=>{view=create(<NationalityReportBody report={report} loading={false} error="" operatingDate="2026-10-20" {...extra}/>,{createNodeMock:mock})});return view!;
};
beforeEach(()=>{events=new EventTarget();vi.stubGlobal("window",events);vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true)});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});
describe("Nationality shared released map integration",()=>{
 it("uses exactly the shared component and unchanged canonical totals, with detail secondary",async()=>{
  const report=snapshot(),before=JSON.stringify(report);await mount(report);
  const maps=view!.root.findAllByType(WorldGuestMap);expect(maps).toHaveLength(1);
  expect(text(view!.toJSON())).toContain("The world under our roof.");
  expect(text(view!.toJSON())).not.toContain("The world, under one roof.");
  expect(maps[0].props.summary).toEqual(sample);
  expect(view!.root.findAllByType("dd").map(text)).toEqual(["81 / 89","21","8"]);
  expect(view!.root.findAllByProps({"data-map-callout": "PR"})).toHaveLength(1);
  expect(view!.root.findAll(node=>node.props["data-map-callout"]!==undefined)).toHaveLength(21);
  expect(view!.root.findByType("details").props.open).toBeUndefined();
  expect(view!.root.findAllByType("tbody")[0].findAllByType("tr")).toHaveLength(22);
  expect(JSON.stringify(report)).toBe(before);
 });
 it("uses canonical confirmation metadata without fabricating refresh activity",async()=>{
  const report=snapshot();await mount(report);const map=view!.root.findByType(WorldGuestMap);
  expect(text(view!.toJSON())).toContain("Cloudbeds \u00b7 canonical report snapshot");
  expect(map.props.confirmedAt).toBe(report.metadata.sourceConfirmedAt);
  expect(text(view!.toJSON())).not.toContain("refreshing");
  expect(map.props.sourcePresentation).toMatchObject({state:"CURRENT",label:"Current guest context"});
 });
 it.each(["source","population"])("keeps %s partial limitations visible outside collapsed details",async kind=>{
  const report=snapshot();report.metadata[kind==="source"?"sourceStatus":"populationCompleteness"]="PARTIAL";report.metadata.limitation="Source coverage is incomplete.";
  await mount(report);const map=view!.root.findByProps({"data-world-guest-map":true});expect(map.props["data-source-state"]).toBe("PARTIAL");
  const notice=view!.root.findAllByProps({role:"status"}).find(node=>text(node).includes("Source coverage"))!;expect(text(notice)).toContain("Source coverage is incomplete.");
  expect(notice.parent?.type).toBe("section");expect(text(view!.toJSON())).not.toMatch(/Current guest context|refreshing/);
 });
 it("distinguishes unavailable, loading, empty and retained snapshots",async()=>{
  await mount(null,{error:"NATIONALITY SOURCE UNAVAILABLE"});expect(view!.root.findAllByType("dd").map(text)).toEqual(["—","—","—"]);
  await act(async()=>view!.update(<NationalityReportBody report={null} loading error="" operatingDate="2026-10-20"/>));expect(view!.root.findByProps({"data-world-guest-map":true}).props["data-source-state"]).toBe("LOADING");
  const empty=snapshot();empty.countries=[];empty.summary={totalGuests:0,representedGuests:0,unresolvedGuests:0,coveragePct:null,uniqueCountries:0};
  await act(async()=>view!.update(<NationalityReportBody report={empty} loading={false} error="" operatingDate="2026-10-20"/>));expect(text(view!.toJSON())).toContain("NO GUESTS IN HOUSE");
  await act(async()=>view!.update(<NationalityReportBody report={snapshot()} loading={false} error="Latest request failed" operatingDate="2026-10-20"/>));expect(text(view!.toJSON())).toContain("Last confirmed · latest refresh unavailable");
 });
 it("routes View Gaps through the established report projection",async()=>{
  const report=snapshot(),opened=vi.fn();events.addEventListener(COUNTRY_CONTEXT_GAPS_OPEN,opened);await mount(report);
  await act(async()=>view!.root.findByProps({"aria-label":"Open country context gaps: 8 unresolved"}).props.onClick());
  expect(opened.mock.calls[0][0].detail).toEqual(reportCountryContext(report));
 });
 it.each([false,true])("prints all country detail and restores prior open=%s",async open=>{
  const element={open};await mount(snapshot(),{},(node:{type:unknown})=>node.type==="details"?element:null);
  await act(async()=>{events.dispatchEvent(new Event("beforeprint"))});expect(element.open).toBe(true);
  await act(async()=>{events.dispatchEvent(new Event("afterprint"))});expect(element.open).toBe(open);
  await act(async()=>view!.unmount());view=undefined;events.dispatchEvent(new Event("beforeprint"));expect(element.open).toBe(open);
 });
 it("keeps print list unbounded and report map full-width without changing shared CSS",()=>{
  const css=readFileSync("src/components/NationalityReport.module.css","utf8"),page=readFileSync("src/app/tools/reports/page.tsx","utf8");
  expect(css).toContain("@media print");expect(css).toContain("max-height:none;overflow:visible");
  expect(page).toContain('isNationality?"tool-full":"tool-side"');expect(page).not.toContain("NationalityReportHero");
 });
 it("confines efficient dotted-map compositing and complete annotations to Nationality print",()=>{
  const css=readFileSync("src/components/NationalityReport.module.css","utf8");
  const print=css.slice(css.indexOf("@media print")),screen=css.slice(0,css.indexOf("@media print"));
  expect(screen).not.toMatch(/filter:|data-callout-kind|aside button/);
  expect(print).toContain('.report [data-world-guest-map] svg{min-height:0;flex:none;filter:blur(0px)}');
  expect(print).toContain('.report [data-callout-kind="country"]{display:inline}');
  expect(print).toContain('.report [data-callout-kind="compact"]{display:none}');
  expect(print).toContain('.report [data-world-guest-map]>div:has(>aside){break-inside:avoid}');
  expect(print).not.toMatch(/fill:|opacity:|display:none[^}]*}[^.]*\.table/);
 });
});
