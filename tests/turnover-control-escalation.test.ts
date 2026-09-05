import {describe,expect,it} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {turnoverArrivalAssessment} from "@/domain/turnover-arrival-risk";
import {controlQueueFromRequirements} from "@/server/control-engine";

const requirement:Requirement={
  id:"turnover-req-1",key:"property:CLOUDBEDS:turnover-1:ROOM:room-1:unbound",propertyId:"property",source:"CLOUDBEDS",sourceRef:"turnover-1",subjectType:"ROOM",subjectId:"room-1",roomId:"room-1",observation:"TURNOVER · Bed 1",requiredOutcome:"Bed is VERIFIED READY before arrival",priority:"HIGH",status:"IN_PROGRESS",ownerFunction:"Cleaning",assignedPersonId:"cleaner-1",deadline:"14:00",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"HOUSE_OS_VERIFICATION",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-05T16:00:00.000Z",updatedAt:"2026-09-05T16:00:00.000Z",
};
const coverage={state:"AVAILABLE" as const,reason:"Assigned cleaner is on shift",onShiftPersonIds:["cleaner-1"],assignedPersonId:"cleaner-1",confirmed:true};

describe("turnover arrival risk in management control",()=>{
  it("routes AT RISK to the department/shift lead in LIVE",()=>{
    const queue=controlQueueFromRequirements([requirement],{operatingMode:"LIVE",coverageById:{[requirement.id]:coverage},arrivalRiskById:{[requirement.id]:turnoverArrivalAssessment(90,false,"LIVE")},asOf:"2026-09-05T16:05:00.000Z"});
    expect(queue.items[0].arrivalRisk?.risk).toBe("AT_RISK");
    expect(queue.items[0].management).toMatchObject({level:"MANAGER",source:"TURNOVER_ARRIVAL_RISK"});
  });

  it("routes CRITICAL to GM but never automatically to owner",()=>{
    const queue=controlQueueFromRequirements([requirement],{operatingMode:"LIVE",coverageById:{[requirement.id]:coverage},arrivalRiskById:{[requirement.id]:turnoverArrivalAssessment(30,false,"LIVE")},asOf:"2026-09-05T16:05:00.000Z"});
    expect(queue.items[0].management).toMatchObject({level:"GM",source:"TURNOVER_ARRIVAL_RISK"});
    expect(queue.items[0].management.level).not.toBe("OWNER");
  });

  it("keeps the same risk visible but non-enforcing in DEVELOPMENT",()=>{
    const queue=controlQueueFromRequirements([requirement],{operatingMode:"DEVELOPMENT",coverageById:{[requirement.id]:coverage},arrivalRiskById:{[requirement.id]:turnoverArrivalAssessment(30,false,"DEVELOPMENT")},asOf:"2026-09-05T16:05:00.000Z"});
    expect(queue.items[0].arrivalRisk?.risk).toBe("CRITICAL");
    expect(queue.items[0].management.level).toBe("NONE");
    expect(queue.items[0].management.reason).toContain("DEVELOPMENT");
  });
});
