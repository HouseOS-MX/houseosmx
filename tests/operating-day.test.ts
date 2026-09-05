import {describe,expect,it} from "vitest";
import {operatingDateFor,rolloverRuntimeState} from "@/domain/operating-day";
import type {RuntimeState,TaskInstance} from "@/domain/types";

const task=(id:string,status:TaskInstance["status"],scheduledDate:string):TaskInstance=>({id,title:id,role:"RECEPTION",desiredOutcome:"done",acceptanceCriteria:[],evidencePolicy:"NONE",verificationPolicy:"SELF",status,owner:"Reception",dueAt:"10:00",source:"MANUAL",scheduledDate});
const state=(overrides:Partial<RuntimeState>={}):RuntimeState=>({role:"General Manager",operatingDate:"2026-08-30",publishedRoster:null,simulation:{minute:0,playing:false,scenario:"NORMAL",occupiedBeds:0,turnoverUnits:0,cleaningRequiredHours:0,cleaningAvailableHours:0,generatedPlan:false,populatedChecklists:false},rooms:{"room-1":"BLOCKED"},roomControls:{},simulationRoomSignals:{},eventControls:{sound:"BLOCKER"},simulationEventSignals:{},exceptions:[],tasks:[task("open","OPEN","2026-08-30"),task("done","VERIFIED","2026-08-30")],eventItems:[{id:"event",title:"Sound",ownerRole:"BAR_MANAGER",state:"BLOCKER"}],eventPreflight:{sound:"BLOCKER"},cashRequests:[],cashSources:{RECEPTION_DRAWER:100,BAR_DRAWER:200,PETTY_CASH:300},payments:[],guestCases:[],auditTrail:[],handovers:[],standardAudits:[{id:"audit",area:"Bar",verifier:"Manager",due:"Today",status:"PASSED"}],...overrides});

describe("House operating day",()=>{
  it("keeps the previous date through 06:59:59 Mexico City time",()=>{
    expect(operatingDateFor(new Date("2026-08-31T12:59:59Z"))).toBe("2026-08-30");
  });
  it("opens the new operating date at 07:00 Mexico City time",()=>{
    expect(operatingDateFor(new Date("2026-08-31T13:00:00Z"))).toBe("2026-08-31");
  });
  it("keeps the same operating date after midnight until the next 07:00 boundary",()=>{
    expect(operatingDateFor(new Date("2026-09-01T10:30:00Z"))).toBe("2026-08-31");
  });
  it("rolls LIVE daily state while preserving unresolved operational truth",()=>{
    const next=rolloverRuntimeState(state(),"2026-08-31",new Date("2026-08-31T13:00:00Z"),"LIVE");
    expect(next.operatingDate).toBe("2026-08-31");
    expect(next.rooms["room-1"]).toBe("BLOCKED");
    expect(next.cashSources.BAR_DRAWER).toBe(200);
    expect(next.tasks.map(item=>item.id)).toEqual(["open"]);
    expect(next.tasks[0].dueAt).toContain("Overdue · 2026-08-30");
    expect(next.eventPreflight).toEqual({});
    expect(next.eventItems).toEqual([]);
    expect(next.eventControls).toEqual({});
    expect(next.standardAudits).toEqual([]);
    expect(next.auditTrail[0].type).toBe("DAY_ROLLOVER");
    expect(next.auditTrail[0].record).toContain("LIVE");
  });
  it("archives DEVELOPMENT tasks instead of carrying them into the active next day",()=>{
    const next=rolloverRuntimeState(state(),"2026-08-31",new Date("2026-08-31T13:00:00Z"),"DEVELOPMENT");
    expect(next.operatingDate).toBe("2026-08-31");
    expect(next.tasks).toEqual([]);
    expect(next.developmentTaskArchive?.[0].operatingDate).toBe("2026-08-30");
    expect(next.developmentTaskArchive?.[0].tasks.map(item=>item.id)).toEqual(["open","done"]);
    expect(next.auditTrail[0].record).toContain("DEVELOPMENT");
    expect(next.auditTrail[0].record).toContain("2 test tasks archived");
  });
});
