import {describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {atlasToolDefinitions,ATLAS_HOUSE_OS_TOOL_NAMES,buildAtlasLearningCandidatePersistenceToolDefinitions,executeAtlasTool,hasExplicitPrivateMemoryIntent} from "@/server/atlas-tools";
import {buildAtlasInstructions} from "@/server/atlas-agent";

describe("Atlas private owner boundary",()=>{
  it("narrows candidate action schemas and enforces private-memory intent in the handler",async()=>{
    const tool=buildAtlasLearningCandidatePersistenceToolDefinitions(["CHALLENGE"])[0];
    expect(tool.parameters.properties.proposed_action.enum).toEqual(["CHALLENGE"]);
    expect(hasExplicitPrivateMemoryIntent("Save this as a Learning Candidate for review.")).toBe(false);
    expect(hasExplicitPrivateMemoryIntent("Remember this for me in private memory.")).toBe(true);
    await expect(executeAtlasTool("save_private_memory",{kind:"NOTE",content:"placeholder"},"owner-1",{explicitPrivateMemoryIntent:false})).rejects.toThrow(/explicit user memory intent/);
  });
  it("exposes no canonical House OS or revenue mutation tools",()=>{
    const names=atlasToolDefinitions.map(tool=>tool.name);
    expect(names).toContain("save_private_memory");
    expect(names).toContain("get_revenue_opportunities");
    expect(ATLAS_HOUSE_OS_TOOL_NAMES.length).toBeGreaterThan(8);
    for(const forbidden of ["assign_requirement","acknowledge_requirement","verify_requirement","request_verification","open_guest_case","update_standard","publish_standard","create_task","move_reservation","upgrade_reservation","change_rate","release_inventory","update_cloudbeds"]){
      expect(names).not.toContain(forbidden);
    }
  });

  it("preserves the canonical operating chain and read-only authority",()=>{
    const instructions=buildAtlasInstructions({id:"owner-1",displayName:"Owner",role:"Owner"},{pathname:"/operations/automation",pageTitle:"Deeper House"},["[PRINCIPLE] Standards define policy."]);
    expect(instructions).toContain("TRUTH → STANDARD → REQUIREMENT → WORK → EVIDENCE → VERIFICATION → OUTCOME → HISTORY → LEARNING");
    expect(instructions).toContain("read-only with respect to canonical House OS");
    expect(instructions).toContain("Private memory is not operational truth");
    expect(instructions).toContain("Standards define policy");
    expect(instructions).toContain("use FACT only for ACTIVE evidence whose usableAsCurrentFact is true");
    expect(instructions).toContain("never use UNKNOWN, MISSING, AMBIGUOUS, SUPERSEDED or inactive evidence as a current FACT");
    expect(instructions).toContain("disclose every contradiction and ambiguity");
    expect(instructions).toContain("cite only canonical physics:*:vN or physics-evidence:*");
  });
});
