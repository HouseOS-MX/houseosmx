import {describe,expect,it} from "vitest";
import {mergeCloudbedsTodaySnapshots,reconcileCloudbedsTodaySnapshot} from "@/server/cloudbeds-departures";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";

const stay=(reservationID:string,checkOut:string,units:Array<[string,string]>,status="checked_in"):CloudbedsStay=>({reservationID,guestName:"Amira Behnke",guestCount:units.length,guestCountEstimated:false,occupiedUnits:units.length,roomID:units[0]?.[0]??null,roomName:units[0]?.[1]??null,assignedRooms:units.map(([roomID,roomName])=>({roomID,roomName})),status,checkIn:"2026-08-28",checkOut,estimatedArrivalTime:null});
const snapshot=(departures:CloudbedsStay[],inHouse:CloudbedsStay[]):CloudbedsTodaySnapshot=>({ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho Hostal"},date:"2026-09-01",asOf:"2026-09-01T18:00:00Z",counts:{arrivals:0,departures:1,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:2,pendingDepartureUnits:2,inHouseReservations:inHouse.length,inHouseGuests:1,occupiedUnits:1,availableUnits:122,bookedUnits:1,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:1,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:1,vacantDirtyUnits:1},arrivals:[],departures,inHouse,rooms:[],housekeeping:[]});
const housekeeping=(roomID:string,patch:Partial<CloudbedsTodaySnapshot["housekeeping"][number]>={}):CloudbedsTodaySnapshot["housekeeping"][number]=>({roomID,roomName:roomID,roomTypeID:null,roomTypeName:null,roomOccupied:true,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false,...patch});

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

 it("clears physical guest occupancy after confirmed checkout without clearing dirty or blocked state",()=>{
  const input=snapshot([stay("R-1","2026-09-01",[["bed-a","Bed A"]],"checked_out")],[]);
  input.housekeeping=[housekeeping("bed-a",{roomBlocked:true})];
  const result=reconcileCloudbedsTodaySnapshot(input);
  expect(result.housekeeping[0]).toMatchObject({roomOccupied:false,roomCondition:"dirty",roomBlocked:true,occupancyState:"VACANT",occupancyBasis:"CONFIRMED_CHECKOUT"});
  expect(result.counts.occupiedUnits).toBe(0);
  expect(result.counts.vacantDirtyUnits).toBe(1);
 });

 it("keeps an extended or reoccupied physical unit occupied",()=>{
  const departed=stay("R-1","2026-09-01",[["bed-a","Bed A"]],"checked_out");
  const continuing=stay("R-2","2026-09-03",[["bed-a","Bed A"]],"checked_in");
  const input=snapshot([departed],[continuing]);input.housekeeping=[housekeeping("bed-a",{roomOccupied:false,roomCondition:"clean"})];
  expect(reconcileCloudbedsTodaySnapshot(input).housekeeping[0]).toMatchObject({roomOccupied:true,occupancyState:"OCCUPIED",occupancyBasis:"CURRENT_IN_HOUSE",currentGuestName:"Amira Behnke"});
 });

 it("recognizes Cloudbeds in-house status spelling as a continuing physical stay",()=>{
  const departure=stay("R-1","2026-09-01",[["bed-a","Bed A"]]);
  const continuing=stay("R-1","2026-09-03",[["bed-a","Bed A"]],"in_house");
  const input=snapshot([departure],[continuing]);input.housekeeping=[housekeeping("bed-a")];
  const result=reconcileCloudbedsTodaySnapshot(input);
  expect(result.departures).toHaveLength(0);
  expect(result.housekeeping[0]).toMatchObject({roomOccupied:true,occupancyBasis:"CURRENT_IN_HOUSE"});
 });

 it("does not treat a pending checkout as confirmed when the current-stay population is partial",()=>{
  const input=snapshot([stay("R-1","2026-09-01",[["bed-a","Bed A"]],"checked_in")],[]);input.housekeeping=[housekeeping("bed-a")];
  const first=reconcileCloudbedsTodaySnapshot(input);
  expect(first.housekeeping[0]).toMatchObject({roomOccupied:true,occupancyBasis:"HOUSEKEEPING"});
  const partial=snapshot([],[]);partial.housekeeping=[housekeeping("bed-a")];
  expect(mergeCloudbedsTodaySnapshots(first,partial).housekeeping[0]).toMatchObject({roomOccupied:true,occupancyBasis:"HOUSEKEEPING"});
 });

 it("marks contradictory multiple current reservations for one unit incomplete",()=>{
  const input=snapshot([], [stay("R-1","2026-09-02",[["bed-a","Bed A"]]),stay("R-2","2026-09-02",[["bed-a","Bed A"]])]);input.housekeeping=[housekeeping("bed-a")];
  expect(reconcileCloudbedsTodaySnapshot(input).housekeeping[0]).toMatchObject({occupancyState:"INCOMPLETE",occupancyBasis:"CONTRADICTORY"});
 });

 it("retains a stronger confirmed checkout through a partial same-day refresh",()=>{
  const confirmed=snapshot([stay("R-1","2026-09-01",[["bed-a","Bed A"]],"checked_out")],[]);confirmed.housekeeping=[housekeeping("bed-a")];
  const partial=snapshot([],[]);partial.housekeeping=[housekeeping("bed-a")];
  const result=mergeCloudbedsTodaySnapshots(reconcileCloudbedsTodaySnapshot(confirmed),partial);
  expect(result.departures).toHaveLength(1);
  expect(result.housekeeping[0]).toMatchObject({roomOccupied:false,occupancyBasis:"CONFIRMED_CHECKOUT"});
 });

 it("lets confirmed current occupancy supersede a retained checkout",()=>{
  const confirmed=snapshot([stay("R-1","2026-09-01",[["bed-a","Bed A"]],"checked_out")],[]);confirmed.housekeeping=[housekeeping("bed-a")];
  const reoccupied=snapshot([], [stay("R-2","2026-09-03",[["bed-a","Bed A"]])]);reoccupied.housekeeping=[housekeeping("bed-a",{roomOccupied:false})];
  expect(mergeCloudbedsTodaySnapshots(reconcileCloudbedsTodaySnapshot(confirmed),reoccupied).housekeeping[0]).toMatchObject({roomOccupied:true,occupancyBasis:"CURRENT_IN_HOUSE"});
 });

 it("does not carry prior-day checkout evidence into a new service date",()=>{
  const confirmed=snapshot([stay("R-1","2026-09-01",[["bed-a","Bed A"]],"checked_out")],[]);confirmed.housekeeping=[housekeeping("bed-a")];
  const next=snapshot([],[]);next.date="2026-09-02";next.housekeeping=[housekeeping("bed-a")];
  expect(mergeCloudbedsTodaySnapshots(reconcileCloudbedsTodaySnapshot(confirmed),next).housekeeping[0]).toMatchObject({roomOccupied:true,occupancyBasis:"HOUSEKEEPING"});
 });
});
