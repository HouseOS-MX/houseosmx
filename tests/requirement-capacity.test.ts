import {describe,expect,it} from "vitest";
import {assessRequirementCapacity} from "@/domain/requirement-capacity";

describe("Requirement capacity assessment",()=>{
 it("refuses to judge capacity when effort inputs are missing",()=>{
  const result=assessRequirementCapacity({requirements:[{requirementId:"r1",requiredMinutes:null,qualificationConfirmed:true}],availableQualifiedMinutes:120});
  expect(result.status).toBe("INPUTS_INCOMPLETE");
  expect(result.reason).toContain("will not invent effort estimates");
 });
 it("refuses to judge capacity when qualification is unknown",()=>{
  const result=assessRequirementCapacity({requirements:[{requirementId:"r1",requiredMinutes:30,qualificationConfirmed:null}],availableQualifiedMinutes:120});
  expect(result.status).toBe("INPUTS_INCOMPLETE");
 });
 it("identifies evidence-backed overload",()=>{
  const result=assessRequirementCapacity({requirements:[{requirementId:"r1",requiredMinutes:70,qualificationConfirmed:true},{requirementId:"r2",requiredMinutes:80,qualificationConfirmed:true}],availableQualifiedMinutes:120,evidence:["Published shift","Defined turnover duration"]});
  expect(result.status).toBe("CAPACITY_RISK");
  expect(result.requiredMinutes).toBe(150);
  expect(result.marginMinutes).toBe(-30);
 });
 it("does not invent a failure threshold from overload alone",()=>{
  const result=assessRequirementCapacity({requirements:[{requirementId:"r1",requiredMinutes:150,qualificationConfirmed:true}],availableQualifiedMinutes:120});
  expect(result.status).toBe("CAPACITY_RISK");
 });
 it("reports capacity failure only when impossibility is explicitly evidenced",()=>{
  const result=assessRequirementCapacity({requirements:[{requirementId:"r1",requiredMinutes:150,qualificationConfirmed:true}],availableQualifiedMinutes:120,confirmedImpossible:true,evidence:["Only qualified technician unavailable before safety deadline"]});
  expect(result.status).toBe("CAPACITY_FAILURE");
 });
});
