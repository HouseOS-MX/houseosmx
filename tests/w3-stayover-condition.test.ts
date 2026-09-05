import {describe,expect,it} from "vitest";
import {stayDaysElapsed,stayoverConditionSources} from "@/domain/stayover-condition";
import {stayoverRequirementCandidates} from "@/server/requirement-engine";
import type {StandardTemplateDefinition,ToolsState} from "@/domain/tools";

const stay={reservationID:"RES-STAY",guestName:"Stay Guest",roomID:"ROOM-1",roomName:"Room One",assignedRooms:[{roomID:"ROOM-1",roomName:"Room One"}],checkIn:"2026-09-03",checkOut:"2026-09-07"};
const publishedStandard=(patch:Partial<StandardTemplateDefinition>={}):StandardTemplateDefinition=>({
  id:"std-stayover-test",title:"Stayover condition",area:"Rooms",version:1,status:"PUBLISHED",owner:"Cleaning Manager",
  intent:"Occupied room condition is deliberately restored when the published cadence says service is due.",
  criteria:["Required condition achieved"],evidence:"Inspection",verifier:"Peer",frequency:"Published conditions only",failureResponse:"Keep the Requirement open or record an explicit exception.",changeNote:"W3.5 acceptance",
  execution:{enabled:true,trigger:"CLOUDBEDS_STAYOVER",conditions:[{field:"daysElapsed",operator:"GTE",value:"2"}],checklistId:"cl-stayover-test",requiredOutcome:"Stayover condition is physically achieved and verified.",ownerFunction:"Cleaning",evidencePolicy:["INSPECTION"],verificationPolicy:"PEER",independentVerification:true,deadline:{source:"NONE"},escalation:[]},
  ...patch,
});
const tools=(standards:StandardTemplateDefinition[]):Partial<ToolsState>=>({standards});

describe("W3.5 stayover condition source",()=>{
  it("projects one stable source per reservation, physical unit and operating date",()=>{
    const rows=stayoverConditionSources([stay],[{roomID:"ROOM-1",roomName:"Room One",roomOccupied:true,roomCondition:"Dirty",roomBlocked:false,doNotDisturb:false,refusedService:false}],"2026-09-05");
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceRef).toBe("stayover:RES-STAY:ROOM-1:2026-09-05");
    expect(rows[0].daysElapsed).toBe(2);
    expect(rows[0].housekeepingCondition).toBe("dirty");
  });

  it("never turns missing housekeeping telemetry into a clean or accessible fact",()=>{
    const row=stayoverConditionSources([stay],[],"2026-09-05")[0];
    expect(row.housekeepingObserved).toBe(false);
    expect(row.housekeepingCondition).toBe("unknown");
    expect(row.roomOccupied).toBeNull();
    expect(row.roomBlocked).toBeNull();
    expect(row.doNotDisturb).toBeNull();
    expect(row.refusedService).toBeNull();
  });

  it("exposes DND and refused-service as observations, never completion",()=>{
    const row=stayoverConditionSources([stay],[{roomID:"ROOM-1",roomName:"Room One",roomOccupied:true,roomCondition:"clean",roomBlocked:false,doNotDisturb:true,refusedService:true}],"2026-09-05")[0];
    expect(row.doNotDisturb).toBe(true);
    expect(row.refusedService).toBe(true);
  });

  it("does not invent elapsed stay days from ambiguous dates",()=>{
    expect(stayDaysElapsed("Friday","2026-09-05")).toBeNull();
    expect(stayDaysElapsed(null,"2026-09-05")).toBeNull();
  });

  it("marks arrival and departure dates without deciding whether service is due",()=>{
    const arrival=stayoverConditionSources([stay],[],"2026-09-03")[0];
    const departure=stayoverConditionSources([stay],[],"2026-09-07")[0];
    expect(arrival.isArrivalDate).toBe(true);
    expect(departure.isDepartureDate).toBe(true);
  });
});

describe("W3.5 stayover Requirement gating",()=>{
  const mappedSource=(patch:Record<string,unknown>={})=>stayoverConditionSources([{...stay,roomID:"CB-24-1",roomName:"24 - bed 1",assignedRooms:[{roomID:"CB-24-1",roomName:"24 - bed 1"}]}],[{roomID:"CB-24-1",roomName:"24 - bed 1",roomOccupied:true,roomCondition:"clean",roomBlocked:false,doNotDisturb:false,refusedService:false}],"2026-09-05").map(row=>({...row,...patch}))[0];

  it("creates no stayover work when no executable published Standard makes it due",()=>{
    expect(stayoverRequirementCandidates(mappedSource(),tools([]))).toEqual([]);
  });

  it("uses Standard conditions to decide due work rather than Cloudbeds clean/dirty",()=>{
    const requirement=stayoverRequirementCandidates(mappedSource(),tools([publishedStandard()]))[0];
    expect(requirement.status).toBe("OPEN");
    expect(requirement.ownerFunction).toBe("Cleaning");
    expect(requirement.roomId).toBe("room-24");
    expect(requirement.policy.standardId).toBe("std-stayover-test");
    expect(requirement.observation).toContain("source condition clean");
  });

  it("DND or refused service stays an observation and cannot manufacture completion",()=>{
    const requirement=stayoverRequirementCandidates(mappedSource({doNotDisturb:true,refusedService:true}),tools([publishedStandard()]))[0];
    expect(requirement.status).toBe("OPEN");
    expect(requirement.observation).toContain("DND");
    expect(requirement.observation).toContain("SERVICE REFUSED");
  });

  it("does not create work when the published due condition does not match",()=>{
    const source=mappedSource({daysElapsed:1});
    expect(stayoverRequirementCandidates(source,tools([publishedStandard()]))).toEqual([]);
  });

  it("routes an unmapped physical unit to Front Desk reconciliation before Cleaning",()=>{
    const source=stayoverConditionSources([{...stay,roomID:"MYSTERY",roomName:"Mystery unit",assignedRooms:[{roomID:"MYSTERY",roomName:"Mystery unit"}]}],[],"2026-09-05")[0];
    const requirement=stayoverRequirementCandidates(source,tools([publishedStandard()]))[0];
    expect(requirement.ownerFunction).toBe("Front Desk");
    expect(requirement.requiredOutcome).toMatch(/Map Cloudbeds unit/i);
    expect(requirement.status).toBe("OPEN");
  });

  it("anchors fixed-offset deadlines to the original 07:00 operating-day start",()=>{
    const standard=publishedStandard({execution:{...publishedStandard().execution!,deadline:{source:"FIXED_OFFSET",offsetMinutes:120}}});
    const requirement=stayoverRequirementCandidates(mappedSource(),tools([standard]))[0];
    expect(requirement.createdAt).toBe("2026-09-05T07:00:00-06:00");
    expect(requirement.deadline).toBe("2026-09-05T15:00:00.000Z");
  });
});
