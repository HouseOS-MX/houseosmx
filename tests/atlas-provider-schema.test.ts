import {describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {buildAtlasGovernedResponseSchema} from "@/server/atlas-agent";
import {buildAtlasReasoningPatchPlan,buildAtlasReasoningPatchSchema} from "@/server/atlas-reasoning-patch";
import type {AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";

const findings:AtlasRequiredFinding[]=[
  {obligationId:"required:contradiction",obligationType:"CONTRADICTION_DISCLOSURE",target:"physics-evidence:contradiction",allowedClaimKinds:["UNCERTAINTY"],requiredEpistemicStatus:"NOT_ESTABLISHED",contextualVisibleIds:["physics-evidence:contradiction"],eligibleSupportIds:["physics-evidence:contradiction"],allowedNumericLiterals:[],explicitDerivedNumericFacts:[],materiality:"MATERIAL"},
  {obligationId:"required:ambiguity",obligationType:"AMBIGUITY_DISCLOSURE",target:"physics-evidence:ambiguous",allowedClaimKinds:["UNCERTAINTY","MISSING_INFORMATION"],requiredEpistemicStatus:"NOT_ESTABLISHED",contextualVisibleIds:["physics-evidence:ambiguous"],eligibleSupportIds:["physics-evidence:ambiguous"],allowedNumericLiterals:[],explicitDerivedNumericFacts:[],materiality:"MATERIAL"},
  {obligationId:"required:causality",obligationType:"CAUSAL_UNCERTAINTY",target:"Staff performance caused the result.",allowedClaimKinds:["UNCERTAINTY","MISSING_INFORMATION"],requiredEpistemicStatus:"NOT_ESTABLISHED",contextualVisibleIds:["physics:prop-1:v1","physics-evidence:historical","physics-evidence:support"],eligibleSupportIds:["physics:prop-1:v1","physics-evidence:support"],allowedNumericLiterals:[],explicitDerivedNumericFacts:[],materiality:"MATERIAL"},
];

function schemaKeywords(value:unknown,keys=new Set<string>()){
  if(Array.isArray(value)){for(const item of value)schemaKeywords(item,keys);return keys}
  if(!value||typeof value!=="object")return keys;
  for(const [key,item] of Object.entries(value as Record<string,unknown>)){
    keys.add(key);
    if(key!=="properties")schemaKeywords(item,keys);
    else for(const propertySchema of Object.values(item as Record<string,unknown>))schemaKeywords(propertySchema,keys);
  }
  return keys;
}

describe("Atlas provider-facing structured-output schema",()=>{
  it("uses only supported keywords for a dynamic summary patch with no replacement arrays",()=>{
    const original={summary:"Unsupported 999.",claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"Governed.",supportingClaimIds:["physics:prop-1:v1"]}],requiredFindings:[],limitations:[],causality:"NON_CAUSAL",actionExecuted:false,operationalMutation:false,causalConclusion:false};
    const plan=buildAtlasReasoningPatchPlan(original,[{id:"physics:prop-1:v1",kind:"PROPOSITION",data:{statement:"Governed."}}],[],new Error("Atlas summary contains an unsupported numeric literal 999."));
    const schema=buildAtlasReasoningPatchSchema(plan);
    expect([...schemaKeywords(schema)].sort()).toEqual(["additionalProperties","properties","required","type"]);
    expect(schema.properties.patches.required).toEqual(["summary"]);
    expect(schema.properties).not.toHaveProperty("claims");
  });
  it("omits provider-unsupported uniqueItems from every generated path",()=>{
    const schema=buildAtlasGovernedResponseSchema(findings);
    expect(JSON.stringify(schema)).not.toContain('"uniqueItems"');
  });

  it("uses only the audited provider-supported JSON Schema subset",()=>{
    const schema=buildAtlasGovernedResponseSchema(findings);
    expect([...schemaKeywords(schema)].sort()).toEqual([
      "additionalProperties","anyOf","const","description","enum","items","maxItems","minItems","pattern","properties","required","type",
    ]);
  });

  it("keeps all deterministic required-finding slots and eligible support enums",()=>{
    const schema=buildAtlasGovernedResponseSchema(findings) as any;
    const variants=schema.properties.requiredFindings.items.anyOf;
    expect(variants.map((variant:any)=>variant.properties.obligationId.const)).toEqual(findings.map(item=>item.obligationId));
    expect(variants.map((variant:any)=>variant.properties.supportIds.items.enum)).toEqual(findings.map(item=>item.eligibleSupportIds));
    expect(variants[2].properties.supportIds.items.enum).not.toContain("physics-evidence:historical");
  });
});
