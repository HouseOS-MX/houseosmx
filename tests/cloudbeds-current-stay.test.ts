import {describe,expect,it} from "vitest";
import {isCurrentInHouseStay,type CloudbedsStay} from "@/server/cloudbeds";

const stay=(overrides:Partial<CloudbedsStay>={}):CloudbedsStay=>({
  reservationID:"TEST-1",
  guestName:"Test Guest",
  guestCount:1,
  guestCountEstimated:false,
  occupiedUnits:1,
  roomID:"room-1",
  roomName:"Room 1",
  assignedRooms:[{roomID:"room-1",roomName:"Room 1"}],
  status:"checked_in",
  checkIn:"2026-08-31",
  checkOut:"2026-09-03",
  estimatedArrivalTime:null,
  ...overrides,
});

describe("Cloudbeds canonical current in-house filtering",()=>{
  it("excludes a stale checked-in reservation whose checkout is already past",()=>{
    expect(isCurrentInHouseStay(stay({checkOut:"2026-06-19"}),"2026-09-01")).toBe(false);
  });

  it("keeps a checked-in guest whose checkout is today",()=>{
    expect(isCurrentInHouseStay(stay({checkOut:"2026-09-01"}),"2026-09-01")).toBe(true);
  });

  it("keeps a checked-in guest staying through a future date",()=>{
    expect(isCurrentInHouseStay(stay(),"2026-09-01")).toBe(true);
  });

  it("excludes an impossible future check-in marked checked in",()=>{
    expect(isCurrentInHouseStay(stay({checkIn:"2026-09-02"}),"2026-09-01")).toBe(false);
  });

  it("excludes a reservation that is not actually in-house",()=>{
    expect(isCurrentInHouseStay(stay({status:"confirmed"}),"2026-09-01")).toBe(false);
  });

  it("keeps a checked-in record with missing dates rather than inventing a checkout",()=>{
    expect(isCurrentInHouseStay(stay({checkIn:null,checkOut:null}),"2026-09-01")).toBe(true);
  });
});
