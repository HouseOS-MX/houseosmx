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

describe("D2 complete SAVE_READY contract",()=>{
 it.each(physicsLearningActions)("dry-validates complete %s through the actual D1 path without writes",async(action)=>{
  const {context,reasoning,reviews,frozen}=await fixture(action);
  const pkg=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor);
  expect(pkg.readiness).toBe("SAVE_READY");expect(()=>assertSaveReadyPackage(pkg)).not.toThrow();
  expect(Object.keys(pkg.persistableCandidate!.candidate)).toHaveLength(44);
  expect(pkg.persistableCandidate!.candidate.patternClassification).toBe("REPEATED_PATTERN");
  expect(await validateLearningCandidateForPersistence(pkg.persistableCandidate!.input)).toEqual(pkg.persistableCandidate!.candidate);
  expect(await listLearningCandidates(d2Property)).toEqual([]);
  expect(await listLearningCandidateEvents(d2Property,pkg.persistableCandidate!.candidate.id)).toEqual([]);
 });
 it("reproduces hosted confounders=[] without claiming that an unevaluated review was NONE_FOUND",async()=>{
  const {context,reasoning,frozen}=await fixture();
  const pkg=await prepareSaveReadyPackage(frozen,reasoning,undefined,context,actor);
  expect(frozen.confounders).toEqual([]);expect(pkg.readiness).toBe("ANALYSIS_ACTIVE");
  expect(()=>assertSaveReadyPackage(pkg)).toThrow("not SAVE_READY");
  await expect(proposePhysicsLearningCandidateFromAtlas({},authority(pkg))).rejects.toThrow("not SAVE_READY");
  expect(await listLearningCandidates(d2Property)).toEqual([]);
 });
 it("reproduces the recorded c0a2ea69 hosted payload and exact adapter rejection, then blocks its legacy ACTIVE package before Save",async()=>{
  const pkg=parseFrozenCandidatePackage(hostedFailure.package)!;
  expect(pkg.packageId).toBe("c0a2ea69-df16-4279-815c-5fb258dd9238");expect(pkg.confounders).toEqual([]);
  const context={...authority(pkg),actor:{id:pkg.proposerActorId,name:"Disposable D2 Owner",role:pkg.proposerRole},frozenPackage:undefined};
  expect(()=>buildAtlasLearningCandidateInput(hostedFailure.failedProposal,context)).toThrow("Confounder review must record at least one finding or an explicit none-found result.");
  expect(()=>assertSaveReadyPackage(pkg)).toThrow("not SAVE_READY");
  await expect(proposePhysicsLearningCandidateFromAtlas(hostedFailure.failedProposal,{...context,frozenPackage:pkg})).rejects.toThrow("not SAVE_READY");
  expect(await listLearningCandidates(d2Property)).toHaveLength(0);
 });
 it.each(["NONE_FOUND","FINDINGS","UNKNOWN"] as const)("normalizes explicit confounder %s without model generation",async(status)=>{
  const {context,reasoning,reviews,frozen}=await fixture();
  reviews.confounders={...reviews.confounders,status,...(status==="NONE_FOUND"?{findingObligationIds:[]}:{})};
  const pkg=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor);
  expect(pkg.readiness).toBe("SAVE_READY");expect(pkg.persistableCandidate!.candidate.confounders[0]).toContain(status+":");
 });
 for(const domain of candidateReviewDomains){
  it.each([[],null,undefined,"",{status:"NOT_EVALUATED",claimIndexes:[],findingObligationIds:[]},{status:"FINDINGS",claimIndexes:[],findingObligationIds:[]},{status:"UNKNOWN",claimIndexes:[],findingObligationIds:[]},{status:"invalid"}])(`blocks ambiguous/malformed ${domain}: %j before Save`,async(bad)=>{
   const {context,reasoning,reviews,frozen}=await fixture();
   const changed:any={...reviews,[domain]:bad};if(bad===undefined)delete changed[domain];
   const pkg=await prepareSaveReadyPackage(frozen,reasoning,changed,context,actor);
   expect(pkg.readiness).toBe("ANALYSIS_ACTIVE");expect(pkg.persistableCandidate).toBeUndefined();
   expect(await listLearningCandidates(d2Property)).toEqual([]);
  });
 }
 it("rejects invalid references and UNKNOWN that points to an established fact",async()=>{
  const {reviews,reasoning}=await fixture();
  for(const review of [{status:"UNKNOWN",claimIndexes:[0],findingObligationIds:[]},{status:"FINDINGS",claimIndexes:[99],findingObligationIds:[]},{status:"FINDINGS",claimIndexes:[],findingObligationIds:["invented"]}])expect(()=>normalizeCandidateReviews({...reviews,confounders:review},reasoning)).toThrow("invalid");
 });
 it("rejects NONE_FOUND counterexamples when governed contradiction is present",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture();reviews.counterexamples={status:"NONE_FOUND",claimIndexes:[],findingObligationIds:[]};
  expect((await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor)).readiness).toBe("ANALYSIS_ACTIVE");
 });
 it("requires review slots only for D2, leaving the C2 schema unchanged",()=>{
  expect(buildAtlasGovernedResponseSchema([]).properties).not.toHaveProperty("candidateReviews");
  expect(buildAtlasGovernedResponseSchema([],true).required).toContain("candidateReviews");
 });
 it("has explicit normalization and dry-validation states; incomplete analysis cannot enter persistence",()=>{
  expect(transitionAtlasD2State("VALIDATED_ANALYSIS","NORMALIZE_CANDIDATE")).toBe("NORMALIZE_CANDIDATE");
  expect(transitionAtlasD2State("NORMALIZE_CANDIDATE","DRY_VALIDATE_D1_CONTRACT")).toBe("DRY_VALIDATE_D1_CONTRACT");
  expect(transitionAtlasD2State("DRY_VALIDATE_D1_CONTRACT","SAVE_READY")).toBe("SAVE_READY");
  expect(()=>transitionAtlasD2State("ANALYSIS_ACTIVE","EXPLICIT_SAVE_INTENT")).toThrow();
 });
 it("preserves frozen metadata and actual D1 persistence, duplicate defense and non-operative boundary",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture();const before=structuredClone(governedPhysicsFixture());
  const pkg=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor),payload=pkg.persistableCandidate!.proposalPayload;
  const first=await proposePhysicsLearningCandidateFromAtlas(payload,authority(pkg));
  expect(first.created).toBe(true);const rows=await listLearningCandidates(d2Property);expect(rows).toHaveLength(1);
  expect(rows[0]).toEqual(pkg.persistableCandidate!.candidate);expect(await listLearningCandidateEvents(d2Property,rows[0].id)).toHaveLength(1);
  expect(await proposePhysicsLearningCandidateFromAtlas(payload,authority(pkg))).toMatchObject({duplicate:true,created:false});
  expect(rows[0].resultingDraftVersionId).toBeNull();await expect(storage.registry.mock.results.at(-1)!.value).resolves.toEqual(before);
 });
 it("retains D1 final authority after readiness when canonical evidence disappears",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture();const pkg=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor);
  storage.registry.mockResolvedValue(governedPhysicsFixture().map(entry=>({...entry,classifications:[]})));
  await expect(proposePhysicsLearningCandidateFromAtlas(pkg.persistableCandidate!.proposalPayload,authority(pkg))).rejects.toThrow("evidence does not resolve");
  expect(await listLearningCandidates(d2Property)).toHaveLength(0);
 });
 it("preserves SAVE_READY through JSONB object-key reordering without changing the payload or failing final D1 validation",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture();const ready=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor);
  const reordered=(value:unknown):unknown=>Array.isArray(value)?value.map(reordered):value&&typeof value==="object"?Object.fromEntries(Object.entries(value).reverse().map(([key,item])=>[key,reordered(item)])):value;
  const restored=parseFrozenCandidatePackage(JSON.parse(JSON.stringify(reordered(ready))))!;
  expect(restored).toEqual(ready);expect(()=>assertSaveReadyPackage(restored)).not.toThrow();
  expect(await proposePhysicsLearningCandidateFromAtlas(restored.persistableCandidate!.proposalPayload,authority(restored))).toMatchObject({created:true});
  expect(await listLearningCandidates(d2Property)).toEqual([ready.persistableCandidate!.candidate]);
 });
 it("blocks authority, payload and source changes after SAVE_READY",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture();const pkg=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor);
  const scope={package:pkg,ownerUserId:actor.id,threadId:"thread-test",actor,canPropose:true,inspected:context};
  expect(()=>assertFrozenCandidatePackageCurrent({...scope,inspected:{...context,sourceFingerprint:"changed"}})).toThrow("source identity changed");
  expect(()=>assertFrozenCandidatePackageCurrent({...scope,actor:{...actor,role:"Reception"}})).toThrow("authority changed");
  await expect(proposePhysicsLearningCandidateFromAtlas(pkg.persistableCandidate!.proposalPayload,{...authority(pkg),actor:{...actor,name:"spoofed"}})).rejects.toThrow("authority changed");
  const tampered=structuredClone(pkg);tampered.persistableCandidate!.input.confounders=[];
  expect(()=>assertSaveReadyPackage(tampered)).toThrow("integrity changed");
 });
 it("rejects invalid action-specific targets and statements before Save",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture();
  const ready=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor),payload=ready.persistableCandidate!.proposalPayload;
  for(const action of ["REVISE","CHALLENGE"]){const parsed=buildAtlasLearningCandidateInput({...payload,proposed_action:action,proposed_statement:""},{...authority(ready),frozenPackage:undefined});await expect(validateLearningCandidateForPersistence(parsed)).rejects.toThrow("proposed statement");}
  const parsed=buildAtlasLearningCandidateInput({...payload,proposed_action:"NEW"},{...authority(ready),frozenPackage:undefined});await expect(validateLearningCandidateForPersistence(parsed)).rejects.toThrow("cannot target");
 });
 it("every persisted field is sealed and cannot be changed or omitted before Save",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture(),ready=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor);
  for(const field of Object.keys(ready.persistableCandidate!.candidate)){
   const tampered=structuredClone(ready);delete (tampered.persistableCandidate!.candidate as any)[field];expect(()=>assertSaveReadyPackage(tampered)).toThrow("integrity changed");
  }
 });
 it("rejects every required proposal field's null, omitted, blank and malformed representation before Save",async()=>{
  const {context,reasoning,reviews,frozen}=await fixture(),ready=await prepareSaveReadyPackage(frozen,reasoning,reviews,context,actor),payload=ready.persistableCandidate!.proposalPayload;
  const required=["proposed_action","source_cutoff","source_fingerprint","observation_window","pattern_classification","supporting_evidence_classification_ids","missing_evidence","alternative_explanations","confounders","missing_variables","counterexample_review","selection_bias_review","survivorship_bias_review","temporal_stability_review","source_completeness_review","independence_review","contradiction_review","ambiguity_review","causal_state","proposal_reason","atlas_analysis","atlas_critique"];
  for(const field of required)for(const invalid of [null,undefined,"",[],{invalid:true}]){
   const changed={...payload,[field]:invalid};if(invalid===undefined)delete changed[field];
   await expect((async()=>validateLearningCandidateForPersistence(buildAtlasLearningCandidateInput(changed,{...authority(ready),frozenPackage:undefined})))(),field).rejects.toThrow();
  }
 });
 it("valid analysis → ambiguous discussion → explicit Save preserves the dry-validated package with no Save provider call or normalization",async()=>{
  const {reasoning,reviews}=await fixture();
  const messages:any[]=[{role:"user",content:d2Prompt,context:{}}];storage.messages.mockImplementation(async()=>messages);
  const response=(output:unknown[])=>new Response(JSON.stringify({id:crypto.randomUUID(),status:"completed",output}),{status:200});
  const provider=vi.fn().mockResolvedValueOnce(response([{type:"function_call",name:"inspect_learning_candidate_context",call_id:"inspect",arguments:JSON.stringify({target_proposition_id:d2Proposition,target_version_id:d2Version})}])).mockResolvedValueOnce(response([{type:"message",content:[{type:"output_text",text:JSON.stringify({...reasoning,candidateReviews:reviews})}]}]));
  vi.stubGlobal("fetch",provider);
  const input={owner:{id:actor.id,displayName:actor.name,role:actor.role},threadId:"thread-test",screen:{},canProposeLearningCandidate:true};
  const analysis=await runAtlasTurn(input),pkg=analysis.learningCandidatePackage!;
  expect(pkg.readiness).toBe("SAVE_READY");expect(await listLearningCandidates(d2Property)).toHaveLength(0);expect(provider).toHaveBeenCalledTimes(2);
  expect(JSON.parse(provider.mock.calls[1][1].body).text.format.schema.required).toContain("candidateReviews");
  messages.push({role:"assistant",content:analysis.answer,context:buildAtlasAssistantContext(analysis)},{role:"user",content:"Should we save this as a Learning Candidate?",context:{}});
  provider.mockResolvedValueOnce(response([{type:"message",content:[{type:"output_text",text:"Nothing has been saved."}]}]));
  const discussion=await runAtlasTurn(input);expect(discussion.learningCandidatePackage).toEqual(pkg);expect(await listLearningCandidates(d2Property)).toHaveLength(0);
  messages.push({role:"assistant",content:discussion.answer,context:buildAtlasAssistantContext(discussion)},{role:"user",content:"Save this as a Learning Candidate for review.",context:{}});
  provider.mockClear();storage.getKey.mockClear();
  const saved=await runAtlasTurn(input);expect(provider).not.toHaveBeenCalled();expect(storage.getKey).not.toHaveBeenCalled();
  expect(saved.learningCandidatePackageLifecycle).toMatchObject({packageId:pkg.packageId,state:"CONSUMED"});
  const rows=await listLearningCandidates(d2Property);expect(rows).toEqual([pkg.persistableCandidate!.candidate]);expect(await listLearningCandidateEvents(d2Property,rows[0].id)).toHaveLength(1);
  expect(rows[0].proposedAction).toBe("CHALLENGE");expect(rows[0].targetVersionId).toBe(d2Version);
  vi.unstubAllGlobals();
 });
 it("the single existing repair preserves review statuses and creates readiness only after complete reasoning validation",async()=>{
  const {reasoning,reviews}=await fixture();
  const rejected=structuredClone({...reasoning,candidateReviews:reviews});
  rejected.requiredFindings.find(finding=>finding.obligationId.includes("CONTRADICTION_DISCLOSURE"))!.statement="A contradictory value 14 weakens the possible pattern.";
  storage.messages.mockResolvedValue([{role:"user",content:d2Prompt,context:{}}]);
  const response=(output:unknown[])=>new Response(JSON.stringify({id:crypto.randomUUID(),status:"completed",output}),{status:200});
  const provider=vi.fn().mockResolvedValueOnce(response([{type:"function_call",name:"inspect_learning_candidate_context",call_id:"inspect",arguments:JSON.stringify({target_proposition_id:d2Proposition,target_version_id:d2Version})}])).mockResolvedValueOnce(response([{type:"message",content:[{type:"output_text",text:JSON.stringify(rejected)}]}])).mockResolvedValueOnce(response([{type:"message",content:[{type:"output_text",text:JSON.stringify({...reasoning,candidateReviews:reviews})}]}]));
  vi.stubGlobal("fetch",async(...args:Parameters<typeof fetch>)=>asAtlasPatchProviderResponse(await provider(...args),args[1]));
  const result=await runAtlasTurn({owner:{id:actor.id,displayName:actor.name,role:actor.role},threadId:"thread-test",screen:{},canProposeLearningCandidate:true});
  expect(result.repair?.passed).toBe(true);expect(result.learningCandidatePackage?.readiness).toBe("SAVE_READY");
  expect(result.learningCandidatePackage!.persistableCandidate!.reviews).toEqual(reviews);
  expect(provider).toHaveBeenCalledTimes(3);expect(JSON.parse(provider.mock.calls[2][1].body).tools).toEqual([]);
  expect(await listLearningCandidates(d2Property)).toHaveLength(0);
 });
});
