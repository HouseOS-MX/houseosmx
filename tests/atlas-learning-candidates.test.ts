import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));

import {buildAtlasLearningCandidateInput,assertFrozenCandidatePackageCurrent,deriveCandidateActionEligibility,deriveRecommendedCandidateAction,hasExplicitLearningCandidatePersistenceIntent,inspectLearningCandidateContext,isLearningCandidateRequest,parseFrozenCandidatePackage,proposePhysicsLearningCandidateFromAtlas,type AtlasFrozenCandidatePackage,type AtlasLearningCandidateContext} from "@/server/atlas-learning-candidates";
import {__resetPhysicsLearningStoreForTests,listLearningCandidateEvents,listLearningCandidates} from "@/server/house-physics-learning-store";
import {__resetPhysicsStoreForTests,classifyPhysicsEvidence,getPhysicsEntry,proposePhysics,publishPhysics} from "@/server/house-physics-store";
import {atlasCausalDisclosureContract,projectAtlasPhysicsRegistry} from "@/domain/atlas-physics-reasoning";
import type {PhysicsActor} from "@/domain/house-physics";

const propertyId="8335835769864192";
const propositionId="11111111-1111-1111-1111-111111111111";
const versionId="version-d2-1";
const owner:PhysicsActor={id:"owner-d2",name:"Owner D2",role:"Owner"};
const gm:PhysicsActor={id:"gm-d2",name:"GM D2",role:"General Manager"};
const reception:PhysicsActor={id:"reception-d2",name:"Reception D2",role:"Reception"};

async function seedGovernedPhysics(){
 const draft=await proposePhysics(propertyId,{id:versionId,propositionId,propositionKey:"PHYS-D2-001",domain:"Bar",title:"Comparable night pace",statement:"Comparable verified low-pace nights warrant a bounded applicability review.",conditions:{domain:"BAR",metric:"pace"},sourceType:"HUMAN_PROPOSAL",actor:owner,at:"2026-09-20T10:00:00Z"});
 await publishPhysics(propertyId,draft.propositionId,1,owner);
 const values=[
  {id:"classification-support",evidenceId:"EV-SUPPORT",relation:"SUPPORTS" as const,value:12},
  {id:"classification-contradict",evidenceId:"EV-CONTRADICT",relation:"CONTRADICTS" as const,value:24},
  {id:"classification-ambiguous",evidenceId:"EV-AMBIGUOUS",relation:"AMBIGUOUS" as const,value:16},
 ];
 for(const value of values)await classifyPhysicsEvidence(propertyId,propositionId,1,{...value,sourceType:"REQUIREMENT_VERIFICATION",source:"HOUSE_OS_REQUIREMENT",sourceRef:`requirement:${value.evidenceId}`,sourceTruth:{kind:"NUMBER",value:value.value},observedAt:"2026-09-24T22:00:00Z",freshness:"ESTABLISHED",value:{pace:value.value},provenance:{canonicalStore:"houseos_requirements"},rationale:"Canonical D2 fixture",actor:gm,at:"2026-09-24T22:05:00Z"});
 return(await getPhysicsEntry(propertyId,propositionId))!;
}

const args=(patch:Record<string,unknown>={})=>({
 proposed_action:"CHALLENGE",target_proposition_id:propositionId,target_version_id:versionId,
 proposed_statement:"The applicability boundary may be too broad for comparable low-pace nights.",proposed_conditions:{domain:"BAR",metric:"pace"},proposed_confidence:"EMERGING",proposed_status:"CONTESTED",
 source_cutoff:"2026-09-25T00:00:00Z",source_fingerprint:"d2-source-fingerprint",observation_window:{from:"2026-09-20T00:00:00Z",to:"2026-09-24T23:00:00Z"},pattern_classification:"REPEATED_PATTERN",
 supporting_evidence_classification_ids:["classification-support"],contradicting_evidence_classification_ids:["classification-contradict"],ambiguous_evidence_classification_ids:["classification-ambiguous"],missing_evidence:["Independent comparable-night cohort"],
 contradiction_review:"A verified higher-pace comparable night weakens a universal interpretation.",ambiguity_review:"One canonical observation remains ambiguous.",counterexample_review:"The higher-pace night is a recorded counterexample.",alternative_explanations:["Event mix","Weather"],confounders:["Occupancy","Day of week"],missing_variables:["Guest intent"],selection_bias_review:"The bounded window may overrepresent nights with complete records.",survivorship_bias_review:"Both successful and unsuccessful verified outcomes were inspected.",temporal_stability_review:"The pattern spans several nights but remains provisional.",source_completeness_review:"Only canonical classifications in the bounded registry were used.",independence_review:"Independence is not established because observations may share an operating context.",
 causal_state:"NOT_ESTABLISHED",proposal_reason:"The bounded conflict merits human governance review.",atlas_analysis:"The governed evidence shows a repeated association with a recorded counterexample.",atlas_critique:"The pattern may reflect event mix rather than the proposition boundary.",
 ...patch,
});

const context=(actor:PhysicsActor,patch:Partial<AtlasLearningCandidateContext>={}):AtlasLearningCandidateContext=>({actor,canPropose:true,explicitPersistenceIntent:true,contextInspected:true,governedContextPersistenceEligible:true,sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"d2-source-fingerprint",...patch});

beforeEach(()=>{
 delete process.env.VERCEL;delete process.env.HOUSEOS_REQUIRE_MANAGED_DB;delete process.env.SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.SUPABASE_SECRET_KEY;delete process.env.SUPABASE_SERVICE_ROLE_KEY;
 __resetPhysicsStoreForTests();__resetPhysicsLearningStoreForTests();
});

describe("Atlas D2 intent and read-only inspection",()=>{
 it("derives target-dependent candidate action eligibility",()=>{
  expect(deriveCandidateActionEligibility(propositionId,versionId)).toMatchObject({targetExists:true,allowedCandidateActions:["REVISE","CHALLENGE","RETIRE","NO_CHANGE"]});
  expect(deriveCandidateActionEligibility(null,null)).toMatchObject({targetExists:false,allowedCandidateActions:["NEW"]});
  expect(deriveRecommendedCandidateAction({eligibility:deriveCandidateActionEligibility(propositionId,versionId),userRequest:"What argues against this conclusion?",hasContradiction:true,hasAmbiguity:true})).toBe("CHALLENGE");
  expect(deriveRecommendedCandidateAction({eligibility:deriveCandidateActionEligibility(propositionId,versionId),userRequest:"Revise the existing boundary.",hasContradiction:false,hasAmbiguity:false})).toBe("REVISE");
 expect(deriveRecommendedCandidateAction({eligibility:deriveCandidateActionEligibility(null,null),userRequest:"Propose a new bounded proposition.",hasContradiction:false,hasAmbiguity:false})).toBe("NEW");
 });
 it("does not turn negated action language into positive candidate intent",()=>{
  const eligibility=deriveCandidateActionEligibility(propositionId,versionId);
  for(const request of["Do not revise this.","Do not retire this.","Do not challenge this.","We should not change this."])expect(deriveRecommendedCandidateAction({eligibility,userRequest:request,hasContradiction:false,hasAmbiguity:false})).toBe("NO_CHANGE");
  expect(deriveRecommendedCandidateAction({eligibility,userRequest:"Save this as a challenge.",hasContradiction:false,hasAmbiguity:false})).toBe("CHALLENGE");
  expect(deriveRecommendedCandidateAction({eligibility,userRequest:"Revise this candidate.",hasContradiction:false,hasAmbiguity:false})).toBe("REVISE");
 });
 it("accepts a structurally complete no-target NEW package",()=>{
  expect(parseFrozenCandidatePackage({packageId:"package-new",ownerUserId:owner.id,threadId:"thread-new",createdAt:"2026-09-25T00:01:00Z",lifecycleState:"ACTIVE",propertyId,targetPropositionId:null,targetVersionId:null,recommendedCandidateAction:"NEW",allowedCandidateActions:["NEW"],supportingEvidenceClassificationIds:["classification-support"],contradictingEvidenceClassificationIds:[],ambiguousEvidenceClassificationIds:[],missingInformation:["Independent cohort"],counterexampleReview:"None in the bounded set.",alternativeExplanations:["Other conditions"],confounders:["Unknown context"],biasReview:"Bounded.",independenceReview:"Not established.",causalState:"NOT_ESTABLISHED",sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"source-new",requiredFindingsFulfilled:["causality"],proposerActorId:owner.id,proposerRole:owner.role})).toMatchObject({recommendedCandidateAction:"NEW",targetPropositionId:null,targetVersionId:null});
 });
 it("revalidates frozen owner, authority, property, target, version, evidence, cutoff, and fingerprint",()=>{
  const frozen=parseFrozenCandidatePackage({packageId:"package-current",ownerUserId:owner.id,threadId:"thread-current",createdAt:"2026-09-25T00:01:00Z",lifecycleState:"ACTIVE",propertyId,targetPropositionId:propositionId,targetVersionId:versionId,recommendedCandidateAction:"CHALLENGE",allowedCandidateActions:["REVISE","CHALLENGE","RETIRE","NO_CHANGE"],supportingEvidenceClassificationIds:["classification-support"],contradictingEvidenceClassificationIds:["classification-contradict"],ambiguousEvidenceClassificationIds:["classification-ambiguous"],missingInformation:["Independent cohort"],counterexampleReview:"Counterexample retained.",alternativeExplanations:["Event mix"],confounders:["Occupancy"],biasReview:"Bounded.",independenceReview:"Not established.",causalState:"NOT_ESTABLISHED",sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"source-current",requiredFindingsFulfilled:["conflict"],proposerActorId:owner.id,proposerRole:owner.role})!;
  const current={propertyId,matchStatus:"MATCHED",resolvedPropositionId:propositionId,resolvedVersionId:versionId,persistenceEligible:true,sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"source-current",publishedPhysics:[{evidence:[{classificationId:"classification-support",relation:"SUPPORTS"},{classificationId:"classification-contradict",relation:"CONTRADICTS"},{classificationId:"classification-ambiguous",relation:"AMBIGUOUS"}]}]};
  const check=(patch:Record<string,unknown>={},scope:Record<string,unknown>={})=>()=>assertFrozenCandidatePackageCurrent({package:frozen,ownerUserId:owner.id,threadId:"thread-current",actor:owner,canPropose:true,inspected:{...current,...patch},...scope});
  expect(check()).not.toThrow();
  for(const patch of[{propertyId:"other-property"},{resolvedPropositionId:"other-proposition"},{resolvedVersionId:"other-version"},{sourceCutoff:"2026-09-25T00:01:00Z"},{sourceFingerprint:"other-source"},{publishedPhysics:[{evidence:[]}]}])expect(check(patch)).toThrow(/fresh governed analysis/);
  expect(check({}, {ownerUserId:"other-owner"})).toThrow(/scope or authority/);
  expect(check({}, {threadId:"other-thread"})).toThrow(/scope or authority/);
  expect(()=>assertFrozenCandidatePackageCurrent({package:frozen,ownerUserId:owner.id,threadId:"thread-current",actor:owner,canPropose:false,inspected:current})).toThrow(/PHYSICS_PROPOSE/);
 });
 it("distinguishes analysis from explicit candidate persistence",()=>{
  expect(isLearningCandidateRequest("Do you think we are learning something here from this pattern?")).toBe(true);
  for(const message of[
   "Do not save this.",
   "Do not propose a Learning Candidate.",
   "Should we save this?",
   "Could this become a Learning Candidate?",
   "Are we learning something here?",
   "What would a candidate look like?",
   "Are we learning something here about the published House Physics ‘Comparable night pace’? Do not save, submit, persist, record, create, or propose a Learning Candidate.",
  ])expect(hasExplicitLearningCandidatePersistenceIntent(message),message).toBe(false);
  for(const message of[
   "Save this as a Learning Candidate.",
   "Create the Learning Candidate.",
   "Submit this candidate for review.",
   "Propose this as a Learning Candidate.",
  ])expect(hasExplicitLearningCandidatePersistenceIntent(message),message).toBe(true);
 });

  it("resolves exact canonical selectors and retrieves governed support, contradiction, and ambiguity",async()=>{
   const entry=await seedGovernedPhysics();
   const result=await inspectLearningCandidateContext({query:"comparable",target_proposition_id:propositionId,target_version_id:versionId});
  expect(result).toMatchObject({matchStatus:"MATCHED",resolvedPropositionId:propositionId,resolvedVersionId:versionId,evidencePackageComplete:true,persistenceEligible:true});
  expect(result.publishedPhysics).toHaveLength(1);
  expect(result.publishedPhysics[0].evidence.map(item=>item.classificationId)).toEqual(["classification-support","classification-contradict","classification-ambiguous"]);
  expect(result.claims.map(item=>item.id)).toEqual([
   `physics:${propositionId}:v1`,
   "physics-evidence:classification-support",
   "physics-evidence:classification-contradict",
   "physics-evidence:classification-ambiguous",
  ]);
  expect(result.disclosureObligations).toEqual({contradictingClaimIds:["physics-evidence:classification-contradict"],ambiguousClaimIds:["physics-evidence:classification-ambiguous"]});
  expect(result.claims.some(item=>item.kind==="TOOL_RESULT"||item.id.startsWith("tool:"))).toBe(false);
  expect(result.evidencePolicy).toEqual(expect.objectContaining({privateMemoryAllowed:false,conversationStatementsAllowed:false,atlasStatementsAllowed:false}));
  expect(result.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
  expect(result.causalityAllowed).toEqual(["NON_CAUSAL","NOT_ESTABLISHED"]);
   expect(result.causalDisclosureContract).toEqual(atlasCausalDisclosureContract);
   expect(result.independencePolicy).toContain("not independent");
   const c2Projection=projectAtlasPhysicsRegistry([entry],{mode:"CURRENT",now:result.sourceCutoff});
   const c2Evidence=c2Projection.propositions[0].evidenceHistory.map(item=>({id:item.classification.id,active:item.active,provenanceState:item.provenanceState,usableAsCurrentFact:item.usableAsCurrentFact}));
   const d2Evidence=result.publishedPhysics[0].evidence.map(item=>({id:item.classificationId,active:item.active,provenanceState:item.provenanceState,usableAsCurrentFact:item.usableAsCurrentFact}));
   expect(d2Evidence).toEqual(c2Evidence);
   expect(result.claimSupportEligibility.filter(item=>item.claimKind==="EVIDENCE")).toEqual(c2Projection.claimSupportEligibility.filter(item=>item.claimKind==="EVIDENCE"));
   expect(result.causalDisclosureContract).toEqual(c2Projection.causalDisclosureContract);
   expect(await listLearningCandidates(propertyId)).toEqual([]);
  });

 it("resolves a unique exact title inside a long generated query",async()=>{
  await seedGovernedPhysics();
  const result=await inspectLearningCandidateContext({query:"Analyze whether repeated observations support the published House Physics proposition 'Comparable night pace', including counterexamples and ambiguity.",target_proposition_id:null,target_version_id:null});
  expect(result).toMatchObject({matchStatus:"MATCHED",resolvedPropositionId:propositionId,resolvedVersionId:versionId,evidencePackageComplete:true,persistenceEligible:true});
  expect(result.publishedPhysics[0].evidence.map(item=>item.relation)).toEqual(["SUPPORTS","CONTRADICTS","AMBIGUOUS"]);
  const byKey=await inspectLearningCandidateContext({query:"Review PHYS-D2-001 for a bounded candidate.",target_proposition_id:null,target_version_id:null});
  expect(byKey).toMatchObject({matchStatus:"MATCHED",resolvedPropositionId:propositionId,resolvedVersionId:versionId,persistenceEligible:true});
 });

 it("returns NO_MATCH for mismatched canonical pairs and incomplete evidence",async()=>{
  await seedGovernedPhysics();
  const mismatch=await inspectLearningCandidateContext({query:"comparable",target_proposition_id:propositionId,target_version_id:"wrong-version"});
  expect(mismatch).toMatchObject({matchStatus:"NO_MATCH",resolvedPropositionId:null,resolvedVersionId:null,evidencePackageComplete:false,persistenceEligible:false});

  const empty=await proposePhysics(propertyId,{id:"version-empty",propositionId:"22222222-2222-4222-8222-222222222222",propositionKey:"PHYS-D2-EMPTY",domain:"Bar",title:"Unclassified pace",statement:"This published proposition has no canonical support yet.",conditions:{domain:"BAR"},sourceType:"HUMAN_PROPOSAL",actor:owner,at:"2026-09-20T10:00:00Z"});
  await publishPhysics(propertyId,empty.propositionId,1,owner);
  const incomplete=await inspectLearningCandidateContext({query:"unclassified pace",target_proposition_id:empty.propositionId,target_version_id:empty.id});
  expect(incomplete).toMatchObject({matchStatus:"MATCHED",resolvedPropositionId:empty.propositionId,resolvedVersionId:empty.id,evidencePackageComplete:false,persistenceEligible:false});
 });

 it("returns AMBIGUOUS instead of guessing between duplicate normalized titles",async()=>{
  for(const [index,id] of["33333333-3333-4333-8333-333333333333","44444444-4444-4444-8444-444444444444"].entries()){
   const draft=await proposePhysics(propertyId,{id:`version-ambiguous-${index}`,propositionId:id,propositionKey:`PHYS-D2-AMBIGUOUS-${index}`,domain:"Bar",title:"Repeated pace signal",statement:`Bounded statement ${index}.`,conditions:{domain:"BAR"},sourceType:"HUMAN_PROPOSAL",actor:owner,at:"2026-09-20T10:00:00Z"});
   await publishPhysics(propertyId,draft.propositionId,1,owner);
  }
  const result=await inspectLearningCandidateContext({query:"What does the repeated pace signal show?",target_proposition_id:null,target_version_id:null});
  expect(result).toMatchObject({matchStatus:"AMBIGUOUS",resolvedPropositionId:null,resolvedVersionId:null,evidencePackageComplete:false,persistenceEligible:false});
 });
});

describe("Atlas D2 governed proposal",()=>{
 it("preserves the frozen action, target, evidence, fingerprint, and authority",async()=>{
  await seedGovernedPhysics();
  const frozen:AtlasFrozenCandidatePackage={packageId:"package-d2",ownerUserId:gm.id,threadId:"thread-d2",createdAt:"2026-09-25T00:01:00Z",lifecycleState:"ACTIVE",propertyId,targetPropositionId:propositionId,targetVersionId:versionId,recommendedCandidateAction:"CHALLENGE",allowedCandidateActions:["REVISE","CHALLENGE","RETIRE","NO_CHANGE"],supportingEvidenceClassificationIds:["classification-support"],contradictingEvidenceClassificationIds:["classification-contradict"],ambiguousEvidenceClassificationIds:["classification-ambiguous"],missingInformation:["Independent cohort"],counterexampleReview:"Counterexample retained.",alternativeExplanations:["Event mix"],confounders:["Occupancy"],biasReview:"Bias bounded.",independenceReview:"Not established.",causalState:"NOT_ESTABLISHED",sourceCutoff:"2026-09-25T00:00:00Z",sourceFingerprint:"d2-source-fingerprint",requiredFindingsFulfilled:["conflict"],proposerActorId:gm.id,proposerRole:gm.role};
  const frozenContext=context(gm) as AtlasLearningCandidateContext&{frozenPackage:AtlasFrozenCandidatePackage};frozenContext.frozenPackage=frozen;
  expect(()=>buildAtlasLearningCandidateInput(args({proposed_action:"NEW"}),frozenContext)).toThrow(/not eligible/);
  expect(()=>buildAtlasLearningCandidateInput(args({proposed_action:"REVISE"}),frozenContext)).toThrow(/preserve the validated CHALLENGE/);
  expect(()=>buildAtlasLearningCandidateInput(args({target_version_id:"other"}),frozenContext)).toThrow(/target does not match/);
  expect(()=>buildAtlasLearningCandidateInput(args({supporting_evidence_classification_ids:["other"]}),frozenContext)).toThrow(/evidence does not match/);
  expect(buildAtlasLearningCandidateInput(args(),frozenContext)).toMatchObject({proposedAction:"CHALLENGE",targetPropositionId:propositionId,targetVersionId:versionId});
  await expect(proposePhysicsLearningCandidateFromAtlas(args(),frozenContext)).rejects.toThrow("not SAVE_READY");
 });
 it("fails closed without explicit intent, authority, prior inspection, or complete critique",async()=>{
  await seedGovernedPhysics();
  await expect(proposePhysicsLearningCandidateFromAtlas(args(),context(gm,{explicitPersistenceIntent:false}))).rejects.toThrow(/explicit user intent/);
  await expect(proposePhysicsLearningCandidateFromAtlas(args(),context(gm,{governedContextPersistenceEligible:false}))).rejects.toThrow(/complete governed evidence context/);
  await expect(proposePhysicsLearningCandidateFromAtlas(args(),context(reception,{canPropose:false}))).rejects.toThrow(/PHYSICS_PROPOSE/);
  await expect(proposePhysicsLearningCandidateFromAtlas(args(),context(gm,{contextInspected:false}))).rejects.toThrow(/inspected/);
  await expect(proposePhysicsLearningCandidateFromAtlas(args(),context(gm,{sourceFingerprint:"different-inspection"}))).rejects.toThrow(/source basis/);
  await expect(proposePhysicsLearningCandidateFromAtlas(args({counterexample_review:""}),context(gm))).rejects.toThrow(/Counterexample review/);
  await expect(proposePhysicsLearningCandidateFromAtlas(args({supporting_evidence_classification_ids:[]}),context(gm))).rejects.toThrow(/supporting canonical evidence/);
  await expect(proposePhysicsLearningCandidateFromAtlas(args({alternative_explanations:[]}),context(gm))).rejects.toThrow(/Alternative-explanation review/);
  expect(await listLearningCandidates(propertyId)).toEqual([]);
 });

 it.each([["GM",gm],["Owner",owner]] as const)("lets an authorized %s create one critique-complete candidate without changing Physics",async(_label,actor)=>{
  const before=await seedGovernedPhysics(),beforeProjection=projectAtlasPhysicsRegistry([before],{mode:"CURRENT",now:"2026-09-25T01:00:00Z"});
  const sourceFingerprint=`source-${actor.id}`,result=await proposePhysicsLearningCandidateFromAtlas(args({source_fingerprint:sourceFingerprint}),context(actor,{sourceFingerprint}));
  const candidates=await listLearningCandidates(propertyId),after=(await getPhysicsEntry(propertyId,propositionId))!,afterProjection=projectAtlasPhysicsRegistry([after],{mode:"CURRENT",now:"2026-09-25T01:00:00Z"});
  expect(result).toMatchObject({created:true,duplicate:false,candidate:{action:"CHALLENGE",targetPropositionId:propositionId,targetVersionId:versionId,reviewState:"PROPOSED",causalState:"NOT_ESTABLISHED"},message:"This has not changed House Physics."});
  expect(candidates).toHaveLength(1);
  expect(candidates[0]).toMatchObject({createdBy:actor.id,createdByRole:actor.role,proposerType:"ATLAS_ANALYSIS",proposerActorId:actor.id,resultingDraftVersionId:null,supportingEvidenceReferences:[{classificationId:"classification-support"}],contradictingEvidenceReferences:[{classificationId:"classification-contradict"}],ambiguousEvidenceReferences:[{classificationId:"classification-ambiguous"}],missingEvidence:["Independent comparable-night cohort"],alternativeExplanations:["Event mix","Weather"],confounders:["Occupancy","Day of week"],causalState:"NOT_ESTABLISHED"});
  expect(candidates[0].atlasCritique).toContain("Observation-independence review:");
  expect(await listLearningCandidateEvents(propertyId,candidates[0].id)).toHaveLength(1);
  expect(after.versions).toHaveLength(1);
  expect(after.current).toEqual(before.current);
  expect(afterProjection).toEqual(beforeProjection);
 });

 it("prevents an equivalent open duplicate and reports material evidence change",async()=>{
  await seedGovernedPhysics();
  const firstInspection=await inspectLearningCandidateContext({query:"comparable",target_proposition_id:propositionId,target_version_id:versionId}),basis={sourceCutoff:firstInspection.sourceCutoff,sourceFingerprint:firstInspection.sourceFingerprint};
  await proposePhysicsLearningCandidateFromAtlas(args({source_cutoff:basis.sourceCutoff,source_fingerprint:basis.sourceFingerprint}),context(gm,basis));
  const secondInspection=await inspectLearningCandidateContext({query:"comparable night",target_proposition_id:propositionId,target_version_id:versionId});
  expect(secondInspection.sourceFingerprint).toBe(firstInspection.sourceFingerprint);
  expect(secondInspection.sourceCutoff).toBe(firstInspection.sourceCutoff);
  const repeatedArgs=args({source_cutoff:secondInspection.sourceCutoff,source_fingerprint:secondInspection.sourceFingerprint}),repeatedContext=context(gm,{sourceCutoff:secondInspection.sourceCutoff,sourceFingerprint:secondInspection.sourceFingerprint});
  const same=await proposePhysicsLearningCandidateFromAtlas(repeatedArgs,repeatedContext);
  const changed=await proposePhysicsLearningCandidateFromAtlas({...repeatedArgs,supporting_evidence_classification_ids:["classification-ambiguous"],ambiguous_evidence_classification_ids:["classification-support"]},repeatedContext);
  expect(same).toMatchObject({created:false,duplicate:true,materialEvidenceChange:false});
  expect(changed).toMatchObject({created:false,duplicate:true,materialEvidenceChange:true});
  expect(await listLearningCandidates(propertyId)).toHaveLength(1);
 });

 it("rejects private, conversational, nonexistent, and cross-property-style evidence identifiers",async()=>{
  await seedGovernedPhysics();
  for(const invalid of ["private-memory:1","atlas-message:1","missing-classification","other-property:classification-support"]){
   await expect(proposePhysicsLearningCandidateFromAtlas(args({supporting_evidence_classification_ids:[invalid]}),context(gm))).rejects.toThrow(/does not resolve/);
  }
  expect(await listLearningCandidates(propertyId)).toEqual([]);
 });

 it("cannot establish causality or invoke draft, publish, retire, evidence, or operational mutations",async()=>{
  await seedGovernedPhysics();
  await expect(proposePhysicsLearningCandidateFromAtlas(args({causal_state:"ESTABLISHED"}),context(owner))).rejects.toThrow(/Causal state is invalid/);
  const source=await import("node:fs").then(({readFileSync})=>readFileSync(new URL("../src/server/atlas-learning-candidates.ts",import.meta.url),"utf8"));
  expect(source).not.toMatch(/proposePhysicsVersion|publishPhysics|retirePhysics|classifyPhysicsEvidence|appendOperationalEvent|createRequirement/);
  expect(await listLearningCandidates(propertyId)).toEqual([]);
 });
});
