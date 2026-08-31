import {describe,expect,it} from "vitest";
import {buildCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {compareCloudbedsTurnoverRoute,type CloudbedsWorkItem} from "@/domain/cloudbeds-work";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";

const stay=(id:string,name:string,status:string,checkIn:string|null,checkOut:string|null)=>({reservationID:id,guestName:name,guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"cb-24-1",roomName:"24 - bed 1",assignedRooms:[{roomID:"cb-24-1",roomName:"24 - bed 1"}],status,checkIn,checkOut,estimatedArrivalTime:null});
const routeItem=(room:number,route:number):CloudbedsWorkItem=>({id:`route-${room}`,kind:"TURNOVER",reservationID:`R-${room}`,guestName:"Guest",roomID:`cb-${room}`,roomName:`${room} - bed 1`,units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Ready",evidence:"Departure",houseRoomId:`room-${room}`,houseRoomNumber:room,houseRoomName:`Room ${room}`,floor:2,turnoverRouteOrder:route,bedNumber:1,mappingConfidence:"EXACT_LABEL"});

describe("Cloudbeds canonical operations queue",()=>{
  it("derives same-day turnover from one canonical PMS snapshot",()=>{
    const snapshot:CloudbedsTodaySnapshot={ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho Hostal"},date:"2026-08-29",asOf:"2026-08-29T18:00:00Z",counts:{arrivals:1,departures:1,arrivalUnits:1,pendingArrivalUnits:1,departureUnits:1,pendingDepartureUnits:1,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:122,bookedUnits:100,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:81.97,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:1,vacantDirtyUnits:1},arrivals:[stay("ARR-1","Next Guest","confirmed","2026-08-29","2026-08-31")],departures:[stay("DEP-1","Departing Guest","checked_in","2026-08-27","2026-08-29")],inHouse:[],rooms:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null}],housekeeping:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
    const queue=buildCloudbedsOperationsQueue(snapshot);expect(queue.date).toBe(snapshot.date);expect(queue.asOf).toBe(snapshot.asOf);expect(queue.turnover).toHaveLength(1);expect(queue.counts.turnoverItems).toBe(1);expect(queue.turnover[0].priority).toBe("SAME_DAY_ARRIVAL");expect(queue.turnover[0].houseRoomNumber).toBe(24);expect(queue.turnover[0].turnoverRouteOrder).toBe(7);expect(queue.turnover[0].nextGuest).toBe("Next Guest");expect(queue.counts.sameDayTurnarounds).toBe(1);
  });

  it("does not count vacant-dirty inventory as turnover without a checkout",()=>{
    const snapshot:CloudbedsTodaySnapshot={ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho Hostal"},date:"2026-08-29",asOf:"2026-08-29T18:00:00Z",counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:0,inHouseGuests:0,occupiedUnits:0,availableUnits:122,bookedUnits:0,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:1,vacantDirtyUnits:1},arrivals:[],departures:[],inHouse:[],rooms:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null}],housekeeping:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
    const queue=buildCloudbedsOperationsQueue(snapshot);expect(queue.counts.turnoverItems).toBe(0);expect(queue.turnover).toHaveLength(0);expect(queue.counts.vacantDirtyGenerated).toBe(0);
  });

  it("uses property route order before numeric room order inside the same urgency band",()=>{
    const rows=[routeItem(19,7),routeItem(20,2)].sort(compareCloudbedsTurnoverRoute);
    expect(rows.map(row=>row.houseRoomNumber)).toEqual([20,19]);
  });
});
