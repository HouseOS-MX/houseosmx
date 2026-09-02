import {describe,expect,it} from "vitest";
import {cloudbedsVerificationInvalidationReason,effectiveCloudbedsWorkStatus} from "../src/domain/cloudbeds-readiness";
import {turnoverProgressStats} from "../src/domain/turnover-progress";
import type {CloudbedsWorkItem,CloudbedsWorkQueue} from "../src/domain/cloudbeds-work";

const item=(patch:Partial<CloudbedsWorkItem>={}):CloudbedsWorkItem=>({
  id:"turnover-2026-09-01-unit-1",kind:"TURNOVER",readinessReason:"VACANT_DIRTY",reservationID:"HOUSEKEEPING-unit-1",guestName:"Vacant dirty inventory",roomID:"unit-1",roomName:"Room 08 Bed 1",units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Verified ready",evidence:"Cloudbeds housekeeping",houseRoomId:"room-08",houseRoomNumber:8,houseRoomName:"E1 One Too Many",floor:1,mappingConfidence:"EXACT_ID",housekeepingCondition:"clean",roomOccupied:false,roomBlocked:false,...patch,
});

const queue=(turnover:CloudbedsWorkItem[]):CloudbedsWorkQueue=>({ok:true,date:"2026-09-01",asOf:"2026-09-01T18:00:00.000Z",counts:{turnoverItems:turnover.length,arrivalReadinessItems:0,sameDayTurnarounds:0,unassignedDepartures:0,unassignedArrivals:0},turnover,arrivalReadiness:[]});

describe("Cloudbeds readiness source truth",()=>{
  it("invalidates VERIFIED when the physical unit is vacant + dirty",()=>{
    const dirty=item({housekeepingCondition:"dirty",roomOccupied:false});
    expect(cloudbedsVerificationInvalidationReason(dirty)).toContain("vacant + dirty");
    expect(effectiveCloudbedsWorkStatus(dirty,"VERIFIED")).toBe("OPEN");
  });

  it("does not reopen a completed turnover merely because an occupied unit is marked dirty",()=>{
    const occupied=item({housekeepingCondition:"dirty",roomOccupied:true});
    expect(cloudbedsVerificationInvalidationReason(occupied)).toBeNull();
    expect(effectiveCloudbedsWorkStatus(occupied,"VERIFIED")).toBe("VERIFIED");
  });

  it("invalidates VERIFIED for Cloudbeds blocks and House OS physical-bed discrepancies",()=>{
    expect(effectiveCloudbedsWorkStatus(item({roomBlocked:true}),"VERIFIED")).toBe("OPEN");
    expect(effectiveCloudbedsWorkStatus(item(),"VERIFIED",true)).toBe("OPEN");
  });

  it("never counts a source-invalidated VERIFIED unit in READY progress",()=>{
    const clean=item({id:"clean",roomID:"clean-unit",housekeepingCondition:"clean"});
    const dirty=item({id:"dirty",roomID:"dirty-unit",housekeepingCondition:"dirty"});
    const stats=turnoverProgressStats(queue([clean,dirty]),{clean:{status:"VERIFIED",evidence:[]},dirty:{status:"VERIFIED",evidence:[]}});
    expect(stats.total).toBe(2);
    expect(stats.ready).toBe(1);
    expect(stats.waiting).toBe(1);
    expect(stats.percent).toBe(50);
  });

  it("removes a physically blocked unit from READY progress even when stored as VERIFIED",()=>{
    const blocked=item({id:"blocked",roomID:"blocked-unit",housekeepingCondition:"clean"});
    const stats=turnoverProgressStats(queue([blocked]),{blocked:{status:"VERIFIED",evidence:[]}},new Set(["blocked-unit"]));
    expect(stats.ready).toBe(0);
    expect(stats.waiting).toBe(1);
    expect(stats.percent).toBe(0);
  });
});
