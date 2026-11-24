import {describe,expect,it} from "vitest";
import {assessKpi,assessClosedBarKpi,assessLiveBarKpi,assessUntargetedOverviewMetric,KPI_PROPERTY,type KpiEvidence,type KpiScope,type KpiTarget} from "@/domain/overview-kpi-performance";
import type {OverviewFinancialPulse,OverviewRevenuePeriod} from "@/domain/overview-financial-pulse";
import type {OverviewSourceResult} from "@/domain/overview-source-result";

const scope:KpiScope={propertyId:KPI_PROPERTY,metric:"test-approved-measure",department:"Rooms",segment:"DORM",unit:"MXN",date:"2026-10-21"};
const evidence:KpiEvidence={source:"Isolated approved-policy fixture",date:scope.date,asOf:"2026-10-22T07:00:00Z",freshness:"COMPLETE",complete:true,phase:"CLOSED"};
const {date:_,...targetScope}=scope;
const target:KpiTarget={scope:targetScope,value:100,direction:"HIGHER",warningBoundary:90,source:"Synthetic approved target for rule tests only",effectiveFrom:"2026-10-01",effectiveThrough:"2026-10-31",freshness:"CURRENT",phase:"CLOSED"};
const assess=(actual:unknown,change:Partial<KpiTarget>={},facts:Partial<KpiEvidence>={})=>assessKpi({scope,actual,evidence:{...evidence,...facts},target:{...target,...change}});
const now=new Date("2026-10-23T02:30:00Z"); // October 22, 20:30 CDMX
const snapshot=(revenue=17000,extra:Record<string,unknown>={})=>({date:"2026-10-22",asOf:now.toISOString(),freshness:"LIVE",summary:{revenue},coverage:{truncated:false},...extra});
const pace=(state="ON_PACE",amount=17000,expected=16000):OverviewSourceResult<OverviewFinancialPulse>=>({state:"CURRENT",value:{ok:true,property:{id:KPI_PROPERTY,name:"Synthetic Apapacho"},asOf:now.toISOString(),bar:{available:true,periods:[{key:"TODAY",amount,currency:"MXN",state:"LIVE",coverage:{available:1,required:1,label:"complete"},pace:{state,expected,variance:amount-expected,percent:amount/expected*100,label:"approved curve"}} as OverviewRevenuePeriod]}} as OverviewFinancialPulse,lastConfirmedValue:null,lastConfirmedAt:now.toISOString(),lastAttemptAt:now.toISOString(),latestAttempt:"SUCCESS",error:""});

describe("governed KPI assessment",()=>{
 it('distinguishes no confirmed service date from an actual conflicting date without changing KPI severity',()=>{expect(assess(null,{}, {date:null})).toMatchObject({status:'NEUTRAL',reason:'Source evidence is unavailable; its service date is unconfirmed.'});expect(assess(10,{}, {date:'2026-10-20'})).toMatchObject({status:'NEUTRAL',reason:'Source service date does not match this KPI.'});});
 it.each([[100,"GREEN"],[110,"GREEN"],[99,"YELLOW"],[90,"YELLOW"],[89.99,"RED"]])("classifies explicit higher-is-better boundary %s",(actual,status)=>expect(assess(actual).status).toBe(status));
 it.each([[90,"GREEN"],[100,"GREEN"],[100.01,"YELLOW"],[110,"YELLOW"],[110.01,"RED"]])("respects lower-is-better boundary %s",(actual,status)=>expect(assess(actual,{direction:"LOWER",warningBoundary:110}).status).toBe(status));
 it("labels an unfavorable lower-is-better value above limit",()=>expect(assess(111,{direction:"LOWER",warningBoundary:110}).label).toBe("ABOVE LIMIT"));
 it("does not invent a warning tolerance for a strict target",()=>expect(assess(99.99,{warningBoundary:null}).status).toBe("RED"));
 it("keeps missing authority neutral",()=>expect(assessKpi({scope,actual:100,evidence,target:null}).status).toBe("NEUTRAL"));
 it.each([null,undefined,NaN,Infinity,"100"])("withholds invalid actual %s",actual=>expect(assess(actual).status).toBe("NEUTRAL"));
 it.each(["STALE","UNAVAILABLE","LAST_CONFIRMED","INCOMPLETE","PROVISIONAL"])("withholds weak evidence %s",freshness=>expect(assess(120,{}, {freshness}).status).toBe("NEUTRAL"));
 it.each([{asOf:null},{asOf:"invalid"},{complete:false},{date:"2026-10-20"},{phase:"PROVISIONAL" as const},{phase:"OPEN" as const}])("withholds incompatible evidence %j",facts=>expect(assess(120,{},facts).status).toBe("NEUTRAL"));
 it.each([{freshness:"STALE" as const},{effectiveFrom:"2026-10-22"},{effectiveThrough:"2026-10-20"},{effectiveFrom:"2026-02-30"},{value:NaN},{warningBoundary:101},{source:""}])("withholds invalid/ineffective target %j",change=>expect(assess(120,change).status).toBe("NEUTRAL"));
 it.each(["propertyId","metric","department","segment","unit"] as const)("requires exact target %s",key=>expect(assess(120,{scope:{...targetScope,[key]:"other"}}).status).toBe("NEUTRAL"));
 it("retains actual, target provenance, date, source freshness and meaningful variance",()=>{const result=assess(105.2);expect(result).toMatchObject({actual:105.2,status:"GREEN",variance:5.2,variancePct:5.2,scope,evidence,target});});
 it("does not divide by zero for a legitimate zero target",()=>expect(assess(1,{value:0,warningBoundary:null}).variancePct).toBeNull());
 it.each(["Guests in house","Arrivals today","Departures today"])("does not judge %s by magnitude",label=>{for(const count of [0,1,10000])expect(assessUntargetedOverviewMetric(label,scope.date,count,evidence).status).toBe("NEUTRAL")});
 it.each(["Occupancy","Dorm occupancy","Dorm ABR","Dorm RevPAB","Private occupancy","Private ADR","Private RevPAR","Money collected","Expected revenue","Revenue"])("does not invent a target for %s",label=>expect(assessUntargetedOverviewMetric(label,scope.date,10000,evidence).target).toBeNull());
});

describe("closed Bar target",()=>{
 const yesterday="2026-10-21";
 const closed=(revenue=17000,extra:Record<string,unknown>={})=>snapshot(revenue,{date:yesterday,...extra});
 it("identifies missing saved closed-day evidence without claiming a service-date mismatch",()=>{
  for(const state of ["UNAVAILABLE","CURRENT","LAST_CONFIRMED"]){
   expect(assessClosedBarKpi(null,yesterday,state,now)).toMatchObject({actual:null,status:"NEUTRAL",label:"NOT ASSESSED",reason:"Saved closed-day Bar sales are not available yet.",evidence:{date:null,asOf:null,complete:false,freshness:"UNAVAILABLE"}});
  }
 });
 it("still rejects an actual snapshot from another service date",()=>expect(assessClosedBarKpi(closed(17000,{date:"2026-10-20"}),yesterday,"CURRENT",now)).toMatchObject({status:"NEUTRAL",reason:"Source service date does not match this KPI."}));
 it.each([[17000,"GREEN"],[18000,"GREEN"],[16999.99,"RED"],[0,"RED"]])("uses the approved strict MXN 17000 closed-day target for %s",(value,status)=>expect(assessClosedBarKpi(closed(value),yesterday,"CURRENT",now).status).toBe(status));
 it.each([null,closed(17000,{date:"2026-10-20"}),closed(17000,{freshness:"STALE"}),closed(17000,{coverage:{truncated:true}}),closed(17000,{coverage:undefined}),closed(17000,{asOf:"2026-10-21T17:00:00Z"})])("withholds weak or date-incompatible closed facts",value=>expect(assessClosedBarKpi(value,yesterday,"CURRENT",now).status).toBe("NEUTRAL"));
 it("requires the exact completed date, never today",()=>expect(assessClosedBarKpi(snapshot(),"2026-10-22","CURRENT",now).status).toBe("NEUTRAL"));
 it("does not apply v1 to dates preceding its approval",()=>expect(assessClosedBarKpi(closed(17000,{date:"2026-09-24"}),"2026-09-24","CURRENT",now).status).toBe("NEUTRAL"));
 it("remains neutral after a failed refresh even if the retained snapshot says LIVE",()=>expect(assessClosedBarKpi(closed(),yesterday,"LAST_CONFIRMED",now).status).toBe("NEUTRAL"));
 it("reproduces the assessment after serialization/readback without storing a derived result",()=>{const facts=closed(18000);expect(assessClosedBarKpi(JSON.parse(JSON.stringify(facts)),yesterday,"CURRENT",now)).toEqual(assessClosedBarKpi(facts,yesterday,"CURRENT",now));expect(facts).not.toHaveProperty("assessment")});
});

describe("current Bar pace",()=>{
 it.each([["ON_PACE",17000,"GREEN"],["WATCH",15000,"YELLOW"],["AT_RISK",10000,"RED"]])("reuses canonical %s without deriving arbitrary bands",(state,value,status)=>expect(assessLiveBarKpi(snapshot(value),"2026-10-22","CURRENT",pace(state,value),now).status).toBe(status));
 it("does not mark zero red before the approved checkpoint",()=>{const early=new Date("2026-10-22T18:00:00Z");expect(assessLiveBarKpi(snapshot(0,{asOf:early.toISOString()}),"2026-10-22","CURRENT",pace("AT_RISK",0),early)).toMatchObject({status:"NEUTRAL",reason:expect.stringContaining("20:00")})});
 it("requires an established model even after the checkpoint",()=>expect(assessLiveBarKpi(snapshot(0),"2026-10-22","CURRENT",pace("NOT_ESTABLISHED",0),now).status).toBe("NEUTRAL"));
 it("never applies another amount's pulse to the displayed daily sales",()=>expect(assessLiveBarKpi(snapshot(18000),"2026-10-22","CURRENT",pace(),now).status).toBe("NEUTRAL"));
 it.each(["LAST_CONFIRMED","PROVISIONAL","INCOMPLETE","UNAVAILABLE"])("withholds %s pulse evidence",state=>expect(assessLiveBarKpi(snapshot(),"2026-10-22","CURRENT",{...pace(),state:state as never},now).status).toBe("NEUTRAL"));
 it("requires the actual property, date, complete coverage and compatible canonical variance",()=>{
  for(const alter of [(p:OverviewFinancialPulse)=>{p.property.id="other"},(p:OverviewFinancialPulse)=>{p.asOf="2026-10-22T02:30:00Z"},(p:OverviewFinancialPulse)=>{p.bar.periods[0].coverage.available=0},(p:OverviewFinancialPulse)=>{p.bar.periods[0].pace.variance=900}]){const source=pace();alter(source.value!);expect(assessLiveBarKpi(snapshot(),"2026-10-22","CURRENT",source,now).status).toBe("NEUTRAL")}
 });
 it("withholds stale or truncated daily evidence",()=>{for(const s of [snapshot(17000,{freshness:"STALE"}),snapshot(17000,{coverage:{truncated:true}})])expect(assessLiveBarKpi(s,"2026-10-22","CURRENT",pace(),now).status).toBe("NEUTRAL")});
 it("never carries today's assessment over CDMX midnight",()=>expect(assessLiveBarKpi(snapshot(),"2026-10-22","CURRENT",pace(),new Date("2026-10-23T06:00:00Z")).status).toBe("NEUTRAL"));
});
