import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {describe,expect,it} from "vitest";
import {ACCOMMODATION_DISPLAY_BANDS,assessAccommodationKpi,assessOverviewAccommodationKpis,type AccommodationKpiLabel,type KpiEvidence} from "@/domain/overview-kpi-performance";
import {accommodationPerformanceValues,type AccommodationPerformance} from "@/domain/accommodation-performance";
import {OverviewKpiStatus,kpiStatusStyles} from "@/components/OverviewKpiStatus";
import pageStyles from "@/app/operations/overview/overview.module.css";
import {overviewAccommodation} from "./helpers/overview-accommodation-fixture";

const now=new Date("2026-10-23T18:00:00Z"),today="2026-10-23",yesterday="2026-10-22";
const evidence=(date=today):KpiEvidence=>({source:"Isolated canonical source fixture",date,asOf:now.toISOString(),freshness:"CURRENT",complete:true,phase:date===today?"PROVISIONAL":"CLOSED"});
const labels=Object.keys(ACCOMMODATION_DISPLAY_BANDS) as AccommodationKpiLabel[];
const assess=(label:AccommodationKpiLabel,actual:unknown,facts:Partial<KpiEvidence>={},period:"TODAY"|"YESTERDAY"="TODAY")=>{const date=period==="TODAY"?today:yesterday;return assessAccommodationKpi(label,date,actual,{...evidence(date),...facts},period,now)};

describe.each(labels)("Owner-approved %s display band",label=>{
 const {lower,upper}=ACCOMMODATION_DISPLAY_BANDS[label];
 it.each([[upper+.01,"GREEN"],[upper,"YELLOW"],[(lower+upper)/2,"YELLOW"],[lower,"YELLOW"],[lower-.01,"RED"]])("classifies unrounded %s as %s for both periods",(value,status)=>{for(const period of ["TODAY","YESTERDAY"] as const)expect(assess(label,value,{},period).status).toBe(status)});
 it.each([null,undefined,NaN,Infinity,-1,"90"])("keeps invalid %s neutral",value=>expect(assess(label,value).status).toBe("NEUTRAL"));
 it.each([{freshness:"STALE"},{freshness:"LAST_CONFIRMED"},{freshness:"UNAVAILABLE"},{freshness:"INCOMPLETE"},{complete:false},{asOf:null},{asOf:"invalid"},{date:yesterday}])("keeps weak/incompatible facts neutral %j",facts=>expect(assess(label,upper+1,facts).status).toBe("NEUTRAL"));
 it("permits complete Today provisional evidence without claiming finality",()=>{const result=assess(label,upper+1);expect(result).toMatchObject({status:"GREEN",evidence:{phase:"PROVISIONAL"},target:null,displayBand:{approvedOn:"2026-10-23",lower,upper}});expect(result.reason).toContain("provisional")});
 it("requires genuinely closed Yesterday evidence and preserves the new approval date",()=>{expect(assess(label,upper+1,{phase:"OPEN"},"YESTERDAY").status).toBe("NEUTRAL");const result=assess(label,upper+1,{},"YESTERDAY");expect(result.status).toBe("GREEN");expect(result.displayBand?.approvedOn).toBe(today);expect(result.reason).toContain("not backdated");expect(result.target).toBeNull()});
 it.each([{asOf:"2026-10-22T18:00:00Z"},{asOf:"2026-10-24T18:00:00Z"},{asOf:"2026-10-23T19:00:00Z"},{phase:"CLOSED" as const}])("rejects contradictory Today timing %j",facts=>expect(assess(label,upper+1,facts).status).toBe("NEUTRAL"));
 it("requires a source captured after Yesterday closed and rejects date rollover",()=>{expect(assess(label,upper+1,{asOf:"2026-10-22T18:00:00Z"},"YESTERDAY").status).toBe("NEUTRAL");expect(assessAccommodationKpi(label,today,upper+1,evidence(),"TODAY",new Date("2026-10-24T06:00:00Z")).status).toBe("NEUTRAL")});
 it("reproduces the same result after facts serialize/read back without storing an assessment",()=>{const facts=evidence(),before=JSON.stringify(facts);expect(assessAccommodationKpi(label,today,upper+.01,JSON.parse(before),"TODAY",now)).toEqual(assess(label,upper+.01));expect(JSON.stringify(facts)).toBe(before)});
 it("renders the actual band and truthful approval provenance",()=>{const html=renderToStaticMarkup(<OverviewKpiStatus assessment={assess(label,upper+.01)}/>);expect(html).toContain("ABOVE BAND");expect(html).toContain("Owner approved 2026-10-23");expect(html).toContain("Yellow");expect(html).not.toContain("effective 2026-10-22");expect(html).not.toContain("Closed-day target")});
});

const model=(date=today):AccommodationPerformance=>({...overviewAccommodation(date),asOf:now.toISOString(),serviceState:date===today?"OPEN":"CLOSED"});
describe("canonical accommodation adapter",()=>{
 it("classifies overall 97.44% green and rejects impossible percentages",()=>{expect(assess("Occupancy",97.44).status).toBe("GREEN");expect(assess("Occupancy",100.01).status).toBe("NEUTRAL")});
 it("uses the existing sold-bed/sold-room rates and available-unit yield bases",()=>{const value=model(),before=JSON.stringify(value),results=assessOverviewAccommodationKpis(value,today,"CURRENT","TODAY",now);expect(results["Dorm ABR"].actual).toBe(value.dorm.abr);expect(results["Private ADR"].actual).toBe(value.private.adr);expect(results["Dorm RevPAB"].actual).toBe(value.dorm.revenue!/value.dorm.sourceCapacity!);expect(results["Private RevPAR"].actual).toBe(value.private.revenue!/value.private.sourceCapacity!);expect(results["Dorm ABR"].scope.unit).toBe("MXN/sold bed");expect(results["Private ADR"].scope.unit).toBe("MXN/sold room");expect(JSON.stringify(value)).toBe(before)});
 it("classifies yield before canonical display rounding without altering the displayed value",()=>{const value=model();value.dorm.revenue=300.004*value.dorm.sourceCapacity!;value.private.revenue=1400.004*value.private.sourceCapacity!;const results=assessOverviewAccommodationKpis(value,today,"CURRENT","TODAY",now);expect(results["Dorm RevPAB"].status).toBe("GREEN");expect(results["Private RevPAR"].status).toBe("GREEN");expect(accommodationPerformanceValues(value)).toMatchObject({dormRevPab:300,privateRevpar:1400})});
 it.each(["property","currency","report","schema","coverage","partial","contradiction","booked","mixed","stale","date"])("keeps %s source incompatibility neutral",change=>{const value=model();if(change==="property")value.propertyId="other";if(change==="currency")value.currency="USD";if(change==="report")value.reportId=999 as 110;if(change==="schema")value.schemaVersion=1 as 2;if(change==="coverage")value.coverage.days=2;if(change==="partial")value.coverage.dormComplete=false;if(change==="contradiction")value.issues=[{code:"FILTERED_RATE_MISMATCH",category:"DORM",message:"Contradictory facts"}];if(change==="booked")value.serviceState="BOOKED";if(change==="mixed")value.serviceState="MIXED";if(change==="stale")value.freshness="LAST_CONFIRMED";if(change==="date")value.endDate=yesterday;expect(Object.values(assessOverviewAccommodationKpis(value,today,"CURRENT","TODAY",now)).every(result=>result.status==="NEUTRAL")).toBe(true)});
 it("neutralizes a failed refresh and permits correct closed-date evidence",()=>{expect(Object.values(assessOverviewAccommodationKpis(model(),today,"LAST_CONFIRMED","TODAY",now)).every(result=>result.status==="NEUTRAL")).toBe(true);expect(assessOverviewAccommodationKpis(model(yesterday),yesterday,"CURRENT","YESTERDAY",now)["Dorm ABR"].status).toBe("GREEN")});
 it("exports clearly synthetic accommodation surface scenarios for browser evidence",()=>{
  if(!process.env.KPI_EVIDENCE_DIR)return;
  const cases=[{name:"Dorm ABR",value:300.01,facts:{}},{name:"Private ADR",value:1500,facts:{}},{name:"Private RevPAR",value:1199.99,facts:{}},{name:"Dorm occupancy",value:97.44,facts:{freshness:"STALE"}}] as const;
  const results=cases.map(row=>assess(row.name,row.value,row.facts));
  const cards=cases.map((row,index)=><div key={row.name} className={`${pageStyles.metric} ${kpiStatusStyles.metric}`} data-kpi-status={results[index].status}><span className={pageStyles.metricLabel}>{row.name}</span><b className={pageStyles.metricValue}>{row.name.endsWith("occupancy")?`${row.value}%`:`MX$${row.value.toFixed(2)}`}</b><small className={pageStyles.metricMeta}>Cloudbeds canonical basis · {index===3?"STALE · ":""}PROVISIONAL · synthetic fixture · not Production</small><OverviewKpiStatus assessment={results[index]}/></div>);
  const html=renderToStaticMarkup(<section className="card" style={{gridColumn:"span 12"}}><div className="cardhead"><h3>Owner-approved accommodation bands</h3><span>Synthetic visual checks · not extra Overview KPIs</span></div><div className={pageStyles.metricGrid}>{cards}</div></section>);
  mkdirSync(process.env.KPI_EVIDENCE_DIR,{recursive:true});writeFileSync(join(process.env.KPI_EVIDENCE_DIR,"threshold-gallery.json"),JSON.stringify({html,statuses:results.map(row=>row.status)},null,2));expect(results.map(row=>row.status)).toEqual(["GREEN","YELLOW","RED","NEUTRAL"]);
 });
});
