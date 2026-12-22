import {describe,expect,it} from "vitest";
import {applyTurnoverVerification,requiresIndependentInspector} from "@/domain/housekeeping-verification";
import {TURNOVER_ACCEPTANCE_CRITERIA,TURNOVER_VERIFIED_READY_STANDARD} from "@/domain/turnover-acceptance";
import type {CloudbedsWorkState} from "@/domain/cloudbeds-work";

const submitted=(patch:Partial<CloudbedsWorkState>={}):CloudbedsWorkState=>({status:"SUBMITTED",evidence:[],updatedAt:"2026-09-05T12:00:00.000Z",updatedBy:"Cleaner A",...patch});
const accepted=TURNOVER_ACCEPTANCE_CRITERIA.map(item=>item.id);

describe("turnover independent verification",()=>{
 it("releases only a submitted turnover after complete physical acceptance and preserves its evidence",()=>{
  const state=applyTurnoverVerification(submitted({evidence:[{id:"e1",name:"defect.jpg",path:"/e1",contentType:"image/jpeg",size:10,uploadedAt:null,uploadedBy:"Cleaner A"}]}),"VERIFY","Front Desk A",undefined,"2026-09-05T12:10:00.000Z",accepted);
  expect(state.status).toBe("VERIFIED");
  expect(state.verifier).toBe("Front Desk A");
  expect(state.evidence).toHaveLength(1);
  expect(state.rejectionReason).toBeUndefined();
  expect(state.acceptance?.standard).toBe(TURNOVER_VERIFIED_READY_STANDARD);
  expect(state.acceptance?.criteria).toHaveLength(TURNOVER_ACCEPTANCE_CRITERIA.length);
  expect(state.acceptance?.verifiedBy).toBe("Front Desk A");
 });

 it("refuses VERIFIED READY when even one physical acceptance criterion is missing",()=>{
  expect(()=>applyTurnoverVerification(submitted(),"VERIFY","Front Desk A",undefined,"2026-09-05T12:10:00.000Z",accepted.slice(0,-1))).toThrow(/complete physical acceptance checklist/);
 });

 it("does not allow the submitter to self-release VERIFIED READY",()=>{
  expect(()=>applyTurnoverVerification(submitted(),"VERIFY","Cleaner A",undefined,undefined,accepted)).toThrow(/Independent verification required/);
 });

 it("rejects the same submitted work item with a concrete reason",()=>{
  const state=applyTurnoverVerification(submitted(),"REJECT","Front Desk A","Bed linen not fitted","2026-09-05T12:11:00.000Z");
  expect(state.status).toBe("REJECTED");
  expect(state.rejectionReason).toBe("Bed linen not fitted");
  expect(state.verifier).toBe("Front Desk A");
  expect(state.acceptance).toBeUndefined();
 });

 it("requires a rejection reason",()=>{
  expect(()=>applyTurnoverVerification(submitted(),"REJECT","Front Desk A","   ")).toThrow(/Rejection requires/);
 });

 it("cannot verify work that Cleaning has not submitted",()=>{
  expect(()=>applyTurnoverVerification({status:"IN_PROGRESS",evidence:[],updatedBy:"Cleaner A"},"VERIFY","Front Desk A",undefined,undefined,accepted)).toThrow(/must be SUBMITTED/);
 });
});

it('warns the starter and submitter before checks, with the same identity rules as release',()=>{
 for(const status of ['IN_PROGRESS','SUBMITTED'] as const){
  const row=submitted({status});
  expect(requiresIndependentInspector(row,' cleaner a ')).toBe(true);
  expect(requiresIndependentInspector(row,'Desk B')).toBe(false);
 }
 expect(requiresIndependentInspector(submitted({status:'REJECTED'}),'Cleaner A')).toBe(false);
});
