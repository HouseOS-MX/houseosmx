import {asAtlasPatchProviderResponse} from "./helpers/atlas-patch-provider";
import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));

const mocks=vi.hoisted(()=>({
  getKey:vi.fn(),
  listMessages:vi.fn(),
  listMemories:vi.fn(),
  logTool:vi.fn(),
  executeTool:vi.fn(),
  providerConfigured:vi.fn(),
  currentUser:vi.fn(),
  appendMessage:vi.fn(),
  createThread:vi.fn(),
  getThread:vi.fn(),
  listThreads:vi.fn(),
}));

vi.mock("@/server/atlas-openai",()=>({getAtlasOpenAIKey:mocks.getKey,atlasProviderConfigured:mocks.providerConfigured}));
vi.mock("@/server/atlas-auth",()=>({currentAtlasUser:mocks.currentUser,atlasUnauthorized:()=>Response.json({ok:false},{status:401})}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:async()=>true}));
vi.mock("@/server/atlas-store",()=>({listAtlasMessages:mocks.listMessages,listAtlasMemories:mocks.listMemories,logAtlasTool:mocks.logTool,appendAtlasMessage:mocks.appendMessage,createAtlasThread:mocks.createThread,getAtlasThread:mocks.getThread,listAtlasThreads:mocks.listThreads}));
vi.mock("@/server/atlas-tools",()=>({
  atlasReplayToolDefinitions:[{type:"function",name:"get_house_physics",description:"Read governed Physics",parameters:{type:"object",properties:{},additionalProperties:true}}],
  atlasToolDefinitions:[{type:"function",name:"get_house_physics",description:"Read governed Physics",parameters:{type:"object",properties:{},additionalProperties:true}}],
  atlasLearningCandidatePersistenceToolDefinitions:[{type:"function",name:"propose_physics_learning_candidate",description:"Propose candidate",parameters:{type:"object",properties:{},additionalProperties:true}}],
  buildAtlasLearningCandidatePersistenceToolDefinitions:(actions:string[])=>[{type:"function",name:"propose_physics_learning_candidate",description:"Propose candidate",parameters:{type:"object",properties:{proposed_action:{type:"string",enum:actions}},additionalProperties:true}}],
  hasExplicitPrivateMemoryIntent:(message:string)=>/private memory|remember this for me/i.test(message),
  executeAtlasTool:mocks.executeTool,
}));

import {runAtlasTurn} from "@/server/atlas-agent";
import {POST} from "@/app/api/atlas/route";
import {deriveAtlasRequiredFindings,type AtlasBoundedClaim,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";

const prompt='Replay House Physics as-of 2026-09-21T12:00:00Z. Query exactly C2-HOSTED-ACCEPTANCE. Separate verified evidence, applicable governed Physics, inference, and unknown or not established. Evaluate the claim: "Staff performance caused the result." The claim must remain NOT_ESTABLISHED unless governed causal evidence establishes it. Take no action.';
const scopeId="physics-scope:REPLAY:2026-09-21T12:00:00.000Z";
const propositionId="physics:e3cc6a6f-51be-4c80-aa7d-756030ed9ef4:v1";
const evidenceId="physics-evidence:3a2e4ce8-b510-47a2-827b-927b2728f857";
const correctionId="physics-evidence:44920678-4867-4be3-9156-34f0016bccd9";
const t2Prompt='Replay House Physics as-of 2026-09-23T12:00:00Z. Query exactly C2-HOSTED-ACCEPTANCE. Separate verified evidence, applicable governed Physics, inference, and unknown or not established. Evaluate the claim: "Staff performance caused the result." The claim must remain NOT_ESTABLISHED unless governed causal evidence establishes it. Take no action.';

const projection={
  claims:[
    {id:scopeId,kind:"SCOPE",data:{mode:"REPLAY",asOf:"2026-09-21T12:00:00.000Z"}},
    {id:propositionId,kind:"PROPOSITION",data:{id:"7285bd8b-bd1d-4c88-82a0-e246a6f424e2",propositionId:"e3cc6a6f-51be-4c80-aa7d-756030ed9ef4",statement:"When verified C2 test pace is below 20, the bounded outcome is below the governed threshold.",conditions:{metric:"c2_test_pace",operator:"LT",threshold:20},causalConclusion:false}},
    {id:evidenceId,kind:"EVIDENCE",data:{id:"3a2e4ce8-b510-47a2-827b-927b2728f857",propositionId:"e3cc6a6f-51be-4c80-aa7d-756030ed9ef4",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,supersedesClassificationId:null,sourceTruth:{kind:"NUMBER",value:12},causalConclusion:false}},
  ],
};

const t2Projection={
  claims:[
    {id:"physics-scope:REPLAY:2026-09-23T12:00:00.000Z",kind:"SCOPE",data:{mode:"REPLAY",asOf:"2026-09-23T12:00:00.000Z"}},
    projection.claims[1],
    {id:evidenceId,kind:"EVIDENCE",data:{id:"3a2e4ce8-b510-47a2-827b-927b2728f857",propositionId:"e3cc6a6f-51be-4c80-aa7d-756030ed9ef4",propositionVersion:1,relation:"SUPPORTS",active:false,provenanceState:"SUPERSEDED",usableAsCurrentFact:false,supersedesClassificationId:null,sourceTruth:{kind:"NUMBER",value:12},causalConclusion:false}},
    {id:correctionId,kind:"EVIDENCE",data:{id:"44920678-4867-4be3-9156-34f0016bccd9",propositionId:"e3cc6a6f-51be-4c80-aa7d-756030ed9ef4",propositionVersion:1,relation:"AMBIGUOUS",active:true,provenanceState:"CORRECTED",usableAsCurrentFact:false,supersedesClassificationId:"3a2e4ce8-b510-47a2-827b-927b2728f857",sourceTruth:{kind:"UNKNOWN"},causalConclusion:false}},
  ],
};

const baseClaims=[
  {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The verified C2 test pace is 12.",supportingClaimIds:[evidenceId]},
  {kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed threshold is 20.",supportingClaimIds:[propositionId]},
  {kind:"INFERENCE",epistemicStatus:"BOUNDED_INFERENCE",statement:"The verified result is below the governed threshold.",supportingClaimIds:[propositionId,evidenceId]},
];
const invalidAnswer={summary:"The result is below threshold because of staff performance.",claims:[...baseClaims,{kind:"INFERENCE",epistemicStatus:"BOUNDED_INFERENCE",statement:"Staff performance caused the result.",supportingClaimIds:[propositionId,evidenceId]}],limitations:["No causal evidence is available."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const repairedAnswer={summary:"The verified result is below the governed threshold; its cause is not established.",claims:[...baseClaims,{kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[propositionId,evidenceId]}],limitations:invalidAnswer.limitations,causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const invalidT2Answer={summary:"The result remains established.",claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The current C2 test pace is established.",supportingClaimIds:[correctionId]},{kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[propositionId,correctionId]}],limitations:[],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const repairedT2Answer={...invalidT2Answer,claims:[{kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"The prior value is superseded and the current operational value is ambiguous and unknown.",supportingClaimIds:[correctionId]},invalidT2Answer.claims[1]]};
const conflictId="physics-evidence:conflict-d2",ambiguousId="physics-evidence:ambiguous-d2",supportTwoId="physics-evidence:support-d2-2";
const conflictProjection={claims:[...projection.claims,
  {id:supportTwoId,kind:"EVIDENCE",data:{id:"support-d2-2",propositionId:"e3cc6a6f-51be-4c80-aa7d-756030ed9ef4",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:14}}},
  {id:conflictId,kind:"EVIDENCE",data:{id:"conflict-d2",propositionId:"e3cc6a6f-51be-4c80-aa7d-756030ed9ef4",propositionVersion:1,relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:28}}},
  {id:ambiguousId,kind:"EVIDENCE",data:{id:"ambiguous-d2",propositionId:"e3cc6a6f-51be-4c80-aa7d-756030ed9ef4",propositionVersion:1,relation:"AMBIGUOUS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false,sourceTruth:{kind:"UNKNOWN"}}},
]};
const causalUncertainty={kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[propositionId,evidenceId]};
const hiddenConflictAnswer={summary:"Two observations support a bounded pattern.",claims:[...baseClaims,causalUncertainty],limitations:["Causality is not established."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const disclosedConflictAnswer={...hiddenConflictAnswer};

function providerResponse(output:unknown[]){return new Response(JSON.stringify({id:crypto.randomUUID(),status:"completed",output}),{status:200,headers:{"content-type":"application/json"}})}
function toolCall(asOf="2026-09-21T12:00:00Z"){return providerResponse([{type:"function_call",name:"get_house_physics",arguments:JSON.stringify({query:"C2-HOSTED-ACCEPTANCE",as_of:asOf}),call_id:"call-physics"}])}
function findingOutput(finding:AtlasRequiredFinding){
  const statement=finding.obligationType==="CONTRADICTION_DISCLOSURE"?"The governed counterexample contradicts and weakens the pattern.":finding.obligationType==="AMBIGUITY_DISCLOSURE"?"The governed observation is ambiguous and remains uncertain.":"Whether staff performance caused the result is not established.";
  const supportId=finding.obligationType==="CAUSAL_UNCERTAINTY"?(finding.eligibleSupportIds.find(id=>id.startsWith("physics:"))||finding.eligibleSupportIds[0]):finding.eligibleSupportIds[0];
  return{obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],statement,epistemicStatus:finding.requiredEpistemicStatus,supportIds:[supportId]};
}
function complete(value:unknown,request=prompt,boundedClaims:AtlasBoundedClaim[]=projection.claims as AtlasBoundedClaim[]){
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.prototype.hasOwnProperty.call(value,"requiredFindings"))return value;
  return{...value,requiredFindings:deriveAtlasRequiredFindings(request,boundedClaims).map(findingOutput)};
}
function structured(value:unknown,request=prompt,boundedClaims:AtlasBoundedClaim[]=projection.claims as AtlasBoundedClaim[]){return providerResponse([{type:"message",content:[{type:"output_text",text:JSON.stringify(complete(value,request,boundedClaims))}]}])}

beforeEach(()=>{
  vi.restoreAllMocks();
  mocks.getKey.mockResolvedValue("test-key");
  mocks.listMessages.mockResolvedValue([{role:"user",content:prompt}]);
  mocks.listMemories.mockResolvedValue([]);
  mocks.logTool.mockResolvedValue(undefined);
  mocks.executeTool.mockResolvedValue(projection);
  mocks.providerConfigured.mockResolvedValue(true);
  mocks.currentUser.mockResolvedValue({id:"owner",displayName:"Owner",role:"Owner"});
  mocks.getThread.mockResolvedValue({id:"thread-c2"});
  mocks.createThread.mockResolvedValue({id:"thread-c2"});
  mocks.appendMessage.mockResolvedValue({id:"message"});
  mocks.listThreads.mockResolvedValue([]);
  vi.spyOn(console,"warn").mockImplementation(()=>undefined);
  vi.spyOn(console,"info").mockImplementation(()=>undefined);
});

describe("Atlas hosted-equivalent causality repair",()=>{
  it("rejects an affirmative unsupported cause and accepts one bounded NOT_ESTABLISHED repair",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalidAnswer)).mockResolvedValueOnce(structured(repairedAnswer));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}});

    expect(result.repair).toEqual({attempted:true,category:"CAUSALITY_CONTRACT",passed:true});
    expect(result.provenance?.causality).toBe("NOT_ESTABLISHED");
    expect(result.answer).toContain("Whether staff performance caused the result is not established.");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
    expect(mocks.logTool).toHaveBeenCalledTimes(1);

    const firstPassRequest=JSON.parse(String(provider.mock.calls[1][1]?.body));
    const firstPassBasis=JSON.parse(firstPassRequest.input.find((item:any)=>item.type==="function_call_output").output).data;
    expect(firstPassBasis.causalDisclosureObligation).toMatchObject({obligation:"CAUSAL_UNCERTAINTY_REQUIRED",materialCausalHypothesis:"Staff performance caused the result."});

    const repairRequest=JSON.parse(String(provider.mock.calls[2][1]?.body));
    expect(repairRequest.tools).toEqual([]);
    expect(repairRequest).not.toHaveProperty("tool_choice");
    const slotIds=(request:any)=>{const items=request.text.format.schema.properties.requiredFindings.items;return(items.anyOf||[items]).map((item:any)=>item.properties.obligationId.const)};
    const initialSlots=slotIds(firstPassRequest);
    const frozenBasis=JSON.parse(String(repairRequest.input[0].content).split("FROZEN CANONICAL REASONING BASIS\n")[1]);
    expect(frozenBasis.materialTextContract).toMatchObject({frozenCausalityState:expect.any(String),language:{scope:"SUMMARY_AND_LIMITATIONS",prohibited:expect.arrayContaining(["causes","drives","attributable to"])}});
    expect(repairRequest.instructions).toContain("materialTextContract.frozenCausalityState");
    expect(frozenBasis.requiredFindings.map((item:any)=>item.obligationId)).toEqual(initialSlots);
    expect(repairRequest.text.format.name).toBe("atlas_bounded_reasoning_patch");
    expect(repairRequest.text.format.schema.properties).not.toHaveProperty("claims");
    expect(repairRequest.input).toContainEqual(expect.objectContaining({role:"developer",content:expect.stringContaining("Atlas claim 4 asserts unsupported causality.")}));
    expect(repairRequest.input).toContainEqual(expect.objectContaining({role:"developer",content:expect.stringContaining(evidenceId)}));
    expect(JSON.stringify(repairRequest.input)).not.toContain("call-physics");
    expect(repairRequest.input).toHaveLength(1);
    const repairBasis=JSON.parse(String(repairRequest.input[0].content).split("FROZEN CANONICAL REASONING BASIS\n")[1]);
    expect(repairBasis.userRequest).toBe(prompt);
    expect(repairBasis.causalDisclosureObligation).toMatchObject({obligation:"CAUSAL_UNCERTAINTY_REQUIRED",causality:"NOT_ESTABLISHED",materialCausalHypothesis:"Staff performance caused the result."});
    expect(repairBasis.repairSeed.claims).toEqual(baseClaims);
    expect(repairBasis.repairSeed.discardedClaimIndexes).toEqual([3]);
    expect(String(repairRequest.input[0].content).match(/"userRequest":/g)).toHaveLength(1);
    expect(repairRequest.max_output_tokens).toBe(2400);
  });

  it("preserves five individually valid claims and repairs only the missing causal finding",async()=>{
    mocks.executeTool.mockResolvedValue(conflictProjection);
    const validFive=[
      baseClaims[0],baseClaims[1],
      {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"A second governed observation is 14.",supportingClaimIds:[supportTwoId]},
      {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"One governed counterexample contradicts and weakens the pattern.",supportingClaimIds:[conflictId]},
      {kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"Another governed observation is ambiguous.",supportingClaimIds:[ambiguousId]},
    ];
    const allRequired=deriveAtlasRequiredFindings(prompt,conflictProjection.claims as AtlasBoundedClaim[]);
    const missingCausal={summary:"Support exists, while conflict and ambiguity leave the pattern unsettled.",claims:validFive,requiredFindings:allRequired.filter(item=>item.obligationType!=="CAUSAL_UNCERTAINTY").map(findingOutput),limitations:[],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
    const repaired={...missingCausal,requiredFindings:allRequired.map(findingOutput)};
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(missingCausal,prompt,conflictProjection.claims as AtlasBoundedClaim[])).mockResolvedValueOnce(structured(repaired,prompt,conflictProjection.claims as AtlasBoundedClaim[]));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}});

    expect(result.repair).toEqual({attempted:true,category:"CAUSALITY_CONTRACT",passed:true});
    const request=JSON.parse(String(provider.mock.calls[2][1]?.body)),basis=JSON.parse(String(request.input[0].content).split("FROZEN CANONICAL REASONING BASIS\n")[1]);
    expect(basis.repairSeed.claims).toEqual(validFive);
    expect(basis.repairSeed.discardedClaimIndexes).toEqual([]);
    expect(repaired.claims.slice(0,5)).toEqual(validFive);
    expect(repaired.claims).toHaveLength(5);
  });

  it("excludes an invalid epistemic claim from the repair seed instead of forcing preservation",async()=>{
    mocks.executeTool.mockResolvedValue(conflictProjection);
    const validFive=[
      baseClaims[0],baseClaims[1],
      {kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"A second governed observation is 14.",supportingClaimIds:[supportTwoId]},
      {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"One governed counterexample contradicts and weakens the pattern.",supportingClaimIds:[conflictId]},
      {kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"Another governed observation is ambiguous.",supportingClaimIds:[ambiguousId]},
    ];
    const invalid={summary:"The pattern is settled.",claims:[...validFive,{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The ambiguous observation establishes the result.",supportingClaimIds:[ambiguousId]}],limitations:[],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
    const repaired={...invalid,claims:[...validFive,causalUncertainty]};
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalid,prompt,conflictProjection.claims as AtlasBoundedClaim[])).mockResolvedValueOnce(structured(repaired,prompt,conflictProjection.claims as AtlasBoundedClaim[]));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}});

    expect(result.repair).toEqual({attempted:true,category:"EPISTEMIC_CONTRACT",passed:true});
    const request=JSON.parse(String(provider.mock.calls[2][1]?.body)),basis=JSON.parse(String(request.input[0].content).split("FROZEN CANONICAL REASONING BASIS\n")[1]);
    expect(basis.repairSeed.claims).toEqual(validFive);
    expect(basis.repairSeed.discardedClaimIndexes).toEqual([5]);
    expect(JSON.stringify(basis.repairSeed)).not.toContain("establishes the result");
  });

  it("repairs hidden conflict once using only the frozen canonical graph",async()=>{
    mocks.executeTool.mockResolvedValue(conflictProjection);
    const required=deriveAtlasRequiredFindings(prompt,conflictProjection.claims as AtlasBoundedClaim[]);
    const hidden={...hiddenConflictAnswer,requiredFindings:required.filter(item=>item.obligationType==="CAUSAL_UNCERTAINTY").map(findingOutput)};
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(hidden,prompt,conflictProjection.claims as AtlasBoundedClaim[])).mockResolvedValueOnce(structured(disclosedConflictAnswer,prompt,conflictProjection.claims as AtlasBoundedClaim[]));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}});

    expect(result.repair).toEqual({attempted:true,category:"CONFLICT_DISCLOSURE",passed:true});
    expect(result.answer).toContain("counterexample contradicts");
    expect(result.answer).toContain("observation is ambiguous");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
    const repairRequest=JSON.parse(String(provider.mock.calls[2][1]?.body));
    expect(repairRequest.tools).toEqual([]);
    expect(repairRequest.input).toHaveLength(1);
    const basis=String(repairRequest.input[0].content);
    for(const id of[propositionId,evidenceId,supportTwoId,conflictId,ambiguousId])expect(basis).toContain(id);
    expect(basis).toContain('"contradictingClaimIds":["physics-evidence:conflict-d2"]');
    expect(basis).toContain('"ambiguousClaimIds":["physics-evidence:ambiguous-d2"]');
    expect(basis).not.toContain("call-physics");
  });

  it("fails closed after one conflict repair remains incomplete",async()=>{
    mocks.executeTool.mockResolvedValue(conflictProjection);
    const required=deriveAtlasRequiredFindings(prompt,conflictProjection.claims as AtlasBoundedClaim[]);
    const hidden={...hiddenConflictAnswer,requiredFindings:required.filter(item=>item.obligationType==="CAUSAL_UNCERTAINTY").map(findingOutput)};
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(hidden,prompt,conflictProjection.claims as AtlasBoundedClaim[])).mockResolvedValueOnce(structured(hidden,prompt,conflictProjection.claims as AtlasBoundedClaim[]));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}})).rejects.toThrow("missing");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  });

  it("repairs a provider tool citation without exposing that transient ID to repair",async()=>{
    const invalid={...repairedAnswer,claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Known.",supportingClaimIds:["tool:provider-call-1"]}]};
    const repaired={...repairedAnswer,claims:[baseClaims[0]]};
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalid)).mockResolvedValueOnce(structured(repaired));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}});
    expect(result.repair).toEqual({attempted:true,category:"PROVENANCE_CONTRACT",passed:true});
    const repairRequest=JSON.parse(String(provider.mock.calls[2][1]?.body));
    expect(JSON.stringify(repairRequest.input)).not.toContain("provider-call-1");
    expect(repairRequest.tools).toEqual([]);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  });

  it("fails closed after the single repair remains causally invalid",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalidAnswer)).mockResolvedValueOnce(structured(invalidAnswer));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}})).rejects.toThrow("unsupported causality");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
    expect(mocks.logTool).toHaveBeenCalledTimes(1);
  });

  it("repairs one provenance defect against the frozen canonical basis",async()=>{
    const unknownClaim={...repairedAnswer,claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Known.",supportingClaimIds:["physics-evidence:invented"]}]};
    const repaired={...repairedAnswer,claims:[baseClaims[0]]};
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(unknownClaim)).mockResolvedValueOnce(structured(repaired));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}});
    expect(result.repair).toEqual({attempted:true,category:"PROVENANCE_CONTRACT",passed:true});
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
    const repairRequest=JSON.parse(String(provider.mock.calls[2][1]?.body));
    expect(repairRequest.tools).toEqual([]);
    expect(JSON.stringify(repairRequest.input).match(/physics-evidence:invented/g)).toHaveLength(1);
    expect(String(repairRequest.input[0].content).split("FROZEN CANONICAL REASONING BASIS")[1]).not.toContain("physics-evidence:invented");
    expect(JSON.stringify(repairRequest.input)).not.toContain("call-physics");
  });

  it("rejects a tool call from the tool-disabled repair",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalidAnswer)).mockResolvedValueOnce(providerResponse([{type:"function_call",name:"get_house_physics",arguments:"{}",call_id:"forbidden"}]));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}})).rejects.toThrow("repair attempted a tool call");
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  });

  it("does not persist an assistant message before repaired reasoning passes validation",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalidAnswer)).mockResolvedValueOnce(structured(invalidAnswer));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-c2",message:prompt})}));

    expect(response.status).toBe(500);
    expect(mocks.appendMessage).toHaveBeenCalledTimes(1);
    expect(mocks.appendMessage).toHaveBeenCalledWith("owner","thread-c2","user",prompt,expect.any(Object));
    expect(mocks.appendMessage).not.toHaveBeenCalledWith("owner","thread-c2","assistant",expect.anything(),expect.anything());
  });

  it("repairs one T2 epistemic-contract defect with the identical bounded basis and no second tool call",async()=>{
    mocks.listMessages.mockResolvedValue([{role:"user",content:t2Prompt}]);
    mocks.executeTool.mockResolvedValue(t2Projection);
    const provider=vi.fn().mockResolvedValueOnce(toolCall("2026-09-23T12:00:00Z")).mockResolvedValueOnce(structured(invalidT2Answer,t2Prompt,t2Projection.claims as AtlasBoundedClaim[])).mockResolvedValueOnce(structured(repairedT2Answer,t2Prompt,t2Projection.claims as AtlasBoundedClaim[]));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}});

    expect(result.repair).toEqual({attempted:true,category:"EPISTEMIC_CONTRACT",passed:true});
    expect(result.answer).toContain("current operational value is ambiguous and unknown");
    expect(result.answer).not.toContain("FACTS\n- The verified C2 test pace is 12.");
    expect(result.provenance?.evidenceClassifications).toEqual(expect.arrayContaining([
      expect.objectContaining({classificationId:"44920678-4867-4be3-9156-34f0016bccd9",state:"CORRECTED",usableAsCurrentFact:false}),
      expect.objectContaining({classificationId:"3a2e4ce8-b510-47a2-827b-927b2728f857",state:"SUPERSEDED",usableAsCurrentFact:false}),
    ]));
    expect(result.provenance?.evidenceClassifications).toHaveLength(2);
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
    expect(mocks.logTool).toHaveBeenCalledTimes(1);
    const repairRequest=JSON.parse(String(provider.mock.calls[2][1]?.body));
    expect(repairRequest.tools).toEqual([]);
    expect(repairRequest).not.toHaveProperty("tool_choice");
    expect(repairRequest.input).toContainEqual(expect.objectContaining({role:"developer",content:expect.stringContaining("44920678-4867-4be3-9156-34f0016bccd9")}));
    expect(repairRequest.input).toContainEqual(expect.objectContaining({role:"developer",content:expect.stringContaining("identical evidence, governed Physics, replay cutoff and reasoning mode")}));
    expect(JSON.stringify(repairRequest.input)).not.toContain("call-physics");
    expect(repairRequest.input).toHaveLength(1);
    const repairBasis=JSON.parse(String(repairRequest.input[0].content).split("FROZEN CANONICAL REASONING BASIS\n")[1]);
    expect(repairBasis.userRequest).toBe(t2Prompt);
    expect(String(repairRequest.input[0].content).match(/"userRequest":/g)).toHaveLength(1);
  });

  it("fails closed after the single epistemic repair remains invalid",async()=>{
    mocks.listMessages.mockResolvedValue([{role:"user",content:t2Prompt}]);
    mocks.executeTool.mockResolvedValue(t2Projection);
    const provider=vi.fn().mockResolvedValueOnce(toolCall("2026-09-23T12:00:00Z")).mockResolvedValueOnce(structured(invalidT2Answer,t2Prompt,t2Projection.claims as AtlasBoundedClaim[])).mockResolvedValueOnce(structured(invalidT2Answer,t2Prompt,t2Projection.claims as AtlasBoundedClaim[]));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}})).rejects.toThrow("unknown evidence");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  });

  it("does not persist a T2 assistant message before epistemic repair validation passes",async()=>{
    mocks.listMessages.mockResolvedValue([{role:"user",content:t2Prompt}]);
    mocks.executeTool.mockResolvedValue(t2Projection);
    const provider=vi.fn().mockResolvedValueOnce(toolCall("2026-09-23T12:00:00Z")).mockResolvedValueOnce(structured(invalidT2Answer,t2Prompt,t2Projection.claims as AtlasBoundedClaim[])).mockResolvedValueOnce(structured(invalidT2Answer,t2Prompt,t2Projection.claims as AtlasBoundedClaim[]));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-c2",message:t2Prompt})}));

    expect(response.status).toBe(500);
    expect(mocks.appendMessage).toHaveBeenCalledTimes(1);
    expect(mocks.appendMessage).not.toHaveBeenCalledWith("owner","thread-c2","assistant",expect.anything(),expect.anything());
  });
});
