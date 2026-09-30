import {atlasSnapshotDouble} from "./helpers/atlas-snapshot-double";
import {asAtlasPatchProviderResponse} from "./helpers/atlas-patch-provider";
import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));

const mocks=vi.hoisted(()=>({getKey:vi.fn(),listMessages:vi.fn(),listMemories:vi.fn(),logTool:vi.fn(),executeTool:vi.fn(),reloadSnapshot:vi.fn()}));
vi.mock("@/server/atlas-openai",()=>({getAtlasOpenAIKey:mocks.getKey}));
vi.mock("@/server/atlas-store",()=>({listAtlasMessages:mocks.listMessages,listAtlasMemories:mocks.listMemories,logAtlasTool:mocks.logTool}));
vi.mock("@/server/atlas-tools",()=>({
 atlasReplayToolDefinitions:[{type:"function",name:"get_house_physics",parameters:{type:"object",properties:{},additionalProperties:false}}],
 atlasToolDefinitions:[
  {type:"function",name:"get_house_physics",parameters:{type:"object",properties:{},additionalProperties:false}},
  {type:"function",name:"inspect_learning_candidate_context",parameters:{type:"object",properties:{},additionalProperties:false}},
  {type:"function",name:"get_house_state",parameters:{type:"object",properties:{},additionalProperties:false}},
  {type:"function",name:"save_private_memory",parameters:{type:"object",properties:{},additionalProperties:false}},
 ],
 atlasLearningCandidatePersistenceToolDefinitions:[{type:"function",name:"propose_physics_learning_candidate",parameters:{type:"object",properties:{},additionalProperties:false}}],
 buildAtlasLearningCandidatePersistenceToolDefinitions:(actions:string[])=>[{type:"function",name:"propose_physics_learning_candidate",parameters:{type:"object",properties:{proposed_action:{type:"string",enum:actions}},additionalProperties:false}}],
 hasExplicitPrivateMemoryIntent:(message:string)=>/private memory|remember this for me/i.test(message),
 executeAtlasTool:mocks.executeTool,
 reloadGovernedPhysicsSnapshot:mocks.reloadSnapshot,
}));

import {ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS,ATLAS_REPAIR_MAX_OUTPUT_TOKENS,assertAtlasRepairPreservesSeed,buildAtlasAssistantContext,findActiveFrozenCandidatePackage,prepareAtlasRepairSeed,runAtlasTurn} from "@/server/atlas-agent";
import {deriveAtlasClaimSupportEligibility,deriveAtlasRequiredFindings,type AtlasBoundedClaim,type AtlasRequiredFinding} from "@/domain/atlas-physics-reasoning";

function response(output:unknown[]){return new Response(JSON.stringify({id:crypto.randomUUID(),status:"completed",output}),{status:200,headers:{"content-type":"application/json"}})}
function call(name:string,id:string,args:Record<string,unknown>={}){return response([{type:"function_call",name,arguments:JSON.stringify(args),call_id:id}])}
function answer(text:string){return response([{type:"message",content:[{type:"output_text",text}]}])}
function structured(value:unknown){return answer(JSON.stringify(value))}
function requestBodies(provider:ReturnType<typeof vi.fn>){return provider.mock.calls.map(call=>JSON.parse(String(call[1]?.body)) as Record<string,any>)}
function findingOutput(finding:AtlasRequiredFinding){
 const statement=finding.obligationType==="CONTRADICTION_DISCLOSURE"?"A governed counterexample contradicts and weakens the possible pattern.":finding.obligationType==="AMBIGUITY_DISCLOSURE"?"A governed observation is ambiguous, so the pattern remains uncertain.":"Whether staff performance caused the pattern is not established.";
 const supportId=finding.obligationType==="CAUSAL_UNCERTAINTY"?(finding.eligibleSupportIds.find(id=>id.startsWith("physics:"))||finding.eligibleSupportIds[0]):finding.eligibleSupportIds[0];
 return{obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],statement,epistemicStatus:finding.requiredEpistemicStatus,supportIds:[supportId]};
}
const frozenPackage=(action="CHALLENGE",actor={id:"owner-d2",role:"Owner"},patch:Record<string,unknown>={})=>({packageId:"package-d2",ownerUserId:actor.id,threadId:"thread-d2",createdAt:"2026-09-25T00:01:00Z",lifecycleState:"ACTIVE",propertyId:"8335835769864192",targetPropositionId:"physics-d2",targetVersionId:"version-d2",recommendedCandidateAction:action,allowedCandidateActions:["REVISE","CHALLENGE","RETIRE","NO_CHANGE"],supportingEvidenceClassificationIds:["support-1"],contradictingEvidenceClassificationIds:["contradict-1"],ambiguousEvidenceClassificationIds:["ambiguous-1"],missingInformation:["Independence is not established."],counterexampleReview:"Contradiction retained.",alternativeExplanations:["Other conditions may explain the observation."],confounders:["Staffing context is unknown."],biasReview:"Bias remains bounded.",independenceReview:"Independence is not established.",causalState:"NOT_ESTABLISHED",sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"source-d2",requiredFindingsFulfilled:["contradiction","ambiguity","causality"],proposerActorId:actor.id,proposerRole:actor.role,...patch});

beforeEach(()=>{
 vi.restoreAllMocks();
 mocks.getKey.mockResolvedValue("test-key");
 mocks.reloadSnapshot.mockImplementation(async(context:Record<string,unknown>,request:string)=>atlasSnapshotDouble(context,request));
 mocks.listMemories.mockResolvedValue([]);
 mocks.logTool.mockResolvedValue(undefined);
 mocks.executeTool.mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?{propertyId:"8335835769864192",matchStatus:"MATCHED",resolvedPropositionId:"physics-d2",resolvedVersionId:"version-d2",evidencePackageComplete:true,persistenceEligible:true,sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"source-d2",publishedPhysics:[{propositionId:"physics-d2",evidence:[{classificationId:"support-1",relation:"SUPPORTS"},{classificationId:"contradict-1",relation:"CONTRADICTS"},{classificationId:"ambiguous-1",relation:"AMBIGUOUS"}]}],openCandidates:[],evidencePolicy:{privateMemoryAllowed:false}}:{created:true,candidate:{id:"candidate-d2",reviewState:"PROPOSED"},message:"This has not changed House Physics."});
});

describe("Atlas D2 conversational gate",()=>{
 it("keeps bounded repair surgical across claims, summary, limitations, and support",()=>{
  const support={id:"physics:repair:v1",kind:"PROPOSITION" as const,data:{propositionId:"repair",version:1,statement:"Bounded."}};
  const claim={kind:"GOVERNED_PHYSICS" as const,epistemicStatus:"ESTABLISHED" as const,statement:"The governed proposition remains bounded.",supportingClaimIds:[support.id]};
  const rejected={summary:"Stable summary.",claims:[claim],requiredFindings:[],limitations:["Stable limitation."],causality:"NON_CAUSAL",actionExecuted:false,operationalMutation:false,causalConclusion:false};
  const seed=prepareAtlasRepairSeed(rejected,[support],new Error("missing required obligation"))!;
  const repaired={...rejected,claims:[claim],requiredFindings:[]} as any;
  expect(()=>assertAtlasRepairPreservesSeed(seed,repaired)).not.toThrow();
  expect(()=>assertAtlasRepairPreservesSeed(seed,{...repaired,claims:[...repaired.claims,claim]})).toThrow("claim set size");
  expect(()=>assertAtlasRepairPreservesSeed(seed,{...repaired,claims:[{...claim,supportingClaimIds:["physics:other:v1"]}]})).toThrow("rewrote or removed");
  expect(()=>assertAtlasRepairPreservesSeed(seed,{...repaired,summary:"Rewritten."})).toThrow("frozen summary");
  expect(()=>assertAtlasRepairPreservesSeed(seed,{...repaired,limitations:["Rewritten."]})).toThrow("frozen limitations");
  const summarySeed=prepareAtlasRepairSeed(rejected,[support],new Error("Atlas summary contains an unsupported numeric literal 99"))!;
  expect(()=>assertAtlasRepairPreservesSeed(summarySeed,{...repaired,summary:"Corrected summary."})).not.toThrow();
 });
 it("stops before a second provider call when inspection cannot produce a reloaded snapshot",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"user",content:"Are we learning something here about the published House Physics ‘Comparable night pace’, and what argues against that conclusion? Do not save, submit, persist, record, create, or propose a Learning Candidate."}]);
  const provider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-1",{query:"Comparable night pace",target_proposition_id:null,target_version_id:null})).mockResolvedValueOnce(answer("The governed evidence supports analysis, but nothing was saved."));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

  await expect(runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true})).rejects.toThrow("Required governed snapshot is missing.");
  expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  expect(mocks.executeTool).toHaveBeenCalledWith("inspect_learning_candidate_context",expect.any(Object),"gm-d2",expect.objectContaining({learningCandidate:expect.objectContaining({explicitPersistenceIntent:false,contextInspected:false,governedContextPersistenceEligible:false,canPropose:true})}));
  const bodies=requestBodies(provider);
  expect(bodies[0].tools.map((tool:any)=>tool.name)).toEqual(["inspect_learning_candidate_context"]);
  expect(bodies[0].tool_choice).toBe("required");
  expect(bodies).toHaveLength(1);
  expect(mocks.reloadSnapshot).toHaveBeenCalledTimes(1);
 });

 it("keeps ambiguous save language non-persistent when canonical reload fails",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"user",content:"Should we save this as a Learning Candidate?"}]);
  const provider=vi.fn()
   .mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-ambiguous",{query:"Learning Candidate",target_proposition_id:null,target_version_id:null}))
   .mockResolvedValueOnce(answer("I can analyze whether it qualifies, but I have not saved a Learning Candidate."));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

  await expect(runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true})).rejects.toThrow("Required governed snapshot is missing.");
  expect(mocks.executeTool.mock.calls.map(entry=>entry[0])).toEqual(["inspect_learning_candidate_context"]);
  expect(requestBodies(provider).flatMap(body=>(body.tools||[]).map((tool:any)=>tool.name))).not.toContain("propose_physics_learning_candidate");
 });

 it("reuses a frozen analysis package and exposes exactly one narrowed persistence attempt",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"The governed analysis supports a challenge.",context:{learningCandidatePackage:frozenPackage()}},{role:"user",content:"Save this as a Learning Candidate for review.",context:{}}]);
  const provider=vi.fn()
   .mockResolvedValueOnce(call("propose_physics_learning_candidate","propose-1",{proposed_action:"CHALLENGE"}))
   .mockResolvedValueOnce(answer("Candidate candidate-d2 is proposed for review. This has not changed House Physics."));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.answer).toContain("has not changed House Physics");
  expect(mocks.executeTool).toHaveBeenCalledTimes(2);
  expect(mocks.executeTool).toHaveBeenCalledWith("propose_physics_learning_candidate",expect.objectContaining({proposed_action:"CHALLENGE"}),"owner-d2",expect.objectContaining({learningCandidate:expect.objectContaining({contextInspected:true,governedContextPersistenceEligible:true,explicitPersistenceIntent:true,canPropose:true,actor:{id:"owner-d2",name:"Owner",role:"Owner"},frozenPackage:expect.objectContaining({recommendedCandidateAction:"CHALLENGE",sourceFingerprint:"source-d2"})})}));
  const bodies=requestBodies(provider);
  expect(bodies[0].tools.map((tool:any)=>tool.name)).toEqual(["propose_physics_learning_candidate"]);
  expect(bodies[0].tools[0].parameters.properties.proposed_action.enum).toEqual(["CHALLENGE"]);
  expect(bodies[0].tool_choice).toBe("required");
  expect(bodies[1].tools).toEqual([]);
  expect(JSON.stringify(bodies[0].input)).toContain("FROZEN LEARNING CANDIDATE PACKAGE");
 });

 it("preserves a validated REVISE action through explicit Save",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"The governed analysis supports a revision.",context:{learningCandidatePackage:frozenPackage("REVISE")}},{role:"user",content:"Save this as a Learning Candidate for review.",context:{}}]);
  const provider=vi.fn().mockResolvedValueOnce(call("propose_physics_learning_candidate","propose-revise",{proposed_action:"REVISE"})).mockResolvedValueOnce(answer("Revision candidate proposed."));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});
  expect(requestBodies(provider)[0].tools[0].parameters.properties.proposed_action.enum).toEqual(["REVISE"]);
  expect(mocks.executeTool).toHaveBeenCalledWith("propose_physics_learning_candidate",expect.objectContaining({proposed_action:"REVISE"}),"owner-d2",expect.any(Object));
 });

 it("fails before provider access when explicit save has no frozen governed package",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"user",content:"Save this as a Learning Candidate."}]);
  const provider=vi.fn();
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  await expect(runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true})).rejects.toThrow("preceding validated governed analysis package");
  expect(provider).not.toHaveBeenCalled();
  expect(mocks.executeTool).not.toHaveBeenCalled();
 });

 it("passes a denied authenticated authority decision to the persistence boundary",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"The governed analysis supports a challenge.",context:{learningCandidatePackage:frozenPackage("CHALLENGE",{id:"reception-d2",role:"Reception"})}},{role:"user",content:"Propose this as a Learning Candidate.",context:{}}]);
  mocks.executeTool.mockImplementation(async(name:string,_args:unknown,_owner:string,context:any)=>{
   if(name==="inspect_learning_candidate_context")return{matchStatus:"MATCHED",persistenceEligible:true,sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"source-d2",publishedPhysics:[{propositionId:"physics-d2"}]};
   if(!context.learningCandidate.canPropose)throw new Error("Permission required: PHYSICS_PROPOSE.");
   return{};
  });
  const provider=vi.fn().mockResolvedValueOnce(call("propose_physics_learning_candidate","propose-1",{proposed_action:"CHALLENGE"}));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

  await expect(runAtlasTurn({owner:{id:"reception-d2",displayName:"Reception",role:"Reception"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:false})).rejects.toThrow("Permission required: PHYSICS_PROPOSE");
  expect(mocks.executeTool).toHaveBeenCalledTimes(1);
  expect(provider).not.toHaveBeenCalled();
 });

 it("fails closed on a forcibly injected forbidden NEW without restoring general or memory tools",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"The governed analysis supports a challenge.",context:{learningCandidatePackage:frozenPackage()}},{role:"user",content:"Save this as a Learning Candidate for review.",context:{}}]);
  const inspected=await mocks.executeTool("inspect_learning_candidate_context");mocks.executeTool.mockReset().mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?inspected:Promise.reject(new Error("Proposed action NEW is not eligible for the resolved governed target.")));
  const provider=vi.fn().mockResolvedValueOnce(call("propose_physics_learning_candidate","propose-invalid",{proposed_action:"NEW"}));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  await expect(runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true})).rejects.toThrow("failed closed");
  expect(provider).toHaveBeenCalledTimes(1);
  expect(mocks.executeTool).toHaveBeenCalledTimes(2);
  expect(requestBodies(provider)[0].tools.map((tool:any)=>tool.name)).toEqual(["propose_physics_learning_candidate"]);
 });

 it("finds the same active package after an ambiguous save question and multiple harmless turns",async()=>{
  const pkg=frozenPackage();
  mocks.listMessages.mockResolvedValue([
   {role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:pkg}},
   {role:"user",content:"Should we save this as a Learning Candidate?",context:{}},
   {role:"assistant",content:"It is eligible, but nothing was saved.",context:{}},
   {role:"user",content:"What would saving this mean?",context:{}},
   {role:"assistant",content:"It would create a governed review proposal.",context:{}},
   {role:"user",content:"Are you sure?",context:{}},
   {role:"assistant",content:"Yes, within the stated evidence limits.",context:{}},
   {role:"user",content:"Save this as a Learning Candidate for review.",context:{}},
  ]);
  const provider=vi.fn().mockResolvedValueOnce(call("propose_physics_learning_candidate","save-after-chat",{proposed_action:"CHALLENGE"})).mockResolvedValueOnce(answer("Candidate saved."));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});
  expect(result.learningCandidatePackageLifecycle).toMatchObject({packageId:"package-d2",state:"CONSUMED"});
  expect(requestBodies(provider)[0].tools.map((tool:any)=>tool.name)).toEqual(["propose_physics_learning_candidate"]);
 });

 it("keeps an active package through an ambiguous save question without replacing or consuming it",async()=>{
  const pkg=frozenPackage();
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:pkg}},{role:"user",content:"Should we save this as a Learning Candidate?",context:{}}]);
  const provider=vi.fn().mockResolvedValueOnce(answer("It is eligible, but nothing was saved."));vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});
  expect(result.learningCandidatePackage).toEqual(pkg);expect(result.learningCandidatePackageLifecycle).toBeUndefined();
  expect(mocks.executeTool).not.toHaveBeenCalled();
  expect(mocks.reloadSnapshot).not.toHaveBeenCalled();
  expect(requestBodies(provider)[0].tools).toEqual([]);
  expect(requestBodies(provider)[0]).not.toHaveProperty("tool_choice");
 });

 it("runs the exact hosted ambiguous-turn regression and multi-turn discussion before saving the unchanged package",async()=>{
  const pkg=frozenPackage(),messages:any[]=[{role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:pkg}}];
  mocks.listMessages.mockImplementation(async()=>messages);
  const provider=vi.fn();vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  const input={owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true};
  for(const question of["Should we save this as a Learning Candidate?","Should we save this?","What would saving this mean?","Why would this be a challenge?","Why is this a challenge?","Are you sure?"]){
   messages.push({role:"user",content:question,context:{}});provider.mockResolvedValueOnce(answer("We can discuss the bounded analysis. Nothing was saved."));
   const result=await runAtlasTurn(input);
   expect(result.learningCandidatePackage).toEqual(pkg);expect(result.learningCandidatePackageLifecycle).toBeUndefined();
   messages.push({role:"assistant",content:result.answer,context:buildAtlasAssistantContext(result)});
   expect(findActiveFrozenCandidatePackage(messages,"owner-d2","thread-d2")).toEqual(pkg);
   const body=requestBodies(provider).at(-1)!;
   expect(body.tools).toEqual([]);expect(body).not.toHaveProperty("tool_choice");
   const packageInput=body.input.at(-1).content;
   expect(JSON.parse(packageInput.split("ACTIVE FROZEN LEARNING CANDIDATE PACKAGE\n")[1].split("\nDiscuss")[0])).toEqual(pkg);
  }
  // Discussion never reaches any store-facing tool, including candidate/event persistence.
  expect(mocks.executeTool).not.toHaveBeenCalled();expect(mocks.reloadSnapshot).not.toHaveBeenCalled();
  messages.push({role:"user",content:"Save this as a Learning Candidate for review.",context:{}});
  provider.mockResolvedValueOnce(call("propose_physics_learning_candidate","save-after-discussion",{proposed_action:"CHALLENGE"})).mockResolvedValueOnce(answer("Candidate saved."));
  const saved=await runAtlasTurn(input);
  expect(saved.learningCandidatePackageLifecycle).toMatchObject({packageId:pkg.packageId,state:"CONSUMED"});
  expect(mocks.executeTool.mock.calls.map(entry=>entry[0])).toEqual(["inspect_learning_candidate_context","propose_physics_learning_candidate"]);
  expect(mocks.executeTool.mock.calls[0][1]).toEqual({query:"",target_proposition_id:pkg.targetPropositionId,target_version_id:pkg.targetVersionId});
  expect(mocks.executeTool.mock.calls[1][3].learningCandidate.frozenPackage).toEqual(pkg);
  expect(mocks.reloadSnapshot).not.toHaveBeenCalled();
  expect(requestBodies(provider).at(-2)!.tools.map((tool:any)=>tool.name)).toEqual(["propose_physics_learning_candidate"]);
  expect(requestBodies(provider).at(-2)!.text?.format).toBeUndefined();
  messages.push({role:"assistant",content:saved.answer,context:buildAtlasAssistantContext(saved)},{role:"user",content:"Save this as a Learning Candidate for review.",context:{}});
  await expect(runAtlasTurn(input)).rejects.toThrow("preceding validated governed analysis package");
  expect(provider).toHaveBeenCalledTimes(8);expect(mocks.executeTool).toHaveBeenCalledTimes(2);
 });

 it("rejects the hosted model's inspection call during active-package discussion before any retrieval",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:frozenPackage()}},{role:"user",content:"Should we save this as a Learning Candidate?",context:{}}]);
  const provider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","hosted-illegal-reentry",{query:"Comparable night pace"}));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  await expect(runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true})).rejects.toThrow("was not exposed");
  expect(mocks.executeTool).not.toHaveBeenCalled();expect(mocks.reloadSnapshot).not.toHaveBeenCalled();
  expect(requestBodies(provider)[0].tools).toEqual([]);
 });

 it.each(["Don’t save this.","Forget this candidate.","Start over."])("abandons on %s and cannot save afterward",async(message)=>{
  const messages:any[]=[{role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:frozenPackage()}},{role:"user",content:message,context:{}}];
  mocks.listMessages.mockImplementation(async()=>messages);
  const provider=vi.fn();vi.stubGlobal("fetch",provider);
  const input={owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true};
  const result=await runAtlasTurn(input);
  expect(result.learningCandidatePackageLifecycle).toMatchObject({packageId:"package-d2",state:"ABANDONED"});
  messages.push({role:"assistant",content:result.answer,context:buildAtlasAssistantContext(result)},{role:"user",content:"Save this as a Learning Candidate for review.",context:{}});
  await expect(runAtlasTurn(input)).rejects.toThrow("preceding validated governed analysis package");
  expect(provider).not.toHaveBeenCalled();expect(mocks.executeTool).not.toHaveBeenCalled();expect(mocks.reloadSnapshot).not.toHaveBeenCalled();
 });

 it("abandons a package explicitly without provider or persistence access",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:frozenPackage()}},{role:"user",content:"Forget this candidate.",context:{}}]);
  const provider=vi.fn();vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});
  expect(result.learningCandidatePackageLifecycle).toMatchObject({packageId:"package-d2",state:"ABANDONED"});
  expect(provider).not.toHaveBeenCalled();expect(mocks.executeTool).not.toHaveBeenCalled();
 });

 it("rejects a stale package before provider access or candidate persistence",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:frozenPackage()}},{role:"user",content:"Save this as a Learning Candidate.",context:{}}]);
  const current=await mocks.executeTool("inspect_learning_candidate_context");mocks.executeTool.mockReset().mockResolvedValue({...current,sourceFingerprint:"changed-source"});
  const provider=vi.fn();vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});
  expect(result.answer).toContain("fresh governed analysis");expect(result.learningCandidatePackageLifecycle).toMatchObject({packageId:"package-d2",state:"ABANDONED"});
  expect(provider).not.toHaveBeenCalled();expect(mocks.executeTool).toHaveBeenCalledTimes(1);
 });

 it("does not reuse consumed, abandoned, malformed, cross-owner, or cross-thread packages",()=>{
  const pkg=frozenPackage(),newer=frozenPackage("REVISE",{id:"owner-d2",role:"Owner"},{packageId:"package-new",createdAt:"2026-09-25T00:02:00Z"});
  expect(findActiveFrozenCandidatePackage([{role:"assistant",context:{learningCandidatePackage:pkg}},{role:"assistant",context:{learningCandidatePackageLifecycle:{packageId:"package-d2",state:"CONSUMED",at:"2026-09-25T00:03:00Z",reason:"saved"}}}],"owner-d2","thread-d2")).toBeNull();
  expect(findActiveFrozenCandidatePackage([{role:"assistant",context:{learningCandidatePackage:pkg}},{role:"assistant",context:{learningCandidatePackage:newer}},{role:"assistant",context:{learningCandidatePackageLifecycle:{packageId:"package-new",state:"ABANDONED",at:"2026-09-25T00:03:00Z",reason:"reset"}}}],"owner-d2","thread-d2")).toBeNull();
  expect(findActiveFrozenCandidatePackage([{role:"assistant",context:{learningCandidatePackage:{...pkg,sourceCutoff:"invalid"}}}],"owner-d2","thread-d2")).toBeNull();
  expect(findActiveFrozenCandidatePackage([{role:"assistant",context:{learningCandidatePackage:pkg}}],"other-owner","thread-d2")).toBeNull();
  expect(findActiveFrozenCandidatePackage([{role:"assistant",context:{learningCandidatePackage:pkg}}],"owner-d2","other-thread")).toBeNull();
  expect(findActiveFrozenCandidatePackage([{role:"assistant",context:{learningCandidatePackage:pkg}},{role:"assistant",context:{learningCandidatePackage:newer}}],"owner-d2","thread-d2")).toMatchObject({packageId:"package-new",recommendedCandidateAction:"REVISE"});
  expect(findActiveFrozenCandidatePackage([{role:"assistant",content:"Save the previous analysis.",context:{}},{role:"user",content:"The package had source-d2.",context:{learningCandidatePackage:pkg} as any}],"owner-d2","thread-d2")).toBeNull();
 });

 it.each([false,true])("preserves explicit private-memory routing with an active package: %s",async(active)=>{
  mocks.listMessages.mockResolvedValue([...(active?[{role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:frozenPackage()}}]:[]),{role:"user",content:"Remember this for me in private memory.",context:{}}]);
  const provider=vi.fn().mockResolvedValueOnce(call("save_private_memory","memory-1",{kind:"NOTE",content:"Bounded note"})).mockResolvedValueOnce(answer("Remembered."));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});
  expect(result.answer).toBe("Remembered.");
  expect(requestBodies(provider)[0].tools.map((tool:any)=>tool.name)).toContain("save_private_memory");
  expect(mocks.executeTool).toHaveBeenCalledWith("save_private_memory",expect.any(Object),"owner-d2",expect.objectContaining({explicitPrivateMemoryIntent:true}));
  expect(result.learningCandidatePackageLifecycle).toBeUndefined();
 });

 it("keeps C2 historical replay isolated from an active current D2 package",async()=>{
  const pkg=frozenPackage(),prompt="Replay House Physics as-of 2026-09-21T12:00:00Z.";
  mocks.listMessages.mockResolvedValue([{role:"assistant",content:"Validated current analysis.",context:{learningCandidatePackage:pkg}},{role:"user",content:prompt,context:{}}]);
  const claimId="physics:historical:v1";
  mocks.executeTool.mockResolvedValue({propertyId:pkg.propertyId,claims:[{id:"physics-scope:REPLAY:2026-09-21T12:00:00.000Z",kind:"SCOPE",data:{mode:"REPLAY",asOf:"2026-09-21T12:00:00.000Z"}},{id:claimId,kind:"PROPOSITION",data:{id:"historical-version",propositionId:"historical",version:1,statement:"The historical governed proposition remains bounded."}}]});
  const provider=vi.fn().mockResolvedValueOnce(call("get_house_physics","historical",{as_of:"2026-09-21T12:00:00Z"})).mockResolvedValueOnce(structured({summary:"Historical governed Physics only.",claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The historical governed proposition remains bounded.",supportingClaimIds:[claimId]}],requiredFindings:[],limitations:["No new operational conclusion."],causality:"NON_CAUSAL",actionExecuted:false,operationalMutation:false,causalConclusion:false}));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  const result=await runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});
  expect(result.mode).toBe("REPLAY");expect(result.provenance?.supportingBoundedClaimIds).toContain(claimId);
  expect(result.learningCandidatePackage).toBeUndefined();expect(result.learningCandidatePackageLifecycle).toBeUndefined();
  expect(mocks.executeTool).toHaveBeenCalledWith("get_house_physics",expect.any(Object),"owner-d2",expect.objectContaining({mode:"REPLAY",learningCandidate:expect.objectContaining({frozenPackage:null,sourceCutoff:null,sourceFingerprint:null})}));
  expect(requestBodies(provider)[0].tools.map((tool:any)=>tool.name)).toEqual(["get_house_physics"]);
  expect(mocks.reloadSnapshot).not.toHaveBeenCalled();
 });

 it("retains the six-call general tool safety limit",async()=>{
  mocks.listMessages.mockResolvedValue([{role:"user",content:"Inspect the current house state."}]);
  mocks.executeTool.mockResolvedValue({ok:true});
  const provider=vi.fn();
  for(let index=0;index<6;index+=1)provider.mockResolvedValueOnce(call("get_house_state",`state-${index}`));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

  await expect(runAtlasTurn({owner:{id:"owner-d2",displayName:"Owner",role:"Owner"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true})).rejects.toThrow("tool-call safety limit");
  expect(provider).toHaveBeenCalledTimes(6);
  expect(mocks.executeTool).toHaveBeenCalledTimes(6);
 });

 it("repairs the exact negated D2 analysis from one frozen canonical basis with no persistence tool",async()=>{
  const prompt="Are we learning something here about the published House Physics ‘Comparable night pace’, and what argues against that conclusion? Analyze the repeated pattern, supporting evidence, contradiction, ambiguity, missing information, counterexamples, plausible alternative explanations, confounders or bias, whether the observations are truly independent, and the causal boundary. Do not save, submit, persist, record, create, or propose a Learning Candidate. Do not take action.";
  const proposition="physics:prop-d2:v1",support1="physics-evidence:support-1",support2="physics-evidence:support-2",contradiction="physics-evidence:contradict-1",ambiguity="physics-evidence:ambiguous-1";
  const claims=[
   {id:proposition,kind:"PROPOSITION",data:{id:"version-d2",propositionId:"prop-d2",version:1,statement:"Comparable verified low-pace nights warrant bounded review.",causalConclusion:false}},
   {id:support1,kind:"EVIDENCE",data:{id:"support-1",propositionId:"prop-d2",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:12}}},
   {id:support2,kind:"EVIDENCE",data:{id:"support-2",propositionId:"prop-d2",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:14}}},
   {id:contradiction,kind:"EVIDENCE",data:{id:"contradict-1",propositionId:"prop-d2",propositionVersion:1,relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:8}}},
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
  const corrected={...hidden,requiredFindings:required.map(findingOutput)};
  const provider=vi.fn()
   .mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-provider-id",{query:"Comparable night pace",target_proposition_id:null,target_version_id:null}))
   .mockResolvedValueOnce(structured(hidden))
   .mockResolvedValueOnce(structured(corrected));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

  const result=await runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.repair).toEqual({attempted:true,category:"CONFLICT_DISCLOSURE",passed:true});
  expect(result.learningCandidatePackage).toMatchObject({targetPropositionId:"prop-d2",targetVersionId:"version-d2",recommendedCandidateAction:"CHALLENGE",allowedCandidateActions:["REVISE","CHALLENGE","RETIRE","NO_CHANGE"],supportingEvidenceClassificationIds:["support-1","support-2"],contradictingEvidenceClassificationIds:["contradict-1"],ambiguousEvidenceClassificationIds:["ambiguous-1"],sourceFingerprint:"frozen-source-d2"});
  expect(mocks.executeTool.mock.calls.map(call=>call[0])).toEqual(["inspect_learning_candidate_context"]);
  expect(provider).toHaveBeenCalledTimes(3);
  const bodies=requestBodies(provider),repair=bodies[2],basis=String(repair.input[0].content);
  const physicsOutput=JSON.parse(String(bodies[1].input[1].content).split("VALIDATED GOVERNED PHYSICS SNAPSHOT\n")[1]);
  expect(physicsOutput).not.toHaveProperty("propositions");
  expect(physicsOutput.claims.map((claim:any)=>claim.id)).toEqual(["physics-scope:current:2026-09-27T20:09:00.000Z",proposition,support1,support2,contradiction,ambiguity]);
  expect(physicsOutput.causalDisclosureObligation).toMatchObject({obligation:"CAUSAL_UNCERTAINTY_REQUIRED",causality:"NOT_ESTABLISHED"});
  const initialContradiction=physicsOutput.requiredFindings.find((finding:any)=>finding.obligationType==="CONTRADICTION_DISCLOSURE");
  expect(initialContradiction).toMatchObject({eligibleSupportIds:[contradiction],allowedNumericLiterals:["8"],explicitDerivedNumericFacts:[]});
  expect(bodies.flatMap(body=>(body.tools||[]).map((tool:any)=>tool.name))).not.toContain("propose_physics_learning_candidate");
  expect(repair.tools).toEqual([]);
  expect(repair.input).toHaveLength(1);
  expect(basis).toContain('"propertyId":"8335835769864192"');
  expect(basis).toContain('"cutoff":"2026-09-27T20:09:00.000Z"');
  expect(basis).toContain('"sourceFingerprint":"frozen-source-d2"');
  expect(basis).toContain('"propositionId":"prop-d2"');
  expect(basis).toContain('"versionId":"version-d2"');
  for(const id of[proposition,support1,support2,contradiction,ambiguity])expect(basis).toContain(id);
  expect(basis).toContain(`"eligibleSupportIds":["${contradiction}"]`);
  expect(basis).toContain('"allowedNumericLiterals":["8"]');
  expect(basis).toContain('"explicitDerivedNumericFacts":[]');
  expect(basis).not.toContain("inspect-provider-id");
  expect(basis).not.toContain("physics-provider-id");
  expect(result.answer).toContain("counterexample contradicts");
  expect(result.answer).toContain("observation is ambiguous");
 });

 it("rejects a repair that copies an unrelated number and accepts the same repair when it removes the number",async()=>{
  const prompt='Evaluate whether staff performance caused the governed result and disclose what argues against it. Do not save or take action.';
  const proposition="physics:prop-numeric:v1",support="physics-evidence:support-14",contradiction="physics-evidence:contradiction-8";
  const claims:AtlasBoundedClaim[]=[
   {id:proposition,kind:"PROPOSITION",data:{id:"version-numeric",propositionId:"prop-numeric",version:1,statement:"The governed pattern warrants bounded review.",causalConclusion:false}},
   {id:support,kind:"EVIDENCE",data:{id:"support-14",propositionId:"prop-numeric",propositionVersion:1,relation:"SUPPORTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:14}}},
   {id:contradiction,kind:"EVIDENCE",data:{id:"contradiction-8",propositionId:"prop-numeric",propositionVersion:1,relation:"CONTRADICTS",active:true,provenanceState:"ACTIVE",usableAsCurrentFact:true,sourceTruth:{kind:"NUMBER",value:8}}},
  ];
  const inspection={propertyId:"8335835769864192",matchStatus:"MATCHED",resolvedPropositionId:"prop-numeric",resolvedVersionId:"version-numeric",evidencePackageComplete:true,persistenceEligible:true,sourceCutoff:"2026-09-29T12:00:00.000Z",sourceFingerprint:"numeric-repair",causalityAllowed:["NON_CAUSAL","NOT_ESTABLISHED"],independencePolicy:"Independence is not established.",claims};
  const projection={propertyId:"8335835769864192",claims:[{id:"physics-scope:current:2026-09-29T12:00:00.000Z",kind:"SCOPE",data:{mode:"CURRENT",asOf:"2026-09-29T12:00:00.000Z"}},...claims]};
  const contracts=deriveAtlasRequiredFindings(prompt,projection.claims as AtlasBoundedClaim[]),contradictionContract=contracts.find(item=>item.obligationType==="CONTRADICTION_DISCLOSURE")!;
  const reasoning=(statement:string)=>({summary:"The governed record remains bounded.",claims:[
   {kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition warrants bounded review.",supportingClaimIds:[proposition]},
   {kind:"UNCERTAINTY",epistemicStatus:"NOT_ESTABLISHED",statement:"Whether staff performance caused the result is not established.",supportingClaimIds:[proposition,support]},
  ],requiredFindings:contracts.map(item=>item.obligationId===contradictionContract.obligationId?{...findingOutput(item),statement}:findingOutput(item)),limitations:[],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false});
  mocks.listMessages.mockResolvedValue([{role:"user",content:prompt}]);
  mocks.executeTool.mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?inspection:projection);
  const warning=vi.spyOn(console,"warn").mockImplementation(()=>undefined);
  const failingProvider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-numeric")).mockResolvedValueOnce(structured(reasoning("The contradiction measured 14."))).mockResolvedValueOnce(structured(reasoning("The contradiction measured 18.")));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await failingProvider(...args),args[1]));

  await expect(runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true})).rejects.toThrow("unsupported numeric literal 18");
  const repairWarning=warning.mock.calls.find(call=>call[1]?.phase==="REPAIR");
  expect(repairWarning?.[1]).toMatchObject({validatorCategory:"CONFLICT_DISCLOSURE",providerRequestId:expect.any(String),repairable:false});
  expect(repairWarning?.[1]?.diagnostic).toContain(`Atlas required finding ${contradictionContract.obligationId} contains unsupported numeric literal 18. Allowed numeric literals: 8. Eligible support IDs: ${contradiction}.`);
  const failedBasis=String(requestBodies(failingProvider)[2].input[0].content);
  expect(failedBasis).toContain(`"eligibleSupportIds":["${contradiction}"]`);
  expect(failedBasis).toContain('"allowedNumericLiterals":["8"]');

  mocks.executeTool.mockClear();warning.mockClear();
  const passingProvider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-numeric-2")).mockResolvedValueOnce(structured(reasoning("The contradiction measured 14."))).mockResolvedValueOnce(structured(reasoning("The governed counterexample contradicts and weakens the pattern.")));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await passingProvider(...args),args[1]));
  const result=await runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2-2",screen:{},canProposeLearningCandidate:true});
  expect(result.repair).toEqual({attempted:true,category:"CONFLICT_DISCLOSURE",passed:true});
  expect(result.answer).toContain("counterexample contradicts");
  expect(requestBodies(passingProvider)[2].tools).toEqual([]);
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
  const provider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-max")).mockResolvedValueOnce(structured(compact));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

  const result=await runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.repair).toBeUndefined();
  expect(result.provenance?.supportingBoundedClaimIds).toEqual(expect.arrayContaining([proposition,support1,support2,contradiction,activeAmbiguity,historicalAmbiguity]));
  expect(result.answer).toContain("One active correction remains ambiguous");
  expect(result.answer).toContain("previous ambiguous observation remains historical");
  expect(result.answer).toContain("Alternative explanations remain plausible");
  expect(result.answer).toContain("Confounders and selection bias are not established");
  expect(result.answer).toContain("Observation independence is not established");
  expect(result.answer).toContain("Whether staff performance caused the pattern is not established");
  expect(requestBodies(provider)[1].max_output_tokens).toBe(ATLAS_INITIAL_REASONING_MAX_OUTPUT_TOKENS);
  expect(JSON.stringify(requestBodies(provider)[1].input)).toContain("claimSupportEligibility");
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
  const requiredContracts=deriveAtlasRequiredFindings(prompt,projection.claims as AtlasBoundedClaim[]),causalContract=requiredContracts.find(item=>item.obligationType==="CAUSAL_UNCERTAINTY")!;
  expect(causalContract.contextualVisibleIds).toContain(historical);
  expect(causalContract.eligibleSupportIds).not.toContain(historical);
  expect(causalContract.eligibleSupportIds).toContain(correctedUnknown);
  const required=requiredContracts.map(findingOutput);
  const invalid={summary:"Support exists, but the governed pattern remains contested.",claims:[...common,{kind:"FACT",epistemicStatus:"ESTABLISHED",statement:"The corrected observation establishes the current condition.",supportingClaimIds:[correctedUnknown]},...ending],requiredFindings:required,limitations:["The corrected source truth is unknown."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false};
  const corrected={...invalid,claims:[...common,{kind:"UNCERTAINTY",epistemicStatus:"AMBIGUOUS",statement:"The active corrected observation is ambiguous and its current truth is unknown.",supportingClaimIds:[correctedUnknown]},...ending]};
  mocks.listMessages.mockResolvedValue([{role:"user",content:prompt}]);
  mocks.executeTool.mockImplementation(async(name:string)=>name==="inspect_learning_candidate_context"?inspection:projection);
  const warning=vi.spyOn(console,"warn").mockImplementation(()=>undefined);
  const provider=vi.fn().mockResolvedValueOnce(call("inspect_learning_candidate_context","inspect-claim-5")).mockResolvedValueOnce(structured(invalid)).mockResolvedValueOnce(structured(corrected));
  vi.stubGlobal("fetch",async (...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));

  const result=await runAtlasTurn({owner:{id:"gm-d2",displayName:"GM",role:"General Manager"},threadId:"thread-d2",screen:{},canProposeLearningCandidate:true});

  expect(result.repair).toEqual({attempted:true,category:"EPISTEMIC_CONTRACT",passed:true});
  expect(provider).toHaveBeenCalledTimes(3);
  expect(result.answer).toContain("active corrected observation is ambiguous");
  const bodies=requestBodies(provider),initialInput=JSON.stringify(bodies[1].input),repairBasis=String(bodies[2].input[0].content);
  expect(initialInput).toContain("claimSupportEligibility");
  expect(initialInput).toContain(correctedUnknown);
  expect(repairBasis).toContain('"obligations":["NOT_CURRENT_FACT","UNCERTAINTY_REQUIRED"]');
  expect(repairBasis).toContain('"allowedUses":[{"kind":"UNCERTAINTY"');
  expect(repairBasis).toContain(`"contextualVisibleIds":[${causalContract.contextualVisibleIds.map(id=>`"${id}"`).join(",")}]`);
  expect(repairBasis).toContain(`"eligibleSupportIds":[${causalContract.eligibleSupportIds.map(id=>`"${id}"`).join(",")}]`);
  const causalSchema=(body:any)=>{const items=body.text.format.schema.properties.requiredFindings.items;return(items.anyOf||[items]).find((item:any)=>item.properties.obligationId.const===causalContract.obligationId)};
  expect(causalSchema(bodies[1]).properties.supportIds.items.enum).toEqual(causalContract.eligibleSupportIds);
  const frozenBasis=JSON.parse(String(bodies[2].input[0].content).split("FROZEN CANONICAL REASONING BASIS\n")[1]);
  expect(frozenBasis.requiredFindings.find((item:any)=>item.obligationId===causalContract.obligationId).eligibleSupportIds).toEqual(causalContract.eligibleSupportIds);
  expect(Object.keys(bodies[2].text.format.schema.properties.patches.properties)).toEqual(["claims[3].statement","claims[3].kind","claims[3].epistemicStatus"]);
  expect(causalSchema(bodies[1]).properties.supportIds.items.enum).not.toContain(historical);
  expect(warning.mock.calls.some(call=>call[1]?.validatorCategory==="EPISTEMIC_CONTRACT"&&/epistemic support eligibility/.test(call[1]?.diagnostic||""))).toBe(true);
 });
});
