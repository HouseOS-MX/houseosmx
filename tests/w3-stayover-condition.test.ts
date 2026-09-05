import {describe,expect,it} from "vitest";
import {stayDaysElapsed,stayoverConditionSources} from "@/domain/stayover-condition";

const stay={reservationID:"RES-STAY",guestName:"Stay Guest",roomID:"ROOM-1",roomName:"Room One",assignedRooms:[{roomID:"ROOM-1",roomName:"Room One"}],checkIn:"2026-09-03",checkOut:"2026-09-07"};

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
