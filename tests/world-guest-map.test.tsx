import React from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {WorldGuestMap,type WorldGuestMapSummary} from "@/components/WorldGuestMap";
import countries from "@/components/world-guest-map/countries.json";
import {worldGuestMapSample as sample} from "./fixtures/world-guest-map";

let view:ReactTestRenderer|undefined;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const mount=async(props:Partial<React.ComponentProps<typeof WorldGuestMap>>={})=>{await act(async()=>{view=create(<WorldGuestMap summary={sample} onViewGaps={()=>{}} {...props}/>)});return view!};
const country=(code:string)=>view!.root.findByProps({"data-map-country":code});
const countryRows=()=>view!.root.findAll(node=>node.type==="button"&&node.props["data-country-row"]!==undefined);
beforeEach(()=>vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true));
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});

describe("World Guest Map canonical projection",()=>{
 it("shows the supplied 21-country / eight-unresolved fixture without deriving or inventing totals",async()=>{
  await mount();expect(countryRows()).toHaveLength(21);
  expect(view!.root.findAllByType("dd").map(node=>text(node))).toEqual(["81 / 89","21","8"]);
  expect(countryRows().map(row=>row.props["data-country-row"])).toEqual([...sample.countries].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name)).map(row=>row.code));
  expect(text(view!.toJSON())).not.toMatch(/guestID|reservationID|citizenship|hometown|distance|route/i);
 });
 it("highlights every represented ISO country and leaves all others neutral",async()=>{
  await mount();expect(view!.root.findAllByProps({"data-represented":true})).toHaveLength(21);
  for(const row of sample.countries)expect(country(row.code!).props["data-represented"]).toBe(true);
  expect(country("CN").props["data-represented"]).toBe(false);expect(country("CN").props.tabIndex).toBeUndefined();
 });
 it("updates highlights, counts, ranking and selection when the canonical projection changes",async()=>{
  await mount();await act(async()=>country("US").props.onFocus());
  const changed={...sample,countries:[{code:"JP",name:"Japan",count:2}],representedGuests:2,totalGuests:3,uniqueCountries:1,unknownGuests:1};
  await act(async()=>view!.update(<WorldGuestMap summary={changed} onViewGaps={()=>{}}/>));
  expect(country("US").props["data-represented"]).toBe(false);expect(country("JP").props["aria-label"]).toBe("Japan: 2 guests");
  expect(countryRows()).toHaveLength(1);expect(view!.root.findAllByType("dd").map(node=>text(node))).toEqual(["2 / 3","1","1"]);
  expect(text(view!.root.findByProps({role:"status"}))).toContain("Japan2 guests");
 });
 it("does not mutate canonical country order or values",async()=>{
  const original=JSON.stringify(sample);await mount();expect(JSON.stringify(sample)).toBe(original);
 });
 it("preserves View Gaps with the canonical unresolved count",async()=>{
  const gaps=vi.fn();await mount({onViewGaps:gaps});const button=view!.root.findByProps({"aria-label":"Open country context gaps: 8 unresolved"});
  expect(button.props.disabled).toBe(false);await act(async()=>button.props.onClick());expect(gaps).toHaveBeenCalledOnce();
 });
 it("shares hover, keyboard and ranked-list selection with a text equivalent",async()=>{
  await mount();await act(async()=>country("DE").props.onMouseEnter());expect(country("DE").props["aria-pressed"]).toBe(true);
  expect(countryRows().find(row=>row.props["data-country-row"]==="DE")!.props["aria-pressed"]).toBe(true);
  await act(async()=>countryRows().find(row=>row.props["data-country-row"]==="GB")!.props.onFocus());
  expect(country("GB").props["aria-pressed"]).toBe(true);
  const preventDefault=vi.fn();await act(async()=>country("MX").props.onKeyDown({key:"Enter",preventDefault}));
  expect(preventDefault).toHaveBeenCalledOnce();expect(text(view!.root.findByProps({role:"status"}))).toContain("Mexico1 guest");
  expect(text(country("MX").findByType("title"))).toBe("Mexico: 1 guest");
 });
 it("places Puerto Rico at its real geographic position and keeps a small-territory marker",async()=>{
  await mount();const marker=view!.root.findByProps({"data-territory-marker":"PR"});
  expect(marker.props.cx).toBeGreaterThan(280);expect(marker.props.cx).toBeLessThan(290);
  expect(marker.props.cy).toBeGreaterThan(160);expect(marker.props.cy).toBeLessThan(175);
  await act(async()=>marker.props.onMouseEnter());expect(country("PR").props["aria-pressed"]).toBe(true);
 });
 it("keeps unmatched source countries in the ranked text without inventing coordinates or changing unresolved totals",async()=>{
  const summary={countries:[{code:null,name:"Source context without ISO code",count:2}],representedGuests:2,totalGuests:3,uniqueCountries:1,unknownGuests:1};
  await mount({summary});expect(countryRows()).toHaveLength(1);expect(text(view!.toJSON())).toContain("Map location unavailable");
  expect(view!.root.findAllByProps({"data-represented":true})).toHaveLength(0);expect(view!.root.findAllByType("dd").map(node=>text(node))).toEqual(["2 / 3","1","1"]);
 });
 it.each([{retained:true,failed:false,label:"Last confirmed · refreshing"},{retained:false,failed:true,label:"Last confirmed · latest refresh unavailable"}])("labels retained source context honestly: $label",async({retained,failed,label})=>{
  await mount({retained,failed,confirmedAt:"2026-10-19T18:00:00Z"});expect(text(view!.toJSON())).toContain(label);
  expect(view!.root.findByProps({"data-world-guest-map":true}).props["data-source-state"]).toBe("RETAINED");expect(countryRows()).toHaveLength(21);
 });
 it("shows an explicit source timestamp only when one is provided and valid",async()=>{
  await mount({confirmedAt:"not-a-timestamp"});expect(text(view!.toJSON())).toContain("confirmation time unavailable");
  await act(async()=>view!.update(<WorldGuestMap summary={sample} confirmedAt="2026-10-19T18:00:00Z" onViewGaps={()=>{}}/>));
  expect(text(view!.toJSON())).toContain("19 Oct, 12:00");
 });
 it.each([false,true])("distinguishes connecting and unavailable from an empty population (failed=%s)",async failed=>{
  await mount({summary:undefined,failed});expect(view!.root.findAllByType("dd").map(node=>text(node))).toEqual(["—","—","—"]);
  expect(text(view!.toJSON())).toContain(failed?"Country context unavailable":"Connecting to current guest country context");
  expect(view!.root.findByProps({"aria-label":"Open country context gaps: 0 unresolved"}).props.disabled).toBe(true);
 });
 it("shows zero population only when the canonical projection establishes zero",async()=>{
  await mount({summary:{countries:[],representedGuests:0,totalGuests:0,uniqueCountries:0,unknownGuests:0}});
  expect(text(view!.toJSON())).toContain("NO GUESTS IN HOUSE");expect(view!.root.findAllByType("dd").map(node=>text(node))).toEqual(["0 / 0","0","0"]);
 });
 it("does not describe guests with unresolved context as no guests",async()=>{
  await mount({summary:{countries:[],representedGuests:0,totalGuests:8,uniqueCountries:0,unknownGuests:8}});
  expect(text(view!.toJSON())).toContain("COUNTRY CONTEXT UNRESOLVED");expect(text(view!.toJSON())).not.toContain("NO GUESTS IN HOUSE");
 });
 it("bundles unique geographic identities and no guest fields or network loader",()=>{
  expect(new Set(countries.map(row=>row.code)).size).toBe(countries.length);
  for(const code of ["PR","FR","NO","TW","SG","MC"])expect(countries.find(row=>row.code===code)?.path).toMatch(/^M/);
  expect(countries.every(row=>row.anchor.every(Number.isFinite))).toBe(true);
 });
 it("keeps five prominent represented countries annotated with actual counts and non-overlapping desktop labels",async()=>{
  await mount();const labels=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="prominent");
  expect(labels).toHaveLength(5);
  expect(labels.map(label=>label.props["data-map-callout"])).toEqual(["GB","US","AU","DE","CA"]);
  const boxes=labels.map(label=>label.findByType("rect").props);
  for(const [index,box] of boxes.entries())for(const other of boxes.slice(index+1))expect(box.x+box.width<=other.x||other.x+other.width<=box.x||box.y+box.height<=other.y||other.y+other.height<=box.y).toBe(true);
  for(const label of labels){const code=label.props["data-map-callout"],source=sample.countries.find(row=>row.code===code)!,shape=countries.find(row=>row.code===code)!;
   expect(text(label)).toContain(source.name);expect(text(label.findByProps({"data-callout-count":true}))).toBe(String(source.count));
   expect(label.findByType("circle").props).toMatchObject({cx:shape.anchor[0],cy:shape.anchor[1]});
  }
 });
 it("keeps persistent annotations while selecting a small territory and adds no overlapping selection label",async()=>{
  await mount();await act(async()=>country("PR").props.onFocus());
  const persistent=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="prominent");expect(persistent).toHaveLength(5);
  const labels=view!.root.findAll(node=>node.type==="g"&&node.props["data-map-callout"]!==undefined);
  expect(labels).toHaveLength(6);expect(labels.find(label=>label.props["data-map-callout"]==="PR")).toBeTruthy();
  const boxes=labels.map(label=>label.findByType("rect").props);
  for(const [index,box] of boxes.entries())for(const other of boxes.slice(index+1))expect(box.x+box.width<=other.x||other.x+other.width<=box.x||box.y+box.height<=other.y||other.y+other.height<=box.y).toBe(true);
 });
 it("reselects prominent annotations from changed canonical counts without fabricating countries",async()=>{
  await mount();const summary={countries:[{code:"JP",name:"Japan",count:4},{code:"PR",name:"Puerto Rico",count:1}],representedGuests:5,totalGuests:5,uniqueCountries:2,unknownGuests:0};
  await act(async()=>view!.update(<WorldGuestMap summary={summary} onViewGaps={()=>{}}/>));
  const labels=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="prominent");
  expect(labels.map(label=>label.props["data-map-callout"])).toEqual(["JP","PR"]);
  expect(text(labels[0].findByProps({"data-callout-count":true}))).toBe("4");expect(text(labels[1].findByProps({"data-callout-count":true}))).toBe("1");
 });
 it("keeps clustered European desktop callout boxes separated",async()=>{
  await mount({summary:{countries:["GB","DE","FR","NL","BE","AT"].map((code,index)=>({code,name:code,count:6-index})),representedGuests:21,totalGuests:21,uniqueCountries:6,unknownGuests:0}});
  const boxes=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="prominent").map(label=>label.findByType("rect").props);
  expect(boxes.length).toBeGreaterThanOrEqual(4);
  for(const [index,box] of boxes.entries())for(const other of boxes.slice(index+1))expect(box.x+box.width<=other.x||other.x+other.width<=box.x||box.y+box.height<=other.y||other.y+other.height<=box.y).toBe(true);
 });
});
