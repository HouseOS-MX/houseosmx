import {describe,expect,it} from "vitest";
import {evaluateBarWeeklyPace} from "@/domain/bar-weekly-pace";
import type {OverviewSeriesPoint} from "@/domain/overview-financial-pulse";

const point=(date:string,value:number|null,state:OverviewSeriesPoint["state"]="COMPLETE"):OverviewSeriesPoint=>({date,value,state});
describe("Weekly Bar completed-day target pace",()=>{
  it("counts all four accepted days across the month boundary and excludes open today",()=>{
    const result=evaluateBarWeeklyPace([point("2026-09-28",14000),point("2026-09-29",15000),point("2026-09-30",12615),point("2026-10-01",26430),point("2026-10-02",40,"LIVE")],"2026-10-02");
    expect(result).toMatchObject({completedDays:4,requiredCompletedDays:4,missingCompletedDays:0,completedRevenue:68045,averagePerDay:17011.25,targetPerDay:17000,status:"ABOVE_TARGET",sourceState:"COMPLETE"});
    expect(result.completedDays*result.targetPerDay).toBe(68000);
    expect(result.percent).toBeCloseTo(17011.25/17000*100);
    expect(result.percent!.toFixed(1)).toBe("100.1");
  });
  it("excludes today even if incorrectly labelled complete",()=>expect(evaluateBarWeeklyPace([point("2026-09-28",17000),point("2026-09-29",50000)],"2026-09-29")).toMatchObject({completedDays:1,averagePerDay:17000,status:"ON_TARGET"}));
  it("marks missing accepted days partial without inventing zero",()=>expect(evaluateBarWeeklyPace([point("2026-09-28",18500),point("2026-09-29",null,"MISSING")],"2026-09-30")).toMatchObject({completedDays:1,requiredCompletedDays:2,missingCompletedDays:1,averagePerDay:18500,sourceState:"PARTIAL"}));
  it("retains a known zero in both the average and denominator",()=>expect(evaluateBarWeeklyPace([point("2026-09-28",0),point("2026-09-29",17000)],"2026-09-30")).toMatchObject({completedDays:2,completedRevenue:17000,averagePerDay:8500,percent:50,status:"BELOW_TARGET",sourceState:"COMPLETE"}));
  it("does not establish Monday pace from live sales or the previous week",()=>expect(evaluateBarWeeklyPace([point("2026-09-27",50000),point("2026-09-28",20000,"LIVE")],"2026-09-28")).toMatchObject({completedDays:0,requiredCompletedDays:0,averagePerDay:null,percent:null,status:null,sourceState:"UNAVAILABLE"}));
  it("uses exact cents with no broad status band",()=>{
    for(const [value,status] of [[16999.99,"BELOW_TARGET"],[17000,"ON_TARGET"],[17000.01,"ABOVE_TARGET"]] as const)expect(evaluateBarWeeklyPace([point("2026-09-28",value)],"2026-09-29").status).toBe(status);
  });
  it("rejects stale, provisional, live, incomplete and nonfinite completed values",()=>{
    for(const state of ["STALE","PARTIAL","LIVE","INCOMPLETE"] as const)expect(evaluateBarWeeklyPace([point("2026-09-28",17000,state)],"2026-09-29")).toMatchObject({completedDays:0,averagePerDay:null,sourceState:"PARTIAL"});
    expect(evaluateBarWeeklyPace([point("2026-09-28",NaN)],"2026-09-29").completedDays).toBe(0);
  });
  it("deduplicates dates and excludes future and previous-week values",()=>expect(evaluateBarWeeklyPace([point("2026-09-27",99999),point("2026-09-28",17000),point("2026-09-28",17000),point("2026-09-30",99999)],"2026-09-29")).toMatchObject({completedDays:1,completedRevenue:17000,sourceState:"COMPLETE"}));
});
