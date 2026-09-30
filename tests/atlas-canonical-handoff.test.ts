import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
const mocks=vi.hoisted(()=>({registry:vi.fn(),messages:vi.fn(),log:vi.fn(),candidates:vi.fn()}));
vi.mock("@/server/house-physics-store",()=>({listPhysicsRegistry:mocks.registry}));
vi.mock("@/server/house-physics-learning-store",()=>({listLearningCandidates:mocks.candidates}));
vi.mock("@/server/atlas-openai",()=>({getAtlasOpenAIKey:async()=>"test-key"}));
vi.mock("@/server/atlas-store",()=>({listAtlasMessages:mocks.messages,listAtlasMemories:async()=>[{kind:"PRIVATE",content:"PRIVATE_MEMORY_NOT_CANONICAL"}],logAtlasTool:mocks.log}));
import {buildAtlasAssistantContext,findActiveFrozenCandidatePackage,runAtlasTurn} from "@/server/atlas-agent";
import {inspectLearningCandidateContext} from "@/server/atlas-learning-candidates";
import {reloadGovernedPhysicsSnapshot} from "@/server/atlas-tools";
import {d2Property,d2Proposition,d2Version,d2Cutoff,d2Prompt,governedPhysicsFixture} from "./helpers/governed-physics-fixture";

const owner={id:"fixture-owner",displayName:"Owner",role:"Owner"};
const inspectionCall=()=>new Response(JSON.stringify({id:"inspection",status:"completed",output:[{type:"function_call",name:"inspect_learning_candidate_context",call_id:"inspect-1",arguments:JSON.stringify({query:d2Prompt,target_proposition_id:null,target_version_id:null})}]}));
const structured=(answer:unknown)=>new Response(JSON.stringify({id:"reasoning",status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify(answer)}]}]}));
beforeEach(()=>{
 vi.restoreAllMocks();vi.clearAllMocks();
 mocks.registry.mockResolvedValue(governedPhysicsFixture());mocks.candidates.mockResolvedValue([]);mocks.log.mockResolvedValue(undefined);
 mocks.messages.mockResolvedValue([{role:"user",content:d2Prompt}]);
 vi.spyOn(console,"info").mockImplementation(()=>undefined);vi.spyOn(console,"warn").mockImplementation(()=>undefined);
});

describe("D2 exact hosted failure through the real canonical handoff",()=>{
 it("uses one inspection call, independently reloads, then reasons tool-free from only that snapshot",async()=>{
  const context=await inspectLearningCandidateContext({query:d2Prompt});
  const snapshot=await reloadGovernedPhysicsSnapshot(context,d2Prompt);
  const reasoning={summary:"Governed support exists, but the pattern remains uncertain.",claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"A verified observation is 12.",supportingClaimIds:[snapshot.evidence[0].claimId]},{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition warrants bounded review despite contradictory evidence.",supportingClaimIds:[snapshot.canonicalClaims[1].id]}],requiredFindings:snapshot.requiredFindings.map(item=>({obligationId:item.obligationId,kind:item.allowedClaimKinds[0],epistemicStatus:item.requiredEpistemicStatus,supportIds:[item.eligibleSupportIds[0]],statement:item.obligationType==="CONTRADICTION_DISCLOSURE"?"The counterexample contradicts and weakens the pattern.":item.obligationType==="AMBIGUITY_DISCLOSURE"?"The corrected observation remains ambiguous and unknown.":"Whether staff performance caused the pattern is not established."})),limitations:["Causality and observation independence are not established."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
  vi.clearAllMocks();
  const provider=vi.fn().mockResolvedValueOnce(inspectionCall()).mockResolvedValueOnce(structured(reasoning));vi.stubGlobal("fetch",provider);
  const result=await runAtlasTurn({owner,threadId:"thread",screen:{},canProposeLearningCandidate:true});
  expect(provider).toHaveBeenCalledTimes(2);expect(mocks.registry).toHaveBeenCalledTimes(2);
  const bodies=provider.mock.calls.map(call=>JSON.parse(String(call[1]?.body)));
  expect(bodies[0].tools.map((tool:any)=>tool.name)).toEqual(["inspect_learning_candidate_context"]);
  expect(bodies[1].tools).toEqual([]);expect(bodies[1]).not.toHaveProperty("tool_choice");
  const basis=JSON.parse(bodies[1].input[1].content.split("VALIDATED GOVERNED PHYSICS SNAPSHOT\n")[1]);
  expect(basis).toMatchObject({propertyId:d2Property,propositionId:d2Proposition,versionRowId:d2Version,versionNumber:1,cutoff:d2Cutoff,sourceFingerprint:context.sourceFingerprint});
  expect(basis.claims).toEqual(snapshot.canonicalClaims);
  expect(basis.claimSupportEligibility).toEqual(snapshot.epistemicEligibility);
  expect(bodies[1].input).toHaveLength(2);
  expect(JSON.stringify(bodies[1].input)).not.toContain("function_call_output");
  expect(JSON.stringify(bodies[1])).not.toContain("PRIVATE_MEMORY_NOT_CANONICAL");
  expect(result.learningCandidatePackage).toMatchObject({lifecycleState:"ACTIVE",targetPropositionId:d2Proposition,targetVersionId:d2Version,sourceCutoff:d2Cutoff,sourceFingerprint:context.sourceFingerprint,recommendedCandidateAction:"CHALLENGE"});
  expect(result.provenance?.evidenceClassifications).toHaveLength(5);
  expect(mocks.log.mock.calls.map(call=>call[2])).toEqual(["inspect_learning_candidate_context","retrieve_governed_physics_snapshot"]);
  expect(mocks.log.mock.calls[1][3]).not.toHaveProperty("query");

  // A clearly requested fresh analysis starts the normal canonical path, even
  // with an active package. Supersession is emitted only after validation.
  const messages:any[]=[{role:"user",content:d2Prompt},{role:"assistant",content:result.answer,context:buildAtlasAssistantContext(result)},{role:"user",content:d2Prompt}];
  mocks.messages.mockImplementation(async()=>messages);
  provider.mockResolvedValueOnce(inspectionCall()).mockResolvedValueOnce(structured(reasoning));
  const newer=await runAtlasTurn({owner,threadId:"thread",screen:{},canProposeLearningCandidate:true});
  expect(newer.learningCandidatePackage?.packageId).not.toBe(result.learningCandidatePackage!.packageId);
  expect(newer.learningCandidatePackage).toMatchObject({lifecycleState:"ACTIVE",targetPropositionId:d2Proposition,targetVersionId:d2Version});
  expect(newer.learningCandidatePackageLifecycle).toMatchObject({packageId:result.learningCandidatePackage!.packageId,state:"SUPERSEDED"});
  expect(mocks.registry).toHaveBeenCalledTimes(4);
  expect(JSON.parse(String(provider.mock.calls[2][1]?.body)).tools.map((tool:any)=>tool.name)).toEqual(["inspect_learning_candidate_context"]);
  messages.push({role:"assistant",content:newer.answer,context:buildAtlasAssistantContext(newer)});
  expect(findActiveFrozenCandidatePackage(messages,owner.id,"thread")).toEqual(newer.learningCandidatePackage);

  // A failed replacement cannot supersede the last valid analysis.
  messages.push({role:"user",content:"Run a fresh governed analysis of House Physics."});
  provider.mockResolvedValueOnce(inspectionCall()).mockResolvedValueOnce(structured({})).mockResolvedValueOnce(structured({}));
  await expect(runAtlasTurn({owner,threadId:"thread",screen:{},canProposeLearningCandidate:true})).rejects.toThrow();
  expect(findActiveFrozenCandidatePackage(messages,owner.id,"thread")).toEqual(newer.learningCandidatePackage);
  expect(mocks.registry).toHaveBeenCalledTimes(6);
  expect(mocks.candidates.mock.calls.length).toBe(3); // inspections only, no proposals
 });
 it.each(["missing proposition","wrong property","wrong version","unpublished","missing evidence","changed fingerprint","changed cutoff"])("prevents initial reasoning on %s at independent reload",async(change)=>{
  const initial=governedPhysicsFixture(),changed=governedPhysicsFixture();
  if(change==="missing proposition")changed[0].propositionId="wrong";
  if(change==="wrong property")changed[0].versions[0].propertyId="wrong";
  if(change==="wrong version")changed[0].versions[0].id="wrong";
  if(change==="unpublished")changed[0].versions[0].governanceState="DRAFT";
  if(change==="missing evidence")changed[0].classifications=[];
  if(change==="changed fingerprint")changed[0].classifications[0].sourceTruth={kind:"NUMBER",value:99};
  if(change==="changed cutoff")changed[0].classifications[4].classifiedAt="2026-09-29T00:00:00.000Z";
  mocks.registry.mockResolvedValueOnce(initial).mockResolvedValueOnce(changed);
  const provider=vi.fn().mockResolvedValueOnce(inspectionCall());vi.stubGlobal("fetch",provider);
  await expect(runAtlasTurn({owner,threadId:"thread",screen:{}})).rejects.toThrow("snapshot rejected");
  expect(provider).toHaveBeenCalledTimes(1);
  expect(mocks.log.mock.calls.at(-1)?.[4]).toContain("ERROR");
  expect(mocks.registry).toHaveBeenCalledTimes(2);
 });
 it("rejects a model attempt to rediscover or override identity after inspection",async()=>{
  const provider=vi.fn().mockResolvedValueOnce(inspectionCall()).mockResolvedValueOnce(new Response(JSON.stringify({id:"override",status:"completed",output:[{type:"function_call",name:"get_house_physics",call_id:"override",arguments:JSON.stringify({query:"different proposition",as_of:"2025-01-01T00:00:00Z",propertyId:"other",sourceFingerprint:"invented"})}]})));
  vi.stubGlobal("fetch",provider);
  await expect(runAtlasTurn({owner,threadId:"thread",screen:{}})).rejects.toThrow("was not exposed");
  expect(mocks.registry).toHaveBeenCalledTimes(2);
  expect(mocks.log.mock.calls.some(call=>call[2]==="get_house_physics"&&call[4]==="OK")).toBe(false);
 });
});
