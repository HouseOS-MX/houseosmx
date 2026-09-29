import {describe,expect,it} from "vitest";
import {extractAtlasSemanticNumericLiterals,validateAtlasGovernedReasoning,type AtlasBoundedClaim,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";
import {applyAtlasReasoningPatch,buildAtlasReasoningPatchPlan,buildAtlasReasoningPatchSchema,decodeAtlasReasoningPatch} from "@/server/atlas-reasoning-patch";

const evidence="physics-evidence:24000000-0000-4000-8000-000000000024",proposition="physics:prop-1:v1";
const basis:AtlasBoundedClaim[]=[{id:proposition,kind:"PROPOSITION",data:{id:"version-1",propositionId:"prop-1",statement:"Bounded governed rule",causalConclusion:false}},{id:evidence,kind:"EVIDENCE",data:{propositionId:"prop-1",relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:12}}}];
const original={summary:"The verified pace is 12.",claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The verified pace is 12.",supportingClaimIds:[evidence]},{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed rule remains published.",supportingClaimIds:[proposition]}],requiredFindings:[],limitations:["Evidence is bounded.","History remains visible.","Causal evidence is absent."],causality:"NON_CAUSAL",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const plan=(value:unknown,diagnostic:string,findings:AtlasRequiredFinding[]=[])=>buildAtlasReasoningPatchPlan(value,basis,findings,new Error(diagnostic));
const patch=(values:Record<string,unknown>)=>({patches:Object.fromEntries(Object.entries(values).map(([key,value])=>[key,{value}]))});

describe("Atlas structural versus material numeric provenance",()=>{
  it.each([
    ["Historical evidence physics-evidence:24000000-0000-4000-8000-000000000024 remains historical.",[]],
    ["Historical evidence ...0024 remains visible.",[]],
    ["See claim-24 and claim 24 for that reference.",[]],
    ["UUID 24000000-0000-4000-8000-000000000024 identifies a record.",[]],
    ["Version 24 and reference #24 identify structural records.",[]],
    ["The value was 24.",["24"]],
    ["The pace was (24).",["24"]],
    ["The share was 24%.",["24%"]],
    ["The sale was MX$24.",["MX$24"]],
    ["The record says 24 guests.",["24"]],
    ["As of 2026-09-29T10:15:30Z the cutoff is structural.",[]],
  ])("classifies %s",(text,expected)=>expect(extractAtlasSemanticNumericLiterals(text)).toEqual(expected));
  it("does not silently ignore a factual date",()=>expect(extractAtlasSemanticNumericLiterals("Checkout occurred on 2026-09-29.")).not.toEqual([]));
  it("reproduces the historical limitation without interpreting its evidence suffix as a value",()=>{
    const value={...original,limitations:["Historical evidence ...0024 remains superseded."]};
    expect(()=>validateAtlasGovernedReasoning(value,basis,[])).not.toThrow();
  });
  it("rejects a material value alongside a structural reference in the same sentence",()=>{
    const value={...original,claims:[{...original.claims[0],statement:`Historical ${evidence} says the pace was 24.`}]};
    expect(()=>validateAtlasGovernedReasoning(value,basis,[])).toThrow("unsupported numeric literal 24");
  });
  it("accepts 24 only when the canonical quantitative source actually supports it",()=>{
    const claims=[basis[0],{...basis[1],data:{...(basis[1].data as object),sourceTruth:{kind:"NUMBER",value:24}}}];
    const value={...original,summary:"The verified pace is 24.",claims:[{...original.claims[0],statement:"The verified pace is 24."}]};
    expect(()=>validateAtlasGovernedReasoning(value,claims,[])).not.toThrow();
  });
});

describe("Atlas server-owned bounded repair patches",()=>{
  const invalid={...original,summary:"The unsupported pace is 999."};
  const summaryPlan=()=>plan(invalid,"Atlas summary contains an unsupported numeric literal 999.");
  it("exposes only the summary target and no replacement claim array",()=>{
    const schema=buildAtlasReasoningPatchSchema(summaryPlan());
    expect(Object.keys(schema.properties.patches.properties)).toEqual(["summary"]);
    expect(JSON.stringify(schema)).not.toContain('"claims"');
    expect(schema.properties.patches.additionalProperties).toBe(false);
  });
  it("reconstructs the original claim count, identity/order, kind, status and support unchanged",()=>{
    const value=applyAtlasReasoningPatch(summaryPlan(),patch({summary:original.summary}));
    expect(value).toEqual(original);
    expect(()=>validateAtlasGovernedReasoning(value,basis,[])).not.toThrow();
    expect(invalid.summary).toContain("999");
  });
  it.each([
    {claims:[...original.claims,original.claims[0]]},
    {claims:[]},
    {"claims[0].claimId":"invented"},
    {"claims[0].supportingClaimIds":[proposition]},
    {"claims[0].epistemicStatus":"UNKNOWN"},
    {"claims[0].kind":"INFERENCE"},
    {"claims[0].statement":"Unrelated rewrite"},
    {"requiredFindings[0].obligationId":"invented"},
  ])("rejects unauthorized mutation %j",extra=>expect(()=>applyAtlasReasoningPatch(summaryPlan(),patch({summary:original.summary,...extra}))).toThrow("unauthorized"));
  it("cannot add or remove claims through a whole replacement response",()=>{
    for(const claims of[[],[...original.claims,original.claims[0]]])expect(()=>applyAtlasReasoningPatch(summaryPlan(),{...original,claims})).toThrow("unauthorized");
  });
  it("rejects a missing required patch",()=>expect(()=>applyAtlasReasoningPatch(summaryPlan(),patch({}))).toThrow("missing"));
  it("rejects duplicate targets before JSON overwrites them",()=>expect(()=>decodeAtlasReasoningPatch('{"patches":{"summary":{"value":"one"},"summary":{"value":"two"}}}')).toThrow("duplicate"));
  it("rejects duplicate escaped target names",()=>expect(()=>decodeAtlasReasoningPatch('{"patches":{"summary":{"value":"one"},"su\\u006dmary":{"value":"two"}}}')).toThrow("duplicate"));
  it("changes only an authorized statement at its immutable claim slot",()=>{
    const value={...original,claims:[{...original.claims[0],statement:"Pace is 999."},original.claims[1]]};
    const repair=plan(value,"Atlas claim 1 contains an unsupported numeric literal 999.");
    expect(repair.targets.map(item=>item.targetId)).toEqual(["claims[0].statement"]);
    const result=applyAtlasReasoningPatch(repair,patch({"claims[0].statement":original.claims[0].statement}));
    expect(result).toEqual(original);
  });
  it("changes limitation 3 only and preserves other limitations and every claim",()=>{
    const value={...original,limitations:[...original.limitations.slice(0,2),"The unsupported value is 999."]};
    const repair=plan(value,"Atlas limitation 3 contains an unsupported numeric literal 999.");
    expect(repair.targets.map(item=>item.targetId)).toEqual(["limitations[2]"]);
    expect(applyAtlasReasoningPatch(repair,patch({"limitations[2]":original.limitations[2]}))).toEqual(original);
  });
  it("changes only the authorized causal classification",()=>{
    const value={...original,causality:"ESTABLISHED"};
    const repair=plan(value,"Atlas causality ESTABLISHED requires governed causal evidence.");
    expect(repair.targets.map(item=>item.targetId)).toEqual(["causality"]);
    expect(applyAtlasReasoningPatch(repair,patch({causality:"NON_CAUSAL"}))).toEqual(original);
  });
  it("keeps required-finding identity and support frozen when only its statement is defective",()=>{
    const finding:AtlasRequiredFinding={obligationId:"required:causal",obligationType:"CAUSAL_UNCERTAINTY",target:"Staff performance caused the result.",allowedClaimKinds:["UNCERTAINTY"],requiredEpistemicStatus:"NOT_ESTABLISHED",contextualVisibleIds:[proposition],eligibleSupportIds:[proposition],allowedNumericLiterals:[],explicitDerivedNumericFacts:[],materiality:"MATERIAL"};
    const value={...original,causality:"NOT_ESTABLISHED",requiredFindings:[{obligationId:finding.obligationId,kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"No explanation.",supportIds:[proposition]}]};
    const repair=plan(value,"Atlas required finding required:causal does not explicitly address causal uncertainty.",[finding]);
    expect(repair.targets.map(item=>item.targetId)).toEqual(["requiredFindings[0].statement"]);
    const result=applyAtlasReasoningPatch(repair,patch({"requiredFindings[0].statement":"Whether staff performance caused the result is not established."}));
    expect((result.requiredFindings as any[])[0]).toMatchObject({obligationId:finding.obligationId,supportIds:[proposition]});
    expect(()=>validateAtlasGovernedReasoning(result,basis,[finding])).not.toThrow();
  });
  it("discovers a hidden invalid mandatory finding while repairing another field",()=>{
    const finding:AtlasRequiredFinding={obligationId:"required:causal",obligationType:"CAUSAL_UNCERTAINTY",target:"Staff caused the result.",allowedClaimKinds:["UNCERTAINTY"],requiredEpistemicStatus:"NOT_ESTABLISHED",contextualVisibleIds:[proposition],eligibleSupportIds:[proposition],allowedNumericLiterals:[],explicitDerivedNumericFacts:[],materiality:"MATERIAL"};
    const value={...invalid,causality:"NOT_ESTABLISHED"};
    const repair=plan(value,"Atlas summary contains an unsupported numeric literal 999.",[finding]);
    const result=applyAtlasReasoningPatch(repair,patch({summary:original.summary,"requiredFindings[0].statement":"Whether staff caused the result is not established.","requiredFindings[0].supportIds":[proposition]}));
    expect(()=>validateAtlasGovernedReasoning(result,basis,[finding])).not.toThrow();
    expect(()=>applyAtlasReasoningPatch(repair,patch({summary:original.summary}))).toThrow("missing");
  });
  it("retains full normal validation after a syntactically valid but unsupported patch",()=>{
    const result=applyAtlasReasoningPatch(summaryPlan(),patch({summary:"The unsupported pace is 999."}));
    expect(()=>validateAtlasGovernedReasoning(result,basis,[])).toThrow("unsupported numeric literal 999");
  });
});
