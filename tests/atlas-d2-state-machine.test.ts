import {describe,expect,it} from "vitest";
import {atlasD2States,atlasD2Transitions,atlasD2StateIsTerminal,routeAtlasD2PackageTurn,transitionAtlasD2State,type AtlasD2State} from "@/server/atlas-d2-state-machine";

describe("Atlas D2 typed state machine",()=>{
  it("accepts every declared legal transition",()=>{
    for(const from of atlasD2States)for(const to of atlasD2Transitions[from])expect(transitionAtlasD2State(from,to)).toBe(to);
  });

  it("rejects every undeclared transition",()=>{
    for(const from of atlasD2States)for(const to of atlasD2States)if(!atlasD2Transitions[from].includes(to))expect(()=>transitionAtlasD2State(from,to)).toThrow(`Illegal Atlas D2 state transition ${from} -> ${to}`);
  });

  it("makes every fail-closed state terminal",()=>{
    const states:AtlasD2State[]=["CONTEXT_REJECTED","RETRIEVAL_FAILED","VALIDATION_FAILED","REPAIR_FAILED","PACKAGE_INVALID","PERSISTENCE_REJECTED","CONSUMED"];
    for(const state of states){expect(atlasD2StateIsTerminal(state)).toBe(true);expect(atlasD2Transitions[state]).toEqual([])}
  });

  it.each([
    ["CONTEXT_INSPECTION","VALIDATED_ANALYSIS"],["CONTEXT_INSPECTION","BOUNDED_PERSISTENCE"],["GOVERNED_PHYSICS_RESOLUTION","STRUCTURED_REASONING"],["CANONICAL_EVIDENCE_RESOLUTION","VALIDATED_ANALYSIS"],["VALIDATION_FAILED","FROZEN_PACKAGE_ACTIVE"],["REPAIR_FAILED","FROZEN_PACKAGE_ACTIVE"],["EXPLICIT_SAVE_INTENT","STRUCTURED_REASONING"],["BOUNDED_PERSISTENCE","GOVERNED_PHYSICS_RESOLUTION"],
  ] as const)("rejects prohibited %s -> %s",(from,to)=>expect(()=>transitionAtlasD2State(from,to)).toThrow());
});

describe("Active package turn routing is independent of package lifecycle",()=>{
 const route=(message:string,patch:Record<string,boolean>={})=>routeAtlasD2PackageTurn({message,hasActivePackage:true,current:true,explicitSave:false,explicitAbandon:false,explicitPrivateMemory:false,...patch});
 it.each(["Should we save this?","Should we save this as a Learning Candidate?","What would saving this mean?","Are you sure?","Why is this a challenge?","Why would this be a challenge?","What House Physics applies?","Do not analyze House Physics again."])("keeps discussion bounded for %s",message=>expect(route(message)).toBe("DISCUSSION"));
 it.each(["Analyze the House Physics evidence again.","Please evaluate a new repeated pattern.","Run a fresh governed analysis of House Physics.","Start a new Physics analysis of the House Physics proposition.","Are we learning something about House Physics? Analyze the repeated pattern."])("permits a clearly requested new analysis: %s",message=>expect(route(message)).toBe("NEW_ANALYSIS"));
 it("routes Save and abandonment before discussion",()=>{
  expect(route("Save this as a Learning Candidate for review.",{explicitSave:true})).toBe("SAVE");
  expect(route("Start over.",{explicitAbandon:true})).toBe("ABANDON");
 });
 it("keeps replay and explicit memory intent on their existing paths",()=>{
  expect(route("Replay House Physics as-of 2026-09-25.",{current:false})).toBe("OTHER");
  expect(route("Remember this for me in private memory.",{explicitPrivateMemory:true})).toBe("OTHER");
  expect(route("Should we save this?",{hasActivePackage:false})).toBe("OTHER");
 });
 it("does not turn a discussion mode into an analysis state",()=>{
  expect(atlasD2States).not.toContain("AMBIGUOUS_CONVERSATION");
  expect(()=>transitionAtlasD2State("FROZEN_PACKAGE_ACTIVE","GOVERNED_PHYSICS_RESOLUTION")).toThrow();
 });
});
