import {afterEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>({id:"local-owner",displayName:"Local owner",role:"Owner"})}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>({id:"local",mode:"USER",label:"Local",permissions:["PHYSICS_GOVERN","PHYSICS_PROPOSE"],properties:"ALL"})}));
import {createPhysicsLearningCandidate,transitionPhysicsLearningCandidate,type CreatePhysicsLearningCandidateInput} from "@/domain/house-physics-learning";
import {candidateToRow,physicsLearningCandidateFingerprint} from "@/server/house-physics-learning-store";
import {listPhysicsRegistry} from "@/server/house-physics-store";
import {materializePhysicsLearningCandidate} from "@/server/house-physics-materialization";
import {governedPhysicsSourceFingerprint,governedPhysicsSourceView} from "@/server/governed-physics-snapshot";
import {d2Cutoff,d2Property,governedPhysicsFixture} from "./helpers/governed-physics-fixture";

// Simulate PostgREST ordering, including valid equal classification timestamps.
// Use the real D2 registry reader, fingerprint, D1 dry validation and D3 wrapper.
function databaseRow(value:object,rename:Record<string,string>={}){
 return Object.fromEntries(Object.entries(value).map(([key,item])=>[rename[key]||key.replace(/[A-Z]/g,char=>`_${char.toLowerCase()}`),item]));
}
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
describe("D3 canonical source handoff compatibility",()=>{
 it.each([false,true])("unchanged tied evidence reaches RPC; actual source drift=%s fails closed",async drift=>{
  vi.stubEnv("SUPABASE_URL","http://127.0.0.1:55439");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_local_fixture_only");
  const entry=governedPhysicsFixture()[0];
  entry.classifications.reverse().forEach(item=>{item.classifiedAt=d2Cutoff});
  const versions=entry.versions.map(item=>databaseRow(item,{conditions:"conditions_json"}));
  const evidence=entry.classifications.map(item=>databaseRow(item,{sourceTruth:"source_truth_json",value:"value_json",provenance:"provenance_json"}));
  let candidateRow:ReturnType<typeof candidateToRow>|undefined;
  const calls:string[]=[],rpc=vi.fn(async(body:string)=>{
   const payload=JSON.parse(body);
   expect(payload.p_expected_source_fingerprint).toBe(candidateRow!.source_fingerprint);
   expect(payload.p_expected_source_basis.evidence.map((item:{id:string})=>item.id)).toEqual(evidence.map(item=>item.id).sort());
   return {ok:true,candidateId:candidateRow!.id,draftVersionId:"local-draft",draftCreatedEventId:"local-event",proposedAction:"REVISE",reviewState:"APPROVED_FOR_DRAFT"};
  });
  vi.stubGlobal("fetch",vi.fn(async(input:string|URL|Request,init?:RequestInit)=>{
   const url=new URL(typeof input==="string"||input instanceof URL?input:input.url);calls.push(url.pathname+url.search);
   if(url.pathname.endsWith("/rpc/houseos_materialize_physics_learning_candidate_draft"))return Response.json(await rpc(String(init?.body)));
   if(url.pathname.endsWith("/houseos_physics_learning_candidates"))return Response.json([candidateRow]);
   if(url.pathname.endsWith("/houseos_physics_proposition_versions"))return Response.json(versions);
   if(url.pathname.endsWith("/houseos_physics_evidence_classifications")){
    const ordered=url.searchParams.get("order")==="id.asc"?[...evidence].sort((a,b)=>String(a.id).localeCompare(String(b.id))):evidence;
    return Response.json(ordered);
   }
   throw new Error("Unexpected local transport request");
  }));
  const canonical=(await listPhysicsRegistry(d2Property))[0],actor={id:"local-owner",name:"Local owner",role:"Owner"};
  const sourceFingerprint=governedPhysicsSourceFingerprint(d2Property,entry.propositionId,entry.current.id,[governedPhysicsSourceView(canonical,canonical.current,d2Cutoff)]);
  const input:Omit<CreatePhysicsLearningCandidateInput,"candidateFingerprint">={id:"d3000000-0000-4000-8000-000000000001",propertyId:d2Property,proposedAction:"REVISE",targetPropositionId:entry.propositionId,targetVersionId:entry.current.id,proposedStatement:"Exact approved statement.",proposedConditions:{},sourceCutoff:d2Cutoff,sourceFingerprint,observationWindow:{from:"2026-09-28T18:00:00.000Z",to:d2Cutoff},patternClassification:"REPEATED_PATTERN",supportingEvidenceReferences:[{canonicalType:"PHYSICS_EVIDENCE_CLASSIFICATION",classificationId:entry.classifications.find(item=>item.relation==="SUPPORTS")!.id,propertyId:d2Property}],counterexampleReview:"Reviewed",selectionBiasReview:"Reviewed",survivorshipBiasReview:"Reviewed",temporalStabilityReview:"Reviewed",sourceCompletenessReview:"Reviewed",causalState:"NOT_ESTABLISHED",proposalReason:"Governed review",proposerType:"HUMAN",actor};
  const created=createPhysicsLearningCandidate({...input,candidateFingerprint:physicsLearningCandidateFingerprint(input)});
  candidateRow=candidateToRow(transitionPhysicsLearningCandidate(transitionPhysicsLearningCandidate(created,"UNDER_REVIEW",actor,"Review"),"APPROVED_FOR_DRAFT",actor,"Approved"));
  if(drift)evidence[0].freshness="CHANGED_AFTER_APPROVAL";
  const result=materializePhysicsLearningCandidate(d2Property,candidateRow.id,"local-session");
  if(drift){await expect(result).rejects.toThrow(/source is stale/);expect(rpc).not.toHaveBeenCalled()}
  else{await expect(result).resolves.toMatchObject({ok:true,candidateId:candidateRow.id});expect(rpc).toHaveBeenCalledTimes(1)}
  expect(calls.filter(path=>path.includes("/rpc/")).length).toBe(drift?0:1);
 });
});
