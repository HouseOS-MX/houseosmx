import {describe,expect,it} from "vitest";
import {applyHousekeepingWorkAction} from "@/domain/housekeeping-workflow";
import {activeBlockingTurnoverDefects,validateTurnoverDefect} from "@/domain/housekeeping-defects";
import {cloudbedsVerificationInvalidationReason,effectiveCloudbedsWorkStatus} from "@/domain/cloudbeds-readiness";
import {mergeCloudbedsWorkRecords,type CloudbedsWorkItem,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {TURNOVER_ACCEPTANCE_CRITERIA,TURNOVER_VERIFIED_READY_STANDARD} from "@/domain/turnover-acceptance";
import {applyRequirementLifecycle,emptyRequirementLifecycle,requirementClockSummary} from "@/domain/requirement-lifecycle";
import {mergeRequirement,type Requirement} from "@/domain/requirement";
import {requirementCoverage,requirementCoverageIntervention} from "@/domain/requirement-coverage";
import {turnoverArrivalAssessment} from "@/domain/turnover-arrival-risk";
import type {MaintenanceTicket,RosterPerson,ScheduleAssignment} from "@/domain/tools";

const stamp="2026-09-05T10:00:00.000Z";
const acceptance=TURNOVER_ACCEPTANCE_CRITERIA.map(item=>item.id);
const turnoverRequirement=(patch:Partial<Requirement>={}):Requirement=>({
 id:"REQ-TURNOVER-1",key:"8335835769864192:CLOUDBEDS:turnover-1:ROOM:room-7:unbound",propertyId:"8335835769864192",source:"CLOUDBEDS",sourceRef:"turnover-1",subjectType:"ROOM",subjectId:"room-7",roomId:"room-7",observation:"TURNOVER · Room 7 · Bed 1",requiredOutcome:"Bed is independently VERIFIED READY before arrival",priority:"HIGH",status:"OPEN",ownerFunction:"Cleaning",assignedPersonId:"cleaner-1",deadline:"2026-09-05T14:00:00.000Z",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"HOUSE_OS_VERIFICATION",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:stamp,updatedAt:stamp,...patch,
});
const workItem:CloudbedsWorkItem={id:"turnover-1",kind:"TURNOVER",reservationID:"R-1",guestName:"Guest",roomID:"cb-bed-1",roomName:"Bed 1",units:1,priority:"SAME_DAY_ARRIVAL",ownerFunction:"Cleaning",dueAt:"Before 14:00",outcome:"Bed reaches VERIFIED READY",evidence:"Independent verification",arrivalDeadline:"14:00",houseRoomId:"room-7",houseRoomNumber:7,houseRoomName:"Room 7",bedNumber:1,mappingConfidence:"EXACT_ID"};
const maintenance=(patch:Partial<MaintenanceTicket>={}):MaintenanceTicket=>({id:"M-1",title:"Turnover defect",area:"Room 7 · Bed 1",problemClass:"OTHER_BLOCKING",severity:"CRITICAL",owner:"Maintenance",status:"OPEN",reportedAt:stamp,due:"2026-09-05T14:00:00.000Z",detail:"Door lock does not latch",evidence:[],sourceWorkId:"turnover-1",sourceRequirementId:"REQ-TURNOVER-1",defectImpact:"BLOCKING",...patch});
const people:RosterPerson[]=[{id:"cleaner-1",name:"Cleaner A",primaryFunction:"Cleaning",functions:["Cleaning"],phone:"",active:true},{id:"cleaner-2",name:"Cleaner B",primaryFunction:"Cleaning",functions:["Cleaning"],phone:"",active:true}];
const shift=(personId:string,start:string,end:string):ScheduleAssignment=>({id:`${personId}-${start}`,date:"2026-09-05",function:"Cleaning",position:"Cleaner",person:personId,personId,start,end,location:"House",status:"PUBLISHED"});

describe("W3 Housekeeping acceptance gate",()=>{
 it("runs one canonical turnover through start, submit, complete physical inspection and independent VERIFIED READY",()=>{
  const open:CloudbedsWorkState={status:"OPEN",evidence:[]};
  const started=applyHousekeepingWorkAction(open,"START","Cleaner A",undefined,"2026-09-05T10:01:00.000Z");
  expect(started.status).toBe("IN_PROGRESS");
  const submitted=applyHousekeepingWorkAction(started,"SUBMIT","Cleaner A",undefined,"2026-09-05T10:20:00.000Z");
  expect(submitted.status).toBe("SUBMITTED");
  const verified=applyHousekeepingWorkAction(submitted,"VERIFY","Front Desk A",undefined,"2026-09-05T10:25:00.000Z",acceptance);
  expect(verified.status).toBe("VERIFIED");expect(verified.verifier).toBe("Front Desk A");
  expect(verified.acceptance?.standard).toBe(TURNOVER_VERIFIED_READY_STANDARD);expect(verified.acceptance?.criteria).toHaveLength(acceptance.length);
 });

 it("will not declare READY from a partial checklist",()=>{
  const submitted:CloudbedsWorkState={status:"SUBMITTED",evidence:[],updatedBy:"Cleaner A"};
  expect(()=>applyHousekeepingWorkAction(submitted,"VERIFY","Front Desk A",undefined,"2026-09-05T10:25:00.000Z",acceptance.slice(0,-1))).toThrow(/complete physical acceptance checklist/);
 });

 it("rejects self-verification and returns a rejected turnover to rework without changing its identity",()=>{
  const started=applyHousekeepingWorkAction({status:"OPEN",evidence:[]},"START","Cleaner A",undefined,"2026-09-05T10:01:00.000Z");
  const submitted=applyHousekeepingWorkAction(started,"SUBMIT","Cleaner A",undefined,"2026-09-05T10:20:00.000Z");
  expect(()=>applyHousekeepingWorkAction(submitted,"VERIFY","Cleaner A",undefined,undefined,acceptance)).toThrow(/Independent verification/);
  const rejected=applyHousekeepingWorkAction(submitted,"REJECT","Front Desk A","Bathroom mirror is not clean","2026-09-05T10:25:00.000Z");
  expect(rejected.status).toBe("REJECTED");expect(rejected.rejectionReason).toMatch(/mirror/);
  const rework=applyHousekeepingWorkAction(rejected,"START","Cleaner A",undefined,"2026-09-05T10:27:00.000Z");
  expect(rework.status).toBe("IN_PROGRESS");expect(rework.rejectionReason).toBeUndefined();expect(rework.acceptance).toBeUndefined();
 });

 it("keeps blocking and non-blocking Maintenance consequences distinct",()=>{
  expect(validateTurnoverDefect({impact:"BLOCKING",problemClass:"SECURITY",detail:"Door lock does not latch"}).severity).toBe("CRITICAL");
  expect(validateTurnoverDefect({impact:"NON_BLOCKING",problemClass:"COSMETIC",detail:"Small paint chip"}).severity).toBe("NORMAL");
  expect(activeBlockingTurnoverDefects([maintenance()],"turnover-1")).toHaveLength(1);
  expect(activeBlockingTurnoverDefects([maintenance({status:"VERIFIED"})],"turnover-1")).toHaveLength(0);
  expect(activeBlockingTurnoverDefects([maintenance({defectImpact:"NON_BLOCKING",severity:"NORMAL",problemClass:"COSMETIC"})],"turnover-1")).toHaveLength(0);
 });

 it("invalidates READY when physical-bed truth becomes unsafe or discrepant",()=>{
  expect(cloudbedsVerificationInvalidationReason(workItem,true)).toMatch(/physical-bed discrepancy/);
  expect(effectiveCloudbedsWorkStatus(workItem,"VERIFIED",true)).toBe("OPEN");
  expect(effectiveCloudbedsWorkStatus({...workItem,roomBlocked:true},"VERIFIED",false)).toBe("OPEN");
 });

 it("preserves the canonical Requirement identity, age and evidence across source refresh",()=>{
  const existing=turnoverRequirement({status:"IN_PROGRESS",evidenceIds:["E-1"],createdAt:"2026-09-05T09:00:00.000Z"});
  const refreshed=turnoverRequirement({id:"NEW-ID-IGNORED",status:"OPEN",evidenceIds:[],createdAt:"2026-09-05T11:00:00.000Z",updatedAt:"2026-09-05T11:00:00.000Z"});
  const merged=mergeRequirement(existing,refreshed);
  expect(merged.id).toBe(existing.id);expect(merged.createdAt).toBe(existing.createdAt);expect(merged.evidenceIds).toContain("E-1");
 });

 it("preserves original clocks when ownership transfers and the new owner accepts later",()=>{
  const requirement=turnoverRequirement({createdAt:"2026-09-05T09:00:00.000Z"});
  const control={...emptyRequirementLifecycle(requirement.id,"2026-09-05T09:00:00.000Z"),transfer:{previousPersonId:"cleaner-1",nextPersonId:"cleaner-2",reason:"Shift handoff",transferredAt:"2026-09-05T10:00:00.000Z",transferredBy:"Lead",acceptedAt:"2026-09-05T10:04:00.000Z",acceptedBy:"Cleaner B"},updatedAt:"2026-09-05T10:04:00.000Z"};
  const effective=applyRequirementLifecycle(requirement,control);
  const clocks=requirementClockSummary(requirement,control);
  expect(effective.assignedPersonId).toBe("cleaner-2");expect(effective.createdAt).toBe("2026-09-05T09:00:00.000Z");expect(clocks.currentOwnerAcceptedAt).toBe("2026-09-05T10:04:00.000Z");
 });

 it("routes confirmed urgent owner unavailability upward instead of silently leaving the turnover assigned",()=>{
  const requirement=turnoverRequirement({assignedPersonId:"cleaner-1",priority:"HIGH"});
  const coverage=requirementCoverage(requirement,[shift("cleaner-1","08:00","10:00"),shift("cleaner-2","10:00","18:00")],people,new Date("2026-09-05T17:00:00.000Z"),"2026-09-05");
  expect(coverage.state).toBe("ASSIGNED_OWNER_UNAVAILABLE");expect(requirementCoverageIntervention(requirement,coverage).level).toBe("GM");
 });

 it("enforces the approved arrival-risk ladder without escalating time alone to Owner",()=>{
  expect(turnoverArrivalAssessment(181,false,"LIVE").risk).toBe("NORMAL");
  expect(turnoverArrivalAssessment(180,false,"LIVE").risk).toBe("ATTENTION");
  expect(turnoverArrivalAssessment(90,false,"LIVE").intervention.level).toBe("MANAGER");
  expect(turnoverArrivalAssessment(30,false,"LIVE").intervention.level).toBe("GM");
  expect(turnoverArrivalAssessment(-1,false,"LIVE").intervention.level).toBe("GM");
 });

 it("merges cross-device snapshots by authoritative update time and preserves acceptance evidence",()=>{
  const acceptedState:CloudbedsWorkState={status:"VERIFIED",evidence:[],updatedAt:"2026-09-05T10:05:00.000Z",updatedBy:"Front Desk A",verifier:"Front Desk A",acceptance:{standard:TURNOVER_VERIFIED_READY_STANDARD,criteria:acceptance,verifiedAt:"2026-09-05T10:05:00.000Z",verifiedBy:"Front Desk A"}};
  const older={"turnover-1":{status:"IN_PROGRESS",evidence:[],updatedAt:"2026-09-05T10:00:00.000Z",updatedBy:"Device A"} as CloudbedsWorkState};
  const newer={"turnover-1":acceptedState};
  expect(mergeCloudbedsWorkRecords(newer,older)["turnover-1"].status).toBe("VERIFIED");
  expect(mergeCloudbedsWorkRecords(older,newer)["turnover-1"].acceptance?.standard).toBe(TURNOVER_VERIFIED_READY_STANDARD);
 });
});
