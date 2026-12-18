import {describe,expect,it} from "vitest";
import {apapachoNationalityCaptureStandardV1} from "@/config/properties/apapacho-nationality-capture-standard";
import {executableStandardErrors} from "@/domain/standard-execution";
import type {CanonicalNationalityPopulation} from "@/server/cloudbeds-nationality-audit";
import {incompleteGuestGeographyTruth,resolveNationalityRow,resolveResidenceCountryRow,type GuestNationalityTruth,type GuestTruthCounts} from "@/server/cloudbeds-nationalities";
import {buildNationalityCaptureRequirement,evaluateNationalityThreeS,NATIONALITY_SIGNAL_KEY,NATIONALITY_STANDARD_KEY,NATIONALITY_TRIGGER} from "@/server/nationality-three-s";

const stamp="2026-09-25T15:00:00.000Z";
const counts=(guests:GuestNationalityTruth[],key:"nationality"|"residenceCountry"):GuestTruthCounts=>guests.reduce((out,guest)=>{out[guest[key].state]++;out.total++;return out},{KNOWN:0,UNKNOWN:0,CONFLICT:0,INCOMPLETE:0,total:0});
const guest=(id:string|null,reservation:string|null,nationality:GuestNationalityTruth["nationality"],residence=resolveResidenceCountryRow({},stamp)):GuestNationalityTruth=>({guestReference:id?`guest:${id}`:`guest-unresolved:${reservation||"1"}`,reservationReference:reservation?`reservation:${reservation}`:null,nationality,residenceCountry:residence});
const read=(guests:GuestNationalityTruth[],expected=guests.length,complete=true):CanonicalNationalityPopulation=>({population:{date:"2026-09-25",expectedGuests:expected,guests:[],freshness:"LIVE",asOf:stamp},currentEnumerated:complete?expected:guests.filter(row=>row.guestReference.startsWith("guest:")).length,guests,profiles:[],nationalityTruth:counts(guests,"nationality"),residenceCountryTruth:counts(guests,"residenceCountry")});

describe("Three-S nationality capture policy",()=>{
  it("publishes the exact independent system-verified Standard",()=>{expect(apapachoNationalityCaptureStandardV1).toMatchObject({id:NATIONALITY_STANDARD_KEY,version:1,status:"PUBLISHED",execution:{enabled:true,trigger:NATIONALITY_TRIGGER,ownerFunction:"Front Desk",automaticAssignment:false,verificationPolicy:"SYSTEM · CLOUDBEDS",independentVerification:false,deadline:{source:"NONE"},escalation:[]}});expect(executableStandardErrors(apapachoNationalityCaptureStandardV1)).toEqual([])});
  it("accepts explicit guestNationality and rejects residence country as nationality",()=>{const explicit=resolveNationalityRow({guestNationality:"MX",guestCountry:"US"},stamp),residenceOnly=resolveNationalityRow({guestCountry:"MX",country:"US"},stamp);expect(explicit).toMatchObject({state:"KNOWN",normalizedValue:"MX",sourceField:"guestNationality"});expect(residenceOnly.state).toBe("UNKNOWN");expect(resolveResidenceCountryRow({guestCountry:"MX"},stamp).state).toBe("KNOWN")});
  it("counts each guest once, preserving different primary and companion sources",()=>{
    const residence=resolveResidenceCountryRow({guestCountry:"US"},stamp);
    const source=read([guest("1","shared",resolveNationalityRow({guestNationality:"MX"},stamp),residence),
      guest("2","shared",resolveNationalityRow({},stamp),residence)]);
    const result=evaluateNationalityThreeS(source,stamp);
    expect(result).toMatchObject({known:2,fromExplicitNationality:1,fromResidenceFallback:1,missing:0,auditResult:"COMPLIANT"});
    expect(result.subjects.map(s=>s.sourceField)).toEqual(["guestNationality","guestCountry"]);
    expect(source.nationalityTruth).toMatchObject({KNOWN:1,UNKNOWN:1});
    const old=buildNationalityCaptureRequirement(evaluateNationalityThreeS(read([guest("2","shared",resolveNationalityRow({},stamp))])));
    const current=buildNationalityCaptureRequirement(result,old);
    expect(current).toMatchObject({id:old.id,key:old.key,status:"VERIFIED",policy:{standardVersion:2,countryCapture:{fromResidence:1}}});
    expect(old.status).toBe("OPEN");
  });
  it("never clears conflicts, failed reads or unresolved identities with residence",()=>{
    const res=resolveResidenceCountryRow({guestCountry:"US"},stamp);
    const result=evaluateNationalityThreeS(read([
      guest("1","a",resolveNationalityRow({guestNationality:"MX",nationality:"CA"},stamp),res),
      guest("2","b",incompleteGuestGeographyTruth(stamp),res),
      guest(null,"c",resolveNationalityRow({},stamp),res),
      guest("3","d",resolveNationalityRow({},stamp),incompleteGuestGeographyTruth(stamp)),
    ]));
    expect(result).toMatchObject({unknown:3,conflict:1,missing:0,known:0,fromResidenceFallback:0});
  });
  it("maps a resolved blank authoritative profile to MISSING",()=>{const result=evaluateNationalityThreeS(read([guest("g1","r1",resolveNationalityRow({},stamp))]),stamp);expect(result).toMatchObject({eligibleGuests:1,resolvedIdentities:1,known:0,missing:1,unknown:0,conflict:0,auditResult:"NON_COMPLIANT",coverage:0});expect(result.missingSubjects).toHaveLength(1)});
  it("keeps an unresolved identity UNKNOWN and never fabricates a missing exception",()=>{const result=evaluateNationalityThreeS(read([guest(null,null,incompleteGuestGeographyTruth(stamp))],1,false),stamp);expect(result).toMatchObject({eligibleGuests:1,resolvedIdentities:0,unresolvedIdentities:1,missing:0,unknown:1,auditResult:"INCOMPLETE"});expect(result.missingSubjects).toEqual([])});
  it("keeps unavailable resolved profile detail UNKNOWN",()=>{const result=evaluateNationalityThreeS(read([guest("g1","r1",incompleteGuestGeographyTruth(stamp))],1,false),stamp);expect(result).toMatchObject({resolvedIdentities:1,missing:0,unknown:1,auditResult:"INCOMPLETE"})});
  it("preserves conflicting legitimate nationality aliases as CONFLICT with no silent winner",()=>{const truth=resolveNationalityRow({guestNationality:"MX",nationality:"US"},stamp),result=evaluateNationalityThreeS(read([guest("g1","r1",truth)]),stamp);expect(truth.state).toBe("CONFLICT");expect(result).toMatchObject({missing:0,unknown:0,conflict:1,auditResult:"INCOMPLETE"});expect(result.conflictSubjects).toHaveLength(1)});
  it("calculates KNOWN over determinable while keeping all-guest incompleteness explicit",()=>{const result=evaluateNationalityThreeS(read([guest("g1","r1",resolveNationalityRow({guestNationality:"MX"},stamp)),guest("g2","r2",resolveNationalityRow({},stamp)),guest(null,null,incompleteGuestGeographyTruth(stamp))],3,false),stamp);expect(result).toMatchObject({eligibleGuests:3,determinableGuests:2,known:1,missing:1,unknown:1,coverage:.5,auditResult:"NON_COMPLIANT"})});
  it("creates one normal-priority aggregate Requirement with exact missing guests",()=>{const evaluation=evaluateNationalityThreeS(read([guest("g1","r1",resolveNationalityRow({},stamp)),guest("g2","r2",resolveNationalityRow({guestNationality:"MX"},stamp)),guest(null,null,incompleteGuestGeographyTruth(stamp))],3,false),stamp),requirement=buildNationalityCaptureRequirement(evaluation);expect(requirement).toMatchObject({source:"SYSTEM",sourceRef:"nationality-capture-current",subjectType:"HOUSE",priority:"NORMAL",status:"OPEN",ownerFunction:"Front Desk",assignedPersonId:undefined,policy:{source:"PUBLISHED_STANDARD",standardId:NATIONALITY_STANDARD_KEY,standardVersion:2,automaticAssignment:false,deadlinePolicy:"NONE",escalationPolicy:[],signalKey:NATIONALITY_SIGNAL_KEY,unknownPopulation:1,exceptionSubjects:[{guestRef:"guest:g1",reservationRefs:["reservation:r1"],state:"MISSING"}]}});expect(requirement.policy.standardId).not.toBe("std-frontdesk-dob-capture");expect(requirement.policy.standardId).not.toBe("std-cloudbeds-turnover")});
  it("authoritative KNOWN clears the current exception and system-verifies",()=>{const missing=evaluateNationalityThreeS(read([guest("g1","r1",resolveNationalityRow({},stamp))]),stamp),known=evaluateNationalityThreeS(read([guest("g1","r1",resolveNationalityRow({guestNationality:"MX"},stamp))]),"2026-09-25T15:10:00.000Z"),before=buildNationalityCaptureRequirement(missing),after=buildNationalityCaptureRequirement(known,before);expect(before.status).toBe("OPEN");expect(after).toMatchObject({status:"VERIFIED",verification:{result:"VERIFIED",verifiedBy:"SYSTEM · Cloudbeds source truth"},policy:{exceptionSubjects:[]}})});
  it("checkout removes the current exception while prior evaluation remains historically non-compliant",()=>{const during=evaluateNationalityThreeS(read([guest("g1","r1",resolveNationalityRow({},stamp))]),stamp),after=evaluateNationalityThreeS(read([],0),"2026-09-26T15:00:00.000Z");expect(during.auditResult).toBe("NON_COMPLIANT");expect(after).toMatchObject({eligibleGuests:0,missing:0,unknown:0,conflict:0,auditResult:"COMPLIANT"});expect(after.fingerprint).not.toBe(during.fingerprint)});
  it("is idempotent for unchanged source truth and stores no nationality value or raw profile",()=>{const source=read([guest("g1","r1",resolveNationalityRow({guestNationality:"MX"},stamp))]),a=evaluateNationalityThreeS(source,stamp),b=evaluateNationalityThreeS(source,"2026-09-25T15:10:00.000Z"),serialized=JSON.stringify(a);expect(b.fingerprint).toBe(a.fingerprint);expect(serialized).not.toContain('"MX"');expect(serialized).not.toContain("guestCountry");expect(serialized).not.toContain("raw")});
  it("keeps the broad Guest Data Completeness control separate",()=>{const requirement=buildNationalityCaptureRequirement(evaluateNationalityThreeS(read([guest("g1","r1",resolveNationalityRow({},stamp))]),stamp));expect(requirement.sourceRef).toBe("nationality-capture-current");expect(requirement.policy.standardId).toBe(NATIONALITY_STANDARD_KEY);expect(requirement.policy.evidencePolicy).toEqual(["CLOUDBEDS_PMS_GUEST_COUNTRY_STATE"])});
});
