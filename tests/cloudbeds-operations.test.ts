import {describe,expect,it} from "vitest";
import {buildCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";

const stay=(id:string,name:string,status:string,checkIn:string|null,checkOut:string|null)=>({reservationID:id,guestName:name,guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"cb-24-1",roomName:"24 - bed 1",assignedRooms:[{roomID:"cb-24-1",roomName:"24 - bed 1"}],status,checkIn,checkOut,estimatedArrivalTime:null});

describe("Cloudbeds canonical operations queue",()=>{
  it("derives same-day turnover from one canonical PMS snapshot",()=>{
    const snapshot:CloudbedsTodaySnapshot={ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho Hostal"},date:"2026-08-29",asOf:"2026-08-29T18:00:00Z",counts:{arrivals:1,departures:1,arrivalUnits:1,pendingArrivalUnits:1,departureUnits:1,pendingDepartureUnits:1,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:122,bookedUnits:100,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:81.97,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:1,vacantDirtyUnits:1},arrivals:[stay("ARR-1","Next Guest","confirmed","2026-08-29","2026-08-31")],departures:[stay("DEP-1","Departing Guest","checked_in","2026-08-27","2026-08-29")],inHouse:[],rooms:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null}],housekeeping:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
    const queue=buildCloudbedsOperationsQueue(snapshot);expect(queue.date).toBe(snapshot.date);expect(queue.asOf).toBe(snapshot.asOf);expect(queue.turnover).toHaveLength(1);expect(queue.counts.turnoverItems).toBe(1);expect(queue.turnover[0].priority).toBe("SAME_DAY_ARRIVAL");expect(queue.turnover[0].houseRoomNumber).toBe(24);expect(queue.turnover[0].nextGuest).toBe("Next Guest");expect(queue.counts.sameDayTurnarounds).toBe(1);
  });

  it("does not count vacant-dirty inventory as turnover without a checkout",()=>{
    const snapshot:CloudbedsTodaySnapshot={ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho Hostal"},date:"2026-08-29",asOf:"2026-08-29T18:00:00Z",counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:0,inHouseGuests:0,occupiedUnits:0,availableUnits:122,bookedUnits:0,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:1,vacantDirtyUnits:1},arrivals:[],departures:[],inHouse:[],rooms:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null}],housekeeping:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
    const queue=buildCloudbedsOperationsQueue(snapshot);expect(queue.counts.turnoverItems).toBe(0);expect(queue.turnover).toHaveLength(0);expect(queue.counts.vacantDirtyGenerated).toBe(0);
  });
});
