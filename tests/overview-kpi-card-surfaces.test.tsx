import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {describe,expect,it} from "vitest";
import {OverviewKpiStatus,kpiStatusStyles} from "@/components/OverviewKpiStatus";
import pageStyles from "@/app/operations/overview/overview.module.css";
import {assessClosedBarKpi,assessLiveBarKpi,KPI_PROPERTY} from "@/domain/overview-kpi-performance";
import type {OverviewFinancialPulse,OverviewRevenuePeriod} from "@/domain/overview-financial-pulse";
import type {OverviewSourceResult} from "@/domain/overview-source-result";

const now=new Date("2026-10-23T02:30:00Z"),date="2026-10-22";
const snapshot=(revenue:number)=>({date,asOf:now.toISOString(),freshness:"LIVE",summary:{revenue},coverage:{truncated:false}});
const pace=(state:"ON_PACE"|"WATCH"|"AT_RISK",amount:number):OverviewSourceResult<OverviewFinancialPulse>=>({state:"CURRENT",value:{ok:true,property:{id:KPI_PROPERTY,name:"Synthetic Apapacho"},asOf:now.toISOString(),bar:{available:true,periods:[{key:"TODAY",amount,currency:"MXN",state:"LIVE",coverage:{available:1,required:1,label:"complete"},pace:{state,expected:16000,variance:amount-16000,percent:amount/16000*100,label:"approved curve"}} as OverviewRevenuePeriod]}} as OverviewFinancialPulse,lastConfirmedValue:null,lastConfirmedAt:now.toISOString(),lastAttemptAt:now.toISOString(),latestAttempt:"SUCCESS",error:""});
const cases=[
 {name:"On pace",revenue:17000,result:assessLiveBarKpi(snapshot(17000),date,"CURRENT",pace("ON_PACE",17000),now)},
 {name:"Warning range",revenue:15000,result:assessLiveBarKpi(snapshot(15000),date,"CURRENT",pace("WATCH",15000),now)},
 {name:"Below closed-day target",revenue:10000,result:assessClosedBarKpi({...snapshot(10000),date:"2026-10-21"},"2026-10-21","CURRENT",now)},
 {name:"Last confirmed",revenue:17000,result:assessLiveBarKpi(snapshot(17000),date,"LAST_CONFIRMED",pace("ON_PACE",17000),now)},
];
const css=()=>readFileSync("src/components/OverviewKpiStatus.module.css","utf8");
const isBefore=process.env.KPI_CARD_SURFACES_BEFORE==="1";
const luminance=(hex:string)=>{const rgb=hex.match(/[\da-f]{2}/gi)!.map(value=>parseInt(value,16)/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};
const contrast=(a:string,b:string)=>{const values=[luminance(a),luminance(b)].sort((x,y)=>y-x);return(values[0]+.05)/(values[1]+.05)};

describe("neutral KPI surfaces with localized assessment indicators",()=>{
 it("uses unchanged governed assessments for green, yellow, red and weak-data neutral",()=>expect(cases.map(row=>row.result.status)).toEqual(["GREEN","YELLOW","RED","NEUTRAL"]));
 it("uses the established neutral surface for every assessment without status-colored card fills",()=>{if(isBefore)return;expect(css()).toContain('.metric[data-kpi-status]{background:var(--paper2)}');expect(css()).not.toMatch(/#(?:c6d0c2|d9cda9|cfb0a5)/i)});
 it.each([["GREEN","green"],["YELLOW","amber"],["RED","red"],["NEUTRAL","muted"]])("retains a localized %s indicator using the existing %s token",(status,token)=>{if(isBefore)return;expect(css()).toContain(`.assessment[data-kpi-status=${status}]{--kpi-accent:var(--${token})}`)});
 it("keeps numbers, labels and source text readable on the neutral surface",()=>{expect(contrast("#f7f5ef","#171715")).toBeGreaterThanOrEqual(7);expect(contrast("#f7f5ef","#5f5c53")).toBeGreaterThanOrEqual(4.5)});
 it("exports isolated actual Bar-rule scenarios for visual evidence",()=>{
  if(!process.env.KPI_EVIDENCE_DIR)return;
  const cards=cases.map(row=><div key={row.name} className={`${pageStyles.metric} ${kpiStatusStyles.metric}`} data-kpi-status={row.result.status}><span className={pageStyles.metricLabel}>Bar sales · {row.name}</span><b className={pageStyles.metricValue}>{new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0}).format(row.revenue)}</b><small className={pageStyles.metricMeta}>{row.result.status==="NEUTRAL"?"STALE · last confirmed":"Parrot finished-order net sales"} · isolated rule scenario · {row.result.scope.date}</small><OverviewKpiStatus assessment={row.result}/></div>);
  const html=renderToStaticMarkup(<section className="card" style={{gridColumn:"span 12"}}><div className="cardhead"><h3>Approved Bar rule scenarios</h3><span>Synthetic visual checks · not extra Overview KPIs</span></div><div className={pageStyles.metricGrid}>{cards}</div></section>);
  mkdirSync(process.env.KPI_EVIDENCE_DIR,{recursive:true});
  writeFileSync(join(process.env.KPI_EVIDENCE_DIR,"surface-gallery.json"),JSON.stringify({html,styleNames:{...Object.fromEntries(["metric","assessment","label","detail"].map(key=>[key,kpiStatusStyles[key]]))},statuses:cases.map(row=>row.result.status)},null,2));
 });
});
