import {readFileSync} from "node:fs";
import {describe,expect,it} from "vitest";

const sql=readFileSync("database/migrations/0019_house_physics_learning_candidates.sql","utf8");

describe("Physics learning candidate managed-storage contract",()=>{
 it("creates a distinct non-operative candidate and append-only event layer",()=>{expect(sql).toContain("houseos_physics_learning_candidates");expect(sql).toContain("houseos_physics_learning_candidate_events");expect(sql).toContain("Learning candidates and events are append-only governance history");expect(sql).toContain("before update or delete")});
 it("pins candidate states separately from Physics states",()=>{for(const state of ["DETECTED","PROPOSED","UNDER_REVIEW","APPROVED_FOR_DRAFT","REJECTED","WITHDRAWN"])expect(sql).toContain(`'${state}'`);expect(sql).toContain("proposed_status")});
 it("prevents established causality",()=>{expect(sql).toContain("causal_state in ('NON_CAUSAL','NOT_ESTABLISHED')");expect(sql).not.toContain("causal_state in ('NON_CAUSAL','NOT_ESTABLISHED','ESTABLISHED')")});
 it("enforces property-scoped canonical evidence",()=>{expect(sql).toContain("Learning candidate evidence must be canonical and property-scoped");expect(sql).toContain("houseos_physics_evidence_classifications");expect(sql).toContain("e.property_id = new.property_id")});
 it("deduplicates equivalent open candidates",()=>{expect(sql).toContain("houseos_physics_learning_open_candidate_idx");expect(sql).toContain("where review_state in ('DETECTED','PROPOSED','UNDER_REVIEW')")});
  it("keeps direct browser roles outside managed candidate tables",()=>{expect(sql).toContain("revoke all on public.houseos_physics_learning_candidates from anon,authenticated");expect(sql).toContain("grant select,insert,update on public.houseos_physics_learning_candidates to service_role");expect(sql).toContain("grant select on public.houseos_physics_learning_candidate_events to service_role")});
 it("keeps candidates outside governed Physics retrieval and Atlas reasoning",()=>{const registry=readFileSync("src/server/house-physics-store.ts","utf8"),tools=readFileSync("src/server/atlas-tools.ts","utf8");expect(registry).not.toContain("house-physics-learning");expect(tools).not.toContain("house-physics-learning");expect(tools).not.toContain("learning_candidates")});
});
