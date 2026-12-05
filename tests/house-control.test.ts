import {describe,expect,it} from "vitest";
import {measureHouseControl} from "../src/domain/house-control";

const clearInput={
  pmsStatus:"LIVE" as const,
  exceptions:{active:0,critical:0},
  maintenance:{active:0,critical:0},
  event:{recorded:15,required:15,atRisk:0,blockers:0},
  turnover:{total:8,atRisk:0,inspectionDue:0},
  blockedBeds:0,
};

describe("house control measurement",()=>{
  it("scores a fully controlled house at 100",()=>{const result=measureHouseControl(clearInput);expect(result.score).toBe(100);expect(result.satisfied).toBe(result.total)});
  it("keeps assignment holds informational",()=>{expect(measureHouseControl({...clearInput,blockedBeds:9}).score).toBe(100)});
  it("gives half credit to watch conditions",()=>{const result=measureHouseControl({...clearInput,maintenance:{active:1,critical:0}});expect(result.total).toBe(6);expect(result.score).toBe(92)});
  it("fails a control when a critical condition exists",()=>{const result=measureHouseControl({...clearInput,exceptions:{active:1,critical:1}});expect(result.checks.find(check=>check.id==="exceptions")?.level).toBe("FAILED");expect(result.score).toBe(83)});
  it("does not invent an event control when no preflight exists",()=>{const result=measureHouseControl({...clearInput,event:{recorded:0,required:15,atRisk:0,blockers:0}});expect(result.checks.some(check=>check.id==="event-readiness")).toBe(false);expect(result.total).toBe(5)});
  it("waits to publish a score while the PMS is still loading",()=>{const result=measureHouseControl({...clearInput,pmsStatus:"LOADING" as const});expect(result.score).toBeNull()});
});
