import {describe,expect,it} from "vitest";
import type {CloudbedsStay} from "@/server/cloudbeds";
import {closingVariance,currentAssignments,detectRoomMoves,isNoShowSignal,lateCheckoutSignals,type ClosingReconciliationRecord} from "@/domain/front-desk-live-controls";
import {apapachoFrontDeskLiveChecklists,apapachoFrontDeskLiveStandards} from "@/config/properties/apapacho-front-desk-live-standards";

const stay=(patch:Partial<CloudbedsStay>):CloudbedsStay=>({reservationID:"R1",guestName:"Guest",guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"U1",roomName:"01 - bed 1",assignedRooms:[{roomID:"U1",roomName:"01 - bed 1"}],status:"confirmed",checkIn:"2026-09-01",checkOut:"2026-09-01",estimatedArrivalTime:null,...patch});

describe("Front Desk live controls",()=>{
  it("detects late checkout only after effective checkout and suppresses extensions",()=>{
    const departure=stay({status:"checked_in",checkOut:"2026-09-01"});
    expect(lateCheckoutSignals({departures:[departure],inHouse:[departure],operatingDate:"2026-09-01",nowMinute:10*60+59,normalCheckoutMinute:11*60})).toHaveLength(0);
    expect(lateCheckoutSignals({departures:[departure],inHouse:[departure],operatingDate:"2026-09-01",nowMinute:11*60,normalCheckoutMinute:11*60})).toHaveLength(1);
    expect(lateCheckoutSignals({departures:[departure],inHouse:[departure],operatingDate:"2026-09-01",nowMinute:12*60,normalCheckoutMinute:11*60,overrides:{R1:{checkoutMinute:13*60}}})).toHaveLength(0);
    expect(lateCheckoutSignals({departures:[departure],inHouse:[departure],operatingDate:"2026-09-01",nowMinute:13*60,normalCheckoutMinute:11*60,overrides:{R1:{checkoutMinute:13*60}}})).toHaveLength(1);
    const extended=stay({status:"checked_in",checkOut:"2026-09-02"});
    expect(lateCheckoutSignals({departures:[departure],inHouse:[extended],operatingDate:"2026-09-01",nowMinute:15*60,normalCheckoutMinute:11*60})).toHaveLength(0);
  });

  it("detects explicit no-show or a passed check-in date without inventing a same-day cutoff",()=>{
    expect(isNoShowSignal(stay({status:"no_show",checkIn:"2026-09-01"}),"2026-09-01")).toBe(true);
    expect(isNoShowSignal(stay({status:"confirmed",checkIn:"2026-08-31"}),"2026-09-01")).toBe(true);
    expect(isNoShowSignal(stay({status:"confirmed",checkIn:"2026-09-01"}),"2026-09-01")).toBe(false);
    expect(isNoShowSignal(stay({status:"cancelled",checkIn:"2026-08-31"}),"2026-09-01")).toBe(false);
    expect(isNoShowSignal(stay({status:"checked_in",checkIn:"2026-08-31"}),"2026-09-01")).toBe(false);
  });

  it("invalidates only a truly vacated prior assignment",()=>{
    const before=currentAssignments([stay({status:"checked_in",assignedRooms:[{roomID:"U1",roomName:"04 - bed 2"}]})],"before");
    const after=currentAssignments([stay({status:"checked_in",assignedRooms:[{roomID:"U2",roomName:"06 - bed 5"}]})],"after");
    const moves=detectRoomMoves(before,after);
    expect(moves).toHaveLength(1);
    expect(moves[0].oldUnit.roomID).toBe("U1");
    const occupiedAfter=currentAssignments([
      stay({reservationID:"R1",status:"checked_in",assignedRooms:[{roomID:"U2",roomName:"06 - bed 5"}]}),
      stay({reservationID:"R2",guestName:"Other",status:"checked_in",assignedRooms:[{roomID:"U1",roomName:"04 - bed 2"}]})
    ],"after");
    expect(detectRoomMoves(before,occupiedAfter)).toHaveLength(0);
  });

  it("calculates card and cash variance independently",()=>{
    const record:ClosingReconciliationRecord={date:"2026-09-01",cloudbedsCardTotal:1000,terminalTotal:990,expectedCash:500,countedCash:520,submittedAt:"2026-09-01T23:00:00Z",submittedBy:"FD"};
    expect(closingVariance(record)).toEqual({cardVariance:-10,cashVariance:20,reconciled:false});
    expect(closingVariance({...record,terminalTotal:1000,countedCash:500}).reconciled).toBe(true);
  });

  it("publishes governed controls while keeping charge/PMS mutation human-confirmed",()=>{
    expect(apapachoFrontDeskLiveStandards).toHaveLength(4);
    expect(apapachoFrontDeskLiveStandards.every(row=>row.status==="PUBLISHED"&&row.execution?.enabled)).toBe(true);
    expect(apapachoFrontDeskLiveChecklists).toHaveLength(4);
    const noShow=apapachoFrontDeskLiveStandards.find(row=>row.id==="std-frontdesk-noshow");
    const late=apapachoFrontDeskLiveStandards.find(row=>row.id==="std-frontdesk-late-checkout");
    const move=apapachoFrontDeskLiveStandards.find(row=>row.id==="std-frontdesk-room-move-turnover");
    const closing=apapachoFrontDeskLiveStandards.find(row=>row.id==="std-frontdesk-closing");
    expect(noShow?.execution?.trigger).toBe("GUEST_CASE");
    expect(late?.execution?.trigger).toBe("GUEST_CASE");
    expect(move?.execution?.verificationPolicy).toBe("INDEPENDENT");
    expect(closing?.execution?.trigger).toBe("RUNTIME_TASK");
    const text=JSON.stringify(apapachoFrontDeskLiveStandards).toLowerCase();
    expect(text).toContain("no automatic charge");
    expect(text).toContain("human-confirmed");
  });
});
