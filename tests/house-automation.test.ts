import {describe,expect,it} from "vitest";
import {deriveHouseRequirements,summarizeRequirements} from "@/domain/house-automation";
import type {RuntimeState,TaskInstance} from "@/domain/types";

const task=(overrides:Partial<TaskInstance>={}):TaskInstance=>({
  id:"task-1",title:"Restore condition",role:"MAINTENANCE",desiredOutcome:"Condition is controlled",acceptanceCriteria:["Condition observable"],evidencePolicy:"FUNCTIONAL_TEST",verificationPolicy:"FUNCTIONAL_LEAD",status:"OPEN",owner:"Maintenance",dueAt:"Today",source:"MAINTENANCE",scheduledDate:"2026-08-31",...overrides,
});

const state=(overrides:Partial<RuntimeState>={}):RuntimeState=>({
  role:"General Manager",operatingDate:"2026-08-31",publishedRoster:null,
  simulation:{minute:0,playing:false,scenario:"NORMAL",occupiedBeds:0,turnoverUnits:0,cleaningRequiredHours:0,cleaningAvailableHours:0,generatedPlan:false,populatedChecklists:false},
  rooms:{"room-1":"UNKNOWN"},roomControls:{},simulationRoomSignals:{},eventControls:{},simulationEventSignals:{},exceptions:[],tasks:[],eventItems:[],eventPreflight:{},cashRequests:[],cashSources:{RECEPTION_DRAWER:0,BAR_DRAWER:0,PETTY_CASH:0},payments:[],guestCases:[],auditTrail:[],handovers:[],standardAudits:[],...overrides,
});

describe("deeper House requirement engine",()=>{
  it("turns an active exception and its linked task into one prioritized requirement",()=>{
    const work=task({id:"room-recovery",source:"ROOM",sourceRef:"room-14"});
    const requirements=deriveHouseRequirements(state({tasks:[work],exceptions:[{id:"EX-ROOM-room-14",kind:"ROOM",title:"Room 14 blocked",detail:"Shower unavailable",sourceRef:"room-14",owner:"Maintenance",outcome:"Room 14 returns to a controlled state",deadline:"NOW",severity:"CRITICAL",status:"OPEN",createdAt:"10:00",relatedTaskIds:[work.id]}]}));
    expect(requirements).toHaveLength(1);
    expect(requirements[0]).toMatchObject({rule:"ACTIVE_EXCEPTION",priority:"CRITICAL",taskId:"room-recovery",owner:"Maintenance",deadline:"NOW"});
  });

  it("keeps ordinary unresolved work visible without inventing urgency",()=>{
    const requirements=deriveHouseRequirements(state({tasks:[task()]}));
    expect(requirements[0]).toMatchObject({rule:"ACTIVE_TASK",priority:"NORMAL",status:"OPEN"});
    expect(requirements[0].escalation.configured).toBe(false);
  });

  it("raises overdue and rejected work without inventing an escalation target",()=>{
    const requirements=deriveHouseRequirements(state({tasks:[task({dueAt:"Overdue · 2026-08-30 · 10:00",status:"REJECTED"})]}));
    expect(requirements[0].priority).toBe("AT_RISK");
    expect(requirements[0].status).toBe("BLOCKED");
    expect(requirements[0].escalation.target).toBeNull();
  });

  it("surfaces explicit guest follow-up as required work",()=>{
    const requirements=deriveHouseRequirements(state({guestCases:[{id:"guest-1",time:"10:00",guest:"Guest",category:"Complaint",severity:"high",detail:"Noise issue",guestOwner:"Reception",opsOwner:"Bar Manager",status:"FOLLOW_UP_PENDING",followUpStatus:"DUE",followUpDue:"18:00",guestOutcome:"UNKNOWN"}]}));
    expect(requirements[0]).toMatchObject({rule:"GUEST_FOLLOW_UP",priority:"AT_RISK",owner:"Bar Manager",deadline:"18:00"});
  });

  it("surfaces event blockers while explicitly flagging missing operating definitions",()=>{
    const requirements=deriveHouseRequirements(state({eventPreflight:{sound:"BLOCKER"}}));
    expect(requirements[0]).toMatchObject({rule:"EVENT_PREFLIGHT",priority:"CRITICAL",owner:"Unassigned",deadline:"Not configured"});
    expect(requirements[0].missingDefinitions.join(" ")).toContain("owner");
  });

  it("uses existing room-control policy when a room condition has no linked exception yet",()=>{
    const requirements=deriveHouseRequirements(state({rooms:{"room-1":"BLOCKED"}}));
    expect(requirements[0]).toMatchObject({rule:"ROOM_CONDITION",priority:"AT_RISK",owner:"Maintenance",deadline:"NOW"});
  });

  it("does not keep verified tasks in the active requirement set",()=>{
    const requirements=deriveHouseRequirements(state({tasks:[task({status:"VERIFIED"})]}));
    expect(requirements).toHaveLength(0);
  });

  it("summarizes the active requirement load",()=>{
    const requirements=deriveHouseRequirements(state({tasks:[task(),task({id:"task-2",status:"SUBMITTED",role:"RECEPTION",owner:"Reception",verificationPolicy:"INDEPENDENT",evidencePolicy:"INSPECTION"})],eventPreflight:{sound:"BLOCKER"}}));
    const summary=summarizeRequirements(requirements);
    expect(summary.total).toBe(3);
    expect(summary.critical).toBe(1);
    expect(summary.awaitingVerification).toBe(1);
    expect(summary.missingDefinitions).toBe(3);
  });
});
