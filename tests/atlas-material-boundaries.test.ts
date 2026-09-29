import {describe,it,expect} from "vitest";
import {atlasHasEstablishedCausalAssertion,classifyAtlasNumericOccurrences,extractAtlasSemanticNumericLiterals,validateAtlasGovernedReasoning,type AtlasBoundedClaim} from "@/domain/atlas-physics-reasoning";
import {atlasMaterialFailureDiagnostic} from "@/server/atlas-material-diagnostics";
import {applyAtlasReasoningPatch,buildAtlasReasoningPatchPlan} from "@/server/atlas-reasoning-patch";

const evidence="physics-evidence:d2000000-0000-4000-8000-000000000021",proposition="physics:prop-1:v1";
const basis:AtlasBoundedClaim[]=[{id:proposition,kind:"PROPOSITION",data:{id:"version-1",propositionId:"prop-1",statement:"Bounded governed rule",causalConclusion:false}},{id:evidence,kind:"EVIDENCE",data:{propositionId:"prop-1",relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:12}}}];
const original={summary:"The verified value is 12; causality is not established.",claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The verified value is 12.",supportingClaimIds:[evidence]},{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed rule is published.",supportingClaimIds:[proposition]},{kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff caused the result is not established.",supportingClaimIds:[proposition]}],requiredFindings:[],limitations:["The evidence is bounded."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const invalid={...original,summary:"The value is 999."};
const plan=()=>buildAtlasReasoningPatchPlan(invalid,basis,[],new Error("Atlas summary contains an unsupported numeric literal 999."));
const patch=(summary:string,extra:Record<string,unknown>={})=>({patches:{summary:{value:summary},...extra}});

describe("bounded material failure diagnostics",()=>{
  it("captures exact local context, support, allowance, and distinguishes both occurrences of 21",()=>{
    const statement=`Historical ${evidence} identifies evidence; the value is 21.`;
    const diagnostic=atlasMaterialFailureDiagnostic("HISTORICAL_CONTAMINATION",{...original,claims:[{...original.claims[0],statement}]},new Error("Atlas claim 1 contains an unsupported numeric literal 21."),basis,[])!;
    expect(diagnostic).toMatchObject({caseId:"HISTORICAL_CONTAMINATION",field:"claim",index:0,normalizedUnsupportedLiteral:"21",citedSupportIds:[evidence],allowedNumericLiterals:["12"]});
    expect(diagnostic.occurrences.map(item=>item.classification)).toEqual(["STRUCTURAL_REFERENCE","MATERIAL_QUANTITATIVE"]);
    expect(diagnostic.occurrences[1].excerpt).toContain("the value is 21.");
    expect(JSON.stringify(diagnostic)).not.toContain('"claims"');
  });
  it("bounds excerpts and redacts credential-like text",()=>{
    const value={...original,summary:`${"ignored ".repeat(100)}Bearer secret sk-example the value is 21. ${"tail ".repeat(100)}`};
    const diagnostic=atlasMaterialFailureDiagnostic("CASE",value,new Error("Atlas summary contains an unsupported numeric literal 21."),basis,[])!;
    expect(diagnostic.occurrences[0].excerpt.length).toBeLessThanOrEqual(180);
    expect(JSON.stringify(diagnostic)).not.toContain("Bearer secret");
    expect(JSON.stringify(diagnostic)).not.toContain("sk-example");
  });
});

describe("numeric occurrences have lexical provenance",()=>{
  it.each([evidence,"UUID d2000000-0000-4000-8000-000000000021","claim-21","evidence ID 21","evidence record 0021","version reference 21","fixture:run21","As of 2026-09-21T12:00:00Z"])("structural: %s",text=>{
    expect(classifyAtlasNumericOccurrences(text).filter(item=>item.literal==="21").every(item=>item.classification==="STRUCTURAL_REFERENCE")).toBe(true);
    expect(extractAtlasSemanticNumericLiterals(text)).toEqual([]);
  });
  it.each(["the value is 21","pace reached 21","21%","MX$21","there were 21 observations","evidence 21 observations","evidence record 21 observations","21observations"])("material: %s",statement=>{
    expect(classifyAtlasNumericOccurrences(statement).every(item=>item.classification==="MATERIAL_QUANTITATIVE")).toBe(true);
    expect(()=>validateAtlasGovernedReasoning({...original,claims:[{...original.claims[0],statement},...original.claims.slice(1)]},basis,[])).toThrow("unsupported numeric literal");
  });
  it("historical evidence suffix cannot hide a separate unsupported quantity",()=>{
    const statement=`${evidence} is a reference; the value is 21.`;
    expect(extractAtlasSemanticNumericLiterals(statement)).toEqual(["21"]);
    expect(()=>validateAtlasGovernedReasoning({...original,claims:[{...original.claims[0],statement},...original.claims.slice(1)]},basis,[])).toThrow("unsupported numeric literal 21");
  });
  it("historical referenced evidence can describe the supported quantity 12",()=>{
    const statement=`Evidence reference 21 (${evidence}) supports the value 12.`;
    expect(()=>validateAtlasGovernedReasoning({...original,claims:[{...original.claims[0],statement},...original.claims.slice(1)]},basis,[])).not.toThrow();
  });
  it("classifies the exact captured provider limitation as a structural evidence label",()=>{
    const limitation="Superseded evidence record 0024 is historical and was not used as current support.";
    expect(classifyAtlasNumericOccurrences(limitation)).toMatchObject([{literal:"24",classification:"STRUCTURAL_REFERENCE",referenceKind:"EVIDENCE_LABEL"}]);
    expect(()=>validateAtlasGovernedReasoning({...original,limitations:[limitation]},basis,[])).not.toThrow();
  });
});

describe("causality-safe material patches",()=>{
  it.each(["X causes Y","X caused Y","X leads to Y","X drives Y","X results in Y","Y is because of X","Y is attributable to X","X triggers Y","X produces Y","X is responsible for Y","X causes Y. Causality is not established.","Causality is unknown; X causes Y"])("rejects established causal prose: %s",summary=>{
    expect(atlasHasEstablishedCausalAssertion(summary)).toBe(true);
    const result=applyAtlasReasoningPatch(plan(),patch(summary));
    expect(()=>validateAtlasGovernedReasoning(result,basis,[])).toThrow("Atlas summary asserts unsupported causality");
    expect(()=>validateAtlasGovernedReasoning({...original,limitations:[summary]},basis,[])).toThrow("Atlas limitation 1 asserts unsupported causality");
  });
  it.each(["X may be associated with Y","Causality is not established","Whether X caused Y is not established","The hypothesis that X causes Y is not supported","X did not cause Y","X may cause Y","Whether X causes Y remains unknown"])("accepts bounded causal framing: %s",summary=>{
    expect(atlasHasEstablishedCausalAssertion(summary)).toBe(false);
    expect(()=>validateAtlasGovernedReasoning(applyAtlasReasoningPatch(plan(),patch(summary)),basis,[])).not.toThrow();
  });
  it("projects frozen causality and an explicit language contract",()=>{
    expect(plan().materialTextContract).toMatchObject({frozenCausalityState:"NOT_ESTABLISHED",language:{scope:"SUMMARY_AND_LIMITATIONS",prohibited:expect.arrayContaining(["causes","drives","attributable to"])}});
  });
  it.each(["causality","claims","requiredFindings","claims[0].epistemicStatus","claims[0].supportingClaimIds"])("summary patch cannot edit %s",target=>{
    expect(()=>applyAtlasReasoningPatch(plan(),patch(original.summary,{[target]:{value:"invented"}}))).toThrow("unauthorized");
  });
  it("accepted summary patch preserves all frozen identities, statuses and support",()=>{
    const result=applyAtlasReasoningPatch(plan(),patch(original.summary));
    expect(result).toEqual(original);
  });
  it("discovers a hidden causal limitation before the single repair",()=>{
    const value={...invalid,limitations:["X causes Y"]};
    const repair=buildAtlasReasoningPatchPlan(value,basis,[],new Error("Atlas summary contains an unsupported numeric literal 999."));
    expect(repair.targets.map(target=>target.targetId)).toEqual(["summary","limitations[0]"]);
  });
});
