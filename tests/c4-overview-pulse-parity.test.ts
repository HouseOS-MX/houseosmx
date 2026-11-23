import React,{createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {OverviewFinancialPulses,OverviewHeroRevenuePulses} from "@/components/OverviewFinancialPulses";
import {evaluateBedRevenueYoYPace,evaluateWeeklyRevenueComponent,unavailablePace,type OverviewFinancialPulse,type OverviewRevenuePeriod,type OverviewSeriesPoint} from "@/domain/overview-financial-pulse";
import {evaluateBarMonthlyPace} from "@/domain/bar-monthly-pace";
import {evaluateBarWeeklyPace} from "@/domain/bar-weekly-pace";
import {emptyOverviewSource} from "@/domain/overview-source-result";
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:'ALL',properties:['8335835769864192']}})}));
const current:OverviewSeriesPoint[]=[{date:"2026-10-01",value:19800,state:"COMPLETE"}],previous:OverviewSeriesPoint[]=[{date:"2025-10-01",value:18000,state:"COMPLETE"}];
const monthly=evaluateBedRevenueYoYPace({current,previous,currentLabel:"MTD",previousLabel:"LY equivalent"});
const weekly=evaluateWeeklyRevenueComponent({current,comparison:previous,source:"Cloudbeds DFR",basis:"Canonical ISO equivalent weekdays"});
const period=(key:OverviewRevenuePeriod["key"],kind:"BED"|"BAR"):OverviewRevenuePeriod=>{
 const points:OverviewSeriesPoint[]=[{date:"2026-10-01",value:kind==="BED"?19800:18500,state:"COMPLETE"},{date:"2026-10-02",value:kind==="BED"?123.45:40,state:"LIVE"}];
 const barPace=key==="WEEK"?evaluateBarWeeklyPace(points,"2026-10-02"):evaluateBarMonthlyPace(points,"2026-10-02");
 return {key,label:key==="TODAY"?"Today":key==="WEEK"?"This week":"This month",amount:key==="TODAY"?points[1].value:kind==="BED"?19923.45:18540,currency:"MXN",state:"LIVE",source:kind==="BED"?"Cloudbeds DFR roomRevenue":"Parrot accepted facts",basis:"Existing canonical completed service dates",coverage:{available:2,required:2,label:"2/2 dates"},pace:kind==="BED"?(key==="MONTH"?{...monthly}:unavailablePace("Current-day comparison is not approved")):{state:barPace.status??"NOT_ESTABLISHED",percent:barPace.percent,expected:null,variance:null,label:"B3 completed days"},comparison:{value:null,label:"Comparable"},series:key==="TODAY"?[]:points,...(kind==="BAR"&&key!=="TODAY"?key==="MONTH"?{barMonthlyPace:barPace}:{barWeeklyPace:barPace}:{})};
};
const fixture=():OverviewFinancialPulse=>({ok:true,property:{id:"unit-property",name:"Unit"},asOf:"2026-10-02T18:00:00Z",bed:{available:true,periods:["TODAY","WEEK","MONTH"].map(key=>period(key as any,"BED"))},bar:{available:true,periods:["TODAY","WEEK","MONTH"].map(key=>period(key as any,"BAR"))},weeklyRevenuePerformance:{state:"ON_PACE",reason:"Canonical comparison",week:{monday:"2026-09-28",sunday:"2026-10-04",completedThrough:"2026-10-01",completedDays:1},bed:weekly,bar:weekly,provisional:{date:"2026-10-02",bedRevenue:123.45,bedState:"LIVE",barRevenue:40,barState:"LIVE"}},discountReview:null});
const state=(data:OverviewFinancialPulse)=>({data,error:"",source:emptyOverviewSource<OverviewFinancialPulse>()});
const main=(data:OverviewFinancialPulse)=>renderToStaticMarkup(createElement(OverviewFinancialPulses,{...state(data),attention:[]}));
const hero=(data:OverviewFinancialPulse)=>renderToStaticMarkup(createElement(OverviewHeroRevenuePulses,state(data)));
const panel=(html:string,kind:string)=>html.match(new RegExp('<section[^>]*data-overview-pulse="'+kind+'"[\\s\\S]*?</section>'))![0];
const card=(html:string,key:string)=>html.match(new RegExp('<article[^>]*data-period="'+key+'"[\\s\\S]*?</article>'))![0];
beforeEach(()=>vi.stubGlobal("React",React));afterEach(()=>vi.unstubAllGlobals());
describe("C4 shared pulse grammar and canonical horizon",()=>{
 it("uses the same header, source, metrics, status and secondary-context structure in all six cards",()=>{
  const html=main(fixture()),bed=panel(html,"bed"),bar=panel(html,"bar");
  for(const key of ["TODAY","WEEK","MONTH"]){
   const b=card(bed,key),r=card(bar,key);
   expect(b.match(/^<article class="([^"]+)/)![1]).toBe(r.match(/^<article class="([^"]+)/)![1]);
   for(const c of [b,r]){expect(c.indexOf("<b>MX$")).toBeLessThan(c.indexOf("<small>"));expect(c.indexOf("<small>")).toBeLessThan(c.indexOf("<dl"));expect(c.indexOf("STATUS")).toBeLessThan(c.indexOf("</dl>"));expect(c.indexOf("</dl>")).toBeLessThan(c.indexOf("<p>"));expect(c).not.toContain("--pulse");}
  }
 });
 it("presents Bed Today as unfinished live revenue without a completed-day judgment",()=>{
  const today=card(panel(main(fixture()),"bed"),"TODAY");expect(today).toContain("MX$123.45");expect(today).toContain("LIVE DAY");expect(today).toContain("Current-day comparison is not approved");expect(today).not.toMatch(/<dt>PACE|PACE NOT ESTABLISHED|TARGET \/ DAY/);
 });
 it("reads Bed Week from the existing weekly evaluator rather than unestablished period pace",()=>{
  const html=main(fixture()),week=card(panel(html,"bed"),"WEEK");
  expect(html).not.toContain('data-overview-slot="weekly"');expect(html).not.toContain('data-weekly-revenue-performance=');expect(html).toContain('id="weekly-revenue-performance"');
  for(const value of ["COMPLETED DAYS</dt><dd>1","CURRENT COMPLETED-DAY REVENUE</dt><dd>MX$19,800","PRIOR-YEAR COMPARABLE</dt><dd>MX$18,000","110.0%","ON PACE","Canonical ISO equivalent weekdays"])expect(week).toContain(value);
 });
 it("keeps Bed Month's canonical YoY pace and live total distinct",()=>{
  const month=card(panel(main(fixture()),"bed"),"MONTH");expect(month).toContain("MX$19,923.45");expect(month).toContain("PRIOR-YEAR COMPARABLE</dt><dd>MX$18,000");expect(month).toContain("110.0%");expect(month).toContain("COMPLETED DAYS</dt><dd>1");expect(month).toContain("includes today");expect(month).not.toContain("17,000");
 });
 it("selects canonical Month for both heroes, reconciling revenue and pace with the main panels",()=>{
  const data=fixture(),html=hero(data),full=main(data);expect(html.match(/data-period="MONTH"/g)).toHaveLength(2);
  for(const value of ["MX$19,923.45","MX$18,540","110.0%","108.8%","ON PACE","ABOVE TARGET"])expect(html).toContain(value);
  expect(full).toContain("108.8%");expect(html).not.toMatch(/MX\$40<|PACE NOT ESTABLISHED/);
 });
 it("uses the exact canonical Bar Month pace instead of a fallback, recomputation or Today/Week pace",()=>{
  const data=fixture();data.bar.periods[2].pace.percent=999;data.bar.periods[2].barMonthlyPace!.percent=123.4;data.bar.periods[2].barMonthlyPace!.status="BELOW_TARGET";
  expect(hero(data)).toContain("123.4%");expect(hero(data)).toContain("COMPLETED-DAY PACE · BELOW TARGET");expect(hero(data)).not.toContain("999");expect(main(data)).toContain("123.4%");
 });
 it("uses the canonical Bed Month object without recomputing its comparison",()=>{
  const data=fixture();data.bed.periods[2].pace.percent=92.345;data.bed.periods[2].pace.state="WATCH";
  expect(hero(data)).toContain("92.3%");expect(hero(data)).toContain("LY PACE · WATCH");expect(card(panel(main(data),"bed"),"MONTH")).toContain("92.3%");
 });
 it("leaves canonical source objects and both evaluators' results unchanged by rendering",()=>{
  const data=fixture(),before=JSON.stringify(data);main(data);hero(data);expect(JSON.stringify(data)).toBe(before);expect(monthly.percent).toBe(110);expect(weekly.currentRevenue).toBe(19800);
 });
 it("keeps Bed missing comparisons unknown and confirmed zero distinct from missing revenue",()=>{
  const data=fixture();data.bed.periods[2].amount=null;data.bed.periods[2].pace=unavailablePace("Prior-year date missing");let month=card(panel(main(data),"bed"),"MONTH");expect(month).toContain("N/A");expect(month).toContain("NOT ESTABLISHED");expect(month).not.toContain("MX$0");
  data.bed.periods[2].amount=0;expect(card(panel(main(data),"bed"),"MONTH")).toContain("MX$0");
 });
 it("preserves canonical near-threshold precision so WATCH never visually becomes 100%",()=>{
  const data=fixture();data.bed.periods[2].pace={...monthly,percent:99.999,state:"WATCH"};expect(hero(data)).toContain("99.999%");expect(card(panel(main(data),"bed"),"MONTH")).toContain("99.999%");
 });
});
