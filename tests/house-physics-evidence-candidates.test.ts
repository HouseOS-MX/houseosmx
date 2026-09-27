import {describe,expect,it} from "vitest";
import {eligibleRequirementEvidence,projectRequirementEvidenceCandidate} from "@/domain/physics-evidence-candidate";
import type {Requirement} from "@/domain/requirement";

const verifiedAt="2026-09-27T15:00:00.000Z";
const requirement=(patch:Partial<Requirement>={}):Requirement=>({
 id:"REQ-1",key:"P:CLOUDBEDS:turnover-1:BED:bed-1:std-turnover",propertyId:"P",source:"CLOUDBEDS",sourceRef:"turnover-1",
 subjectType:"BED",subjectId:"bed-1",observation:"Bed 1 turnover was inspected",requiredOutcome:"Bed is verified ready",priority:"HIGH",
 status:"VERIFIED",ownerFunction:"Cleaning",deadline:"2026-09-27T14:00:00.000Z",eventId:"EVENT-1",
 policy:{source:"PUBLISHED_STANDARD",standardId:"std-turnover",standardVersion:1,standardTitle:"Turnover",signalKey:"turnover:bed-1",evidencePolicy:["INSPECTION"],verificationPolicy:"HOUSE_OS_VERIFICATION",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},
 evidenceIds:["inspection:1"],verification:{result:"VERIFIED",verifiedAt,verifiedBy:"Front Desk",verifierPersonId:"person-1"},createdAt:"2026-09-27T12:00:00.000Z",updatedAt:verifiedAt,satisfiedAt:verifiedAt,...patch,
});

describe("House Physics current-truth evidence candidates",()=>{
 it("uses one stable deterministic identity across unchanged rereads",()=>{const row=requirement(),first=projectRequirementEvidenceCandidate(row),second=projectRequirementEvidenceCandidate(structuredClone(row));expect(first.evidenceId).toBe(second.evidenceId);expect(first.evidenceId).toContain("REQ-1");expect(first.eligible).toBe(true)});
 it("retains canonical source, Standard, Signal, action, subject and verifier provenance",()=>{const item=projectRequirementEvidenceCandidate(requirement());expect(item).toMatchObject({sourceType:"REQUIREMENT_VERIFICATION",source:"HOUSE_OS_REQUIREMENT",sourceRef:"requirement:REQ-1",domain:"Cleaning",subject:{type:"BED",id:"bed-1"},interventionRef:"EVENT-1",verificationState:"VERIFIED",completeness:"COMPLETE"});expect(item.provenance).toMatchObject({canonicalStore:"houseos_requirements",standard:{id:"std-turnover",version:1},signalKey:"turnover:bed-1",evidenceIds:["inspection:1"],independentlyVerified:true});expect(item.actualObservedAt).toBe(verifiedAt)});
 it("keeps verified and rejected outcomes distinct from completion state",()=>{const verified=projectRequirementEvidenceCandidate(requirement({status:"VERIFIED"})),rejected=projectRequirementEvidenceCandidate(requirement({status:"REJECTED",verification:{result:"REJECTED",verifiedAt,verifiedBy:"Front Desk",reason:"Bed failed inspection"}}));expect(verified.sourceTruth).toEqual({kind:"BOOLEAN",value:true});expect(rejected.sourceTruth).toEqual({kind:"BOOLEAN",value:false});expect(rejected.value.status).toBe("REJECTED");expect(rejected.verificationState).toBe("REJECTED")});
 it("keeps UNKNOWN and INCOMPLETE distinct and excludes them from eligible evidence",()=>{const item=projectRequirementEvidenceCandidate(requirement({status:"WAITING_VERIFICATION",verification:undefined,satisfiedAt:undefined}));expect(item.sourceTruth).toEqual({kind:"UNKNOWN"});expect(item.completeness).toBe("INCOMPLETE");expect(item.eligible).toBe(false);expect(eligibleRequirementEvidence([requirement(),requirement({id:"REQ-2",verification:undefined,status:"WAITING_VERIFICATION"})])).toHaveLength(1)});
 it("keeps conflicted truth explicit and ineligible",()=>{const item=projectRequirementEvidenceCandidate(requirement({status:"DISPUTED"}));expect(item.completeness).toBe("CONFLICT");expect(item.eligible).toBe(false)});
 it("performs no source mutation and preserves an earlier snapshot after the projection changes",()=>{const row=requirement(),before=JSON.stringify(row),snapshot=projectRequirementEvidenceCandidate(row);row.observation="A later operational projection";row.updatedAt="2026-09-27T16:00:00.000Z";expect(before).not.toBe(JSON.stringify(row));expect(snapshot.value.observation).toBe("Bed 1 turnover was inspected");expect(snapshot.provenance.sourceRowUpdatedAt).toBe(verifiedAt);expect(snapshot).not.toHaveProperty("causalConclusion")});
});
