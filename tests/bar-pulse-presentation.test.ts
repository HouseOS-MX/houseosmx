import React,{createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {OverviewFinancialPulses} from "@/components/OverviewFinancialPulses";
import {evaluateBarMonthlyPace} from "@/domain/bar-monthly-pace";
import {evaluateBarWeeklyPace} from "@/domain/bar-weekly-pace";
import {emptyOverviewSource} from "@/domain/overview-source-result";
import type {OverviewFinancialPulse,OverviewRevenuePeriod,OverviewSeriesPoint} from "@/domain/overview-financial-pulse";
const series:OverviewSeriesPoint[]=[{date:"2026-09-28",value:14000,state:"COMPLETE"},{date:"2026-09-29",value:15000,state:"COMPLETE"},{date:"2026-09-30",value:12615,state:"COMPLETE"},{date:"2026-10-01",value:26430,state:"COMPLETE"},{date:"2026-10-02",value:40,state:"LIVE"}];
const period=(key:OverviewRevenuePeriod["key"],points=series):OverviewRevenuePeriod=>{
  const pace=key==="MONTH"?evaluateBarMonthlyPace(points,"2026-10-02"):evaluateBarWeeklyPace(points,"2026-10-02");
  return{key,label:key==="TODAY"?"Today":key==="WEEK"?"This week":"This month",amount:key==="TODAY"?40:key==="WEEK"?68085:26470,currency:"MXN",state:"LIVE",source:"Parrot canonical revenue",basis:"Canonical accepted facts",coverage:{available:5,required:5,label:"5/5 dates"},pace:{state:key==="TODAY"?"NOT_ESTABLISHED":pace.status??"NOT_ESTABLISHED",percent:key==="TODAY"?null:pace.percent,expected:17000,variance:null,label:"Old intraday expectation model remains elsewhere"},...(key==="WEEK"?{barWeeklyPace:pace}:key==="MONTH"?{barMonthlyPace:pace}:{}),comparison:{value:key==="WEEK"?56975:null,label:"Same point last week"},series:key==="TODAY"?[]:key==="MONTH"?points.filter(p=>p.date>="2026-10-01"):points};
};
const render=(periods:OverviewRevenuePeriod[])=>{
  const data={ok:true,property:{id:"8335835769864192",name:"Apapacho"},asOf:"2026-10-02T18:00:00Z",bed:{available:false,periods:[]},bar:{available:true,periods},weeklyRevenuePerformance:null,discountReview:null} as unknown as OverviewFinancialPulse;
  return renderToStaticMarkup(createElement(OverviewFinancialPulses,{attention:[],data,error:"",source:emptyOverviewSource<OverviewFinancialPulse>()}));
};
beforeEach(()=>vi.stubGlobal("React",React));
afterEach(()=>vi.unstubAllGlobals());
describe("One Bar Pulse presentation",()=>{
  it("identifies unfinished Today as LIVE DAY with current sales and fixed daily target",()=>{
    const html=render([period("TODAY")]);
    for(const label of ["TODAY","MX$40","CURRENT SALES","TARGET / DAY","MX$17,000","STATUS","LIVE DAY"])expect(html).toContain(label);
    for(const label of ["Pace not established","PACE NOT ESTABLISHED","ABOVE TARGET","BELOW TARGET","Trend unavailable"])expect(html).not.toContain(label);
  });
  it("shows WTD, completed-day average, target through completed days, exact pace and secondary full-week target",()=>{
    const html=render([period("WEEK")]);
    for(const label of ["THIS WEEK","MX$68,085","COMPLETED DAYS</dt><dd>4","AVG / DAY</dt><dd>MX$17,011.25","TARGET THROUGH COMPLETED DAYS","MX$68,000","100.1%","ABOVE TARGET","FULL WEEK TARGET","MX$119,000","Same point last week","MX$56,975"])expect(html).toContain(label);
    expect(html).not.toContain("within-week expectation curve");
  });
  it("retains MTD and completed-day pace with the daily series as secondary context",()=>{
    const html=render([period("MONTH")]);
    for(const label of ["THIS MONTH","MX$26,470","COMPLETED DAYS</dt><dd>1","MX$26,430","155.5%","ABOVE TARGET","MTD total includes today","pace uses completed days only",'role="img"'])expect(html).toContain(label);
  });
  it("renders all three periods with the same revenue, source, metric and context hierarchy",()=>{
    const html=render([period("TODAY"),period("WEEK"),period("MONTH")]),cards=html.match(/<article[^>]*data-bar-period="true"[\s\S]*?<\/article>/g)!;
    expect(cards).toHaveLength(3);
    for(const card of cards){expect(card.indexOf("<b>MX$")).toBeLessThan(card.indexOf("<small>Parrot"));expect(card.indexOf("<small>Parrot")).toBeLessThan(card.indexOf("<dl"));expect(card.indexOf("</dl>")).toBeLessThan(card.indexOf("<p>"));expect(card).not.toContain("--pulse")}
  });
  it("shows partial completed-day coverage without treating missing dates as zero",()=>{
    const html=render([period("WEEK",series.filter(p=>p.date!=="2026-09-29"))]);
    expect(html).toContain("PACE SOURCE PARTIAL");expect(html).toContain("3 of 4 completed days confirmed");expect(html).toContain("1 missing completed day excluded");
  });
  it("keeps valid zero and genuine source warnings visible",()=>{
    const week=period("WEEK",series.map(p=>({...p,value:0})));week.amount=0;week.state="STALE";
    const html=render([week]);expect(html).toContain("MX$0");expect(html).toContain("0.0%");expect(html).toContain("BELOW TARGET");expect(html).toContain("Parrot · STALE");
  });
  it("does not claim today's sales are included when today's source is missing",()=>{
    const month=period("MONTH",series.filter(p=>p.date!=="2026-10-02"));month.state="PARTIAL";
    const html=render([month]);expect(html).toContain("MTD total · pace uses completed days only");expect(html).not.toContain("total includes today");
  });
});
