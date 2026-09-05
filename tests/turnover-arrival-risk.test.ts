import {describe,expect,it} from "vitest";
import {turnoverArrivalAssessment,turnoverArrivalRisk} from "@/domain/turnover-arrival-risk";

describe("turnover arrival risk",()=>{
  it("implements the approved 3h 90m 30m boundaries exactly",()=>{
    expect(turnoverArrivalRisk(181)).toBe("NORMAL");
    expect(turnoverArrivalRisk(180)).toBe("ATTENTION");
    expect(turnoverArrivalRisk(91)).toBe("ATTENTION");
    expect(turnoverArrivalRisk(90)).toBe("AT_RISK");
    expect(turnoverArrivalRisk(31)).toBe("AT_RISK");
    expect(turnoverArrivalRisk(30)).toBe("CRITICAL");
    expect(turnoverArrivalRisk(1)).toBe("CRITICAL");
    expect(turnoverArrivalRisk(0)).toBe("OVERDUE");
  });

  it("does not escalate a verified-ready turnover",()=>{
    expect(turnoverArrivalRisk(-20,true)).toBe("READY");
    expect(turnoverArrivalAssessment(-20,true,"LIVE").intervention.level).toBe("NONE");
  });

  it("routes at-risk turnover to the lead and critical/overdue turnover to GM",()=>{
    expect(turnoverArrivalAssessment(90,false,"LIVE").intervention).toMatchObject({level:"MANAGER",required:true});
    expect(turnoverArrivalAssessment(30,false,"LIVE").intervention).toMatchObject({level:"GM",required:true});
    expect(turnoverArrivalAssessment(-1,false,"LIVE").intervention).toMatchObject({level:"GM",required:true});
  });

  it("keeps normal and attention work with assigned staff rather than management",()=>{
    expect(turnoverArrivalAssessment(240,false,"LIVE").intervention).toMatchObject({level:"STAFF",required:false});
    expect(turnoverArrivalAssessment(180,false,"LIVE").intervention).toMatchObject({level:"STAFF",required:false});
  });

  it("makes DEVELOPMENT and PILOT observational rather than staff-performance enforcement",()=>{
    expect(turnoverArrivalAssessment(20,false,"DEVELOPMENT").intervention).toMatchObject({level:"NONE",required:false});
    expect(turnoverArrivalAssessment(20,false,"PILOT").intervention).toMatchObject({level:"NONE",required:false});
  });

  it("does not invent escalation when the deadline is unavailable",()=>{
    expect(turnoverArrivalAssessment(null,false,"LIVE").risk).toBe("NO_DEADLINE");
    expect(turnoverArrivalAssessment(null,false,"LIVE").intervention).toMatchObject({level:"NONE",required:false});
  });
});
