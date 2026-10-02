import React,{createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {OverviewFinancialPulses} from "@/components/OverviewFinancialPulses";
import {evaluateBarMonthlyPace} from "@/domain/bar-monthly-pace";
import {emptyOverviewSource} from "@/domain/overview-source-result";
import type {OverviewFinancialPulse,OverviewRevenuePeriod} from "@/domain/overview-financial-pulse";
const render=(amount:number|null,completed:number|null)=>{
  const series=[{date:"2026-10-01",value:completed,state:completed===null?"MISSING" as const:"COMPLETE" as const}],barMonthlyPace=evaluateBarMonthlyPace(series,"2026-10-02");
  const period:OverviewRevenuePeriod={key:"MONTH",label:"This month",amount,currency:"MXN",state:amount===null?"UNAVAILABLE":"PARTIAL",source:"Parrot closed-day archive + current live day",basis:"2026-10-01 → 2026-10-02",coverage:{available:completed===null?0:1,required:2,label:"Accepted canonical dates"},pace:{state:barMonthlyPace.status??"NOT_ESTABLISHED",percent:barMonthlyPace.percent,expected:17000,variance:null,label:"Completed days only"},barMonthlyPace,comparison:{value:null,label:"Unavailable"},series};
  const data={ok:true,property:{id:"8335835769864192",name:"Apapacho"},asOf:"2026-10-02T18:00:00Z",bed:{available:false,periods:[]},bar:{available:true,periods:[period]},weeklyRevenuePerformance:null,discountReview:null} as unknown as OverviewFinancialPulse;
  return renderToStaticMarkup(createElement(OverviewFinancialPulses,{attention:[],data,error:"",source:emptyOverviewSource<OverviewFinancialPulse>()}));
};
beforeEach(()=>vi.stubGlobal("React",React));
afterEach(()=>vi.unstubAllGlobals());
describe("Monthly Bar operating card",()=>{
  it("shows MTD, completed count, average, fixed target, one-decimal pace and exact status",()=>{const html=render(18540,18500);for(const label of ["THIS MONTH","MX$18,540","COMPLETED DAYS","AVG / DAY","MX$18,500","TARGET / DAY","MX$17,000","PACE","108.8%","STATUS","ABOVE TARGET","Today excluded from pace"])expect(html).toContain(label);expect(html).not.toContain("monthly Bar expectation curve")});
  it("shows below and on target without a wide tolerance",()=>{expect(render(14200,14200)).toContain("83.5%");expect(render(14200,14200)).toContain("BELOW TARGET");expect(render(17000,17000)).toContain("100.0%");expect(render(17000,17000)).toContain("ON TARGET")});
  it("shows N/A and partial coverage instead of fabricated zero",()=>{const html=render(null,null);expect(html).toContain("N/A · month-to-date source unavailable");expect(html).toContain("PACE SOURCE PARTIAL");expect(html).toContain("1 missing completed day excluded");expect(html).not.toContain("MX$0")});
  it("renders authoritative zero and 0.0% as valid completed truth",()=>{const html=render(0,0);expect(html).toContain("MX$0");expect(html).toContain("0.0%");expect(html).toContain("BELOW TARGET");expect(html).toContain("PACE SOURCE COMPLETE")});
});
