import {asAtlasPatchProviderResponse} from "./helpers/atlas-patch-provider";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));

const mocks=vi.hoisted(()=>(
  {getKey:vi.fn(),listMessages:vi.fn(),listMemories:vi.fn(),logTool:vi.fn(),executeTool:vi.fn(),providerConfigured:vi.fn(),currentUser:vi.fn(),appendMessage:vi.fn(),createThread:vi.fn(),getThread:vi.fn(),listThreads:vi.fn()}
));
vi.mock("@/server/atlas-openai",()=>({getAtlasOpenAIKey:mocks.getKey,atlasProviderConfigured:mocks.providerConfigured}));
vi.mock("@/server/atlas-auth",()=>({currentAtlasUser:mocks.currentUser,atlasUnauthorized:()=>Response.json({ok:false},{status:401})}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:async()=>true}));
vi.mock("@/server/atlas-store",()=>({listAtlasMessages:mocks.listMessages,listAtlasMemories:mocks.listMemories,logAtlasTool:mocks.logTool,appendAtlasMessage:mocks.appendMessage,createAtlasThread:mocks.createThread,getAtlasThread:mocks.getThread,listAtlasThreads:mocks.listThreads}));
vi.mock("@/server/atlas-tools",()=>(
  {
    atlasReplayToolDefinitions:[{type:"function",name:"get_house_physics",parameters:{type:"object",properties:{}}}],
    atlasToolDefinitions:[{type:"function",name:"get_house_physics",parameters:{type:"object",properties:{}}},{type:"function",name:"inspect_learning_candidate_context",parameters:{type:"object",properties:{}}}],
    atlasLearningCandidatePersistenceToolDefinitions:[{type:"function",name:"propose_physics_learning_candidate",parameters:{type:"object",properties:{}}}],
    buildAtlasLearningCandidatePersistenceToolDefinitions:(actions:string[])=>[{type:"function",name:"propose_physics_learning_candidate",parameters:{type:"object",properties:{proposed_action:{type:"string",enum:actions}}}}],
    hasExplicitPrivateMemoryIntent:(message:string)=>/private memory|remember this for me/i.test(message),
    executeAtlasTool:mocks.executeTool,
  }
));

import {ATLAS_FINAL_RESPONSE_RESERVE_MS,ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS,ATLAS_INTERNAL_REQUEST_BUDGET_MS,ATLAS_MIN_SAFE_REPAIR_BUDGET_MS,ATLAS_PLATFORM_CEILING_MS,ATLAS_PROVIDER_RETURN_RESERVE_MS,ATLAS_REPAIR_MAX_OUTPUT_TOKENS,AtlasDeadlineError,createAtlasRequestBudget,runAtlasTurn} from "@/server/atlas-agent";
import {POST,maxDuration} from "@/app/api/atlas/route";
import {deriveAtlasRequiredFindings,type AtlasBoundedClaim,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";

const prompt="Are we learning something about Comparable night pace, and what argues against it? Do not save, submit, persist, record, create, or propose a Learning Candidate.";
const proposition="physics:prop-d2:v1",support="physics-evidence:support-1",contradiction="physics-evidence:contradict-1",ambiguity="physics-evidence:ambiguous-1";
const claims=[
  {id:proposition,kind:"PROPOSITION",data:{id:"version-d2",propositionId:"prop-d2",version:1,statement:"Comparable nights warrant bounded review.",causalConclusion:false}},
  {id:support,kind:"EVIDENCE",data:{relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:12}}},
  {id:contradiction,kind:"EVIDENCE",data:{relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:28}}},
  {id:ambiguity,kind:"EVIDENCE",data:{relation:"AMBIGUOUS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:false,sourceTruth:{kind:"UNKNOWN"}}},
];
const inspection={propertyId:"preview-property",matchStatus:"MATCHED",resolvedPropositionId:"prop-d2",resolvedVersionId:"version-d2",evidencePackageComplete:true,persistenceEligible:true,sourceCutoff:"2026-09-27T20:09:00.000Z",sourceFingerprint:"source-d2",causalityAllowed:["NON_CAUSAL","NOT_ESTABLISHED"],independencePolicy:"Not established.",publishedPhysics:[{duplicate:"omitted"}],claims};
const projection={propertyId:"preview-property",propositions:[{duplicate:"omitted"}],claims:[{id:"physics-scope:current:2026-09-27T20:09:00.000Z",kind:"SCOPE",data:{mode:"CURRENT",asOf:"2026-09-27T20:09:00.000Z"}},...claims]};
const causal={kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[proposition,support]};
function findingOutput(finding:AtlasRequiredFinding){const supportId=finding.obligationType==="CAUSAL_UNCERTAINTY"?(finding.eligibleSupportIds.find(id=>id.startsWith("physics:"))||finding.eligibleSupportIds[0]):finding.eligibleSupportIds[0];return{obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],statement:finding.obligationType==="CONTRADICTION_DISCLOSURE"?"A counterexample contradicts the pattern.":finding.obligationType==="AMBIGUITY_DISCLOSURE"?"Another observation is ambiguous and uncertain.":"Whether staff performance caused the result is not established.",epistemicStatus:finding.requiredEpistemicStatus,supportIds:[supportId]}}
const requiredFindings=deriveAtlasRequiredFindings(prompt,projection.claims as AtlasBoundedClaim[]).map(findingOutput);
const invalid={summary:"The pattern is supported.",claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The proposition applies.",supportingClaimIds:[proposition]},{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The observation is 12.",supportingClaimIds:[support]},causal],requiredFindings:[],limitations:[],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
const corrected={...invalid,requiredFindings};
const epistemicInvalid={...invalid,claims:[...invalid.claims,{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The ambiguous observation establishes the current condition.",supportingClaimIds:[ambiguity]}],requiredFindings};

function providerResponse(output:unknown[],id="resp",usage?:Record<string,number>){return new Response(JSON.stringify({id,status:"completed",output,usage}),{status:200,headers:{"content-type":"application/json"}})}
function tool(name:string,id:string){return providerResponse([{type:"function_call",name,arguments:"{}",call_id:id}],`resp-${id}`,{input_tokens:10,output_tokens:2,total_tokens:12})}
function structured(value:unknown,id:string){return providerResponse([{type:"message",content:[{type:"output_text",text:JSON.stringify(value)}]}],id,{input_tokens:100,output_tokens:50,total_tokens:150})}
function structuredText(value:string,id:string){return providerResponse([{type:"message",content:[{type:"output_text",text:value}]}],id,{input_tokens:100,output_tokens:50,total_tokens:150})}
function incomplete(value:string){return new Response(JSON.stringify({id:"resp-incomplete",status:"incomplete",incomplete_details:{reason:"max_output_tokens"},output:[{type:"message",content:[{type:"output_text",text:value}]}],usage:{input_tokens:4_414,output_tokens:3_400,total_tokens:7_814,output_tokens_details:{reasoning_tokens:900}}}),{status:200,headers:{"content-type":"application/json"}})}
function incompleteRepair(value:string){return new Response(JSON.stringify({id:"resp-repair-incomplete",status:"incomplete",incomplete_details:{reason:"max_output_tokens"},output:[{type:"message",content:[{type:"output_text",text:value}]}],usage:{input_tokens:3_464,output_tokens:2_400,total_tokens:5_864,output_tokens_details:{reasoning_tokens:500}}}),{status:200,headers:{"content-type":"application/json"}})}

beforeEach(()=>{
  vi.restoreAllMocks();vi.useRealTimers();
  mocks.getKey.mockResolvedValue("test-key");mocks.listMessages.mockResolvedValue([{role:"user",content:prompt}]);mocks.listMemories.mockResolvedValue([]);mocks.logTool.mockResolvedValue(undefined);
  mocks.executeTool.mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?inspection:projection);
  mocks.providerConfigured.mockResolvedValue(true);mocks.currentUser.mockResolvedValue({id:"owner",displayName:"Owner",role:"Owner"});mocks.getThread.mockResolvedValue({id:"thread-d2"});mocks.createThread.mockResolvedValue({id:"thread-d2"});mocks.appendMessage.mockResolvedValue({id:"message"});mocks.listThreads.mockResolvedValue([]);
  vi.spyOn(console,"warn").mockImplementation(()=>undefined);vi.spyOn(console,"info").mockImplementation(()=>undefined);
});
afterEach(()=>vi.useRealTimers());

describe("Atlas request budget",()=>{
  it("derives an eighty-five second deadline with both response reserves intact",()=>{
    const budget=createAtlasRequestBudget(1_000,"invocation-budget");
    expect(maxDuration).toBe(90);
    expect(ATLAS_PLATFORM_CEILING_MS).toBe(90_000);
    expect(ATLAS_INTERNAL_REQUEST_BUDGET_MS).toBe(85_000);
    expect(ATLAS_FINAL_RESPONSE_RESERVE_MS).toBe(5_000);
    expect(ATLAS_PROVIDER_RETURN_RESERVE_MS).toBe(1_000);
    expect(budget.deadlineAtMs).toBe(86_000);
    expect(ATLAS_MIN_SAFE_REPAIR_BUDGET_MS).toBe(20_000);
    expect(ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS).toBe(3_400);
    expect(ATLAS_REPAIR_MAX_OUTPUT_TOKENS).toBe(2_400);
  });

  it("refuses a pathological fourth call and returns a governed error instead of a platform 504",async()=>{
    let now=0;vi.spyOn(Date,"now").mockImplementation(()=>now);
    const provider=vi.fn()
      .mockImplementationOnce(async()=>{now+=3_500;return tool("inspect_learning_candidate_context","inspect")})
      .mockImplementationOnce(async()=>{now+=2_600;return tool("get_house_physics","physics")})
      .mockImplementationOnce(async()=>{now+=60_000;return structured(invalid,"initial")})
      .mockImplementationOnce(async()=>{now+=16_000;return structured(corrected,"repair")});
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-d2",message:prompt})}));
    const body=await response.json();
    expect(response.status).toBe(503);
    expect(body.code).toBe("ATLAS_REPAIR_BUDGET_UNAVAILABLE");
    expect(provider).toHaveBeenCalledTimes(3);
    expect(mocks.executeTool.mock.calls.map(call=>call[0])).toEqual(["inspect_learning_candidate_context","get_house_physics"]);
    expect(mocks.appendMessage).toHaveBeenCalledTimes(1);
    expect(mocks.appendMessage).not.toHaveBeenCalledWith("owner","thread-d2","assistant",expect.anything(),expect.anything());
  });

  it("fits the observed hosted timeline plus one bounded repair inside the new envelope",async()=>{
    let now=4_000;vi.spyOn(Date,"now").mockImplementation(()=>now);
    const provider=vi.fn()
      .mockImplementationOnce(async()=>{now+=3_883;return tool("inspect_learning_candidate_context","inspect")})
      .mockImplementationOnce(async()=>{now+=1_945;return tool("get_house_physics","physics")})
      .mockImplementationOnce(async()=>{now+=25_281;return structured(invalid,"initial")})
      .mockImplementationOnce(async()=>{now+=25_000;return structured(corrected,"repair")});
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},requestBudget:createAtlasRequestBudget(0,"invocation-observed")});
    expect(result.repair).toEqual({attempted:true,category:"CONFLICT_DISCLOSURE",passed:true});
    expect(provider).toHaveBeenCalledTimes(4);
    expect(now).toBe(60_109);
    expect(ATLAS_INTERNAL_REQUEST_BUDGET_MS-now).toBe(24_891);
  });

  it("fits a modeled 2,400-token repair inside the observed 37.145-second window",async()=>{
    let now=0;vi.spyOn(Date,"now").mockImplementation(()=>now);
    const provider=vi.fn()
      .mockImplementationOnce(async()=>{now+=2_969;return tool("inspect_learning_candidate_context","inspect")})
      .mockImplementationOnce(async()=>{now+=2_200;return tool("get_house_physics","physics")})
      .mockImplementationOnce(async()=>{now+=42_686;return structured(invalid,"initial")})
      .mockImplementationOnce(async()=>{now+=26_300;return structured(corrected,"repair")});
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},requestBudget:createAtlasRequestBudget(0,"invocation-hosted-window")});

    expect(result.repair).toEqual({attempted:true,category:"CONFLICT_DISCLOSURE",passed:true});
    expect(85_000-47_855).toBe(37_145);
    expect(85_000-now).toBe(10_845);
    expect(provider).toHaveBeenCalledTimes(4);
  });

  it("denies repair below twenty seconds for the exact UNKNOWN-as-current-FACT defect",async()=>{
    let now=0;vi.spyOn(Date,"now").mockImplementation(()=>now);
    const provider=vi.fn()
      .mockImplementationOnce(async()=>{now+=1_000;return tool("inspect_learning_candidate_context","inspect")})
      .mockImplementationOnce(async()=>{now+=1_000;return tool("get_house_physics","physics")})
      .mockImplementationOnce(async()=>{now+=64_000;return structured(epistemicInvalid,"initial-epistemic")});
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-d2",message:prompt})}));
    const body=await response.json();
    expect(response.status).toBe(503);
    expect(body.code).toBe("ATLAS_REPAIR_BUDGET_UNAVAILABLE");
    expect(provider).toHaveBeenCalledTimes(3);
    expect((console.warn as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[1]?.validatorCategory==="EPISTEMIC_CONTRACT"&&/epistemic support eligibility/.test(call[1]?.diagnostic||"")&&call[1]?.repairable===true)).toBe(true);
  });

  it("admits exactly one repair on a faster path and records bounded telemetry",async()=>{
    let now=10_000;vi.spyOn(Date,"now").mockImplementation(()=>now);
    const provider=vi.fn()
      .mockImplementationOnce(async()=>{now+=1_000;return tool("inspect_learning_candidate_context","inspect")})
      .mockImplementationOnce(async()=>{now+=1_000;return tool("get_house_physics","physics")})
      .mockImplementationOnce(async()=>{now+=5_000;return structured(invalid,"initial")})
      .mockImplementationOnce(async()=>{now+=3_000;return structured(corrected,"repair")});
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},requestBudget:createAtlasRequestBudget(10_000,"invocation-fast")});
    expect(result.repair).toEqual({attempted:true,category:"CONFLICT_DISCLOSURE",passed:true});
    expect(provider).toHaveBeenCalledTimes(4);
    const repair=JSON.parse(String(provider.mock.calls[3][1]?.body));
    expect(repair.tools).toEqual([]);expect(repair).not.toHaveProperty("tool_choice");expect(repair.max_output_tokens).toBe(2_400);expect(repair.input).toHaveLength(1);
    expect(JSON.stringify(repair.input).match(/canonicalClaims/g)).toHaveLength(1);
    expect(JSON.stringify(repair.input).match(/disclosureObligations/g)).toHaveLength(1);
    expect(JSON.stringify(repair.input).match(/claimSupportEligibility/g)).toHaveLength(1);
    expect(JSON.stringify(repair.input).match(/Are we learning something about Comparable night pace/g)).toHaveLength(1);
    expect(JSON.stringify(repair.input)).not.toMatch(/call_id|function_call_output|inspect|physics-provider|private memory|CURRENT SCREEN/i);
    const telemetry=(console.info as ReturnType<typeof vi.fn>).mock.calls.filter(call=>call[0]==="Atlas provider telemetry").map(call=>call[1]);
    expect(telemetry).toHaveLength(4);
    expect(telemetry[0]).toMatchObject({invocationId:"invocation-fast",purpose:"INSPECT_LEARNING_CONTEXT",providerRequestId:"resp-inspect",inputTokens:10,outputTokens:2,totalTokens:12,completionStatus:"COMPLETED"});
    expect(telemetry[3]).toMatchObject({purpose:"BOUNDED_REPAIR",toolCount:0,maxOutputTokens:2_400,payloadBytes:expect.any(Number),latencyMs:3_000});
    expect((console.warn as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[1]?.validatorCategory==="CONFLICT_DISCLOSURE"&&/missing required obligation (?:CONTRADICTION|AMBIGUITY)_DISCLOSURE:physics-evidence:/.test(call[1]?.diagnostic||"")&&call[1]?.repairable===true)).toBe(true);
  });

  it("uses the measured initial ceiling and fails semantic max-output truncation before parse or repair",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(tool("inspect_learning_candidate_context","inspect")).mockResolvedValueOnce(tool("get_house_physics","physics")).mockResolvedValueOnce(incomplete('{"summary":"partial","claims":['));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-d2",message:prompt})}));
    const body=await response.json();
    expect(response.status).toBe(503);
    expect(body).toMatchObject({ok:false,code:"ATLAS_PROVIDER_OUTPUT_INCOMPLETE",reason:"MAX_OUTPUT_TOKENS"});
    expect(provider).toHaveBeenCalledTimes(3);
    const initial=JSON.parse(String(provider.mock.calls[2][1]?.body));
    expect(ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS).toBe(3_400);
    expect(initial.max_output_tokens).toBe(3_400);
    expect(mocks.executeTool.mock.calls.map(call=>call[0])).toEqual(["inspect_learning_candidate_context","get_house_physics"]);
    expect(mocks.appendMessage).toHaveBeenCalledTimes(1);
    expect((console.warn as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[0]==="Atlas governed reasoning validation")).toBe(false);
    const telemetry=(console.info as ReturnType<typeof vi.fn>).mock.calls.find(call=>call[0]==="Atlas provider telemetry"&&call[1]?.purpose==="INITIAL_REASONING")?.[1];
    expect(telemetry).toMatchObject({completionStatus:"INCOMPLETE",providerSemanticStatus:"INCOMPLETE",incompleteReason:"MAX_OUTPUT_TOKENS",outputTokens:3_400,maxOutputTokens:3_400,outputTextPresent:true,parsedOutputPresent:false,messageContentTypes:["output_text"]});
  });

  it("fails closed when the single 2,400-token repair is provider-incomplete",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(tool("inspect_learning_candidate_context","inspect")).mockResolvedValueOnce(tool("get_house_physics","physics")).mockResolvedValueOnce(structured(invalid,"initial")).mockResolvedValueOnce(incompleteRepair('{"summary":"partial repair"'));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-d2",message:prompt})}));
    const body=await response.json();
    expect(response.status).toBe(503);
    expect(body).toMatchObject({ok:false,code:"ATLAS_PROVIDER_OUTPUT_INCOMPLETE",reason:"MAX_OUTPUT_TOKENS"});
    expect(provider).toHaveBeenCalledTimes(4);
    expect(mocks.appendMessage).toHaveBeenCalledTimes(1);
    expect(mocks.appendMessage).not.toHaveBeenCalledWith("owner","thread-d2","assistant",expect.anything(),expect.anything());
  });

  it.each([
    ["failed",[],"ATLAS_PROVIDER_OUTPUT_FAILED"],
    ["cancelled",[],"ATLAS_PROVIDER_OUTPUT_CANCELLED"],
    ["completed",[{type:"message",content:[{type:"refusal",refusal:"declined"}]}],"ATLAS_PROVIDER_OUTPUT_REFUSED"],
  ])("distinguishes the provider %s semantic state",async(status,output,code)=>{
    const provider=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({id:`resp-${status}`,status,output}),{status:200,headers:{"content-type":"application/json"}}));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-d2",message:prompt})}));
    const body=await response.json();
    expect(response.status).toBe(503);
    expect(body.code).toBe(code);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(mocks.executeTool).not.toHaveBeenCalled();
    expect(mocks.appendMessage).toHaveBeenCalledTimes(1);
  });

  it("does not repair completed JSON that lacks a complete object envelope",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(tool("inspect_learning_candidate_context","inspect")).mockResolvedValueOnce(tool("get_house_physics","physics")).mockResolvedValueOnce(structuredText('{"summary":"truncated","claims":[',"invalid-json"));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
    const response=await POST(new Request("https://preview.example/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId:"thread-d2",message:prompt})}));
    const body=await response.json();
    expect(response.status).toBe(500);
    expect(body).toMatchObject({ok:false,code:"ATLAS_STRUCTURED_JSON_INVALID",path:"$"});
    expect(provider).toHaveBeenCalledTimes(3);
    expect((console.warn as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[1]?.structuredCode==="ATLAS_STRUCTURED_JSON_INVALID"&&call[1]?.repairable===false)).toBe(true);
  });

  it("fails closed when invalid JSON cannot supply an immutable claim identity for a patch",async()=>{
    const provider=vi.fn().mockResolvedValueOnce(tool("inspect_learning_candidate_context","inspect")).mockResolvedValueOnce(tool("get_house_physics","physics")).mockResolvedValueOnce(structuredText('{"summary":"broken",}',"invalid-json")).mockResolvedValueOnce(structured(corrected,"repair"));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
    await expect(runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},requestBudget:createAtlasRequestBudget()})).rejects.toMatchObject({code:"ATLAS_STRUCTURED_JSON_INVALID"});
    expect(provider).toHaveBeenCalledTimes(3);
    expect((console.warn as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[1]?.structuredCode==="ATLAS_STRUCTURED_JSON_INVALID"&&call[1]?.fieldPath==="$"&&call[1]?.repairable===true)).toBe(true);
  });

  it("reports the exact schema path and patches only a defective scalar in a completed object",async()=>{
    const schemaInvalid={...corrected,summary:42};
    const provider=vi.fn().mockResolvedValueOnce(tool("inspect_learning_candidate_context","inspect")).mockResolvedValueOnce(tool("get_house_physics","physics")).mockResolvedValueOnce(structured(schemaInvalid,"invalid-schema")).mockResolvedValueOnce(structured(corrected,"repair"));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
    const result=await runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},requestBudget:createAtlasRequestBudget()});
    expect(result.repair).toEqual({attempted:true,category:"STRUCTURED_SCHEMA",passed:true});
    expect(provider).toHaveBeenCalledTimes(4);
    expect((console.warn as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[1]?.structuredCode==="ATLAS_STRUCTURED_SCHEMA_INVALID"&&call[1]?.fieldPath==="$.summary"&&call[1]?.repairable===true)).toBe(true);
  });

  it("aborts a provider overrun before the internal deadline",async()=>{
    vi.useFakeTimers();vi.setSystemTime(0);
    const provider=vi.fn((_url:unknown,init?:RequestInit)=>new Promise<Response>((_resolve,reject)=>{
      init?.signal?.addEventListener("abort",()=>reject(new DOMException("Aborted","AbortError")),{once:true});
    }));
    vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
    const budget={invocationId:"invocation-abort",startedAtMs:0,deadlineAtMs:2_500,finalResponseReserveMs:5_000};
    const pending=runAtlasTurn({owner:{id:"owner",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},requestBudget:budget});
    for(let i=0;i<8;i++)await Promise.resolve();
    expect(provider).toHaveBeenCalledTimes(1);
    const rejected=expect(pending).rejects.toMatchObject({code:"ATLAS_PROVIDER_TIME_BUDGET_EXCEEDED"} satisfies Partial<AtlasDeadlineError>);
    await vi.advanceTimersByTimeAsync(1_500);
    await rejected;
    expect((console.info as ReturnType<typeof vi.fn>).mock.calls.some(call=>call[1]?.completionStatus==="ABORTED"&&call[1]?.abortReason==="PROVIDER_BUDGET_EXCEEDED")).toBe(true);
  });
});
