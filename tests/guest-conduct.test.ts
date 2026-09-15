import {describe,expect,it} from "vitest";
import {applyGuestConductAction,guestConductDefinition,guestConductOffenses,guestConductRequiredActions,notificationEvent,type GuestConductIncident} from "@/domain/guest-conduct";

const incident=(level:1|2|3|4|null):GuestConductIncident=>({propertyId:"P1",reservationID:"R1",offense:level===null?"OTHER_UNLISTED":"NOISE_AFTER_QUIET_HOURS",offenseLabel:"Observed conduct",qualifiers:{},policyLevel:level,classificationState:level===null?"MANAGEMENT_REVIEW_REQUIRED":"POLICY_ASSIGNED",description:"Observable facts",reportingActor:{id:"U1",displayName:"Reporter"},occurredAt:"2026-09-15T06:00:00.000Z",createdAt:"2026-09-15T06:01:00.000Z",managementNotification:level===1?"FRONT_DESK":level===2||level===null?"MANAGEMENT_WATCH":level===3?"MANAGEMENT_HIGH_PRIORITY":"MANAGEMENT_CRITICAL",requiredActions:[...guestConductRequiredActions(level)],evidenceReferences:[],witnessReferences:[],actionsTaken:[],outcome:level===null?"MANAGEMENT_REVIEW_REQUIRED":"OPEN",previousIncidentIds:[],blacklistReview:"NOT_REQUIRED"});
const manager={id:"M1",displayName:"Manager"};

describe("governed Guest Conduct & Safety policy",()=>{
 it("maps every listed offense to exactly one approved Level 1-4 and leaves only Other unclassified",()=>{
  expect(guestConductOffenses.filter(row=>row.level===1)).toHaveLength(8);
  expect(guestConductOffenses.filter(row=>row.level===2)).toHaveLength(11);
  expect(guestConductOffenses.filter(row=>row.level===3)).toHaveLength(14);
  expect(guestConductOffenses.filter(row=>row.level===4)).toHaveLength(9);
  expect(guestConductDefinition("OTHER_UNLISTED").level).toBeNull();
  expect(guestConductOffenses.every(row=>row.level===null||[1,2,3,4].includes(row.level))).toBe(true);
 });
 it("keeps unlisted conduct unresolved until management records a reasoned classification",()=>{
  const classified=applyGuestConductAction(incident(null),{type:"CLASSIFY",level:3,reason:"Observed threat meets the approved Level 3 policy."},manager,"2026-09-15T06:02:00.000Z");
  expect(classified.classificationState).toBe("MANAGEMENT_CLASSIFIED");
  expect(classified.policyLevel).toBe(3);expect(classified.managementOverride?.reason).toContain("Observed threat");
  expect(classified.futureManagementNotification).toEqual(notificationEvent());
 });
 it("enforces level-specific actions and never performs cancellation, refund, charge, contact, or blacklist automatically",()=>{
  expect(()=>applyGuestConductAction(incident(1),{type:"RECORD_FINAL_WARNING",note:"Wrong level"},manager,new Date().toISOString())).toThrow(/Level 2/);
  const removed=applyGuestConductAction(incident(3),{type:"RECORD_REMOVAL_OUTCOME",note:"Guest left after management instruction."},manager,"2026-09-15T06:03:00.000Z");
  expect(removed.outcome).toBe("REMOVAL_OUTCOME_RECORDED");expect(removed.blacklistReview).toBe("NOT_REQUIRED");
  expect(JSON.stringify(removed)).not.toMatch(/refund|charge|cancel|police contacted/i);
  const referred=applyGuestConductAction(removed,{type:"REFER_BLACKLIST_REVIEW",note:"Management review requested."},manager,"2026-09-15T06:04:00.000Z");
  expect(referred.blacklistReview).toBe("MANAGEMENT_REVIEW_REQUIRED");
 });
 it("retains evidence and witness references as append-only incident facts",()=>{
  const withEvidence=applyGuestConductAction(incident(2),{type:"ADD_EVIDENCE_REFERENCE",note:"Camera archive CAM-17"},manager,"2026-09-15T06:05:00.000Z");
  const withWitness=applyGuestConductAction(withEvidence,{type:"ADD_WITNESS_REFERENCE",note:"Staff user U-17"},manager,"2026-09-15T06:06:00.000Z");
  expect(withWitness.evidenceReferences).toEqual(["Camera archive CAM-17"]);expect(withWitness.witnessReferences).toEqual(["Staff user U-17"]);expect(withWitness.actionsTaken).toHaveLength(2);
 });
});
