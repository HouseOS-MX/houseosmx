import React from "react";
import {readFileSync} from "node:fs";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {WorldGuestMap,type WorldGuestMapSummary} from "@/components/WorldGuestMap";
import countries from "@/components/world-guest-map/countries.json";
import {worldGuestMapSample as sample} from "./fixtures/world-guest-map";

let view:ReactTestRenderer|undefined;
const text=(node:any):string=>typeof node==="string"?node:(node?.children??[]).map(text).join("");
const mount=async(props:Partial<React.ComponentProps<typeof WorldGuestMap>>={})=>{await act(async()=>{view=create(<WorldGuestMap summary={sample} onViewGaps={()=>{}} {...props}/>)});return view!};
const country=(code:string)=>view!.root.findByProps({"data-map-country":code});
const dotCells=(code:string)=>country(code).findByProps({"data-dot-cells":code});
const countryRows=()=>view!.root.findAll(node=>node.type==="button"&&node.props["data-country-row"]!==undefined);
beforeEach(()=>vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true));
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});

describe("World Guest Map canonical projection",()=>{
 it("uses smaller aligned geographic dots and preserves the original breathing and wave progression",async()=>{
  await mount();
  for(const pattern of view!.root.findAllByType("pattern")){
   expect(pattern.props).toMatchObject({width:5,height:5,patternUnits:"userSpaceOnUse"});
   expect(pattern.findByType("circle").props).toMatchObject({cx:2.5,cy:2.5,r:"1.4"});
  }
  const css=readFileSync("src/components/WorldGuestMap.module.css","utf8");
  expect(css).toContain("--map-green:var(--green);--map-land:#bdbbb4");
  expect(css).toContain("--map-dot-radius:1.4px;r:var(--map-dot-radius);animation:greenBreath 4.2s ease-in-out infinite");
  expect(css).toContain(".neutralDots{r:1.55px}.representedDots{--map-dot-radius:1.55px}");
  expect(css).toContain("@keyframes greenBreath{0%,100%{r:calc(var(--map-dot-radius)*.85);opacity:.62}50%{r:calc(var(--map-dot-radius)*1.2);opacity:1}}");
  expect(css).toContain("@keyframes greenWave{0%{transform:translateY(390px);opacity:0}15%,85%{opacity:1}100%{transform:translateY(-120px);opacity:0}}");
  for(const media of ["@media(prefers-reduced-motion:reduce)","@media print"]){
   expect(css).toContain(`${media}{.representedDots{animation:none;fill:var(--map-green)}.motionWave{display:none}}`);
  }
 });
 it("paints only complete non-overlapping dot tiles and retains the original country hit areas",async()=>{
  await mount({selectionOnly:true});
  const occupied=new Set<string>();
  for(const {code,path} of countries){
   expect(country(code).findByProps({d:path}).props.fill).toBe("transparent");
   const cells=dotCells(code);
   expect(cells.props.pointerEvents).toBe("none");
   const runs:string=cells.props.d??"";
   expect(runs).toMatch(/^(?:M\d+,\d+H\d+v5H\d+Z)*$/);
   for(const run of runs.matchAll(/M(\d+),(\d+)H(\d+)v5H(\d+)Z/g)){
    const [left,y,right,end]=run.slice(1).map(Number);
    expect([left%5,y%5,right%5,end]).toEqual([0,0,0,left]);
    expect(right>left&&right<=900&&y<=385).toBe(true);
    for(let x=left;x<right;x+=5){
     const key=x+","+y;
     expect(occupied.has(key)).toBe(false);
     occupied.add(key);
    }
   }
  }
  expect(occupied.size).toBeGreaterThan(2000);
  for(const code of ["BR","EG","NO","US","CH","PR"])expect(dotCells(code).props.d).toBeTruthy();
 });
 it("clips decorative motion to exactly the represented dotted geometry without duplicate interaction targets",async()=>{
  await mount();const mask=view!.root.findByProps({"data-map-motion-mask":true});
  const clipped=mask.findAllByType("path"),pattern=view!.root.findByProps({"data-map-dot-pattern":"represented"});
  expect(clipped.map(path=>path.props["data-motion-country"]).sort()).toEqual(sample.countries.map(row=>row.code).sort());
  for(const path of clipped){const code=path.props["data-motion-country"];expect(path.props.d).toBe(dotCells(code).props.d);expect(path.props.fill).toBe(`url(#${pattern.props.id})`);expect(path.props.tabIndex).toBeUndefined();expect(path.props.onClick).toBeUndefined();}
  const decoration=view!.root.findAll(node=>node.type==="g"&&node.props.mask===`url(#${mask.props.id})`);expect(decoration).toHaveLength(1);
  expect(decoration[0].props).toMatchObject({"aria-hidden":"true",pointerEvents:"none"});
  expect(countryRows()).toHaveLength(21);expect(view!.root.findAllByType("dd").map(text)).toEqual(["81 / 89","21","8"]);
 });
 it("updates the motion mask with canonical membership and clears it for missing or empty context",async()=>{
  await mount();const updated={countries:[{code:"JP",name:"Japan",count:4},{code:"PR",name:"Puerto Rico",count:1}],representedGuests:5,totalGuests:6,uniqueCountries:2,unknownGuests:1};
  await act(async()=>view!.update(<WorldGuestMap summary={updated} onViewGaps={()=>{}}/>));
  expect(view!.root.findAll(node=>node.props["data-motion-country"]).map(node=>node.props["data-motion-country"]).sort()).toEqual(["JP","PR"]);
  expect(country("US").props["data-represented"]).toBe(false);expect(country("JP").props["data-represented"]).toBe(true);
  for(const summary of [undefined,{countries:[],representedGuests:0,totalGuests:0,uniqueCountries:0,unknownGuests:0}]){
   await act(async()=>view!.update(<WorldGuestMap summary={summary} onViewGaps={()=>{}}/>));
   expect(view!.root.findAll(node=>node.props["data-motion-country"])).toHaveLength(0);expect(countryRows()).toHaveLength(0);
  }
 });
 it("keeps reusable SVG resources independent when Overview and Report maps share a document",async()=>{
  await act(async()=>{view=create(<><WorldGuestMap summary={sample} onViewGaps={()=>{}}/><WorldGuestMap summary={sample} onViewGaps={()=>{}}/></>)});
  const maps=view!.root.findAllByType("svg"),ids=maps.flatMap(map=>map.findAll(node=>node.props.id!==undefined).map(node=>node.props.id));
  expect(new Set(ids).size).toBe(ids.length);expect(view!.root.findAllByType("pattern")).toHaveLength(4);
 });
 it("uses two bounded geographic dot patterns without adding per-dot interaction targets",async()=>{
  await mount();const patterns=view!.root.findAllByType("pattern");expect(patterns).toHaveLength(2);
  for(const pattern of patterns){expect(pattern.props.patternUnits).toBe("userSpaceOnUse");expect(Number(pattern.props.width)).toBeGreaterThan(0);expect(pattern.props.width).toBe(pattern.props.height);const dot=pattern.findByType("circle");expect(dot.props.tabIndex).toBeUndefined();expect(dot.props.onClick).toBeUndefined();}
  const represented=patterns.find(pattern=>pattern.props["data-map-dot-pattern"]==="represented")!;
  const neutral=patterns.find(pattern=>pattern.props["data-map-dot-pattern"]==="neutral")!;
  for(const row of sample.countries)expect(country(row.code!).props.fill).toBe(`url(#${represented.props.id})`);
  expect(country("CN").props.fill).toBe(`url(#${neutral.props.id})`);
  expect(view!.root.findAll(node=>node.props.role==="button"&&node.props["data-map-country"]!==undefined)).toHaveLength(21);
 });
 it("keeps country patterns stable through selection and recolors only changed canonical countries",async()=>{
  await mount();const initialPatterns=view!.root.findAllByType("pattern").map(pattern=>pattern.props.id),initialFill=country("PR").props.fill;
  await act(async()=>country("PR").props.onKeyDown({key:"Enter",preventDefault:()=>{}}));
  expect(country("PR").props.fill).toBe(initialFill);expect(country("PR").props["aria-pressed"]).toBe(true);
  const changed={countries:[{code:"JP",name:"Japan",count:4},{code:"PR",name:"Puerto Rico",count:1}],representedGuests:5,totalGuests:6,uniqueCountries:2,unknownGuests:1};
  await act(async()=>view!.update(<WorldGuestMap summary={changed} onViewGaps={()=>{}}/>));
  expect(view!.root.findAllByType("pattern").map(pattern=>pattern.props.id)).toEqual(initialPatterns);
  const represented=view!.root.findByProps({"data-map-dot-pattern":"represented"}),neutral=view!.root.findByProps({"data-map-dot-pattern":"neutral"});
  expect(country("JP").props.fill).toBe(`url(#${represented.props.id})`);expect(country("US").props.fill).toBe(`url(#${neutral.props.id})`);
  expect(country("PR").props.fill).toBe(initialFill);expect(view!.root.findByProps({"data-territory-marker":"PR"})).toBeDefined();
 });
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
 it("keeps small-country tap targets invisible until a country is labelled on selection",async()=>{
  await mount({selectionOnly:true});
  const marker=view!.root.findByProps({"data-territory-marker":"PR"});
  const labels=()=>view!.root.findAllByProps({"data-callout-kind":"selected"});
  expect(marker.props.fill).toBe("transparent");
  expect(labels()).toHaveLength(0);
  await act(async()=>marker.props.onClick());
  expect(labels()[0].props["data-map-callout"]).toBe("PR");
  expect(labels()[0].findByType("path").props.d).toMatch(/^M/);
  const row=countryRows().find(button=>button.props["data-country-row"]==="PR")!;
  expect(row.props["aria-pressed"]).toBe(true);
  await act(async()=>row.props.onClick());
  expect(labels()).toHaveLength(0);
  expect(marker.props.fill).toBe("transparent");
 });
 it("places Puerto Rico at its real geographic position and keeps a small-territory marker",async()=>{
  await mount();const marker=view!.root.findByProps({"data-territory-marker":"PR"});
  expect(marker.props.fill).toBeUndefined();
  expect(marker.props.cx).toBeGreaterThan(280);expect(marker.props.cx).toBeLessThan(290);
  expect(marker.props.cy).toBeGreaterThan(160);expect(marker.props.cy).toBeLessThan(175);
  await act(async()=>marker.props.onMouseEnter());expect(country("PR").props["aria-pressed"]).toBe(true);
 });
 it("keeps small and large countries dotted and synchronized through keyboard and pointer selection",async()=>{
  await mount();const patterns=view!.root.findAllByType("pattern").map(pattern=>pattern.props.id);
  for(const code of ["GB","PR","US"]){
   const fill=country(code).props.fill;
   await act(async()=>country(code).props.onFocus());
   await act(async()=>country(code).props.onKeyDown({key:" ",preventDefault:()=>{}}));
   expect(country(code).props["aria-pressed"]).toBe(true);expect(country(code).props.fill).toBe(fill);
   expect(countryRows().filter(row=>row.props["aria-pressed"])).toHaveLength(1);
   expect(countryRows().find(row=>row.props["data-country-row"]===code)!.props["aria-pressed"]).toBe(true);
   await act(async()=>countryRows().find(row=>row.props["data-country-row"]===code)!.props.onClick());
   expect(country(code).props["aria-pressed"]).toBe(true);
  }
  expect(view!.root.findAllByType("pattern").map(pattern=>pattern.props.id)).toEqual(patterns);
  expect(view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country")).toHaveLength(21);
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
 it("annotates all 21 represented countries with complete names, actual counts and separated desktop labels",async()=>{
  await mount();const labels=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country");
  expect(labels).toHaveLength(21);
  expect(labels.map(label=>label.props["data-map-callout"]).sort()).toEqual(sample.countries.map(row=>row.code).sort());
  const boxes=labels.map(label=>label.findByType("rect").props);
  for(const [index,box] of boxes.entries())for(const other of boxes.slice(index+1))expect(box.x+box.width<=other.x||other.x+other.width<=box.x||box.y+box.height<=other.y||other.y+other.height<=box.y).toBe(true);
  for(const label of labels){const code=label.props["data-map-callout"],source=sample.countries.find(row=>row.code===code)!,shape=countries.find(row=>row.code===code)!;
   expect(text(label.findByProps({"data-callout-name":true}))).toBe(source.name);expect(text(label.findByProps({"data-callout-count":true}))).toBe(String(source.count));
   expect(label.findByType("circle").props).toMatchObject({cx:shape.anchor[0],cy:shape.anchor[1]});
   expect(label.findByType("path").props.d).toMatch(new RegExp(`^M${shape.anchor[0]},${shape.anchor[1]}L`));
  }
 });
 it("keeps all annotations while keyboard-selecting Puerto Rico without a duplicate desktop annotation",async()=>{
  await mount();await act(async()=>country("PR").props.onFocus());
  const persistent=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country");expect(persistent).toHaveLength(21);
  const labels=view!.root.findAll(node=>node.type==="g"&&node.props["data-map-callout"]!==undefined);
  expect(labels).toHaveLength(21);expect(labels.filter(label=>label.props["data-map-callout"]==="PR")).toHaveLength(1);
  expect(country("PR").props["aria-pressed"]).toBe(true);
  const boxes=labels.map(label=>label.findByType("rect").props);
  for(const [index,box] of boxes.entries())for(const other of boxes.slice(index+1))expect(box.x+box.width<=other.x||other.x+other.width<=box.x||box.y+box.height<=other.y||other.y+other.height<=box.y).toBe(true);
 });
 it("updates every annotation from changed canonical countries and counts without fabrication",async()=>{
  await mount();const summary={countries:[{code:"JP",name:"Japan",count:4},{code:"PR",name:"Puerto Rico",count:1}],representedGuests:5,totalGuests:5,uniqueCountries:2,unknownGuests:0};
  await act(async()=>view!.update(<WorldGuestMap summary={summary} onViewGaps={()=>{}}/>));
  const labels=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country");
  expect(labels.map(label=>label.props["data-map-callout"])).toEqual(["JP","PR"]);
  expect(text(labels[0].findByProps({"data-callout-count":true}))).toBe("4");expect(text(labels[1].findByProps({"data-callout-count":true}))).toBe("1");
 });
 it("keeps every clustered European country annotated with separated labels",async()=>{
  await mount({summary:{countries:["GB","DE","FR","NL","BE","AT"].map((code,index)=>({code,name:code,count:6-index})),representedGuests:21,totalGuests:21,uniqueCountries:6,unknownGuests:0}});
  const boxes=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country").map(label=>label.findByType("rect").props);
  expect(boxes).toHaveLength(6);
  for(const [index,box] of boxes.entries())for(const other of boxes.slice(index+1))expect(box.x+box.width<=other.x||other.x+other.width<=box.x||box.y+box.height<=other.y||other.y+other.height<=box.y).toBe(true);
 });
 it.each([false,true])("keeps Iceland beside its actual marker in the reported 20-country population (reversed=%s)",async reversed=>{
  const rows=[
   ["US","United States",19],["GB","United Kingdom",14],["CA","Canada",12],["DE","Germany",11],
   ["AU","Australia",10],["IE","Ireland",9],["MX","Mexico",4],["SE","Sweden",4],
   ["NL","Netherlands",3],["AT","Austria",1],["CL","Chile",1],["EC","Ecuador",1],
   ["FI","Finland",1],["GY","Guyana",1],["HK","Hong Kong SAR China",1],["IS","Iceland",1],
   ["IN","India",1],["IT","Italy",1],["NZ","New Zealand",1],["NO","Norway",1],
  ].map(([code,name,count])=>({code:String(code),name:String(name),count:Number(count)}));
  const summary={countries:reversed?[...rows].reverse():rows,representedGuests:97,totalGuests:105,uniqueCountries:20,unknownGuests:8};
  const original=JSON.stringify(summary);await mount({summary});
  const labels=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country");
  expect(labels).toHaveLength(20);expect(JSON.stringify(summary)).toBe(original);
  const iceland=labels.find(label=>label.props["data-map-callout"]==="IS")!;
  expect(text(iceland.findByProps({"data-callout-name":true}))).toBe("Iceland");
  expect(text(iceland.findByProps({"data-callout-count":true}))).toBe("1");
  expect(iceland.findByType("circle").props).toMatchObject({cx:403.32,cy:50.55});
  const points=(iceland.findByType("path").props.d as string).slice(1).split("L").map(point=>point.split(",").map(Number));
  const length=points.slice(1).reduce((total,end,index)=>total+Math.hypot(end[0]-points[index][0],end[1]-points[index][1]),0);
  expect(length).toBeLessThan(90);expect(iceland.findByType("rect").props.y).toBeLessThan(100);
  const boxes=labels.map(label=>label.findByType("rect").props);
  for(const [index,box] of boxes.entries())for(const other of boxes.slice(index+1))expect(box.x+box.width<=other.x||other.x+other.width<=box.x||box.y+box.height<=other.y||other.y+other.height<=box.y).toBe(true);
 });
 const crowdedCodes="US AU GB NL MX DK DE IE CN CA CH AT AZ CO FR JP MA NZ PL SA SE".split(" ");
 const regionNames=new Intl.DisplayNames(["en"],{type:"region"});
 const crowded={countries:crowdedCodes.map(code=>({code,name:regionNames.of(code)!,count:1})),representedGuests:21,totalGuests:23,uniqueCountries:21,unknownGuests:2};
 const decemberRows="US15 CA9 GB7 IE3 DE3 IN3 AU3 NZ2 CH2 BE1 AT1 FR1 BR1 NL1 PT1 MX1 RU1 UA1 CN1".split(" ").map(entry=>{
  const code=entry.slice(0,2);
  return {code,name:regionNames.of(code)!,count:Number(entry.slice(2))};
 });
 const total=decemberRows.reduce((sum,row)=>sum+row.count,0);
 const december={countries:decemberRows,totalGuests:total,representedGuests:total,uniqueCountries:decemberRows.length,unknownGuests:0};
 it.each([sample,crowded,{...crowded,countries:[...crowded.countries].reverse()},december,{...december,countries:[...decemberRows].reverse()}])("keeps country markers clear and lines local in projection %#",async summary=>{
  await mount({summary});const labels=view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country");
  const lines=labels.map(label=>({code:label.props["data-map-callout"],points:(label.findByType("path").props.d as string).slice(1).split("L").map(point=>point.split(",").map(Number)),box:label.findByType("rect").props}));
  const cross=(a:number[],b:number[],c:number[],d:number[])=>{const turn=(p:number[],q:number[],r:number[])=>(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);return turn(a,b,c)*turn(a,b,d)<0&&turn(c,d,a)*turn(c,d,b)<0};
  expect(labels).toHaveLength(summary.countries.length);
  for(const {code,points,box} of lines){
   const [[ax,ay],[bx,by],[endX,endY]]=points;
   const length=Math.hypot(ax-bx,ay-by)+Math.hypot(endX-bx,endY-by);
   expect(length,code).toBeLessThanOrEqual(112);
   if(["AZ","SA"].includes(code))expect(length).toBeLessThan(90);
   if(summary.countries.length===19)expect(length,code).toBeLessThan(80);
   expect(box.y+box.height).toBeLessThanOrEqual(390);
   expect(box.x+box.width).toBeLessThanOrEqual(900);
   // Each line must approach its own label from outside the text.
   expect(points.every(([x])=>x<=box.x)||points.every(([x])=>x>=box.x+box.width)||
    points.every(([,y])=>y<=box.y)||points.every(([,y])=>y>=box.y+box.height),code).toBe(true);
  }
  for(const line of lines)for(const other of lines)if(line!==other){
   const [ax,ay]=line.points[0],b=other.box;
   expect(ax<b.x-5||ax>b.x+b.width+5||ay<b.y-5||ay>b.y+b.height+5,line.code+" behind "+other.code).toBe(true);
   const a=line.box;
   expect(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y).toBe(true);
   const {x,y,width,height}=other.box,corners=[[x,y],[x+width,y],[x+width,y+height],[x,y+height]];
   for(let segment=1;segment<line.points.length;segment++){
    for(let edge=0;edge<4;edge++)expect(cross(line.points[segment-1],line.points[segment],corners[edge],corners[(edge+1)%4]),`${line.code} leader / ${other.code} label`).toBe(false);
    for(let index=1;index<other.points.length;index++)expect(cross(line.points[segment-1],line.points[segment],other.points[index-1],other.points[index]),`${line.code} / ${other.code} leaders`).toBe(false);
   }
  }
 });
 it("keeps every country reachable when the entire atlas cannot fit at once",async()=>{
  const rows=countries.map(({code,name})=>({code,name,count:1}));
  await mount({summary:{countries:rows,totalGuests:rows.length,representedGuests:rows.length,uniqueCountries:rows.length,unknownGuests:0}});
  const buttons=countryRows();
  expect(buttons).toHaveLength(rows.length);
  const labels=()=>view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country");
  const shown=new Set(labels().map(label=>label.props["data-map-callout"]));
  const hidden=buttons.filter(button=>!shown.has(button.props["data-country-row"]));
  expect(hidden.length).toBeGreaterThan(0);
  for(const button of [hidden[0],hidden[Math.floor(hidden.length/2)],hidden[hidden.length-1]]){
   await act(async()=>button.props.onFocus());
   const target=labels().find(label=>label.props["data-map-callout"]===button.props["data-country-row"])!;
   const points=(target.findByType("path").props.d as string).slice(1).split("L").map(point=>point.split(",").map(Number));
   expect(Math.hypot(points[0][0]-points[2][0],points[0][1]-points[2][1])).toBeLessThanOrEqual(112);
   const a=target.findByType("rect").props;
   for(const other of labels().filter(label=>label!==target)){
    const b=other.findByType("rect").props;
    expect(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y).toBe(true);
   }
  }
 });
 it("does not cap a larger represented projection or invent annotations for unmapped context",async()=>{
  const rows=countries.filter(row=>/^[A-Z]{2}$/.test(row.code)).slice(0,35).map((row,index)=>({code:row.code,name:row.code,count:index+1}));
  await mount({summary:{countries:rows,representedGuests:630,totalGuests:630,uniqueCountries:35,unknownGuests:0}});
  expect(view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country")).toHaveLength(35);
  await act(async()=>view!.update(<WorldGuestMap summary={{countries:[{code:null,name:"No mapped location",count:1}],representedGuests:1,totalGuests:2,uniqueCountries:1,unknownGuests:1}} onViewGaps={()=>{}}/>));
  expect(view!.root.findAll(node=>node.type==="g"&&node.props["data-callout-kind"]==="country")).toHaveLength(0);
  expect(text(view!.toJSON())).toContain("Map location unavailable");
 });
});
