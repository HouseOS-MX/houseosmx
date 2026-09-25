import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {cloudbedsTurnoverChecklistV1,cloudbedsTurnoverStandardV1,stayoverCleanChecklistV1,stayoverCleanChecklistV2,stayoverCleanStandardV2,withApprovedW35Definitions} from "@/config/operations/stayover-bathroom";
import {withApapachoLivePolicy} from "@/config/properties/apapacho-live-policy";
import {planHousekeepingGovernanceMigration} from "@/domain/housekeeping-governance-migration";
import {requirementKey,type Requirement} from "@/domain/requirement";
import {validateStayoverIndependentVerification} from "@/domain/w35-condition";
import {stayoverConditionSources} from "@/domain/stayover-condition";
import type {CloudbedsWorkItem} from "@/domain/cloudbeds-work";
import type {ToolsState} from "@/domain/tools";
import {assignFromPublishedRoster,cloudbedsCandidates,housekeepingGovernanceMigrationPending,stayoverRequirementCandidates} from "@/server/requirement-engine";
import {housekeepingGovernanceSourceIssues} from "@/server/housekeeping-governance-migration";

const propertyId="8335835769864192",stamp="2026-09-25T13:00:00.000Z";
const tools=withApapachoLivePolicy({});
const baseRequirement=(patch:Partial<Requirement>={}):Requirement=>{
 const row:Requirement={id:"legacy-turnover",key:"legacy-key",propertyId,source:"CLOUDBEDS",sourceRef:"turnover-2026-09-25-CB-24-1",subjectType:"ROOM",subjectId:"room-24",observation:"TURNOVER",requiredOutcome:"Ready",priority:"NORMAL",status:"OPEN",ownerFunction:"Cleaning",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"HOUSE_OS_VERIFICATION",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:stamp,updatedAt:stamp};
 return{...row,...patch};
};
const turnover:CloudbedsWorkItem={id:"turnover-2026-09-25-CB-24-1",kind:"TURNOVER",reservationID:"RES-1",guestName:"Guest",roomID:"CB-24-1",roomName:"24 - bed 1",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"2026-09-25T15:00:00-06:00",outcome:"Ready",evidence:"Cloudbeds departure",sourceObservedAt:stamp,houseRoomId:"room-24",roomOccupied:false,workReleased:true};
const stay=(operatingDate:string,checkIn="2026-09-24",checkOut="2026-09-27")=>stayoverConditionSources([{reservationID:"RES-STAY",guestName:"Stay Guest",roomID:"CB-24-1",roomName:"24 - bed 1",assignedRooms:[{roomID:"CB-24-1",roomName:"24 - bed 1"}],checkIn,checkOut}],[],operatingDate)[0];

describe("approved Housekeeping governance Standards",()=>{
 it("renders the canonical stayover trigger in Standard Builder",()=>{
  const source=readFileSync(new URL("../src/app/tools/standards/page.tsx",import.meta.url),"utf8");
  expect(source).toContain('"CLOUDBEDS_STAYOVER"');
 });
 it("publishes stayover v2 while preserving the historical v1 checklist",()=>{
  const projected=withApprovedW35Definitions({standards:[],checklists:[]} as Partial<ToolsState>);
  expect(projected.standards.find(row=>row.id==="std-stayover-clean")?.version).toBe(2);
  expect(projected.checklists.some(row=>row.id===stayoverCleanChecklistV1.id)).toBe(true);
  expect(projected.checklists.some(row=>row.id===stayoverCleanChecklistV2.id)).toBe(true);
 });
 it("projects both executable Standards into fresh and persisted Tools reads",()=>{
  expect(tools.standards?.find(row=>row.id===stayoverCleanStandardV2.id)?.version).toBe(2);
  expect(tools.standards?.find(row=>row.id===cloudbedsTurnoverStandardV1.id)?.execution?.enabled).toBe(true);
  expect(tools.checklists?.some(row=>row.id===cloudbedsTurnoverChecklistV1.id)).toBe(true);
 });
 it("encodes the approved 15:00 stayover deadline and Cleaning-only escalation",()=>{
  expect(stayoverCleanStandardV2.execution?.deadline).toEqual({source:"FIXED_OFFSET",offsetMinutes:480});
  expect(stayoverCleanStandardV2.execution?.escalation).toEqual([{afterMinutes:0,level:"ATTENTION",notify:["Cleaning"]}]);
  expect(stayoverCleanStandardV2.execution?.automaticAssignment).toBe(false);
 });
 it("requires independent verification and never reuses the whole stayover Standard for turnover",()=>{
  expect(stayoverCleanStandardV2.execution?.verificationPolicy).toBe("INDEPENDENT");
  expect(cloudbedsTurnoverStandardV1.id).not.toBe(stayoverCleanStandardV2.id);
  expect(cloudbedsTurnoverStandardV1.execution?.checklistId).toBe(cloudbedsTurnoverChecklistV1.id);
  expect(cloudbedsTurnoverStandardV1.execution?.automaticAssignment).toBe(false);
 });
});

describe("daily stayover policy",()=>{
 it("starts on the first operating day after arrival without a synthetic two-day delay",()=>{
  const rows=stayoverRequirementCandidates(stay("2026-09-25"),tools);
  expect(rows).toHaveLength(1);expect(rows[0].policy.standardVersion).toBe(2);expect(rows[0].deadline).toBe("2026-09-25T21:00:00.000Z");
 });
 it("excludes arrival and departure days",()=>{
  expect(stayoverRequirementCandidates(stay("2026-09-24"),tools)).toEqual([]);
  expect(stayoverRequirementCandidates(stay("2026-09-27"),tools)).toEqual([]);
 });
 it("requires that the guest remain another night",()=>{
  expect(stay("2026-09-25").stayingAnotherNight).toBe(true);
  expect(stay("2026-09-27").stayingAnotherNight).toBe(false);
 });
 it("creates a distinct stable source for every eligible operating day",()=>{
  expect(stay("2026-09-25").sourceRef).not.toBe(stay("2026-09-26").sourceRef);
 });
 it("requires inspection evidence and a different authorized verifier",()=>{
  expect(()=>validateStayoverIndependentVerification({status:"OPEN",evidenceIds:[],independentVerification:true,verifierUserId:"A"})).toThrow(/submitted/i);
  expect(()=>validateStayoverIndependentVerification({status:"WAITING_VERIFICATION",evidenceIds:["E1"],independentVerification:true,submittedByUserId:"A",verifierUserId:"A"})).toThrow(/different authorized person/i);
  expect(validateStayoverIndependentVerification({status:"WAITING_VERIFICATION",evidenceIds:["E1"],independentVerification:true,submittedByUserId:"A",verifierUserId:"B"})).toEqual({allowed:true});
 });
});

describe("exact turnover governance",()=>{
 it("binds only released, unoccupied Cleaning turnover to the exact Standard",()=>{
  const row=cloudbedsCandidates(turnover,{status:"OPEN",evidence:[]},tools,false)[0];
  expect(row.policy.standardId).toBe("std-cloudbeds-turnover");expect(row.policy.standardVersion).toBe(1);expect(row.policy.automaticAssignment).toBe(false);
 });
 it("keeps ownership at Cleaning even when exactly one Cleaning person is rostered",()=>{
  const row=cloudbedsCandidates(turnover,{status:"OPEN",evidence:[]},tools,false)[0],assigned=assignFromPublishedRoster(row,{scheduleAssignments:[{date:"2026-09-25",status:"PUBLISHED",personId:"PERSON-1",function:"Cleaning"}],people:[{id:"PERSON-1",functions:["Cleaning"],capabilities:[]}] } as Partial<import("@/domain/tools").ToolsState>,"2026-09-25");
  expect(assigned.ownerFunction).toBe("Cleaning");expect(assigned.assignedPersonId).toBeUndefined();expect(assigned.status).toBe("OPEN");
 });
 it("does not bind reconciliation, occupied or unreleased work",()=>{
  expect(cloudbedsCandidates({...turnover,kind:"RECONCILE"},{status:"OPEN",evidence:[]},tools,false)[0].policy.standardId).toBeUndefined();
  expect(cloudbedsCandidates({...turnover,roomOccupied:true},{status:"OPEN",evidence:[]},tools,false)[0].policy.standardId).toBeUndefined();
  expect(cloudbedsCandidates({...turnover,houseRoomId:null},{status:"OPEN",evidence:[]},tools,false)[0].policy.standardId).toBeUndefined();
  expect(cloudbedsCandidates({...turnover,workReleased:false},{status:"OPEN",evidence:[]},tools,false)).toEqual([]);
 });
});

describe("migration-safe activation",()=>{
 const evidence={source:"CLOUDBEDS_PMS" as const,serviceDate:"2026-09-25",operatingDate:"2026-09-25",freshness:"LIVE" as const,authoritative:true,complete:true,refreshedAt:stamp};
 it("gates automatic stayover creation while the governance control is active",()=>{
  const control=baseRequirement({id:"stayover-control",source:"SYSTEM",sourceRef:"operating-rule:stayover",subjectType:"HOUSE",subjectId:"stayover-condition"});
  expect(housekeepingGovernanceMigrationPending(stayoverRequirementCandidates(stay("2026-09-25"),tools)[0],[control])).toBe(true);
 });
 it("gates governed turnover while the exact unbound source remains active",()=>{
  const candidate=cloudbedsCandidates(turnover,{status:"OPEN",evidence:[]},tools,false)[0],legacy=baseRequirement({sourceRef:candidate.sourceRef});
  expect(housekeepingGovernanceMigrationPending(candidate,[legacy])).toBe(true);
 });
 it("produces a bounded safe plan and preserves unrelated truth",()=>{
  const candidate=cloudbedsCandidates(turnover,{status:"OPEN",evidence:[]},tools,false)[0],legacy=baseRequirement({sourceRef:candidate.sourceRef}),control=baseRequirement({id:"stayover-control",key:"control",source:"SYSTEM",sourceRef:"operating-rule:stayover",subjectType:"HOUSE",subjectId:"stayover-condition"}),guest=baseRequirement({id:"guest",key:"guest",source:"GUEST",sourceRef:"guest-1",subjectType:"GUEST_CASE",subjectId:"guest-1"}),maintenance=baseRequirement({id:"6fc6af03-a0fa-45a2-90c5-add79967f877",key:"maintenance-test",source:"MAINTENANCE",sourceRef:"maintenance-test",subjectType:"MAINTENANCE",subjectId:"maintenance-test"});
  const plan=planHousekeepingGovernanceMigration({requirements:[legacy,control,guest,maintenance],turnoverCandidates:[candidate],stayoverCandidates:stayoverRequirementCandidates(stay("2026-09-25"),tools),evidence});
  expect(plan.safe).toBe(true);expect(plan.supersede.map(row=>row.id)).toEqual([legacy.id]);expect(plan.terminalize.map(row=>row.id)).toEqual([control.id]);expect(plan.create).toHaveLength(2);expect(plan.preserved.guest).toBe(1);expect(plan.preserved.unrelatedActive).toBe(2);
 });
 it("blocks ambiguous duplicate source truth",()=>{
  const candidate=cloudbedsCandidates(turnover,{status:"OPEN",evidence:[]},tools,false)[0],a=baseRequirement({sourceRef:candidate.sourceRef}),b=baseRequirement({id:"legacy-2",key:"legacy-2",sourceRef:candidate.sourceRef});
  expect(planHousekeepingGovernanceMigration({requirements:[a,b],turnoverCandidates:[candidate],stayoverCandidates:[],evidence}).safe).toBe(false);
 });
 it("uses canonical keys for governed successors",()=>{
  const candidate=cloudbedsCandidates(turnover,{status:"OPEN",evidence:[]},tools,false)[0];
  expect(candidate.key).toBe(requirementKey({propertyId,source:"CLOUDBEDS",sourceRef:candidate.sourceRef,subjectType:candidate.subjectType,subjectId:candidate.subjectId,standardId:"std-cloudbeds-turnover",standardVersion:1}));
 });
 it("preserves intentional departure reconciliation SOURCE_TRUTH without demanding a turnover successor",()=>{
  const reconcileItem:CloudbedsWorkItem={...turnover,id:"departure-reconcile-2026-09-25-RES-1:CB-24-1",kind:"RECONCILE",ownerFunction:"Front Desk",workReleased:false,roomOccupied:true,outcome:"Confirm whether the named guest still occupies this unit"};
  const sourceTruth=cloudbedsCandidates(reconcileItem,{status:"OPEN",evidence:[]},tools,false)[0];
  const issues=housekeepingGovernanceSourceIssues({turnoverRows:[sourceTruth],stayoverRows:[],requirements:[sourceTruth]});
  const plan=planHousekeepingGovernanceMigration({requirements:[sourceTruth],turnoverCandidates:[],stayoverCandidates:[],evidence,sourceIssues:issues});
  expect(sourceTruth.policy.source).toBe("SOURCE_TRUTH");
  expect(sourceTruth.policy.standardId).toBeUndefined();
  expect(issues).toEqual([]);
  expect(plan.safe).toBe(true);
  expect(plan.ambiguous).toEqual([]);
  expect(plan.create).toEqual([]);
  expect(plan.supersede).toEqual([]);
  expect(plan.preserved.sourceTruth).toBe(1);
 });
 it("keeps unresolved departure and continuing occupancy separate from confirmed turnover generation",()=>{
  const unresolved=cloudbedsCandidates({...turnover,id:"departure-reconcile-unresolved",kind:"RECONCILE",ownerFunction:"Front Desk",workReleased:false,roomOccupied:true},{status:"OPEN",evidence:[]},tools,false)[0];
  const continuing=cloudbedsCandidates({...turnover,id:"departure-reconcile-continuing",kind:"RECONCILE",ownerFunction:"Front Desk",workReleased:false,roomOccupied:true},{status:"VERIFIED",evidence:[]},tools,false)[0];
  const confirmed=cloudbedsCandidates(turnover,{status:"OPEN",evidence:[]},tools,false)[0];
  expect(unresolved.policy.standardId).toBeUndefined();
  expect(continuing.policy.standardId).toBeUndefined();
  expect(confirmed.policy).toMatchObject({source:"PUBLISHED_STANDARD",standardId:"std-cloudbeds-turnover",standardVersion:1});
  expect(confirmed.sourceRef).not.toBe(unresolved.sourceRef);
  expect(confirmed.id).not.toBe(unresolved.id);
 });
 it("keeps arrival readiness and room-move turnover independent",()=>{
  const arrival=cloudbedsCandidates({...turnover,id:"arrival-ready-1",kind:"ARRIVAL_READY",readinessReason:undefined},{status:"OPEN",evidence:[]},tools,false)[0];
  const move=cloudbedsCandidates({...turnover,id:"turnover-room-move-1",kind:"TURNOVER",readinessReason:"ROOM_MOVE",roomOccupied:false,workReleased:true},{status:"OPEN",evidence:[]},tools,false)[0];
  expect(arrival.sourceRef).not.toBe(move.sourceRef);
  expect(arrival.policy.standardId).not.toBe("std-cloudbeds-turnover");
  expect(move.policy.standardId).toBe("std-cloudbeds-turnover");
 });
 it("preserves Guest Data Completeness SOURCE_TRUTH independently",()=>{
  const completeness=baseRequirement({id:"guest-data",key:"guest-data",source:"SYSTEM",sourceRef:"guest-data-completeness:2026-09-25",subjectType:"HOUSE",subjectId:"guest-data-completeness:2026-09-25",ownerFunction:"Front Desk"});
  const plan=planHousekeepingGovernanceMigration({requirements:[completeness],turnoverCandidates:[],stayoverCandidates:[],evidence});
  expect(plan.safe).toBe(true);
  expect(plan.preserved.sourceTruth).toBe(1);
  expect(plan.create).toEqual([]);
 });
 it("keeps the turnover Standard exact-trigger only and stayover unchanged",()=>{
  expect(cloudbedsTurnoverStandardV1.execution?.trigger).toBe("CLOUDBEDS_TURNOVER");
  expect(stayoverCleanStandardV2.execution?.trigger).toBe("CLOUDBEDS_STAYOVER");
 });
});
