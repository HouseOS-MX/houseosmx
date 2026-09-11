import {describe,expect,it} from "vitest";
import {barClosedDayTargetState,deriveBarPaceModel,evaluateBarLivePace} from "@/domain/bar-live-pace";

const day=(date:string,revenue:number,hourlyRevenue:Array<[number,number]>)=>({date,revenue,hourlyRevenue:hourlyRevenue.map(([hour,value])=>({hour,revenue:value}))});

describe("Bar live pace",()=>{
  const model=deriveBarPaceModel([
    day("2026-09-01",100,[[18,10],[19,20],[20,30],[21,40]]),
    day("2026-09-02",200,[[18,40],[19,40],[20,40],[21,80]]),
    day("2026-09-03",300,[[18,90],[19,60],[20,60],[21,90]]),
    day("2026-09-04",100,[[18,10],[19,20],[20,30],[21,40]]),
    day("2026-09-05",200,[[18,40],[19,40],[20,40],[21,80]]),
    day("2026-09-06",300,[[18,90],[19,60],[20,60],[21,90]]),
    day("2026-09-07",200,[[18,40],[19,40],[20,40],[21,80]]),
  ]);

  it("derives a robust general curve from complete positive-revenue days",()=>{
    expect(model).toMatchObject({basis:"GENERAL_COMPLETED_PARROT_DAYS",sampleDays:7,firstDate:"2026-09-01",lastDate:"2026-09-07",excludedZeroDays:0});
    expect(model?.bands.find(row=>row.hour===19)).toMatchObject({lowerQuartileShare:.35,medianShare:.4});
  });

  it("uses median pace and the lower quartile as source-backed bands",()=>{
    expect(evaluateBarLivePace({revenue:5_000,localTime:"19:59",dailyTarget:17_000,model}).state).toBe("AT_RISK");
    expect(evaluateBarLivePace({revenue:6_300,localTime:"19:59",dailyTarget:17_000,model}).state).toBe("WATCH");
    expect(evaluateBarLivePace({revenue:7_000,localTime:"19:59",dailyTarget:17_000,model}).state).toBe("ON_PACE");
  });

  it("does not manufacture pace before the historical curve has activity",()=>{
    expect(evaluateBarLivePace({revenue:0,localTime:"12:00",dailyTarget:17_000,model})).toMatchObject({state:"NOT_ESTABLISHED",expectedRevenue:null,variance:null});
  });

  it("requires at least one complete general week and excludes zero days",()=>{
    expect(deriveBarPaceModel([day("2026-09-01",0,[]),day("2026-09-02",100,[[20,100]])])).toBeNull();
    const enough=deriveBarPaceModel(Array.from({length:8},(_,index)=>day(`2026-09-${String(index+1).padStart(2,"0")}`,index===0?0:100,[[20,100]])));
    expect(enough).toMatchObject({sampleDays:7,excludedZeroDays:1});
  });

  it("marks only completed below-target days as below target",()=>{
    for(const revenue of [10_105,7_032.5,9_025,6_580])expect(barClosedDayTargetState("COMPLETE",revenue,17_000)).toBe("BELOW_TARGET");
    expect(barClosedDayTargetState("COMPLETE",17_000,17_000)).toBe("TARGET_MET");
    expect(barClosedDayTargetState("LIVE",6_580,17_000)).toBe("NOT_APPLICABLE");
    expect(barClosedDayTargetState("INCOMPLETE",0,17_000)).toBe("NOT_APPLICABLE");
  });
});
