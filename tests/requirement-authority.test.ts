import {describe,expect,it} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {deadlineExtensionAuthority,roleCanExtendDeadline} from "@/domain/requirement-authority";

const requirement=(patch:Partial<Requirement>={}):Requirement=>({
 id:"req-1",key:"property:source:1",propertyId:"8335835769864192",source:"SYSTEM",sourceRef:"source-1",subjectType:"HOUSE",subjectId:"house",observation:"Outcome required",requiredOutcome:"Outcome achieved",priority:"NORMAL",status:"OPEN",ownerFunction:"Front Desk",deadline:"2026-09-05T18:00:00.000Z",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-05T10:00:00.000Z",updatedAt:"2026-09-05T10:00:00.000Z",...patch,
});

describe("Requirement deadline extension authority",()=>{
 it("allows normal work through scoped manager authority",()=>{
  expect(deadlineExtensionAuthority(requirement())).toBe("MANAGER");
  expect(roleCanExtendDeadline("Front Desk Lead","MANAGER")).toBe(true);
 });
 it("requires GM authority for high and critical work",()=>{
  expect(deadlineExtensionAuthority(requirement({priority:"HIGH"}))).toBe("GM");
  expect(deadlineExtensionAuthority(requirement({priority:"CRITICAL"}))).toBe("GM");
  expect(roleCanExtendDeadline("Operations Manager","GM")).toBe(false);
  expect(roleCanExtendDeadline("General Manager","GM")).toBe(true);
  expect(roleCanExtendDeadline("Owner","GM")).toBe(true);
 });
 it("requires GM authority for guest-impact work even when priority is normal",()=>{
  expect(deadlineExtensionAuthority(requirement({source:"GUEST",guestCaseId:"guest-1"}))).toBe("GM");
 });
 it("requires GM authority when authoritative source classifies the work as arrival work",()=>{
  expect(deadlineExtensionAuthority(requirement({source:"CLOUDBEDS"}),{isArrivalWork:true})).toBe("GM");
 });
});
