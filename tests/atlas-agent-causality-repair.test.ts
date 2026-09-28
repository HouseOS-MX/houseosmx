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
  executeAtlasTool:mocks.executeTool,
}));

import {runAtlasTurn} from "@/server/atlas-agent";
import {POST} from "@/app/api/atlas/route";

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
const repairedAnswer={summary:"The verified result is below the governed threshold; its cause is not established.",claims:[...baseClaims,{kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[propositionId,evidenceId]}],limitations:["No governed evidence establishes staff causality."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const invalidT2Answer={summary:"The result remains established.",claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The current C2 test pace is established.",supportingClaimIds:[correctionId]},{kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[propositionId,correctionId]}],limitations:[],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const repairedT2Answer={summary:"The current operational value is not established; the governed proposition remains published.",claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed threshold is 20.",supportingClaimIds:[propositionId]},{kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"The prior value is superseded and the current operational value is ambiguous and unknown.",supportingClaimIds:[correctionId]},{kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[propositionId,correctionId]}],limitations:["The prior value remains historical only."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};

function providerResponse(output:unknown[]){return new Response(JSON.stringify({id:crypto.randomUUID(),output}),{status:200,headers:{"content-type":"application/json"}})}
function toolCall(asOf="2026-09-21T12:00:00Z"){return providerResponse([{type:"function_call",name:"get_house_physics",arguments:JSON.stringify({query:"C2-HOSTED-ACCEPTANCE",as_of:asOf}),call_id:"call-physics"}])}
function structured(value:unknown){return providerResponse([{type:"message",content:[{type:"output_text",text:JSON.stringify(value)}]}])}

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
    vi.stubGlobal("fetch",provider);

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}});

    expect(result.repair).toEqual({attempted:true,category:"CAUSALITY_CONTRACT",passed:true});
    expect(result.provenance?.causality).toBe("NOT_ESTABLISHED");
    expect(result.answer).toContain("Whether staff performance caused the result is not established.");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
    expect(mocks.logTool).toHaveBeenCalledTimes(1);

    const repairRequest=JSON.parse(String(provider.mock.calls[2][1]?.body));
    expect(repairRequest.tools).toEqual([]);
    expect(repairRequest).not.toHaveProperty("tool_choice");
    expect(repairRequest.input).toContainEqual(expect.objectContaining({type:"function_call_output",call_id:"call-physics"}));
    expect(repairRequest.input).toContainEqual(expect.objectContaining({role:"developer",content:expect.stringContaining("Atlas claim 4 asserts unsupported causality.")}));
    expect(repairRequest.input[0]).toEqual({role:"user",content:prompt});
  });

  it("fails closed after the single repair remains causally invalid",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalidAnswer)).mockResolvedValueOnce(structured(invalidAnswer));
    vi.stubGlobal("fetch",provider);

    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}})).rejects.toThrow("unsupported causality");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
    expect(mocks.logTool).toHaveBeenCalledTimes(1);
  });

  it("does not repair a non-causality validation defect",async()=>{
    const unknownClaim={...repairedAnswer,claims:[{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"Known.",supportingClaimIds:["invented"]}]};
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(unknownClaim));
    vi.stubGlobal("fetch",provider);

    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}})).rejects.toThrow("unknown claim ID");
    expect(provider).toHaveBeenCalledTimes(2);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  });

  it("rejects a tool call from the tool-disabled repair",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalidAnswer)).mockResolvedValueOnce(providerResponse([{type:"function_call",name:"get_house_physics",arguments:"{}",call_id:"forbidden"}]));
    vi.stubGlobal("fetch",provider);

    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}})).rejects.toThrow("repair attempted a tool call");
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  });

  it("does not persist an assistant message before repaired reasoning passes validation",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(toolCall()).mockResolvedValueOnce(structured(invalidAnswer)).mockResolvedValueOnce(structured(invalidAnswer));
    vi.stubGlobal("fetch",provider);

    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-c2",message:prompt})}));

    expect(response.status).toBe(500);
    expect(mocks.appendMessage).toHaveBeenCalledTimes(1);
    expect(mocks.appendMessage).toHaveBeenCalledWith("owner","thread-c2","user",prompt,expect.any(Object));
    expect(mocks.appendMessage).not.toHaveBeenCalledWith("owner","thread-c2","assistant",expect.anything(),expect.anything());
  });

  it("repairs one T2 epistemic-contract defect with the identical bounded basis and no second tool call",async()=>{
    mocks.listMessages.mockResolvedValue([{role:"user",content:t2Prompt}]);
    mocks.executeTool.mockResolvedValue(t2Projection);
    const provider=vi.fn().mockResolvedValueOnce(toolCall("2026-09-23T12:00:00Z")).mockResolvedValueOnce(structured(invalidT2Answer)).mockResolvedValueOnce(structured(repairedT2Answer));
    vi.stubGlobal("fetch",provider);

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
    expect(repairRequest.input).toContainEqual(expect.objectContaining({type:"function_call_output",call_id:"call-physics",output:expect.stringContaining("44920678-4867-4be3-9156-34f0016bccd9")}));
    expect(repairRequest.input).toContainEqual(expect.objectContaining({role:"developer",content:expect.stringContaining("identical evidence, governed Physics, replay cutoff and reasoning mode")}));
    expect(repairRequest.input[0]).toEqual({role:"user",content:t2Prompt});
  });

  it("fails closed after the single epistemic repair remains invalid",async()=>{
    mocks.listMessages.mockResolvedValue([{role:"user",content:t2Prompt}]);
    mocks.executeTool.mockResolvedValue(t2Projection);
    const provider=vi.fn().mockResolvedValueOnce(toolCall("2026-09-23T12:00:00Z")).mockResolvedValueOnce(structured(invalidT2Answer)).mockResolvedValueOnce(structured(invalidT2Answer));
    vi.stubGlobal("fetch",provider);

    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-c2",screen:{}})).rejects.toThrow("unknown evidence");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  });

  it("does not persist a T2 assistant message before epistemic repair validation passes",async()=>{
    mocks.listMessages.mockResolvedValue([{role:"user",content:t2Prompt}]);
    mocks.executeTool.mockResolvedValue(t2Projection);
    const provider=vi.fn().mockResolvedValueOnce(toolCall("2026-09-23T12:00:00Z")).mockResolvedValueOnce(structured(invalidT2Answer)).mockResolvedValueOnce(structured(invalidT2Answer));
    vi.stubGlobal("fetch",provider);

    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-c2",message:t2Prompt})}));

    expect(response.status).toBe(500);
    expect(mocks.appendMessage).toHaveBeenCalledTimes(1);
    expect(mocks.appendMessage).not.toHaveBeenCalledWith("owner","thread-c2","assistant",expect.anything(),expect.anything());
  });
});
