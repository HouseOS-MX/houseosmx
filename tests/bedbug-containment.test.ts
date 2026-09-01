import {describe,expect,it} from "vitest";
import {apapachoBedBugContainmentChecklist,apapachoBedBugContainmentStandard} from "@/config/properties/apapacho-bedbug-standard";
import {guestContainmentRoomUpdate} from "@/domain/guest-containment";
import type {GuestCase} from "@/domain/types";
import {standardMatchesContext} from "@/domain/standard-execution";

const bedBugCase:GuestCase={
  id:"GI-bedbug-1",time:"12:00",guest:"Test Guest",category:"Bed Bugs",severity:"critical",detail:"Suspected bed bugs reported",guestOwner:"Reception",opsOwner:"Management",status:"OPEN",containment:true,roomId:"room-23",location:"Room 23",followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN",
};

describe("bed bug containment control",()=>{
  it("publishes an executable Guest Case Standard with immediate Management escalation",()=>{
    const execution=apapachoBedBugContainmentStandard.execution;
    expect(apapachoBedBugContainmentStandard.status).toBe("PUBLISHED");
    expect(apapachoBedBugContainmentStandard.version).toBe(2);
    expect(execution?.trigger).toBe("GUEST_CASE");
    expect(execution?.checklistId).toBe(apapachoBedBugContainmentChecklist.id);
    expect(execution?.deadline).toEqual({source:"FIXED_OFFSET",offsetMinutes:0});
    expect(execution?.escalation).toEqual([{afterMinutes:0,level:"MANAGER",notify:["Management"]}]);
    expect(standardMatchesContext(apapachoBedBugContainmentStandard,{...bedBugCase})).toBe(true);
    expect(standardMatchesContext(apapachoBedBugContainmentStandard,{...bedBugCase,category:"Cleanliness"})).toBe(false);
  });

  it("turns a room-linked bed bug case into an immediate containment state",()=>{
    const update=guestContainmentRoomUpdate(bedBugCase,"Reception");
    expect(update?.roomId).toBe("room-23");
    expect(update?.status).toBe("BED_BUG_CONTAINMENT");
    expect(update?.control.reason).toContain("pending management verification");
  });

  it("does not block a room for an ordinary guest case or a case without a mapped room",()=>{
    expect(guestContainmentRoomUpdate({...bedBugCase,category:"Cleanliness"},"Reception")).toBeNull();
    expect(guestContainmentRoomUpdate({...bedBugCase,roomId:undefined},"Reception")).toBeNull();
  });

  it("requires Management verification before the containment checklist can conclude",()=>{
    expect(apapachoBedBugContainmentChecklist.status).toBe("PUBLISHED");
    expect(apapachoBedBugContainmentChecklist.items.at(-1)?.task).toBe("Verify safe reopening");
    expect(apapachoBedBugContainmentChecklist.items.at(-1)?.verification).toBe("MANAGER");
  });
});
