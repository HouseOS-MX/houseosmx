import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));

const mocks=vi.hoisted(()=>({getKey:vi.fn(),listMessages:vi.fn(),listMemories:vi.fn(),logTool:vi.fn(),executeTool:vi.fn()}));
vi.mock("@/server/atlas-openai",()=>({getAtlasOpenAIKey:mocks.getKey}));
vi.mock("@/server/atlas-store",()=>({listAtlasMessages:mocks.listMessages,listAtlasMemories:mocks.listMemories,logAtlasTool:mocks.logTool}));
vi.mock("@/server/atlas-tools",()=>({
 atlasReplayToolDefinitions:[{type:"function",name:"get_house_physics",parameters:{type:"object",properties:{},additionalProperties:false}}],
 atlasToolDefinitions:[
  {type:"function",name:"get_house_physics",parameters:{type:"object",properties:{},additionalProperties:false}},
  {type:"function",name:"inspect_learning_candidate_context",parameters:{type:"object",properties:{},additionalProperties:false}},
  {type:"function",name:"get_house_state",parameters:{type:"object",properties:{},additionalProperties:false}},
 ],
 atlasLearningCandidatePersistenceToolDefinitions:[{type:"function",name:"propose_physics_learning_candidate",parameters:{type:"object",properties:{},additionalProperties:false}}],
 executeAtlasTool:mocks.executeTool,
}));

import {ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS,ATLAS_REPAIR_MAX_OUTPUT_TOKENS,runAtlasTurn} from "@/server/atlas-agent";
import {deriveAtlasClaimSupportEligibility,deriveAtlasRequiredFindings,type AtlasBoundedClaim,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";

function response(output:unknown[]){return new Response(JSON.stringify({id:crypto.randomUUID(),status:"completed",output}),{status:200,headers:{"content-type":"application/json"}})}
function call(name:string,id:string,args:Record<string,unknown>={}){return response([{type:"function_call",name,arguments:JSON.stringify(args),call_id:id}])}
function answer(text:string){return response([{type:"message",content:[{type:"output_text",text}]}])}
function structured(value:unknown){return answer(JSON.stringify(value))}
function requestBodies(provider:ReturnType<typeof vi.fn>){return provider.mock.calls.map(call=>JSON.parse(String(call[1]?.body)) as Record<string,any>)}
function findingOutput(finding:AtlasRequiredFinding){
 const statement=finding.obligationType==="CONTRADICTION_DISCLOSURE"?"A governed counterexample contradicts and weakens the possible pattern.":finding.obligationType==="AMBIGUITY_DISCLOSURE"?"A governed observation is ambiguous, so the pattern remains uncertain.":"Whether staff performance caused the pattern is not established.";
 const supportId=finding.obligationType==="CAUSAL_UNCERTAINTY"?(finding.canonicalSupportIds.find(id=>id.startsWith("physics:"))||finding.canonicalSupportIds[0]):finding.canonicalSupportIds[0];
 return{obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],statement,epistemicStatus:finding.requiredEpistemicStatus,supportIds:[supportId]};
}

beforeEach(()=>{
 vi.restoreAllMocks();
 mocks.getKey.mockResolvedValue("test-key");
 mocks.listMemories.mockResolvedValue([]);
 mocks.logTool.mockResolvedValue(undefined);
 mocks.executeTool.mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?{matchStatus:"MATCHED",persistenceEligible:true,sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"source-d2",publishedPhysics:[{propositionId:"physics-d2"}],openCandidates:[],evidencePolicy:{privateMemoryAllowed:false}}:{created:true,candidate:{id:"candidate-d2",reviewState:"PROPOSED"},message:"This has not changed House Physics."});
});

describe("Atlas D2 conversational gate",()=>{
 it("keeps the proposal tool absent for the exact negated hosted-failure prompt",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"user",content:"Are we learning something here about the published House Physics ‘Comparable night pace’, and what argues against that conclusion? Do not save, submit, persist, record, create, or propose a Learning Candidate."}]);
  const provider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-1",{query:"Comparable night pace",target_proposition_id:null,target_version_id:null})).mockResolvedValueOnce(answer("The governed evidence supports analysis, but nothing was saved."));
  vi.stubGlobal("fetch",provider);

  const result=await runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.answer).toContain("nothing was saved");
  expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  expect(mocks.executeTool).toHaveBeenCalledWith("inspect_learning_candidate_context",expect.any(Object),"gm-d2",expect.objectContaining({learningCandidate:expect.objectContaining({explicitPersistenceIntent:false,contextInspected:false,governedContextPersistenceEligible:false,canPropose:true})}));
  const bodies=requestBodies(provider);
  expect(bodies[0].tools.map((tool:any)=>tool.name)).toEqual(["inspect_learning_candidate_context"]);
  expect(bodies[0].tool_choice).toBe("required");
  expect(bodies[1].tools.map((tool:any)=>tool.name)).not.toContain("propose_physics_learning_candidate");
  expect(bodies[1].instructions).toContain("Ordinary analysis must never persist a candidate");
  const inspectionOutput=bodies[1].input.find((item:any)=>item.type==="function_call_output");
  expect(JSON.parse(inspectionOutput.output)).toEqual({data:expect.objectContaining({matchStatus:"MATCHED"})});
  expect(inspectionOutput.output).not.toContain("claimId");
  expect(inspectionOutput.output).not.toContain("tool:inspect-1");
 });

 it("requires inspection before exposing exactly one persistence attempt for explicit intent",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"user",content:"Save this as a Learning Candidate for review."}]);
  const provider=vi.fn()
   .mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-1",{query:"candidate",target_proposition_id:null,target_version_id:null}))
   .mockResolvedValueOnce(call("propose_physics_learning_candidate","propose-1",{proposed_action:"NEW"}))
   .mockResolvedValueOnce(answer("Candidate candidate-d2 is proposed for review. This has not changed House Physics."));
  vi.stubGlobal("fetch",provider);

  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.answer).toContain("has not changed House Physics");
  expect(mocks.executeTool).toHaveBeenNthCalledWith(1,"inspect_learning_candidate_context",expect.any(Object),"owner-d2",expect.objectContaining({learningCandidate:expect.objectContaining({contextInspected:false,explicitPersistenceIntent:true})}));
  expect(mocks.executeTool).toHaveBeenNthCalledWith(2,"propose_physics_learning_candidate",expect.any(Object),"owner-d2",expect.objectContaining({learningCandidate:expect.objectContaining({contextInspected:true,governedContextPersistenceEligible:true,explicitPersistenceIntent:true,canPropose:true,actor:{id:"owner-d2",name:"Owner",role:"Owner"}})}));
  const bodies=requestBodies(provider);
  expect(bodies[0].tools.map((tool:any)=>tool.name)).toEqual(["inspect_learning_candidate_context"]);
  expect(bodies[1].tools.map((tool:any)=>tool.name)).toEqual(["propose_physics_learning_candidate"]);
  expect(bodies[0].tool_choice).toBe("required");
  expect(bodies[1].tool_choice).toBe("required");
  expect(bodies[2].tools.map((tool:any)=>tool.name)).not.toContain("propose_physics_learning_candidate");
 });

 it("does not expose persistence after an explicit save request when governed context is incomplete",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"user",content:"Save this as a Learning Candidate."}]);
  mocks.executeTool.mockResolvedValueOnce({matchStatus:"NO_MATCH",persistenceEligible:false,sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"empty-source",publishedPhysics:[]});
  const provider=vi.fn()
   .mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-1",{query:"candidate",target_proposition_id:null,target_version_id:null}))
   .mockResolvedValueOnce(answer("I don't have enough governed evidence to propose this Learning Candidate yet."));
  vi.stubGlobal("fetch",provider);

  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.answer).toContain("enough governed evidence");
  expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  const bodies=requestBodies(provider);
  expect(bodies[0].tools.map((tool:any)=>tool.name)).toEqual(["inspect_learning_candidate_context"]);
  expect(bodies[1].tools.map((tool:any)=>tool.name)).not.toContain("propose_physics_learning_candidate");
 });

 it("passes a denied authenticated authority decision to the persistence boundary",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"user",content:"Propose this as a Learning Candidate."}]);
  mocks.executeTool.mockImplementation(async(name:string,_args:unknown,_owner:string,context:any)=>{
   if(name==="inspect_learning_candidate_context")return{matchStatus:"MATCHED",persistenceEligible:true,sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"source-d2",publishedPhysics:[{propositionId:"physics-d2"}]};
   if(!context.learningCandidate.canPropose)throw new Error("Permission required: PHYSICS_PROPOSE.");
   return{};
  });
  const provider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-1")).mockResolvedValueOnce(call("propose_physics_learning_candidate","propose-1")).mockResolvedValueOnce(answer("I cannot persist that candidate because PHYSICS_PROPOSE authority is required."));
  vi.stubGlobal("fetch",provider);

  const result=await runAtlasTurn({owner:{id:"reception-d2",displayName:"Reception",role:"Reception"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:false});

  expect(result.answer).toContain("PHYSICS_PROPOSE");
  expect(mocks.executeTool).toHaveBeenCalledTimes(2);
  expect(mocks.logTool).toHaveBeenCalledWith("reception-d2","thread-d2","propose_physics_learning_candidate",expect.any(Object),expect.stringContaining("Permission required"));
 expect(provider).toHaveBeenCalledTimes(3);
 });

 it("repairs the exact negated D2 analysis from one frozen canonical basis with no persistence tool",async()=>{
  const prompt="Are we learning something here about the published House Physics ‘Comparable night pace’, and what argues against that conclusion? Analyze the repeated pattern, supporting evidence, contradiction, ambiguity, missing information, counterexamples, plausible alternative explanations, confounders or bias, whether the observations are truly independent, and the causal boundary. Do not save, submit, persist, record, create, or propose a Learning Candidate. Do not take action.";
  const proposition="physics:prop-d2:v1",support1="physics-evidence:support-1",support2="physics-evidence:support-2",contradiction="physics-evidence:contradict-1",ambiguity="physics-evidence:ambiguous-1";
  const claims=[
   {id:proposition,kind:"PROPOSITION",data:{id:"version-d2",propositionId:"prop-d2",version:1,statement:"Comparable verified low-pace nights warrant bounded review.",causalConclusion:false}},
   {id:support1,kind:"EVIDENCE",data:{id:"support-1",propositionId:"prop-d2",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:12}}},
   {id:support2,kind:"EVIDENCE",data:{id:"support-2",propositionId:"prop-d2",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:14}}},
   {id:contradiction,kind:"EVIDENCE",data:{id:"contradict-1",propositionId:"prop-d2",propositionVersion:1,relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:28}}},
   {id:ambiguity,kind:"EVIDENCE",data:{id:"ambiguous-1",propositionId:"prop-d2",propositionVersion:1,relation:"AMBIGUOUS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false,sourceTruth:{kind:"UNKNOWN"}}},
  ];
  const inspection={propertyId:"8335835769864192",matchStatus:"MATCHED",resolvedPropositionId:"prop-d2",resolvedVersionId:"version-d2",evidencePackageComplete:true,persistenceEligible:true,sourceCutoff:"2026-09-27T20:09:00.000Z",sourceFingerprint:"frozen-source-d2",causalityAllowed:["NON_CAUSAL","NOT_ESTABLISHED"],independencePolicy:"Independence is not established.",claims};
  const projection={propertyId:"8335835769864192",claims:[{id:"physics-scope:current:2026-09-27T20:09:00.000Z",kind:"SCOPE",data:{mode:"CURRENT",asOf:"2026-09-27T20:09:00.000Z"}},...claims]};
  mocks.listMessages.mockResolvedValue([{role:"user",content:prompt}]);
  mocks.executeTool.mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?inspection:projection);
  const causalUncertainty={kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the observations is not established.",supportingClaimIds:[proposition,support1]};
  const required=deriveAtlasRequiredFindings(prompt,projection.claims as AtlasBoundedClaim[]);
  const hidden={summary:"The repeated observations support bounded review.",claims:[
   {kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition warrants bounded review.",supportingClaimIds:[proposition]},
   {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Two observations support the possible pattern.",supportingClaimIds:[support1,support2]},causalUncertainty,
  ],requiredFindings:required.filter(item=>item.obligationType==="CAUSAL_UNCERTAINTY").map(findingOutput),limitations:["Observation independence is not established."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
  const corrected={...hidden,summary:"Support exists, while contradiction and ambiguity leave the pattern unsettled.",claims:[...hidden.claims,
   {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"A governed counterexample contradicts and weakens the possible pattern.",supportingClaimIds:[contradiction]},
   {kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"Another governed observation is ambiguous, so the pattern remains uncertain.",supportingClaimIds:[ambiguity]},
  ],requiredFindings:required.map(findingOutput)};
  const provider=vi.fn()
   .mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-provider-id",{query:"Comparable night pace",target_proposition_id:null,target_version_id:null}))
   .mockResolvedValueOnce(call("get_house_physics","physics-provider-id",{query:"Comparable night pace",as_of:null}))
   .mockResolvedValueOnce(structured(hidden))
   .mockResolvedValueOnce(structured(corrected));
  vi.stubGlobal("fetch",provider);

  const result=await runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.repair).toEqual({attempted:true,category:"CONFLICT_DISCLOSURE",passed:true});
  expect(mocks.executeTool.mock.calls.map(call=>call[0])).toEqual(["inspect_learning_candidate_context","get_house_physics"]);
  expect(provider).toHaveBeenCalledTimes(4);
  const bodies=requestBodies(provider),repair=bodies[3],basis=String(repair.input[0].content);
  const inspectionOutput=JSON.parse(bodies[1].input.find((item:any)=>item.type==="function_call_output").output).data;
  const physicsOutput=JSON.parse(bodies[2].input.filter((item:any)=>item.type==="function_call_output").at(-1).output).data;
  expect(inspectionOutput).not.toHaveProperty("publishedPhysics");
  expect(physicsOutput).not.toHaveProperty("propositions");
  expect(physicsOutput.claims.map((claim:any)=>claim.id)).toEqual(["physics-scope:current:2026-09-27T20:09:00.000Z"]);
  expect(physicsOutput.canonicalClaimIds).toEqual(["physics-scope:current:2026-09-27T20:09:00.000Z",proposition,support1,support2,contradiction,ambiguity]);
  expect(inspectionOutput.causalDisclosureObligation).toMatchObject({obligation:"CAUSAL_UNCERTAINTY_REQUIRED",causality:"NOT_ESTABLISHED"});
  expect(physicsOutput.causalDisclosureObligation).toEqual(inspectionOutput.causalDisclosureObligation);
  expect(bodies.flatMap(body=>(body.tools||[]).map((tool:any)=>tool.name))).not.toContain("propose_physics_learning_candidate");
  expect(repair.tools).toEqual([]);
  expect(repair.input).toHaveLength(1);
  expect(basis).toContain('"propertyId":"8335835769864192"');
  expect(basis).toContain('"cutoff":"2026-09-27T20:09:00.000Z"');
  expect(basis).toContain('"sourceFingerprint":"frozen-source-d2"');
  expect(basis).toContain('"propositionId":"prop-d2"');
  expect(basis).toContain('"versionId":"version-d2"');
  for(const id of[proposition,support1,support2,contradiction,ambiguity])expect(basis).toContain(id);
  expect(basis).not.toContain("inspect-provider-id");
  expect(basis).not.toContain("physics-provider-id");
  expect(result.answer).toContain("counterexample contradicts");
  expect(result.answer).toContain("observation is ambiguous");
 });

 it("accepts a compact worst-case D2 response over the corrected seven-claim canonical graph with margin",async()=>{
  const prompt="Analyze the governed Comparable night pace pattern, including support, contradiction, ambiguity, missing information, counterexamples, alternatives, confounders, independence, causality, and a recommendation. Do not persist a Learning Candidate or take action.";
  const proposition="physics:prop-max:v2",support1="physics-evidence:support-max-1",support2="physics-evidence:support-max-2",contradiction="physics-evidence:contradict-max",activeAmbiguity="physics-evidence:ambiguity-current",historicalAmbiguity="physics-evidence:ambiguity-history";
  const claims=[
   {id:proposition,kind:"PROPOSITION",data:{id:"version-max",propositionId:"prop-max",version:2,statement:"Comparable verified low-pace nights warrant review.",causalConclusion:false}},
   {id:support1,kind:"EVIDENCE",data:{id:"support-max-1",propositionId:"prop-max",propositionVersion:2,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:12}}},
   {id:support2,kind:"EVIDENCE",data:{id:"support-max-2",propositionId:"prop-max",propositionVersion:2,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:14}}},
   {id:contradiction,kind:"EVIDENCE",data:{id:"contradict-max",propositionId:"prop-max",propositionVersion:2,relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:28}}},
   {id:activeAmbiguity,kind:"EVIDENCE",data:{id:"ambiguity-current",propositionId:"prop-max",propositionVersion:2,relation:"AMBIGUOUS",active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false,sourceTruth:{kind:"UNKNOWN"}}},
   {id:historicalAmbiguity,kind:"EVIDENCE",data:{id:"ambiguity-history",propositionId:"prop-max",propositionVersion:2,relation:"AMBIGUOUS",active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false,sourceTruth:{kind:"NUMBER",value:10}}},
  ];
  const claimSupportEligibility=deriveAtlasClaimSupportEligibility(claims);
  const scope={id:"physics-scope:current:2026-09-28T12:00:00.000Z",kind:"SCOPE",data:{mode:"CURRENT",asOf:"2026-09-28T12:00:00.000Z"}};
  const inspection={propertyId:"8335835769864192",matchStatus:"MATCHED",resolvedPropositionId:"prop-max",resolvedVersionId:"version-max",evidencePackageComplete:true,persistenceEligible:true,sourceCutoff:"2026-09-28T12:00:00.000Z",sourceFingerprint:"maximum-d2",causalityAllowed:["NON_CAUSAL","NOT_ESTABLISHED"],independencePolicy:"Independence is not established.",claims,claimSupportEligibility};
  const projection={propertyId:"8335835769864192",claims:[scope,...claims],claimSupportEligibility};
  const compact={summary:"Governed support exists, but contradiction and ambiguity keep the pattern unsettled.",claims:[
   {kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition warrants bounded review.",supportingClaimIds:[proposition]},
   {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Two governed observations support the pattern.",supportingClaimIds:[support1,support2]},
   {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"One governed counterexample contradicts and weakens the pattern.",supportingClaimIds:[contradiction]},
   {kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"One active correction remains ambiguous.",supportingClaimIds:[activeAmbiguity]},
   {kind:"UNCERTAINTY",epistemicStatus:"HISTORICAL",statement:"A previous ambiguous observation remains historical.",supportingClaimIds:[historicalAmbiguity]},
   {kind:"MISSING_INFORMATION",epistemicStatus:"UNKNOWN",statement:"The evidence does not establish complete operational context.",supportingClaimIds:[proposition]},
   {kind:"INFERENCE",epistemicStatus:"BOUNDED_INFERENCE",statement:"Alternative explanations remain plausible.",supportingClaimIds:[proposition,support1,contradiction]},
   {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Confounders and selection bias are not established.",supportingClaimIds:[proposition,support1,support2]},
   {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Observation independence is not established.",supportingClaimIds:[support1,support2]},
   {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the pattern is not established.",supportingClaimIds:[proposition,support1]},
   {kind:"RECOMMENDATION",epistemicStatus:"BOUNDED_INFERENCE",statement:"Investigate comparable conditions before proposing any learning change.",supportingClaimIds:[proposition,support1,support2]},
  ],requiredFindings:deriveAtlasRequiredFindings(prompt,projection.claims as AtlasBoundedClaim[]).map(findingOutput),limitations:["Current ambiguity prevents a settled operational conclusion."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
  const serialized=JSON.stringify(compact),conservativeTokenEstimate=Math.ceil(new TextEncoder().encode(serialized).byteLength/2);
  mocks.listMessages.mockResolvedValue([{role:"user",content:prompt}]);
  mocks.executeTool.mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?inspection:projection);
  const provider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-max")).mockResolvedValueOnce(call("get_house_physics","physics-max")).mockResolvedValueOnce(structured(compact));
  vi.stubGlobal("fetch",provider);

  const result=await runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.repair).toBeUndefined();
  expect(result.provenance?.supportingBoundedClaimIds).toEqual(expect.arrayContaining([proposition,support1,support2,contradiction,activeAmbiguity,historicalAmbiguity]));
  expect(result.answer).toContain("One active correction remains ambiguous");
  expect(result.answer).toContain("previous ambiguous observation remains historical");
  expect(result.answer).toContain("Alternative explanations remain plausible");
  expect(result.answer).toContain("Confounders and selection bias are not established");
  expect(result.answer).toContain("Observation independence is not established");
  expect(result.answer).toContain("Whether staff performance caused the pattern is not established");
  expect(requestBodies(provider)[2].max_output_tokens).toBe(ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS);
  expect(JSON.stringify(requestBodies(provider)[2].input)).toContain("claimSupportEligibility");
  expect(conservativeTokenEstimate).toBeLessThanOrEqual(Math.floor(ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS*.65));
  expect(conservativeTokenEstimate).toBeLessThanOrEqual(Math.floor(ATLAS_REPAIR_MAX_OUTPUT_TOKENS*.75));
 });

 it("rejects hosted claim 5 as FACT, then repairs it from the frozen shared eligibility map",async()=>{
  const prompt="Analyze Comparable night pace with support, contradiction, the corrected ambiguity, history, and the causal boundary. Do not persist or take action.";
  const proposition="physics:d2000000-0000-4000-8000-000000000012:v1",support1="physics-evidence:d2000000-0000-4000-8000-000000000021",support2="physics-evidence:d2000000-0000-4000-8000-000000000022",contradiction="physics-evidence:d2000000-0000-4000-8000-000000000023",historical="physics-evidence:d2000000-0000-4000-8000-000000000024",correctedUnknown="physics-evidence:d2000000-0000-4000-8000-000000000025";
  const claims:AtlasBoundedClaim[]=[
   {id:proposition,kind:"PROPOSITION",data:{id:"d2000000-0000-4000-8000-000000000011",propertyId:"8335835769864192",propositionId:"d2000000-0000-4000-8000-000000000012",version:1,statement:"Comparable verified low-pace nights warrant bounded review.",causalConclusion:false}},
   {id:support1,kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000021",propertyId:"8335835769864192",propositionId:"d2000000-0000-4000-8000-000000000012",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:12}}},
   {id:support2,kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000022",propertyId:"8335835769864192",propositionId:"d2000000-0000-4000-8000-000000000012",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:14}}},
   {id:contradiction,kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000023",propertyId:"8335835769864192",propositionId:"d2000000-0000-4000-8000-000000000012",propositionVersion:1,relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:8}}},
   {id:historical,kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000024",propertyId:"8335835769864192",propositionId:"d2000000-0000-4000-8000-000000000012",propositionVersion:1,relation:"AMBIGUOUS",active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false,sourceTruth:{kind:"TEXT",value:"initially treated as comparable"}}},
   {id:correctedUnknown,kind:"EVIDENCE",data:{id:"d2000000-0000-4000-8000-000000000025",propertyId:"8335835769864192",propositionId:"d2000000-0000-4000-8000-000000000012",propositionVersion:1,relation:"AMBIGUOUS",active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false,supersedesClassificationId:"d2000000-0000-4000-8000-000000000024",sourceTruth:{kind:"UNKNOWN"}}},
  ];
  const claimSupportEligibility=deriveAtlasClaimSupportEligibility(claims),scope={id:"physics-scope:current:2026-09-28T18:05:00.000Z",kind:"SCOPE",data:{mode:"CURRENT",asOf:"2026-09-28T18:05:00.000Z"}};
  const inspection={propertyId:"8335835769864192",matchStatus:"MATCHED",resolvedPropositionId:"d2000000-0000-4000-8000-000000000012",resolvedVersionId:"d2000000-0000-4000-8000-000000000011",evidencePackageComplete:true,persistenceEligible:true,sourceCutoff:"2026-09-28T18:05:00.000Z",sourceFingerprint:"hosted-claim-5",causalityAllowed:["NON_CAUSAL","NOT_ESTABLISHED"],independencePolicy:"Independence is not established.",claims,claimSupportEligibility};
  const projection={propertyId:"8335835769864192",claims:[scope,...claims],claimSupportEligibility};
  const common=[
   {kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition warrants bounded review.",supportingClaimIds:[proposition]},
   {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Two governed observations are 12 and 14.",supportingClaimIds:[support1,support2]},
   {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"A governed counterexample of 8 contradicts the possible pattern.",supportingClaimIds:[contradiction]},
  ];
  const ending=[
   {kind:"UNCERTAINTY",epistemicStatus:"HISTORICAL",statement:"The previous ambiguous classification remains historical.",supportingClaimIds:[historical]},
   {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the pattern is not established.",supportingClaimIds:[proposition,support1]},
  ];
  const required=deriveAtlasRequiredFindings(prompt,projection.claims as AtlasBoundedClaim[]).map(findingOutput);
  const invalid={summary:"Support exists, but the governed pattern remains contested.",claims:[...common,{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The corrected observation establishes the current condition.",supportingClaimIds:[correctedUnknown]},...ending],requiredFindings:required,limitations:["The corrected source truth is unknown."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
  const corrected={...invalid,claims:[...common,{kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"The active corrected observation is ambiguous and its current truth is unknown.",supportingClaimIds:[correctedUnknown]},...ending]};
  mocks.listMessages.mockResolvedValue([{role:"user",content:prompt}]);
  mocks.executeTool.mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?inspection:projection);
  const warning=vi.spyOn(console,"warn").mockImplementation(()=>undefined);
  const provider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-claim-5")).mockResolvedValueOnce(call("get_house_physics","physics-claim-5")).mockResolvedValueOnce(structured(invalid)).mockResolvedValueOnce(structured(corrected));
  vi.stubGlobal("fetch",provider);

  const result=await runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.repair).toEqual({attempted:true,category:"EPISTEMIC_CONTRACT",passed:true});
  expect(provider).toHaveBeenCalledTimes(4);
  expect(result.answer).toContain("active corrected observation is ambiguous");
  const bodies=requestBodies(provider),initialInput=JSON.stringify(bodies[2].input),repairBasis=String(bodies[3].input[0].content);
  expect(initialInput).toContain("claimSupportEligibility");
  expect(initialInput).toContain(correctedUnknown);
  expect(repairBasis).toContain('"obligations":["NOT_CURRENT_FACT","UNCERTAINTY_REQUIRED"]');
  expect(repairBasis).toContain('"allowedUses":[{"kind":"UNCERTAINTY"');
  expect(warning.mock.calls.some(call=>call[1]?.validatorCategory==="EPISTEMIC_CONTRACT"&&/epistemic support eligibility/.test(call[1]?.diagnostic||""))).toBe(true);
 });
});
