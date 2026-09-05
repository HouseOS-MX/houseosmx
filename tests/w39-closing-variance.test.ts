import {describe,expect,it} from "vitest";
import {apapachoFrontDeskLiveChecklists,apapachoFrontDeskLiveStandards} from "@/config/properties/apapacho-front-desk-live-standards";
import {closingControlStatus,closingVariance,normalizeClosingReconciliationRecord} from "@/domain/front-desk-live-controls";
import {buildClosingRecord,type ClosingSource} from "@/server/front-desk-closing";
import {isAllowedSharedScope} from "@/server/shared-state-policy";

const source=(patch:Partial<ClosingSource>={}):ClosingSource=>({date:"2026-09-05",currency:"MXN",status:"LIVE",fetchedAt:"2026-09-05T19:00:00.000Z",expectedCard:1000,expectedCash:500,message:"Cloudbeds Accounting API connected.",...patch});
const evidence=[{id:"ev-1",name:"closing.jpg",path:"2026-09-05/frontdesk-closing-2026-09-05/closing.jpg",contentType:"image/jpeg",size:100,uploadedAt:"2026-09-05T19:01:00.000Z",uploadedBy:"Reception"}];

describe("W3.9 closing variance",()=>{
 it("uses server source truth for expected card and cash totals and requires exact zero",()=>{
  const row=buildClosingRecord({source:source(),terminalTotal:1000,countedCash:500,submittedBy:"Reception",submittedAt:"2026-09-05T19:02:00.000Z",evidence});
  expect(row.cloudbedsCardTotal).toBe(1000);expect(row.expectedCash).toBe(500);
  expect(closingVariance(row)).toEqual({cardVariance:0,cashVariance:0,reconciled:true});
  expect(row.controlStatus).toBe("RECONCILED_PENDING_VERIFICATION");
 });

 it("keeps even a one-cent mismatch open instead of applying an invented tolerance",()=>{
  const row=buildClosingRecord({source:source(),terminalTotal:999.99,countedCash:500,submittedBy:"Reception",submittedAt:"2026-09-05T19:02:00.000Z",evidence});
  expect(closingVariance(row).cardVariance).toBe(-0.01);
  expect(closingControlStatus(row)).toBe("VARIANCE_OPEN");
 });

 it("fails closed when Cloudbeds Accounting is not LIVE",()=>{
  expect(()=>buildClosingRecord({source:source({status:"UNAVAILABLE",expectedCard:null,expectedCash:null}),terminalTotal:0,countedCash:0,submittedBy:"Reception",submittedAt:"2026-09-05T19:02:00.000Z",evidence})).toThrow(/not LIVE/);
 });

 it("requires closing photo evidence",()=>{
  expect(()=>buildClosingRecord({source:source(),terminalTotal:1000,countedCash:500,submittedBy:"Reception",submittedAt:"2026-09-05T19:02:00.000Z",evidence:[]})).toThrow(/photo evidence/);
 });

 it("normalizes persisted canonical provenance and recomputes status",()=>{
  const row=normalizeClosingReconciliationRecord({date:"2026-09-05",cloudbedsCardTotal:1000,terminalTotal:1100,expectedCash:500,countedCash:500,submittedAt:"2026-09-05T19:02:00.000Z",submittedBy:"Reception",sourceStatus:"LIVE",sourceFetchedAt:"2026-09-05T19:00:00.000Z",evidence});
  expect(row?.controlStatus).toBe("VARIANCE_OPEN");expect(row?.sourceStatus).toBe("LIVE");expect(row?.evidence).toHaveLength(1);
 });

 it("binds the source task to the published v2 Standard and concrete closing checklist",()=>{
  const standard=apapachoFrontDeskLiveStandards.find(row=>row.id==="std-frontdesk-closing"),checklist=apapachoFrontDeskLiveChecklists.find(row=>row.id==="cl-frontdesk-closing");
  expect(standard?.execution?.trigger).toBe("RUNTIME_TASK");
  expect(standard?.execution?.conditions).toContainEqual({field:"sourceRef",operator:"CONTAINS",value:"frontdesk-closing:"});
  expect(standard?.execution?.verificationPolicy).toBe("FUNCTIONAL_LEAD");
  expect(standard?.execution?.escalation).toContainEqual({afterMinutes:0,level:"ATTENTION",notify:["Front Desk"]});
  expect(checklist?.items.some(item=>item.evidence==="PHOTO")).toBe(true);
 });

 it("does not expose the closing ledger to generic shared-state writes",()=>{
  expect(isAllowedSharedScope("frontdesk-closing-2026-09-05")).toBe(false);
 });
});
