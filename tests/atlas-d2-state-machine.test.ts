import {describe,expect,it} from "vitest";
import {atlasD2States,atlasD2Transitions,atlasD2StateIsTerminal,transitionAtlasD2State,type AtlasD2State} from "@/server/atlas-d2-state-machine";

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
