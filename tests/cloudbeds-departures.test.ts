import {describe,expect,it} from "vitest";
import {reconcileCloudbedsTodaySnapshot} from "@/server/cloudbeds-departures";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";

const stay=(reservationID:string,checkOut:string,units:Array<[string,string]>,status="checked_in"):CloudbedsStay=>({reservationID,guestName:"Amira Behnke",guestCount:units.length,guestCountEstimated:false,occupiedUnits:units.length,roomID:units[0]?.[0]??null,roomName:units[0]?.[1]??null,assignedRooms:units.map(([roomID,roomName])=>({roomID,roomName})),status,checkIn:"2026-08-28",checkOut,estimatedArrivalTime:null});
const snapshot=(departures:CloudbedsStay[],inHouse:CloudbedsStay[]):CloudbedsTodaySnapshot=>({ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho Hostal"},date:"2026-09-01",asOf:"2026-09-01T18:00:00Z",counts:{arrivals:0,departures:1,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:2,pendingDepartureUnits:2,inHouseReservations:inHouse.length,inHouseGuests:1,occupiedUnits:1,availableUnits:122,bookedUnits:1,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:1,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:1,vacantDirtyUnits:1},arrivals:[],departures,inHouse,rooms:[],housekeeping:[]});

describe("Cloudbeds departure snapshot reconciliation",()=>{
 it("removes an extended unit from today's departure scope while preserving the unit that actually left",()=>{
  const departure=stay("R-1","2026-09-01",[["bed-a","Bed A"],["bed-b","Bed B"]]);
  const continuing=stay("R-1","2026-09-03",[["bed-b","Bed B"]]);
  const result=reconcileCloudbedsTodaySnapshot(snapshot([departure],[continuing]));
  expect(result.departures).toHaveLength(1);
  expect(result.departures[0].assignedRooms).toEqual([{roomID:"bed-a",roomName:"Bed A"}]);
  expect(result.departures[0].status).toBe("checked_out");
  expect(result.counts.departureUnits).toBe(1);
  expect(result.counts.pendingDepartureUnits).toBe(0);
 });

 it("keeps a truly unresolved physical unit pending",()=>{
  const departure=stay("R-1","2026-09-01",[["bed-a","Bed A"]]);
  const result=reconcileCloudbedsTodaySnapshot(snapshot([departure],[departure]));
  expect(result.departures).toHaveLength(1);
  expect(result.departures[0].status).toBe("checked_in");
  expect(result.counts.pendingDepartureUnits).toBe(1);
 });
});