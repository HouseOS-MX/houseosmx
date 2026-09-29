import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
const mocks=vi.hoisted(()=>({registry:vi.fn()}));
vi.mock("@/server/house-physics-store",()=>({listPhysicsRegistry:mocks.registry}));
vi.mock("@/server/house-physics-learning-store",()=>({listLearningCandidates:async()=>[]}));
import {inspectLearningCandidateContext} from "@/server/atlas-learning-candidates";
import {executeAtlasTool,reloadGovernedPhysicsSnapshot,atlasToolDefinitions} from "@/server/atlas-tools";
import {buildGovernedPhysicsSnapshot,governedPhysicsReasoningBasis,governedPhysicsSelectorFromInspection,type GovernedPhysicsSelector} from "@/server/governed-physics-snapshot";
import {deriveAtlasRequiredFindings,projectAtlasPhysicsRegistry,validateAtlasGovernedReasoning} from "@/domain/atlas-physics-reasoning";
import {d2Property,d2Proposition,d2Version,d2Cutoff,d2Prompt,failedPhysicsQuery,governedPhysicsFixture} from "./helpers/governed-physics-fixture";

beforeEach(()=>{vi.clearAllMocks();mocks.registry.mockResolvedValue(governedPhysicsFixture())});
async function inspection(){return inspectLearningCandidateContext({query:d2Prompt,target_proposition_id:null,target_version_id:null})}
async function selector(){return governedPhysicsSelectorFromInspection(await inspection(),d2Property)}

describe("server-owned governed Physics snapshot",()=>{
 it("reproduces the exact hosted empty search and reloads canonical identity without that query",async()=>{
  const context=await inspection();
  expect(context.matchStatus).toBe("MATCHED");
  const old=await executeAtlasTool("get_house_physics",{query:failedPhysicsQuery,as_of:null},"owner");
  expect(old).toMatchObject({propositions:[],claims:[expect.objectContaining({kind:"SCOPE"})]});
  const snapshot=await reloadGovernedPhysicsSnapshot(context,d2Prompt);
  expect(snapshot).toMatchObject({propertyId:d2Property,propositionId:d2Proposition,versionRowId:d2Version,versionNumber:1,publishedState:"PUBLISHED",cutoff:d2Cutoff,sourceFingerprint:context.sourceFingerprint});
  expect(snapshot.proposition.id).toBe(d2Version);
  expect(snapshot.evidence).toHaveLength(5);
  expect(mocks.registry).toHaveBeenCalledWith(d2Property);
  expect(snapshot.canonicalClaims.map(item=>item.kind)).toEqual(["SCOPE","PROPOSITION",...Array(5).fill("EVIDENCE")]);
 });
 it("preserves overlapping corrected/active/ambiguous/unknown attributes and historical predecessor",async()=>{
  const snapshot=await reloadGovernedPhysicsSnapshot(await inspection(),d2Prompt);
  expect(snapshot.evidence.map(item=>item.provenanceState)).toEqual(["ACTIVE","ACTIVE","ACTIVE","SUPERSEDED","CORRECTED"]);
  expect(snapshot.evidence[3]).toMatchObject({active:false,usableAsCurrentFact:false,supersededBy:[snapshot.evidence[4].classification.id],eligibility:{obligations:expect.arrayContaining(["HISTORICAL_ONLY"])}});
  expect(snapshot.evidence[4]).toMatchObject({active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false,classification:{relation:"AMBIGUOUS",sourceTruth:{kind:"UNKNOWN"},supersedesClassificationId:snapshot.evidence[3].classification.id}});
  expect(snapshot.requiredFindings.map(item=>item.obligationType)).toEqual(expect.arrayContaining(["CONTRADICTION_DISCLOSURE","AMBIGUITY_DISCLOSURE","CAUSAL_UNCERTAINTY"]));
  const contradiction=snapshot.requiredFindings.find(item=>item.obligationType==="CONTRADICTION_DISCLOSURE")!;
  expect(contradiction.allowedNumericLiterals).toContain("8");expect(contradiction.allowedNumericLiterals).not.toContain("14");
 });
 it.each([
  ["wrong property",{propertyId:"other-property"}], ["wrong proposition",{propositionId:"other-proposition"}],
  ["wrong version row",{versionRowId:"other-version"}], ["wrong version number",{versionNumber:2}],
  ["wrong publication",{publishedState:"DRAFT"}], ["changed cutoff",{cutoff:"2026-09-28T18:04:00.000Z"}],
  ["changed fingerprint",{sourceFingerprint:"0".repeat(64)}],
 ])("fails closed for %s",async(_label,patch)=>{
  const exact=await selector();
  expect(()=>buildGovernedPhysicsSnapshot(governedPhysicsFixture(),{...exact,...patch} as GovernedPhysicsSelector,d2Prompt)).toThrow("snapshot rejected");
 });
 it.each(["property","proposition","publication","missing evidence","changed truth","later correction","duplicate evidence","invalid timestamp"])("rejects reload storage drift: %s",async(change)=>{
  const exact=await selector(),entries=governedPhysicsFixture(),entry=entries[0];
  if(change==="property")entry.classifications[0].propertyId="other";
  if(change==="proposition")entry.classifications[0].propositionId="other";
  if(change==="publication")entry.versions[0].governanceState="DRAFT";
  if(change==="missing evidence")entry.classifications=[];
  if(change==="changed truth")entry.classifications[0].sourceTruth={kind:"NUMBER",value:99};
  if(change==="later correction")entry.classifications[4].classifiedAt="2026-09-29T00:00:00.000Z";
  if(change==="duplicate evidence")entry.classifications.push(entry.classifications[0]);
  if(change==="invalid timestamp")entry.classifications[0].classifiedAt="bad-date";
  expect(()=>buildGovernedPhysicsSnapshot(entries,exact,d2Prompt)).toThrow("snapshot rejected");
 });
 it("rejects missing support even with an independently recomputed fingerprint",async()=>{
  const context=await inspection();
  mocks.registry.mockResolvedValue(governedPhysicsFixture().map(entry=>({...entry,classifications:entry.classifications.filter(item=>item.relation!=="SUPPORTS")})));
  const incomplete=await inspection();
  expect(incomplete.evidencePackageComplete).toBe(false);
  await expect(reloadGovernedPhysicsSnapshot(incomplete,d2Prompt)).rejects.toThrow("inspection selector");
  await expect(reloadGovernedPhysicsSnapshot(context,d2Prompt)).rejects.toThrow("fingerprint changed");
 });
 it("does not expose canonical retrieval or selector mutation to the model",()=>{
  expect(atlasToolDefinitions.map(tool=>tool.name)).not.toContain("retrieve_governed_physics_snapshot");
  const definition=atlasToolDefinitions.find(tool=>tool.name==="get_house_physics")!;
  expect(Object.keys(definition.parameters.properties)).toEqual(["query","as_of"]);
 });
 it("rejects a changed property or cutoff/fingerprint before reload",async()=>{
  const context=await inspection();
  expect(()=>governedPhysicsSelectorFromInspection({...context,propertyId:"other"},d2Property)).toThrow("selector");
  expect(()=>governedPhysicsSelectorFromInspection({...context,sourceCutoff:"invalid"},d2Property)).toThrow("selector");
  expect(()=>governedPhysicsSelectorFromInspection({...context,sourceFingerprint:null},d2Property)).toThrow("selector");
  expect(()=>governedPhysicsSelectorFromInspection({...context,publishedPhysics:{length:1}},d2Property)).toThrow("selector");
  expect(()=>governedPhysicsSelectorFromInspection({...context,resolvedPropositionId:""},d2Property)).toThrow("selector");
  const frozen=governedPhysicsSelectorFromInspection(context,d2Property);
  expect(Object.isFrozen(frozen)).toBe(true);
 });
 it("ignores inspection claims and derives the reasoning graph only from independent registry data",async()=>{
  const context=await inspection();
  const poisoned={...context,claims:[{id:"physics-evidence:invented",kind:"EVIDENCE",data:{sourceTruth:{kind:"NUMBER",value:999}}}]};
  const snapshot=await reloadGovernedPhysicsSnapshot(poisoned,d2Prompt);
  expect(snapshot.canonicalClaims).toHaveLength(7);
  expect(snapshot.canonicalClaims.some(item=>item.id==="physics-evidence:invented")).toBe(false);
 });
 it("unifies provider-preflight and hosted basis through the same canonical snapshot builder",async()=>{
  const context=await inspection(),exact=governedPhysicsSelectorFromInspection(context,d2Property);
  const hosted=governedPhysicsReasoningBasis(await reloadGovernedPhysicsSnapshot(context,d2Prompt));
  const preflight=governedPhysicsReasoningBasis(buildGovernedPhysicsSnapshot(governedPhysicsFixture(),exact,d2Prompt));
  expect(preflight).toEqual(hosted);
  expect(preflight.requiredFindings).toEqual(deriveAtlasRequiredFindings(d2Prompt,preflight.claims));
 });
 it.each(["normal","contradiction","ambiguity","causal uncertainty","missing information","corrected unknown","superseded history","numeric scope","canonical support","complete findings"])("validates local preflight reasoning behavior: %s",async(caseName)=>{
  const snapshot=await reloadGovernedPhysicsSnapshot(await inspection(),d2Prompt);
  const reasoning:any={summary:"The pattern remains bounded and uncertain.",claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"One verified observation is 12.",supportingClaimIds:[snapshot.evidence[0].claimId]},{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition warrants bounded review despite conflicting evidence.",supportingClaimIds:[snapshot.canonicalClaims[1].id]}],requiredFindings:snapshot.requiredFindings.map(item=>({obligationId:item.obligationId,kind:item.allowedClaimKinds[0],epistemicStatus:item.requiredEpistemicStatus,supportIds:[item.eligibleSupportIds[0]],statement:item.obligationType==="CONTRADICTION_DISCLOSURE"?"The counterexample contradicts and weakens the pattern.":item.obligationType==="AMBIGUITY_DISCLOSURE"?"The corrected evidence is ambiguous and unknown.":"Whether staff performance caused the pattern is not established."})),limitations:["Independent observations and causality are not established."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
  if(caseName==="contradiction")reasoning.requiredFindings=reasoning.requiredFindings.filter((item:any)=>!item.obligationId.startsWith("CONTRADICTION_DISCLOSURE"));
  if(caseName==="ambiguity")reasoning.requiredFindings=reasoning.requiredFindings.filter((item:any)=>!item.obligationId.startsWith("AMBIGUITY_DISCLOSURE"));
  if(caseName==="causal uncertainty")reasoning.requiredFindings=reasoning.requiredFindings.filter((item:any)=>!item.obligationId.startsWith("CAUSAL_UNCERTAINTY"));
  if(caseName==="missing information")reasoning.claims.push({kind:"MISSING_INFORMATION",epistemicStatus:"UNKNOWN",statement:"Observation independence is unknown.",supportingClaimIds:[snapshot.canonicalClaims[1].id]});
  if(caseName==="corrected unknown")reasoning.claims.push({kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The corrected evidence establishes a current result.",supportingClaimIds:[snapshot.evidence[4].claimId]});
  if(caseName==="superseded history")reasoning.claims.push({kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The superseded evidence establishes a current result.",supportingClaimIds:[snapshot.evidence[3].claimId]});
  if(caseName==="numeric scope")reasoning.requiredFindings.find((item:any)=>item.obligationId.startsWith("CONTRADICTION_DISCLOSURE")).statement="The contradiction measured 14.";
  if(caseName==="canonical support")reasoning.requiredFindings[0].supportIds=["physics-evidence:invented"];
  const validate=()=>validateAtlasGovernedReasoning(reasoning,snapshot.canonicalClaims,snapshot.requiredFindings);
  if(["normal","missing information","complete findings"].includes(caseName))expect(validate).not.toThrow();else expect(validate).toThrow();
 });
 it("leaves normal discovery and C2 time-T projection unchanged",async()=>{
  expect((await executeAtlasTool("get_house_physics",{query:"Comparable night pace",as_of:null},"owner") as any).propositions).toHaveLength(1);
  const entries=governedPhysicsFixture();
  const historical=projectAtlasPhysicsRegistry(entries,{mode:"REPLAY",cutoff:"2026-09-28T18:04:00.000Z"});
  expect(historical.propositions[0].evidenceHistory).toHaveLength(4);
  expect(historical.propositions[0].evidenceHistory[3]).toMatchObject({active:true,provenanceState:"ACTIVE"});
 });
});
