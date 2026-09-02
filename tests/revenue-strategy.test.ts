import {describe,expect,it} from "vitest";
import {evaluateRevenueStrategy,revenueStrategyErrors,type RevenueInventoryDay,type RevenueStrategyConfig} from "@/domain/revenue-strategy";

const policy=():RevenueStrategyConfig=>({kind:"REVENUE_INVENTORY",enabled:true,executionMode:"RECOMMEND",upgrade:{enabled:true,lookaheadDays:60,maxOccupancyPct:60,hierarchy:[12,8,6],executionMode:"RECOMMEND",requireWholeStayAvailability:true,upgradesOnly:true,avoidSplitStay:true},eventRelease:{enabled:true,releaseBasis:"TOTAL_INVENTORY",pricingMode:"RECOMMEND_PERCENT_CHANGE",steps:[{daysBefore:120,releasePct:.30,priceIncreasePct:0,pricingNote:"Base"},{daysBefore:90,releasePct:.10,priceIncreasePct:.15,pricingNote:"+15"},{daysBefore:60,releasePct:.15,priceIncreasePct:.15,pricingNote:"+15 demand"},{daysBefore:30,releasePct:.15,priceIncreasePct:.10,pricingNote:"+10"},{daysBefore:14,releasePct:.30,priceIncreasePct:.15,pricingNote:"+15 high"}]}});
const day=(date:string,occupancyPct:number,eightAvailable:number,sixAvailable:number):RevenueInventoryDay=>({date,occupancyPct,bookedUnits:45,totalCapacity:122,exactAssignment:true,tiers:{12:{capacity:20,booked:10,available:10},8:{capacity:20,booked:20-eightAvailable,available:eightAvailable},6:{capacity:20,booked:20-sixAvailable,available:sixAvailable}}});

describe("Revenue inventory strategy",()=>{
  it("recommends 8→6 when 8-bed is sold out below the published occupancy threshold",()=>{
    const result=evaluateRevenueStrategy({asOfDate:"2026-09-01",policy:policy(),inventory:[day("2026-09-04",37,0,4),day("2026-09-05",38,0,4),day("2026-09-06",40,2,4)],reservations:[{reservationID:"R1",guestName:"Guest One",checkIn:"2026-09-04",checkOut:"2026-09-06",units:1,tier:8,exactAssignment:true}],events:[]});
    expect(result.upgradeOpportunities).toHaveLength(2);
    expect(result.upgradeOpportunities[0]).toMatchObject({date:"2026-09-04",fromTier:8,toTier:6,reopenBeds:1,occupancyPct:37});
  });

  it("does not recommend an upgrade when the better tier cannot fit the whole stay",()=>{
    const result=evaluateRevenueStrategy({asOfDate:"2026-09-01",policy:policy(),inventory:[day("2026-09-04",37,0,4),day("2026-09-05",38,0,0)],reservations:[{reservationID:"R1",guestName:"Guest One",checkIn:"2026-09-04",checkOut:"2026-09-06",units:1,tier:8,exactAssignment:true}],events:[]});
    expect(result.upgradeOpportunities).toHaveLength(0);
  });

  it("preserves compression at or above the published occupancy threshold",()=>{
    const result=evaluateRevenueStrategy({asOfDate:"2026-09-01",policy:policy(),inventory:[day("2026-09-04",60,0,5)],reservations:[{reservationID:"R1",guestName:"Guest",checkIn:"2026-09-04",checkOut:"2026-09-05",units:1,tier:8,exactAssignment:true}],events:[]});
    expect(result.upgradeOpportunities).toHaveLength(0);
  });

  it("suppresses a recommendation when source category truth is incomplete",()=>{
    const incomplete={...day("2026-09-04",37,0,5),exactAssignment:false};
    const result=evaluateRevenueStrategy({asOfDate:"2026-09-01",policy:policy(),inventory:[incomplete],reservations:[{reservationID:"R1",guestName:"Guest",checkIn:"2026-09-04",checkOut:"2026-09-05",units:1,tier:8,exactAssignment:true}],events:[]});
    expect(result.upgradeOpportunities).toHaveLength(0);
  });

  it("calculates the active event checkpoint as cumulative percent of total inventory",()=>{
    const result=evaluateRevenueStrategy({asOfDate:"2026-09-01",policy:policy(),inventory:[],reservations:[],events:[{id:"DDM",title:"Dia de Muertos",date:"2026-10-31",season:"SUPER_SPECIAL"}]});
    expect(result.eventCheckpoints).toHaveLength(1);
    expect(result.eventCheckpoints[0]).toMatchObject({daysUntil:60,activeCheckpointDaysBefore:60,cumulativeReleaseTargetPct:55,checkpointReleasePct:15,priceIncreasePct:15,actualReleasePct:null,actualRate:null});
  });

  it("rejects an event release curve that does not total 100 percent",()=>{
    const invalid=policy();invalid.eventRelease.steps=invalid.eventRelease.steps.slice(0,4);
    expect(revenueStrategyErrors(invalid)).toContain("Event release percentages must total 100% of inventory.");
  });
});
