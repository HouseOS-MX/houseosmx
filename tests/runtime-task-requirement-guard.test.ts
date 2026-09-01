import {describe,expect,it} from "vitest";
import type {TaskInstance} from "@/domain/types";
import type {StandardTemplateDefinition,ToolsState} from "@/domain/tools";
import {runtimeTaskRequirementCandidates} from "@/server/requirement-engine";

const task:TaskInstance={
  id:"legacy-task-1",
  title:"Send cash count + closing report",
  role:"RECEPTION",
  desiredOutcome:"Cash state is reconciled and communicated.",
  acceptanceCriteria:[],
  evidencePolicy:"NONE",
  verificationPolicy:"SELF",
  status:"OPEN",
  owner:"Front Desk",
  dueAt:"2026-08-14T07:15:00-06:00",
  source:"GENERATED_PLAN",
  scheduledDate:"2026-08-14",
  function:"Front Desk",
};

const standard:StandardTemplateDefinition={
  id:"std-runtime-cash-close",
  title:"Published cash close",
  area:"Front Desk",
  version:1,
  status:"PUBLISHED",
  owner:"Operations",
  intent:"Require a cash close only when explicitly governed.",
  criteria:[],
  evidence:"Recorded evidence",
  verifier:"INDEPENDENT",
  frequency:"On matching runtime task",
  failureResponse:"Remain open until verified.",
  changeNote:"Runtime task guard regression fixture",
  execution:{
    enabled:true,
    trigger:"RUNTIME_TASK",
    conditions:[{field:"title",operator:"EQ",value:"Send cash count + closing report"}],
    checklistId:"cl-runtime-cash-close",
    requiredOutcome:"Published cash close outcome is verified.",
    ownerFunction:"Front Desk",
    evidencePolicy:["INSPECTION"],
    verificationPolicy:"INDEPENDENT",
    independentVerification:true,
    deadline:{source:"NONE"},
    escalation:[],
  },
};

describe("runtime task Requirement guard",()=>{
  it("does not turn an unbound runtime task into a Requirement",()=>{
    expect(runtimeTaskRequirementCandidates(task,{standards:[]})).toEqual([]);
  });

  it("creates a Requirement only when a published executable Standard matches",()=>{
    const candidates=runtimeTaskRequirementCandidates(task,{standards:[standard]} as Partial<ToolsState>);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].source).toBe("TASK");
    expect(candidates[0].policy.source).toBe("PUBLISHED_STANDARD");
    expect(candidates[0].policy.standardId).toBe("std-runtime-cash-close");
    expect(candidates[0].requiredOutcome).toBe("Published cash close outcome is verified.");
    expect(candidates[0].deadline).toBeUndefined();
  });

  it("never loops Requirement-generated work back into a new Requirement",()=>{
    expect(runtimeTaskRequirementCandidates({...task,source:"REQUIREMENT"},{standards:[standard]} as Partial<ToolsState>)).toEqual([]);
  });
});
