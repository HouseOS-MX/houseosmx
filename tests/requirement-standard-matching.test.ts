import {describe,expect,it} from "vitest";
import type {StandardTemplateDefinition,ToolsState} from "@/domain/tools";
import {matchingExecutableStandards} from "@/server/requirement-engine";

const standard=(conditions:NonNullable<StandardTemplateDefinition["execution"]>["conditions"]):StandardTemplateDefinition=>({
  id:"std-guest-critical",
  title:"Critical guest recovery",
  area:"Guest Care",
  version:1,
  status:"PUBLISHED",
  owner:"Operations",
  intent:"Recover qualifying guest cases",
  criteria:[],
  evidence:"Recorded evidence",
  verifier:"INDEPENDENT",
  frequency:"On trigger",
  failureResponse:"Remain open until verified",
  changeNote:"Predicate test",
  execution:{
    enabled:true,
    trigger:"GUEST_CASE",
    conditions,
    checklistId:"cl-guest-recovery",
    requiredOutcome:"Guest recovery is verified complete.",
    ownerFunction:"Front Desk",
    evidencePolicy:["INSPECTION"],
    verificationPolicy:"INDEPENDENT",
    independentVerification:true,
    deadline:{source:"NONE"},
    escalation:[],
  },
});

const tools=(row:StandardTemplateDefinition):Partial<ToolsState>=>({standards:[row]});

describe("Requirement Standard matching",()=>{
  it("enforces predicates before a published Standard can bind to source truth",()=>{
    const row=standard([
      {field:"severity",operator:"IN",value:"high, critical"},
      {field:"category",operator:"EQ",value:"Bed Bugs"},
    ]);
    expect(matchingExecutableStandards(tools(row),"GUEST_CASE",{severity:"high",category:"Bed Bugs"})).toHaveLength(1);
    expect(matchingExecutableStandards(tools(row),"GUEST_CASE",{severity:"medium",category:"Bed Bugs"})).toHaveLength(0);
    expect(matchingExecutableStandards(tools(row),"GUEST_CASE",{severity:"high",category:"Noise"})).toHaveLength(0);
  });

  it("treats an empty predicate list as an intentional match for every event of the trigger",()=>{
    const row=standard([]);
    expect(matchingExecutableStandards(tools(row),"GUEST_CASE",{severity:"low",category:"Other"})).toHaveLength(1);
    expect(matchingExecutableStandards(tools(row),"MAINTENANCE_TICKET",{severity:"low"})).toHaveLength(0);
  });
});
