import {describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {buildAtlasGovernedResponseSchema} from "@/server/atlas-agent";
import type {AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";

const findings:AtlasRequiredFinding[]=[
  {obligationId:"required:contradiction",obligationType:"CONTRADICTION_DISCLOSURE",target:"physics-evidence:contradiction",allowedClaimKinds:["UNCERTAINTY"],requiredEpistemicStatus:"NOT_ESTABLISHED",canonicalSupportIds:["physics-evidence:contradiction"],materiality:"MATERIAL"},
  {obligationId:"required:ambiguity",obligationType:"AMBIGUITY_DISCLOSURE",target:"physics-evidence:ambiguous",allowedClaimKinds:["UNCERTAINTY","MISSING_INFORMATION"],requiredEpistemicStatus:"NOT_ESTABLISHED",canonicalSupportIds:["physics-evidence:ambiguous"],materiality:"MATERIAL"},
  {obligationId:"required:causality",obligationType:"CAUSAL_UNCERTAINTY",target:"Staff performance caused the result.",allowedClaimKinds:["UNCERTAINTY","MISSING_INFORMATION"],requiredEpistemicStatus:"NOT_ESTABLISHED",canonicalSupportIds:["physics:prop-1:v1","physics-evidence:support"],materiality:"MATERIAL"},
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

  it("keeps all deterministic required-finding slots and canonical support enums",()=>{
    const schema=buildAtlasGovernedResponseSchema(findings) as any;
    const variants=schema.properties.requiredFindings.items.anyOf;
    expect(variants.map((variant:any)=>variant.properties.obligationId.const)).toEqual(findings.map(item=>item.obligationId));
    expect(variants.map((variant:any)=>variant.properties.supportIds.items.enum)).toEqual(findings.map(item=>item.canonicalSupportIds));
  });
});
