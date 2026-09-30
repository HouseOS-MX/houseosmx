import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {asAtlasPatchProviderResponse} from "./helpers/atlas-patch-provider";
import hostedFailure from "./fixtures/d2-hosted-empty-confounder.json";
vi.mock("server-only",()=>({}));
const storage=vi.hoisted(()=>({registry:vi.fn(),getKey:vi.fn(),messages:vi.fn(),log:vi.fn()}));
vi.mock("@/server/house-physics-store",()=>({listPhysicsRegistry:storage.registry}));
vi.mock("@/server/atlas-openai",()=>({getAtlasOpenAIKey:storage.getKey}));
vi.mock("@/server/atlas-store",()=>({listAtlasMessages:storage.messages,listAtlasMemories:async()=>[],logAtlasTool:storage.log}));
vi.mock("@/server/atlas-tools",()=>({
 atlasReplayToolDefinitions:[{type:"function",name:"get_house_physics"}],atlasToolDefinitions:[{type:"function",name:"inspect_learning_candidate_context"}],buildAtlasLearningCandidatePersistenceToolDefinitions:()=>[{type:"function",name:"propose_physics_learning_candidate"}],hasExplicitPrivateMemoryIntent:()=>false,
 executeAtlasTool:async(name:string,args:Record<string,unknown>,_owner:string,context:any)=>{
  const learning=await import("@/server/atlas-learning-candidates");
  if(name==="inspect_learning_candidate_context")return learning.inspectLearningCandidateContext(args);
  if(name==="propose_physics_learning_candidate")return learning.proposePhysicsLearningCandidateFromAtlas(args,context.learningCandidate);
  throw new Error("Unexpected tool");
 },
 reloadGovernedPhysicsSnapshot:async(context:Record<string,unknown>,request:string)=>{
  const snapshot=await import("@/server/governed-physics-snapshot");
  return snapshot.buildGovernedPhysicsSnapshot(await storage.registry(),snapshot.governedPhysicsSelectorFromInspection(context,"8335835769864192"),request);
 },
}));
import {candidateReviewDomains,normalizeCandidateReviews,persistableCandidateSeal,type CandidateReviews} from "@/server/atlas-candidate-contract";
import {assertSaveReadyPackage,assertFrozenCandidatePackageCurrent,buildAtlasLearningCandidateInput,inspectLearningCandidateContext,parseFrozenCandidatePackage,prepareSaveReadyPackage,proposePhysicsLearningCandidateFromAtlas,type AtlasFrozenCandidatePackage} from "@/server/atlas-learning-candidates";
import {__resetPhysicsLearningStoreForTests,listLearningCandidates,listLearningCandidateEvents,validateLearningCandidateForPersistence} from "@/server/house-physics-learning-store";
import {validateAtlasGovernedReasoning,deriveAtlasRequiredFindings,type AtlasGovernedReasoning,type AtlasBoundedClaim} from "@/domain/atlas-physics-reasoning";
import {physicsLearningActions} from "@/domain/house-physics-learning";
import {buildAtlasGovernedResponseSchema,runAtlasTurn,buildAtlasAssistantContext} from "@/server/atlas-agent";
import {transitionAtlasD2State} from "@/server/atlas-d2-state-machine";
import {governedPhysicsFixture,d2Property,d2Proposition,d2Version,d2Prompt} from "./helpers/governed-physics-fixture";

const actor={id:"owner-test",name:"Owner Test",role:"Owner"};
afterEach(()=>vi.unstubAllGlobals());
beforeEach(()=>{
 for(const key of ["VERCEL","HOUSEOS_REQUIRE_MANAGED_DB","SUPABASE_URL","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SECRET_KEY","SUPABASE_SERVICE_ROLE_KEY"])delete process.env[key];
 __resetPhysicsLearningStoreForTests();storage.registry.mockResolvedValue(governedPhysicsFixture());
 storage.getKey.mockReset().mockResolvedValue("local-test-key");storage.messages.mockReset();storage.log.mockReset().mockResolvedValue(undefined);
});

async function fixture(action:typeof physicsLearningActions[number]="CHALLENGE"){
 const original=await inspectLearningCandidateContext({target_proposition_id:d2Proposition,target_version_id:d2Version});
 // NEW legitimately has no existing target. Its canonical supporting evidence
 // can refer to existing governed classifications without targeting their rule.
 const context=action==="NEW"?{...original,resolvedPropositionId:null,resolvedVersionId:null}:original;
 const claims=context.claims as AtlasBoundedClaim[],required=deriveAtlasRequiredFindings(d2Prompt,claims);
 const reasoning=validateAtlasGovernedReasoning({summary:"The bounded association remains contested; causality is not established.",claims:[{kind:"GOVERNED_PHYSICS",epistemicStatus:"ESTABLISHED",statement:"The governed proposition remains bounded and contested.",supportingClaimIds:[`physics:${d2Proposition}:v1`]}],requiredFindings:required.map(finding=>({obligationId:finding.obligationId,kind:finding.allowedClaimKinds[0],epistemicStatus:finding.requiredEpistemicStatus,statement:finding.obligationType==="CONTRADICTION_DISCLOSURE"?"The governed counterexample contradicts the possible pattern.":finding.obligationType==="AMBIGUITY_DISCLOSURE"?"The corrected observation is ambiguous and remains uncertain.":"Whether staff performance caused this pattern is not established.",supportIds:[finding.eligibleSupportIds[0]]})),limitations:["Independent observations are not established."],causality:"NOT_ESTABLISHED",actionExecuted:false,operationalMutation:false,causalConclusion:false},claims,required);
 const causal=required.find(finding=>finding.obligationType==="CAUSAL_UNCERTAINTY")!,contra=required.find(finding=>finding.obligationType==="CONTRADICTION_DISCLOSURE")!;
 const reviews=Object.fromEntries(candidateReviewDomains.map(domain=>[domain,{status:domain==="counterexamples"?"FINDINGS":"UNKNOWN",claimIndexes:[],findingObligationIds:[domain==="counterexamples"?contra.obligationId:causal.obligationId]}])) as CandidateReviews;
 const ids=(relation:string)=>context.publishedPhysics[0].evidence.filter(row=>row.relation===relation).map(row=>row.id);
 const frozen:AtlasFrozenCandidatePackage={packageId:crypto.randomUUID(),ownerUserId:actor.id,threadId:"thread-test",createdAt:"2026-09-30T00:00:00.000Z",lifecycleState:"ACTIVE",propertyId:d2Property,targetPropositionId:action==="NEW"?null:d2Proposition,targetVersionId:action==="NEW"?null:d2Version,recommendedCandidateAction:action,allowedCandidateActions:action==="NEW"?["NEW"]:["REVISE","CHALLENGE","RETIRE","NO_CHANGE"],supportingEvidenceClassificationIds:ids("SUPPORTS"),contradictingEvidenceClassificationIds:ids("CONTRADICTS"),ambiguousEvidenceClassificationIds:ids("AMBIGUOUS"),missingInformation:[],counterexampleReview:"Bounded counterexample.",alternativeExplanations:[],confounders:[],biasReview:"Unknown.",independenceReview:"Unknown.",causalState:"NOT_ESTABLISHED",sourceCutoff:context.sourceCutoff,sourceFingerprint:context.sourceFingerprint,requiredFindingsFulfilled:required.map(finding=>finding.obligationId),proposerActorId:actor.id,proposerRole:actor.role};
 return{context,reasoning,reviews,frozen};
}
const authority=(pkg:AtlasFrozenCandidatePackage)=>({actor,canPropose:true,explicitPersistenceIntent:true,contextInspected:true,governedContextPersistenceEligible:true,sourceCutoff:pkg.sourceCutoff,sourceFingerprint:pkg.sourceFingerprint,frozenPackage:pkg});


import * as candidateContract from "@/server/atlas-candidate-contract";
import {isAtlasSaveReadyDiscussion,routeAtlasD2PackageTurn} from "@/server/atlas-d2-state-machine";

const input={owner:{id:actor.id,displayName:actor.name,role:actor.role},threadId:"thread-test",screen:{},canProposeLearningCandidate:true};
function providerAnswer(text:string){return new Response(JSON.stringify({id:"local-mock-only",status:"completed",output:[{type:"message",content:[{type:"output_text",text}]}]}),{status:200})}
async function readyTurn(message:string,action:typeof physicsLearningActions[number]="CHALLENGE"){
 const {context,reasoning,reviews,frozen}=await fixture(action);
 const pkg=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor);
 const before=JSON.stringify(pkg);
 storage.messages.mockResolvedValue([{role:"assistant",content:"Validated analysis.",context:{learningCandidatePackage:pkg}},{role:"user",content:message,context:{}}]);
 storage.registry.mockClear();storage.getKey.mockClear();storage.log.mockClear();
 const normalize=vi.spyOn(candidateContract,"normalizeCandidateReviews");
 const provider=vi.fn(async()=>providerAnswer("Ordinary discussion."));vi.stubGlobal("fetch",provider);
 return{pkg,before,normalize,provider};
}
afterEach(()=>vi.restoreAllMocks());

describe("C5 deterministic SAVE_READY discussion",()=>{
 it.each(["Should we save this?","Should we save this as a Learning Candidate?","Can this be saved?","Is this ready to save?","What happens if we save this?","What would saving this mean?"])("answers %s without provider, tools, normalization or persistence",async(message)=>{
  const {pkg,before,normalize,provider}=await readyTurn(message);
  const result=await runAtlasTurn(input);
  expect(provider).not.toHaveBeenCalled();expect(storage.getKey).not.toHaveBeenCalled();
  expect(storage.registry).not.toHaveBeenCalled();expect(storage.log).not.toHaveBeenCalled();expect(normalize).not.toHaveBeenCalled();
  expect(result.learningCandidatePackage).toEqual(pkg);expect(JSON.stringify(pkg)).toBe(before);
  expect(result.learningCandidatePackage?.readiness).toBe("SAVE_READY");expect(result.learningCandidatePackage?.lifecycleState).toBe("ACTIVE");
  expect(result.learningCandidatePackageLifecycle).toBeUndefined();expect(result.provenance).toBeNull();expect(result.repair).toBeUndefined();
  expect(result.answer).toContain("Nothing has been saved yet");expect(result.answer).toContain("explicitly ask me to save it");
  expect(await listLearningCandidates(d2Property)).toHaveLength(0);expect(await listLearningCandidateEvents(d2Property,pkg.persistableCandidate!.candidate.id)).toHaveLength(0);
 });
 it.each(physicsLearningActions)("reports the sealed %s action without reinterpretation",async(action)=>{
  const {pkg,provider}=await readyTurn("Should we save this?",action);
  const result=await runAtlasTurn(input);expect(result.answer).toContain("as a "+action+" Learning Candidate");expect(result.learningCandidatePackage).toEqual(pkg);expect(provider).not.toHaveBeenCalled();
 });
 it("explicit Save after C5 persists the exact original payload once without provider or normalization",async()=>{
  const {pkg,before,normalize,provider}=await readyTurn("Should we save this?");
  const discussed=await runAtlasTurn(input);
  storage.messages.mockResolvedValue([{role:"assistant",content:discussed.answer,context:buildAtlasAssistantContext(discussed)},{role:"user",content:"Save this as a Learning Candidate for review.",context:{}}]);
  const result=await runAtlasTurn(input);
  expect(result.learningCandidatePackageLifecycle).toMatchObject({packageId:pkg.packageId,state:"CONSUMED"});
  expect(provider).not.toHaveBeenCalled();expect(storage.getKey).not.toHaveBeenCalled();expect(normalize).not.toHaveBeenCalled();expect(JSON.stringify(pkg)).toBe(before);
  expect(await listLearningCandidates(d2Property)).toEqual([pkg.persistableCandidate!.candidate]);
  expect(await listLearningCandidateEvents(d2Property,pkg.persistableCandidate!.candidate.id)).toHaveLength(1);
 });
 it("does not claim SAVE_READY without a package",async()=>{
  storage.messages.mockResolvedValue([{role:"user",content:"Can this be saved?",context:{}}]);
  const provider=vi.fn(async()=>providerAnswer("No validated package is available."));vi.stubGlobal("fetch",provider);
  const result=await runAtlasTurn(input);expect(provider).toHaveBeenCalledTimes(1);expect(result.learningCandidatePackage).toBeUndefined();expect(result.answer).not.toContain("ready to save");
 });
 it("leaves an ANALYSIS_ACTIVE package on normal discussion routing",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture();const pkg=await prepareSaveReadyPackage(frozen,reasoning,{...reviews,counterexamples:{status:"NOT_EVALUATED",claimIndexes:[],findingObligationIds:[]}},context,actor);
  expect(pkg.readiness).toBe("ANALYSIS_ACTIVE");storage.messages.mockResolvedValue([{role:"assistant",content:"Incomplete review.",context:{learningCandidatePackage:pkg}},{role:"user",content:"Can this be saved?",context:{}}]);
  const provider=vi.fn(async()=>providerAnswer("This analysis is not ready to save."));vi.stubGlobal("fetch",provider);
  const result=await runAtlasTurn(input);expect(provider).toHaveBeenCalledTimes(1);expect(result.learningCandidatePackage?.readiness).toBe("ANALYSIS_ACTIVE");
 });
 it.each(["Don't save this.","Forget this candidate.","Start over."])("keeps %s on abandonment routing",async(message)=>{
  const {pkg,provider}=await readyTurn(message);const result=await runAtlasTurn(input);
  expect(result.learningCandidatePackageLifecycle).toMatchObject({packageId:pkg.packageId,state:"ABANDONED"});expect(result.learningCandidatePackage).toBeUndefined();expect(provider).not.toHaveBeenCalled();
 });
 it("keeps unrelated discussion conversational",async()=>{
  const {pkg,provider}=await readyTurn("Why is this a challenge?");const result=await runAtlasTurn(input);
  expect(provider).toHaveBeenCalledTimes(1);expect(result.learningCandidatePackage).toEqual(pkg);expect(result.answer).toBe("Ordinary discussion.");
 });
 it.each(["Analyze the House Physics evidence again.","Save this as a Learning Candidate for review.","Don't save this.","Can this save time?","Should we save this guest's assignment?","Should we save this? Also investigate new House Physics evidence."])("does not treat %s as C5 discussion",message=>expect(isAtlasSaveReadyDiscussion(message)).toBe(false));
 it("keeps new governed analysis separate",()=>{
  expect(routeAtlasD2PackageTurn({message:"Analyze the House Physics evidence again.",hasActivePackage:true,current:true,explicitSave:false,explicitAbandon:false,explicitPrivateMemory:false})).toBe("NEW_ANALYSIS");
 });
});
