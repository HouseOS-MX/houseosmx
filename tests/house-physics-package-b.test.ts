import {readFileSync} from "node:fs";
import {describe,expect,it} from "vitest";

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");
describe("House Physics Package B boundaries",()=>{
 it("keeps the Package B resolver read-only and the D1 candidate migration separate from canonical evidence",()=>{const source=read("src/server/physics-evidence-candidates.ts"),d1=read("database/migrations/0019_house_physics_learning_candidates.sql");expect(source).toContain("listAllRequirements");expect(source).not.toMatch(/insert|update|delete|save|append/i);expect(d1).toContain("houseos_physics_learning_candidates");expect(d1).not.toMatch(/create table[^;]+houseos_physics_evidence_classifications/i)});
 it("resolves source truth on the server instead of trusting a client snapshot",()=>{const route=read("src/app/api/physics/registry/route.ts");expect(route).toContain("getPhysicsEvidenceCandidate");expect(route).toContain("candidateSnapshot");expect(route).toContain('action==="CLASSIFY_CANDIDATE"');expect(route).not.toMatch(/CLASSIFY_CANDIDATE[\s\S]{0,1200}body\.sourceTruth/)});
 it("uses the existing Package A evidence classification persistence",()=>{const route=read("src/app/api/physics/registry/route.ts"),store=read("src/server/house-physics-store.ts");expect(route).toContain("classifyPhysicsEvidence");expect(store).toContain("houseos_physics_evidence_classifications");expect(store).toContain("already classified against this proposition version")});
 it("does not couple Physics classification to upstream writes or causal scoring",()=>{const candidate=read("src/domain/physics-evidence-candidate.ts"),route=read("src/app/api/physics/registry/route.ts");expect(candidate).not.toMatch(/score|confidence/i);expect(route).not.toMatch(/upsertRequirement|appendOperational|saveGuest|signal-store|sense-store/);expect(route).not.toContain("causalConclusion:true")});
});
