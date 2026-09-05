import {describe,expect,it} from "vitest";
import {bathroomConditionChecklistV6,bathroomConditionStandardV6,stayoverCleanChecklistV1,stayoverCleanStandardV1,withApprovedW35Definitions} from "@/config/operations/stayover-bathroom";
import {activeBlockingConditionTickets,bathroomFailureImpact,bathroomRequirement,stayoverManualRequirement,validateBathroomFailure,validateStayoverDisposition} from "@/domain/w35-condition";
import type {StandardTemplateDefinition,ToolsState} from "@/domain/tools";

const stamp="2026-09-05T16:00:00.000Z";

describe("W3.5 approved Standard persistence",()=>{
 it("upgrades the old bathroom Standard and preserves unrelated custom Standards",()=>{
  const old:StandardTemplateDefinition={...bathroomConditionStandardV6,version:5,criteria:["old"]};
  const custom:StandardTemplateDefinition={...stayoverCleanStandardV1,id:"custom-standard",version:99,title:"Custom"};
  const result=withApprovedW35Definitions({standards:[old,custom],checklists:[]} as Partial<ToolsState>);
  expect(result.standards.find(row=>row.id==="std-bathroom")?.version).toBe(6);
  expect(result.standards.find(row=>row.id==="custom-standard")?.version).toBe(99);
  expect(result.checklists.some(row=>row.id===bathroomConditionChecklistV6.id)).toBe(true);
  expect(result.checklists.some(row=>row.id===stayoverCleanChecklistV1.id)).toBe(true);
 });

 it("never overwrites a newer operator-authored version",()=>{
  const newer={...bathroomConditionStandardV6,version:7,changeNote:"operator version"};
  const result=withApprovedW35Definitions({standards:[newer],checklists:[]} as Partial<ToolsState>);
  expect(result.standards[0].version).toBe(7);
  expect(result.standards[0].changeNote).toBe("operator version");
 });

 it("keeps cadence explicitly undefined in the approved acceptance definitions",()=>{
  expect(stayoverCleanStandardV1.frequency).toMatch(/OPERATING RULE UNDEFINED/);
  expect(bathroomConditionStandardV6.frequency).toMatch(/OPERATING RULE UNDEFINED/);
  expect(stayoverCleanStandardV1.execution).toBeUndefined();
  expect(bathroomConditionStandardV6.execution).toBeUndefined();
 });
});

describe("W3.5 bathroom condition policy",()=>{
 it("separates service recovery from blocking and non-blocking Maintenance",()=>{
  expect(bathroomFailureImpact("CLEANLINESS")).toBe("SERVICE_RECOVERY");
  expect(bathroomFailureImpact("ELECTRICAL_SAFETY")).toBe("BLOCKING_MAINTENANCE");
  expect(bathroomFailureImpact("COSMETIC")).toBe("NON_BLOCKING_MAINTENANCE");
 });

 it("makes safety/security failures critical and ordinary condition recovery normal",()=>{
  expect(validateBathroomFailure({location:"Floor 2 shared bathroom",problemClass:"LOCK_SECURITY",detail:"Door lock does not engage"}).priority).toBe("CRITICAL");
  expect(validateBathroomFailure({location:"Floor 2 shared bathroom",problemClass:"SUPPLIES",detail:"No toilet paper available"}).priority).toBe("NORMAL");
 });

 it("creates a Standard-bound Requirement that cannot be confused with a recurring cadence",()=>{
  const requirement=bathroomRequirement({id:"REQ-B1",propertyId:"P1",observationId:"OBS-1",location:"Floor 2 shared bathroom",problemClass:"DRAINAGE",detail:"Shower does not drain",createdAt:stamp});
  expect(requirement.source).toBe("STANDARD");
  expect(requirement.policy.standardId).toBe("std-bathroom");
  expect(requirement.policy.standardVersion).toBe(6);
  expect(requirement.status).toBe("OPEN");
  expect(requirement.deadline).toBeUndefined();
  expect(requirement.requiredOutcome).toMatch(/physically restored/i);
 });

 it("requires physical re-check while any linked blocking repair remains unresolved",()=>{
  expect(activeBlockingConditionTickets("REQ-B1",[
   {sourceRequirementId:"REQ-B1",defectImpact:"BLOCKING",status:"SUBMITTED"},
   {sourceRequirementId:"REQ-B1",defectImpact:"NON_BLOCKING",status:"OPEN"},
  ])).toHaveLength(1);
  expect(activeBlockingConditionTickets("REQ-B1",[{sourceRequirementId:"REQ-B1",defectImpact:"BLOCKING",status:"VERIFIED"}])).toHaveLength(0);
 });
});

describe("W3.5 occupied-space exception semantics",()=>{
 it.each(["DND","SERVICE_DECLINED","LIMITED_BY_GUEST_BELONGINGS"] as const)("%s is explicit and never counts as staff failure",disposition=>{
  const result=validateStayoverDisposition({disposition,note:"Guest condition prevented full service"});
  expect(result.countsAsStaffFailure).toBe(false);
  expect(result.blocker.length).toBeGreaterThan(5);
  expect(result.recommendedNext.length).toBeGreaterThan(10);
 });

 it("does not accept a vague exception note",()=>{
  expect(()=>validateStayoverDisposition({disposition:"DND",note:"no"})).toThrow(/specific note/i);
 });

 it("binds an explicitly opened stayover obligation to the acceptance Standard without inventing recurrence",()=>{
  const requirement=stayoverManualRequirement({id:"REQ-S1",propertyId:"P1",sourceRef:"stayover:RES:ROOM:2026-09-05",roomId:"room-24",observation:"Manual stayover obligation",createdAt:stamp});
  expect(requirement.policy.standardId).toBe("std-stayover-clean");
  expect(requirement.policy.deadlinePolicy).toBe("NONE");
  expect(requirement.status).toBe("OPEN");
  expect(requirement.ownerFunction).toBe("Cleaning");
 });
});
