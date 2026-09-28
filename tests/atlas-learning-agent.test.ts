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

import {runAtlasTurn} from "@/server/atlas-agent";

function response(output:unknown[]){return new Response(JSON.stringify({id:crypto.randomUUID(),output}),{status:200,headers:{"content-type":"application/json"}})}
function call(name:string,id:string,args:Record<string,unknown>={}){return response([{type:"function_call",name,arguments:JSON.stringify(args),call_id:id}])}
function answer(text:string){return response([{type:"message",content:[{type:"output_text",text}]}])}
function requestBodies(provider:ReturnType<typeof vi.fn>){return provider.mock.calls.map(call=>JSON.parse(String(call[1]?.body)) as Record<string,any>)}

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
});
