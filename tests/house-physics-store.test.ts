import {beforeEach,describe,expect,it,vi} from "vitest";

vi.mock("server-only",()=>({}));
import {__resetPhysicsStoreForTests,classifyPhysicsEvidence,getPhysicsEntry,listPhysicsRegistry,proposePhysics,proposePhysicsVersion,publishPhysics,retirePhysics} from "@/server/house-physics-store";

const owner={id:"owner-1",name:"Owner",role:"Owner"};
const gm={id:"gm-1",name:"GM",role:"General Manager"};
const propertyId="8335835769864192";

describe("House Physics registry persistence projection",()=>{
 beforeEach(()=>{delete process.env.VERCEL;delete process.env.HOUSEOS_REQUIRE_MANAGED_DB;delete process.env.SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.SUPABASE_SECRET_KEY;delete process.env.SUPABASE_SERVICE_ROLE_KEY;__resetPhysicsStoreForTests()});
 it("keeps the published version current while a single proposed successor awaits governance",async()=>{
  const draft=await proposePhysics(propertyId,{id:"v1",propositionId:"11111111-1111-1111-1111-111111111111",propositionKey:"PHYS-001",domain:"Bar",title:"Social pace",statement:"Original statement",sourceType:"HUMAN_PROPOSAL",actor:owner});
  await publishPhysics(propertyId,draft.propositionId,1,owner);
  await proposePhysicsVersion(propertyId,draft.propositionId,{id:"v2",statement:"Revised statement",status:"TESTING",confidence:"EMERGING",sourceType:"HUMAN_REVISION",actor:gm});
  const pending=await getPhysicsEntry(propertyId,draft.propositionId);
  expect(pending?.current).toMatchObject({version:1,governanceState:"PUBLISHED",statement:"Original statement"});
  expect(pending?.versions).toHaveLength(2);
  await expect(proposePhysicsVersion(propertyId,draft.propositionId,{statement:"Competing draft",status:"TESTING",confidence:"EMERGING",sourceType:"HUMAN_REVISION",actor:gm})).rejects.toThrow(/pending draft/);
  await expect(retirePhysics(propertyId,draft.propositionId,"Retire",owner)).rejects.toThrow(/pending draft/);
 });
 it("publishes the pending successor without rewriting the historical version",async()=>{
  const draft=await proposePhysics(propertyId,{id:"v1",propositionId:"11111111-1111-1111-1111-111111111111",propositionKey:"PHYS-001",domain:"Bar",title:"Social pace",statement:"Original statement",sourceType:"HUMAN_PROPOSAL",actor:owner});
  await publishPhysics(propertyId,draft.propositionId,1,owner);
  await proposePhysicsVersion(propertyId,draft.propositionId,{id:"v2",statement:"Revised statement",status:"TESTING",confidence:"EMERGING",sourceType:"HUMAN_REVISION",actor:gm});
  await publishPhysics(propertyId,draft.propositionId,2,owner);
  const entry=(await listPhysicsRegistry(propertyId))[0];
  expect(entry.current).toMatchObject({version:2,governanceState:"PUBLISHED",statement:"Revised statement"});
  expect(entry.versions[0]).toMatchObject({version:1,statement:"Original statement",governanceState:"PUBLISHED"});
 });
 it("prevents an accidental duplicate and corrects only through append-only supersession",async()=>{
  const draft=await proposePhysics(propertyId,{id:"v1",propositionId:"11111111-1111-1111-1111-111111111111",propositionKey:"PHYS-001",domain:"Bar",title:"Social pace",statement:"Original statement",sourceType:"HUMAN_PROPOSAL",actor:owner});
  await publishPhysics(propertyId,draft.propositionId,1,owner);
  const input={evidenceId:"EV-1",relation:"SUPPORTS" as const,sourceType:"REQUIREMENT_VERIFICATION",source:"HOUSE_OS_REQUIREMENT",sourceRef:"requirement:R1",sourceTruth:{kind:"BOOLEAN" as const,value:true},observedAt:"2026-09-27T15:00:00Z",freshness:"ESTABLISHED",value:{requirementId:"R1"},provenance:{canonicalStore:"houseos_requirements"},rationale:"Initial governed reading",actor:gm};
  const simultaneous=await Promise.allSettled([classifyPhysicsEvidence(propertyId,draft.propositionId,1,input),classifyPhysicsEvidence(propertyId,draft.propositionId,1,input)]);
  expect(simultaneous.filter(row=>row.status==="fulfilled")).toHaveLength(1);
  const original=simultaneous.flatMap(row=>row.status==="fulfilled"?[row.value]:[])[0];
  await expect(classifyPhysicsEvidence(propertyId,draft.propositionId,1,input)).rejects.toThrow(/already classified/);
  const correction=await classifyPhysicsEvidence(propertyId,draft.propositionId,1,{...input,relation:"AMBIGUOUS",sourceTruth:{kind:"UNKNOWN"},rationale:"Corrected governed reading",supersedesClassificationId:original.id});
  const entry=await getPhysicsEntry(propertyId,draft.propositionId);
  expect(entry?.classifications).toHaveLength(2);expect(entry?.classifications[0].relation).toBe("SUPPORTS");expect(correction.supersedesClassificationId).toBe(original.id);
 });
});
