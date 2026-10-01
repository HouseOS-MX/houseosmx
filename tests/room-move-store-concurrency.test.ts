import {beforeEach,describe,expect,it,vi} from "vitest";
import {reconcileRoomMoveLedger} from "@/domain/room-move";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {reconcileCloudbedsRoomMoves} from "@/server/room-move-store";

const store=vi.hoisted(()=>({get:vi.fn(),save:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:(...args:unknown[])=>store.get(...args),saveSharedDocument:(...args:unknown[])=>store.save(...args)}));
const stay=(reservationID:string,roomID:string):CloudbedsStay=>({reservationID,guestName:"Synthetic guest",guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID,roomName:roomID,assignedRooms:[{roomID,roomName:roomID}],status:"checked_in",checkIn:"2026-09-30",checkOut:"2026-10-02",estimatedArrivalTime:null});
const snapshot=(asOf:string,roomID="UNIT-A"):CloudbedsTodaySnapshot=>({
 ok:true,source:"cloudbeds",property:{id:"SYNTHETIC-PROPERTY",name:"Synthetic property"},date:"2026-10-01",asOf,
 counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:2,inHouseGuests:2,occupiedUnits:2,availableUnits:0,bookedUnits:0,configuredBedCapacity:2,liveRoomUnits:2,occupancyPct:100,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},
 arrivals:[],departures:[],inHouse:[stay("RES-Z",roomID),stay("RES-A","UNIT-B")],rooms:[],housekeeping:[]
});
const baseline=()=>reconcileRoomMoveLedger(null,snapshot("2026-10-01T18:00:00.000Z"));

describe("room-move reconciliation under concurrent housekeeping reads",()=>{
 beforeEach(()=>{vi.clearAllMocks();store.save.mockResolvedValue({ok:false});});

 it("does not write when only the source timestamp and JSONB reservation key order change",async()=>{
  const current=baseline();
  current.assignments=Object.fromEntries(Object.entries(current.assignments).reverse());
  store.get.mockResolvedValue({state:current,revision:10});
  const result=await reconcileCloudbedsRoomMoves(snapshot("2026-10-01T18:01:00.000Z"));
  expect(result.revision).toBe(10);
  expect(result.moves).toEqual([]);
  expect(store.get).toHaveBeenCalledTimes(1);
  expect(store.save).not.toHaveBeenCalled();
 });

 it("persists a real physical move with its original move identity and phases",async()=>{
  store.get.mockResolvedValue({state:baseline(),revision:10});
  store.save.mockResolvedValue({ok:true,document:{revision:11}});
  const result=await reconcileCloudbedsRoomMoves(snapshot("2026-10-01T18:01:00.000Z","UNIT-C"));
  expect(store.save).toHaveBeenCalledTimes(1);
  expect(store.save.mock.calls[0][2]).toBe(10);
  expect(result.revision).toBe(11);
  expect(result.moves).toHaveLength(1);
  expect(result.moves[0]).toMatchObject({reservationID:"RES-Z",fromPhase:"IN_HOUSE",toPhase:"IN_HOUSE",fromUnits:[{roomID:"UNIT-A"}],toUnits:[{roomID:"UNIT-C"}]});
 });

 it("accepts an identical move already committed by another reader without retrying timestamp writes",async()=>{
  const current=baseline();
  const committed=reconcileRoomMoveLedger(current,snapshot("2026-10-01T18:01:00.000Z","UNIT-C"));
  store.get.mockResolvedValueOnce({state:current,revision:10}).mockResolvedValueOnce({state:committed,revision:11});
  const result=await reconcileCloudbedsRoomMoves(snapshot("2026-10-01T18:02:00.000Z","UNIT-C"));
  expect(result.revision).toBe(11);
  expect(result.moves).toHaveLength(1);
  expect(result.moves[0].id).toBe(committed.moves[0].id);
  expect(store.get).toHaveBeenCalledTimes(2);
  expect(store.save).toHaveBeenCalledTimes(1);
 });

 it("still fails closed after five conflicting writes for a real physical change",async()=>{
  store.get.mockResolvedValue({state:baseline(),revision:10});
  await expect(reconcileCloudbedsRoomMoves(snapshot("2026-10-01T18:01:00.000Z","UNIT-C"))).rejects.toThrow("Cloudbeds room assignment state changed concurrently and could not be reconciled.");
  expect(store.save).toHaveBeenCalledTimes(5);
 });
});
