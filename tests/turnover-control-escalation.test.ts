import {describe,expect,it} from "vitest";
import type {Requirement} from "@/domain/requirement";
import {isHousekeepingAlertPaused} from '@/domain/housekeeping-alerts';
import {projectSecondaryManagementAlerts} from '@/domain/management-alerts';
import {turnoverArrivalAssessment} from "@/domain/turnover-arrival-risk";
import {controlQueueFromRequirements} from "@/server/control-engine";

const requirement:Requirement={
  id:"turnover-req-1",key:"property:CLOUDBEDS:turnover-1:ROOM:room-1:unbound",propertyId:"property",source:"CLOUDBEDS",sourceRef:"turnover-1",subjectType:"ROOM",subjectId:"room-1",roomId:"room-1",observation:"TURNOVER · Bed 1",requiredOutcome:"Bed is VERIFIED READY before arrival",priority:"HIGH",status:"IN_PROGRESS",ownerFunction:"Cleaning",assignedPersonId:"cleaner-1",deadline:"14:00",policy:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"HOUSE_OS_VERIFICATION",independentVerification:true,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidenceIds:[],createdAt:"2026-09-05T16:00:00.000Z",updatedAt:"2026-09-05T16:00:00.000Z",
};
const coverage={state:"AVAILABLE" as const,reason:"Assigned cleaner is on shift",onShiftPersonIds:["cleaner-1"],assignedPersonId:"cleaner-1",confirmed:true};

describe("turnover arrival risk in management control",()=>{
  it("keeps all saved work and hides only source-identified Housekeeping alerts on the management surface",()=>{
    const records:Requirement[]=[
      requirement,
      {...requirement,id:'reconcile',ownerFunction:'Front Desk',sourceRef:'arrival-ready-synthetic'},
      {...requirement,id:'guest',source:'GUEST'},
      {...requirement,id:'maintenance',source:'MAINTENANCE'},
      {...requirement,id:'bathroom',source:'STANDARD',sourceRef:'bathroom-condition:fixture',policy:{...requirement.policy,standardId:'std-bathroom'}},
      {...requirement,id:'clean-task',source:'TASK',ownerFunction:'CLEANING'},
      {...requirement,id:'housekeeping',source:'HOUSEKEEPING',ownerFunction:'Other'},
    ].map(row=>({...row,priority:'CRITICAL'} as Requirement));
    const queue=controlQueueFromRequirements(records,{operatingMode:'LIVE',asOf:'2026-09-05T16:05:00Z'});
    expect(queue.items).toHaveLength(records.length);
    const alerts=projectSecondaryManagementAlerts({asOf:queue.asOf,controls:queue.items,visibility:{operational:true},reputation:{propertyId:'property',freshness:'CURRENT',observedDate:null,rating:null,reviewCount:null}});
    expect(alerts.alerts.map(row=>row.id).sort()).toEqual(['requirement:guest','requirement:maintenance','requirement:reconcile']);
    expect(queue.items.filter(isHousekeepingAlertPaused).map(row=>row.requirementId).sort()).toEqual(['bathroom','clean-task','housekeeping','turnover-req-1']);
    expect(isHousekeepingAlertPaused({source:'SYSTEM',owner:'Cleaning'})).toBe(false);
    expect(isHousekeepingAlertPaused({source:'STANDARD',sourceRef:'not-a-bathroom-condition',standardId:'std-bathroom'})).toBe(false);
    expect(isHousekeepingAlertPaused({source:'CLOUDBEDS',standardId:'std-stayover-clean'})).toBe(true);
    expect(isHousekeepingAlertPaused({domain:'HOUSEKEEPING',polarity:'STRENGTH'})).toBe(false);
  });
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
