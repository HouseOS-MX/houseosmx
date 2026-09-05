import {describe,expect,it} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {applyRequirementLifecycle,emptyRequirementLifecycle,requirementClockSummary,type RequirementLifecycleControl} from "@/domain/requirement-lifecycle";

const requirement=(patch:Partial<Requirement>={}):Requirement=>({
 id:"req-1",key:"property:source:1",propertyId:"8335835769864192",source:"SYSTEM",sourceRef:"source-1",subjectType:"HOUSE",subjectId:"house",observation:"Outcome required",requiredOutcome:"Outcome achieved",priority:"NORMAL",status:"OPEN",ownerFunction:"Front Desk",assignedPersonId:"person-a",deadline:"2026-09-05T18:00:00.000Z",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-05T10:00:00.000Z",updatedAt:"2026-09-05T10:00:00.000Z",...patch,
});

describe("Requirement lifecycle overlay",()=>{
 it("keeps original Requirement age when ownership transfers",()=>{
  const base=requirement();const control:RequirementLifecycleControl={...emptyRequirementLifecycle(base.id),transfer:{previousPersonId:"person-a",nextPersonId:"person-b",reason:"Shift coverage",transferredAt:"2026-09-05T12:00:00.000Z",transferredBy:"Lead",acceptedAt:"2026-09-05T12:02:00.000Z",acceptedBy:"B"},updatedAt:"2026-09-05T12:02:00.000Z"};
  const effective=applyRequirementLifecycle(base,control),clocks=requirementClockSummary(base,control);
  expect(effective.createdAt).toBe("2026-09-05T10:00:00.000Z");expect(effective.assignedPersonId).toBe("person-b");expect(clocks.currentOwnerReceivedAt).toBe("2026-09-05T12:02:00.000Z");expect(clocks.currentOwnerAcceptedAt).toBe("2026-09-05T12:02:00.000Z");
 });
 it("keeps the outgoing owner accountable while a transfer is only pending",()=>{
  const base=requirement();const control:RequirementLifecycleControl={...emptyRequirementLifecycle(base.id),transfer:{previousPersonId:"person-a",nextPersonId:"person-b",reason:"Shift coverage",transferredAt:"2026-09-05T12:00:00.000Z",transferredBy:"A"},updatedAt:"2026-09-05T12:00:00.000Z"};
  const effective=applyRequirementLifecycle(base,control),clocks=requirementClockSummary(base,control);
  expect(effective.assignedPersonId).toBe("person-a");expect(clocks.currentOwnerReceivedAt).toBe(base.createdAt);expect(clocks.currentOwnerAcceptedAt).toBeNull();
 });
 it("preserves the original deadline when an extension changes what happens next",()=>{
  const base=requirement();const control:RequirementLifecycleControl={...emptyRequirementLifecycle(base.id),deadlineOverride:{originalDeadline:base.deadline!,deadline:"2026-09-05T20:00:00.000Z",reason:"External supplier",approvedAt:"2026-09-05T17:30:00.000Z",approvedBy:"GM",wasAlreadyLate:false},updatedAt:"2026-09-05T17:30:00.000Z"};
  const effective=applyRequirementLifecycle(base,control),clocks=requirementClockSummary(base,control);
  expect(effective.deadline).toBe("2026-09-05T20:00:00.000Z");expect(clocks.originalDeadline).toBe("2026-09-05T18:00:00.000Z");expect(clocks.currentDeadline).toBe("2026-09-05T20:00:00.000Z");
 });
 it("keeps BLOCKED visible across source refreshes",()=>{
  const base=requirement({status:"ASSIGNED",updatedAt:"2026-09-05T11:00:00.000Z"});const control:RequirementLifecycleControl={...emptyRequirementLifecycle(base.id),statusOverride:"BLOCKED",block:{blocker:"Replacement valve unavailable",impact:"Repair cannot finish",attemptedActions:["Called supplier"],recommendedNext:"Source alternate valve",neededUnblocker:"Lead approves alternate supplier",recordedAt:"2026-09-05T11:05:00.000Z",recordedBy:"Maintenance"},updatedAt:"2026-09-05T11:05:00.000Z"};
  expect(applyRequirementLifecycle(base,control).status).toBe("BLOCKED");
 });
 it("lets authoritative source verification close an operational hold",()=>{
  const base=requirement({status:"VERIFIED",satisfiedAt:"2026-09-05T12:00:00.000Z"});const control:RequirementLifecycleControl={...emptyRequirementLifecycle(base.id),statusOverride:"BLOCKED",updatedAt:"2026-09-05T11:00:00.000Z"};
  expect(applyRequirementLifecycle(base,control).status).toBe("VERIFIED");
 });
 it("keeps cancellation distinct from completion",()=>{
  const base=requirement();const control:RequirementLifecycleControl={...emptyRequirementLifecycle(base.id),statusOverride:"CANCELLED",cancellation:{reason:"Reservation cancelled",evidence:"Cloudbeds cancellation",cancelledAt:"2026-09-05T11:00:00.000Z",cancelledBy:"Lead"},updatedAt:"2026-09-05T11:00:00.000Z"};
  const effective=applyRequirementLifecycle(base,control);expect(effective.status).toBe("CANCELLED");expect(effective.satisfiedAt).toBeUndefined();
 });
});
