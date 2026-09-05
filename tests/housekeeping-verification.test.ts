import {describe,expect,it} from "vitest";
import {applyTurnoverVerification} from "@/domain/housekeeping-verification";
import type {CloudbedsWorkState} from "@/domain/cloudbeds-work";

const submitted=(patch:Partial<CloudbedsWorkState>={}):CloudbedsWorkState=>({status:"SUBMITTED",evidence:[],updatedAt:"2026-09-05T12:00:00.000Z",updatedBy:"Cleaner A",...patch});

describe("turnover independent verification",()=>{
 it("releases only a submitted turnover and preserves its evidence",()=>{
  const state=applyTurnoverVerification(submitted({evidence:[{id:"e1",name:"defect.jpg",path:"/e1",contentType:"image/jpeg",size:10,uploadedAt:null,uploadedBy:"Cleaner A"}]}),"VERIFY","Front Desk A",undefined,"2026-09-05T12:10:00.000Z");
  expect(state.status).toBe("VERIFIED");
  expect(state.verifier).toBe("Front Desk A");
  expect(state.evidence).toHaveLength(1);
  expect(state.rejectionReason).toBeUndefined();
 });

 it("does not allow the submitter to self-release VERIFIED READY",()=>{
  expect(()=>applyTurnoverVerification(submitted(),"VERIFY","Cleaner A")).toThrow(/Independent verification required/);
 });

 it("rejects the same submitted work item with a concrete reason",()=>{
  const state=applyTurnoverVerification(submitted(),"REJECT","Front Desk A","Bed linen not fitted","2026-09-05T12:11:00.000Z");
  expect(state.status).toBe("REJECTED");
  expect(state.rejectionReason).toBe("Bed linen not fitted");
  expect(state.verifier).toBe("Front Desk A");
 });

 it("requires a rejection reason",()=>{
  expect(()=>applyTurnoverVerification(submitted(),"REJECT","Front Desk A","   ")).toThrow(/Rejection requires/);
 });

 it("cannot verify work that Cleaning has not submitted",()=>{
  expect(()=>applyTurnoverVerification({status:"IN_PROGRESS",evidence:[],updatedBy:"Cleaner A"},"VERIFY","Front Desk A")).toThrow(/must be SUBMITTED/);
 });
});
