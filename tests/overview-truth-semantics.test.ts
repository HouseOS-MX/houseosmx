import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {describe,expect,it} from "vitest";
import {measureHouseControl} from "@/domain/house-control";
import {deriveOverviewHouseCondition,summarizeOverviewRequirements,type OverviewRequirementRiskItem} from "@/domain/overview-house-condition";

const item=(patch:Partial<OverviewRequirementRiskItem>={}):OverviewRequirementRiskItem=>({priority:"NORMAL",status:"OPEN",policySource:"PUBLISHED_STANDARD",escalated:false,overdue:false,...patch});
const complete=(items:OverviewRequirementRiskItem[]=[])=>summarizeOverviewRequirements(items);
const condition=(items:OverviewRequirementRiskItem[]=[],patch:Partial<Parameters<typeof deriveOverviewHouseCondition>[0]>={})=>deriveOverviewHouseCondition({requirements:complete(items),controls:{failed:0,watch:0},requiredSources:["CURRENT","CURRENT","CURRENT"],optionalSources:["CURRENT"],...patch});

describe("Overview truth semantics",()=>{
  it("does not report stable when narrow controls are clear but a material Requirement is at risk",()=>{
    expect(condition([item({priority:"HIGH"})]).condition).toBe("ATTENTION_REQUIRED");
  });

  it("reports incomplete instead of green when a required source is unavailable",()=>{
    expect(condition([], {requiredSources:["CURRENT","UNAVAILABLE","CURRENT"]}).condition).toBe("INCOMPLETE");
  });

  it("allows an optional unavailable source without invalidating the overall condition",()=>{
    const result=condition([], {optionalSources:["UNAVAILABLE"]});
    expect(result.condition).toBe("STABLE");
    expect(result.dataHealth).toBe("PARTIAL");
  });

  it("does not make routine normal active work unhealthy",()=>{
    expect(condition([item()]).condition).toBe("STABLE");
  });

  it("removes Housekeeping from proactive totals without reducing held, overdue or pending-verification work",()=>{
    const risk=item({priority:'CRITICAL',status:'WAITING_VERIFICATION',escalated:true,overdue:true});
    const rows=[{...risk,pausedAlert:true},risk];
    expect(summarizeOverviewRequirements(rows,true)).toMatchObject({active:2,atRisk:2,verificationRequired:2,escalated:2,overdue:2,alertCounts:{atRisk:1,verificationRequired:1,escalated:1,overdue:1}});
    expect(condition([{...risk,pausedAlert:true}]).condition).toBe('ACTION_REQUIRED');
  });
  it("counts governed risk and critical risk without inventing weights",()=>{
    const summary=complete([item({priority:"HIGH"}),item({priority:"CRITICAL"}),item()]);
    expect(summary).toMatchObject({active:3,atRisk:2,criticalAtRisk:1,governed:3});
    expect(condition([item({priority:"CRITICAL"})]).condition).toBe("ACTION_REQUIRED");
  });

  it("surfaces verification-required work truthfully",()=>{
    const summary=complete([item({status:"WAITING_VERIFICATION"})]);
    expect(summary.verificationRequired).toBe(1);
    expect(condition([item({status:"WAITING_VERIFICATION"})]).condition).toBe("ATTENTION_REQUIRED");
  });

  it("does not count intentional source truth as a governance gap",()=>{
    expect(complete([item({policySource:"SOURCE_TRUTH"})])).toMatchObject({sourceTruth:1,governanceGaps:0});
  });

  it("distinguishes a genuine legacy governance gap",()=>{
    expect(complete([item({policySource:"LEGACY_UNBOUND"})])).toMatchObject({sourceTruth:0,governanceGaps:1});
  });

  it("keeps a zero signal count explicitly separate from overall health",()=>{
    const source=readFileSync(resolve(process.cwd(),"src/components/HouseControlInstrument.tsx"),"utf8");
    expect(source).toContain("recorded operating signals");
    expect(source).toContain("not a health score");
  });

  it("can legitimately report stable with complete sources, clear controls and no material risk",()=>{
    expect(condition([]).condition).toBe("STABLE");
  });

  it("preserves the numeric score as an explicitly narrow control score",()=>{
    const controls=measureHouseControl({pmsStatus:"LIVE",exceptions:{active:0,critical:0},maintenance:{active:0,critical:0},event:{recorded:0,required:15,atRisk:0,blockers:0},turnover:{total:0,atRisk:0,inspectionDue:0},blockedBeds:0});
    expect(controls.score).toBe(100);
    expect(condition([item({priority:"HIGH"})]).condition).toBe("ATTENTION_REQUIRED");
  });
});

