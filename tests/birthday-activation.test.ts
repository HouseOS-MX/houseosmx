import {describe,it,expect} from "vitest";
import {birthdayCalendarDate,birthdayDispositionCounts,evaluateBirthdayActivation,type BirthdayActivationInput} from "../src/domain/birthday-activation";
import {applyBirthdayLateDiscovery,applyGuestMomentCompletion,applyGuestMomentObservation,applyGuestMomentRetentionOptOut,guestMomentIsTerminal,normalizeGuestMomentState,type GuestMomentRecord} from "../src/domain/guest-moments";

const input=(overrides:Partial<BirthdayActivationInput>={}):BirthdayActivationInput=>({now:"2026-09-26T16:00:00Z",birthdayDate:"2026-09-26",guestIdentity:"g1",stayIdentity:"r1",sourceCurrent:true,stayConfirmed:true,available:true,discovery:{guestIdentity:"g1",stayIdentity:"r1",birthdayDate:"2026-09-26",firstKnownAt:"2026-09-23T16:00:00Z",evidenceRef:"canonical:1",firstDiscoveryEstablished:true},checkedInAt:"2026-09-22T16:00:00Z",planAuthorized:false,...overrides});
const record=():GuestMomentRecord=>({key:"r1:g1",kind:"BIRTHDAY",reservationID:"r1",guestID:"g1",guestName:"Fixture",birthdayDate:"2026-09-26",operatingDate:"2026-09-26",createdAt:"2026-09-23T16:00:00Z",status:"OBSERVING",observations:[],personalizationRetention:"ALLOWED"});
describe("Birthday calendar and historical truth",()=>{
 it("active high priority is not an execution failure before its deadline",()=>expect(evaluateBirthdayActivation(input())).toMatchObject({priority:"HIGH",audit:"NOT_YET_ENFORCEABLE",requirement:"ACTIVE"}));
 it("an expired authorized plan deadline is an execution miss",()=>expect(evaluateBirthdayActivation(input({planAuthorized:true,planDeadline:"2026-09-26T15:00:00Z"}))).toMatchObject({state:"MISSED",audit:"NON_COMPLIANT"}));
 it.each(["2026-99-99","2026-02-30"])("malformed birthday %s fails closed",birthdayDate=>expect(evaluateBirthdayActivation(input({birthdayDate}))).toMatchObject({state:"INCOMPLETE",requirement:"NONE"}));
 it("uses the birthday calendar before 07:00 House rollover",()=>expect(birthdayCalendarDate("2026-09-26T12:00:00Z")).toBe("2026-09-26"));
 it("known during the window and unresolved afterwards is MISSED",()=>expect(evaluateBirthdayActivation(input({now:"2026-09-27T12:00:00Z"}))).toMatchObject({state:"MISSED",audit:"NON_COMPLIANT",requirement:"TERMINALIZE"}));
 it.each([undefined,"2026-09-26T18:00:00Z"])("first established after window %s is late, never failure",checkedOutAt=>{
  const i=input({now:"2026-09-27T12:00:00Z",checkedOutAt});i.discovery!.firstKnownAt="2026-09-27T11:00:00Z";
  expect(evaluateBirthdayActivation(i)).toMatchObject({state:"LATE_DISCOVERY",audit:"INCOMPLETE",requirement:"TERMINALIZE",priority:null,reason:"BIRTHDAY_DISCOVERED_AFTER_ACTIONABLE_WINDOW"});
 });
 it("discovered while birthday is actionable begins HIGH",()=>{const i=input();i.discovery!.firstKnownAt=i.now;expect(evaluateBirthdayActivation(i)).toMatchObject({state:"ACTION_REQUIRED",priority:"HIGH",requirement:"ACTIVE"});});
 it("arrival birthday requires check-in availability",()=>{expect(evaluateBirthdayActivation(input({available:false})).requirement).toBe("NONE");expect(evaluateBirthdayActivation(input({checkedInAt:input().now})).requirement).toBe("ACTIVE");});
 it("departure birthday remains actionable before checkout",()=>expect(evaluateBirthdayActivation(input({checkedOutAt:"2026-09-26T18:00:00Z"}))).toMatchObject({requirement:"ACTIVE",actionableWindowEnd:"2026-09-26T18:00:00.000Z"}));
 it("early checkout is not a missed birthday",()=>expect(evaluateBirthdayActivation(input({checkedOutAt:"2026-09-25T18:00:00Z"}))).toMatchObject({state:"NOT_APPLICABLE",requirement:"TERMINALIZE"}));
 it.each([{birthdayDate:null},{guestIdentity:null},{stayIdentity:null}])("never invents an unresolved occurrence %j",overrides=>expect(evaluateBirthdayActivation(input(overrides))).toMatchObject({state:"INCOMPLETE",occurrence:null,requirement:"NONE"}));
 it("source unavailable does not produce late discovery",()=>{const i=input({sourceCurrent:false,now:"2026-09-28T12:00:00Z"});i.discovery!.firstKnownAt="2026-09-27T12:00:00Z";expect(evaluateBirthdayActivation(i).state).toBe("INCOMPLETE");});
 it("unknown first-discovery provenance is incomplete, never late",()=>{const i=input({now:"2026-09-28T12:00:00Z"});i.discovery={...i.discovery!,firstKnownAt:"2026-09-27T12:00:00Z",firstDiscoveryEstablished:false};expect(evaluateBirthdayActivation(i).state).toBe("INCOMPLETE");});
 it("mismatched or future discovery cannot establish action",()=>{const i=input();i.discovery!.stayIdentity="other";expect(evaluateBirthdayActivation(i).requirement).toBe("NONE");i.discovery!.stayIdentity="r1";i.discovery!.firstKnownAt="2027-01-01T00:00:00Z";expect(evaluateBirthdayActivation(i).requirement).toBe("NONE");});
 it("T-3 preparation is NORMAL",()=>expect(evaluateBirthdayActivation(input({now:"2026-09-23T18:00:00Z"}))).toMatchObject({state:"PREPARING",priority:"NORMAL",requirement:"ACTIVE"}));
 it("T-4 is not yet enforceable",()=>{const i=input({now:"2026-09-22T18:00:00Z"});i.discovery!.firstKnownAt="2026-09-22T16:00:00Z";expect(evaluateBirthdayActivation(i).requirement).toBe("NONE");});
 it("does not assert preparation deadline from date-only checkin",()=>expect(evaluateBirthdayActivation(input({checkedInAt:"2026-09-22"})).preparationDeadline).toBeNull());
 it("late entry has no retroactive preparation deadline",()=>{const i=input();i.discovery!.firstKnownAt=i.now;expect(evaluateBirthdayActivation(i).preparationDeadline).toBeNull();});
 it("governed plan deadline cannot extend past checkout",()=>expect(evaluateBirthdayActivation(input({checkedOutAt:"2026-09-26T18:00:00Z",planDeadline:"2026-09-27T01:00:00Z"})).deadline).toBe("2026-09-26T18:00:00.000Z"));
 it("approval alone cannot verify execution",()=>expect(evaluateBirthdayActivation(input({planAuthorized:true})).requirement).toBe("ACTIVE"));
 it("completion without recorded actions remains incomplete",()=>expect(evaluateBirthdayActivation(input({completion:"COMPLETED",planAuthorized:true}))).toMatchObject({audit:"INCOMPLETE",requirement:"NONE"}));
 it("completed authorized plan with recognition and preference verifies",()=>expect(evaluateBirthdayActivation(input({completion:"COMPLETED",recognitionRecorded:true,preference:"WANTS_ATTENTION",planAuthorized:true,mandatoryPlanActionsComplete:true}))).toMatchObject({state:"COMPLETED",audit:"COMPLIANT",requirement:"VERIFY"}));
 it("no attention preference verifies without an invented plan",()=>expect(evaluateBirthdayActivation(input({completion:"PREFERS_NO_ATTENTION",recognitionRecorded:true,preference:"NO_ATTENTION"}))).toMatchObject({state:"PREFERS_NO_ATTENTION",audit:"COMPLIANT",requirement:"VERIFY"}));
 it("counts late discovery separately from success and failure",()=>expect(birthdayDispositionCounts(["LATE_DISCOVERY","MISSED","COMPLETED","PREFERS_NO_ATTENTION","LATE_DISCOVERY"])).toEqual({completed:1,prefersNoAttention:1,missed:1,lateDiscovery:2}));
});
describe("Canonical late-discovery lifecycle",()=>{
 const evidence=()=>({discovery:{...input().discovery!,firstKnownAt:"2026-09-27T12:00:00Z"},actionableWindowEnd:"2026-09-27T05:59:59Z",sourceEvidenceRef:"canonical:checkout-and-dob"});
 it("preserves terminal provenance through normalization and opt-out",()=>{const r=applyBirthdayLateDiscovery(record(),evidence(),"2026-09-27T13:00:00Z");expect(guestMomentIsTerminal(r)).toBe(true);expect(normalizeGuestMomentState({[r.key]:r})[r.key]).toEqual(r);expect(applyGuestMomentRetentionOptOut(r,"Owner").status).toBe("LATE_DISCOVERY");});
 it("cannot be manually recorded through completion",()=>expect(()=>applyGuestMomentCompletion(record(),{disposition:"LATE_DISCOVERY",completedAt:"2026-09-27T13:00:00Z",completedBy:"Staff"})).toThrow(/canonical source/));
 it("rejects missing, unmatched and pre-window evidence",()=>{for(const e of [{...evidence(),sourceEvidenceRef:""},{...evidence(),discovery:{...evidence().discovery,guestIdentity:"other"}},{...evidence(),discovery:{...evidence().discovery,firstKnownAt:"2026-09-26T12:00:00Z"}}])expect(()=>applyBirthdayLateDiscovery(record(),e,"2026-09-27T13:00:00Z")).toThrow();});
 it.each(["COMPLETED","PREFERS_NO_ATTENTION","MISSED"] as const)("does not rewrite existing %s history",status=>expect(()=>applyBirthdayLateDiscovery({...record(),status},evidence(),"2026-09-27T13:00:00Z")).toThrow());
 it("late terminal cannot receive new observations",()=>{const r=applyBirthdayLateDiscovery(record(),evidence(),"2026-09-27T13:00:00Z");expect(()=>applyGuestMomentObservation(r,{id:"o",sourceFunction:"Front Desk",actor:"a",createdAt:"2026-09-27T14:00:00Z",actualContext:"UNCLEAR",socialContext:"UNCLEAR",note:""})).toThrow();});
});
