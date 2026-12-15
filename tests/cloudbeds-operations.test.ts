import {describe,expect,it} from "vitest";
import {buildCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {cloudbedsActivity} from "@/domain/cloudbeds-activity";
import {compareCloudbedsTurnoverRoute,workRisk,type CloudbedsWorkItem} from "@/domain/cloudbeds-work";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";

const stay=(id:string,name:string,status:string,checkIn:string|null,checkOut:string|null):CloudbedsStay=>({reservationID:id,guestName:name,guestCount:1,guestCountEstimated:false,occupiedUnits:1,roomID:"cb-24-1",roomName:"24 - bed 1",assignedRooms:[{roomID:"cb-24-1",roomName:"24 - bed 1"}],status,checkIn,checkOut,estimatedArrivalTime:null});
const routeItem=(room:number,route:number):CloudbedsWorkItem=>({id:`route-${room}`,kind:"TURNOVER",readinessReason:"DEPARTURE",reservationID:`R-${room}`,guestName:"Guest",roomID:`cb-${room}`,roomName:`${room} - bed 1`,units:1,priority:"STANDARD",ownerFunction:"Cleaning",dueAt:"Today",outcome:"Ready",evidence:"Departure",houseRoomId:`room-${room}`,houseRoomNumber:room,houseRoomName:`Room ${room}`,floor:2,turnoverRouteOrder:route,bedNumber:1,mappingConfidence:"EXACT_LABEL"});
const baseSnapshot=():CloudbedsTodaySnapshot=>({ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho Hostal"},date:"2026-08-29",asOf:"2026-08-29T18:00:00Z",counts:{arrivals:0,departures:0,arrivalUnits:0,pendingArrivalUnits:0,departureUnits:0,pendingDepartureUnits:0,inHouseReservations:0,inHouseGuests:0,occupiedUnits:0,availableUnits:122,bookedUnits:0,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:0,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:0,vacantDirtyUnits:0},arrivals:[],departures:[],inHouse:[],rooms:[],housekeeping:[]});
const lateCheckout=(reservationID="DEP-1",checkoutTime="13:30")=>({[reservationID]:{reservationID,guestName:"Departing Guest",checkoutTime,checkoutMinute:13*60+30,approvedBy:"General Manager",approvedAt:"2026-08-29T17:00:00.000Z",note:"Guest requested extra time"}});

describe("Cloudbeds canonical operations queue",()=>{
  it("derives same-day turnover from one canonical PMS snapshot",()=>{
    const snapshot:CloudbedsTodaySnapshot={...baseSnapshot(),counts:{...baseSnapshot().counts,arrivals:1,departures:1,arrivalUnits:1,pendingArrivalUnits:1,departureUnits:1,pendingDepartureUnits:1,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,bookedUnits:100,occupancyPct:81.97,dirtyUnits:1,vacantDirtyUnits:1},arrivals:[stay("ARR-1","Next Guest","confirmed","2026-08-29","2026-08-31")],departures:[stay("DEP-1","Departing Guest","checked_in","2026-08-27","2026-08-29")],rooms:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null}],housekeeping:[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
    const queue=buildCloudbedsOperationsQueue(snapshot);
    expect(queue.date).toBe(snapshot.date);
    expect(queue.asOf).toBe(snapshot.asOf);
    expect(queue.turnover).toHaveLength(1);
    expect(queue.counts.turnoverItems).toBe(1);
    expect(queue.turnover[0].readinessReason).toBe("DEPARTURE");
    expect(queue.turnover[0].priority).toBe("SAME_DAY_ARRIVAL");
    expect(queue.turnover[0].houseRoomNumber).toBe(24);
    expect(queue.turnover[0].turnoverRouteOrder).toBe(7);
    expect(queue.turnover[0].nextGuest).toBe("Next Guest");
    expect(queue.counts.sameDayTurnarounds).toBe(1);
    expect(queue.counts.vacantDirtyGenerated).toBe(0);
  });

  it("generates turnover only for the person/unit that departed when another unit on the reservation extended",()=>{
    const snapshot=baseSnapshot();
    const departure:CloudbedsStay={...stay("SPLIT-1","Amira Behnke","checked_in","2026-08-27","2026-08-29"),guestCount:2,occupiedUnits:2,assignedRooms:[{roomID:"cb-24-1",roomName:"24 - bed 1"},{roomID:"cb-24-2",roomName:"24 - bed 2"}]};
    const continuing:CloudbedsStay={...departure,occupiedUnits:1,roomID:"cb-24-2",roomName:"24 - bed 2",assignedRooms:[{roomID:"cb-24-2",roomName:"24 - bed 2"}],checkOut:"2026-08-31"};
    snapshot.departures=[departure];
    snapshot.inHouse=[continuing];
    snapshot.counts={...snapshot.counts,departures:1,departureUnits:2,pendingDepartureUnits:1,inHouseReservations:1,inHouseGuests:1};
    snapshot.rooms=[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null},{roomID:"cb-24-2",roomName:"24 - bed 2",roomTypeID:null,roomTypeName:null,isVirtual:false,dormRoomName:null}];
    snapshot.housekeeping=[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false},{roomID:"cb-24-2",roomName:"24 - bed 2",roomTypeID:null,roomTypeName:null,roomOccupied:true,roomCondition:"clean",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}];
    const queue=buildCloudbedsOperationsQueue(snapshot);
    const turnover=queue.turnover.filter(item=>item.kind==="TURNOVER");
    expect(turnover).toHaveLength(1);
    expect(turnover[0].roomID).toBe("cb-24-1");
    expect(turnover[0].readinessReason).toBe("DEPARTURE");
    expect(queue.turnover.some(item=>item.roomID==="cb-24-2")).toBe(false);
  });

  it("keeps a genuinely overdue physical departure with Front Desk instead of releasing it to Cleaning",()=>{
    const snapshot=baseSnapshot();
    const departure=stay("DEP-1","Departing Guest","checked_in","2026-08-27","2026-08-29");
    snapshot.departures=[departure];
    snapshot.inHouse=[departure];
    snapshot.housekeeping=[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:true,roomCondition:"clean",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}];
    const queue=buildCloudbedsOperationsQueue(snapshot);
    expect(queue.turnover.filter(item=>item.kind==="TURNOVER")).toHaveLength(0);
    expect(queue.turnover[0].kind).toBe("RECONCILE");
    expect(queue.turnover[0].ownerFunction).toBe("Front Desk");
  });

  it("pre-materializes the stable turnover during an active approved late checkout without releasing Cleaning",()=>{
    const snapshot=baseSnapshot();
    const departure=stay("DEP-1","Departing Guest","checked_in","2026-08-27","2026-08-29");
    snapshot.departures=[departure];snapshot.inHouse=[departure];
    const queue=buildCloudbedsOperationsQueue(snapshot,{lateCheckoutState:lateCheckout(),nowMinute:12*60});
    const turnover=queue.turnover.filter(item=>item.kind==="TURNOVER");
    expect(turnover).toHaveLength(1);
    expect(turnover[0].id).toBe("turnover-2026-08-29-cb-24-1");
    expect(turnover[0].workReleased).toBe(false);
    expect(turnover[0].releaseState).toBe("LATE_CHECKOUT_HOLD");
    expect(turnover[0].departureReleaseTime).toBe("13:30");
    expect(queue.turnover.some(item=>item.kind==="RECONCILE")).toBe(false);
    expect(queue.counts.lateCheckoutHolds).toBe(1);
  });

  it("uses the approved late-checkout release time when calculating usable same-day turnover risk",()=>{
    const snapshot=baseSnapshot();
    const departure=stay("DEP-1","Departing Guest","checked_in","2026-08-27","2026-08-29");
    snapshot.departures=[departure];snapshot.inHouse=[departure];snapshot.arrivals=[stay("ARR-1","Next Guest","confirmed","2026-08-29","2026-08-31")];
    const queue=buildCloudbedsOperationsQueue(snapshot,{lateCheckoutState:lateCheckout(),nowMinute:11*60});
    const turnover=queue.turnover.find(item=>item.kind==="TURNOVER")!;
    expect(turnover.priority).toBe("SAME_DAY_ARRIVAL");
    expect(turnover.arrivalDeadline).toBe("14:00");
    expect(workRisk(turnover,"OPEN",11*60)).toBe("CRITICAL");
  });

  it("requires Front Desk departure confirmation after the approved late-checkout time passes while Cloudbeds still shows checked in",()=>{
    const snapshot=baseSnapshot();
    const departure=stay("DEP-1","Departing Guest","checked_in","2026-08-27","2026-08-29");
    snapshot.departures=[departure];snapshot.inHouse=[departure];
    const queue=buildCloudbedsOperationsQueue(snapshot,{lateCheckoutState:lateCheckout(),nowMinute:13*60+31});
    const turnover=queue.turnover.find(item=>item.kind==="TURNOVER")!;
    const reconcile=queue.turnover.find(item=>item.kind==="RECONCILE")!;
    expect(turnover.id).toBe("turnover-2026-08-29-cb-24-1");
    expect(turnover.workReleased).toBe(false);
    expect(turnover.releaseState).toBe("DEPARTURE_CONFIRMATION_REQUIRED");
    expect(reconcile.ownerFunction).toBe("Front Desk");
    expect(reconcile.dueAt).toContain("13:30");
    expect(queue.counts.departureConfirmationRequired).toBe(1);
  });

  it("preserves the same turnover identity when Cloudbeds later confirms the guest departed",()=>{
    const snapshot=baseSnapshot();
    const departure=stay("DEP-1","Departing Guest","checked_in","2026-08-27","2026-08-29");
    snapshot.departures=[departure];snapshot.inHouse=[departure];
    const held=buildCloudbedsOperationsQueue(snapshot,{lateCheckoutState:lateCheckout(),nowMinute:12*60}).turnover.find(item=>item.kind==="TURNOVER")!;
    snapshot.inHouse=[];
    const released=buildCloudbedsOperationsQueue(snapshot,{lateCheckoutState:lateCheckout(),nowMinute:13*60+40}).turnover.find(item=>item.kind==="TURNOVER")!;
    expect(released.id).toBe(held.id);
    expect(released.workReleased).toBe(true);
    expect(released.releaseState).toBe("RELEASED");
    expect(released.lateCheckoutApprovedBy).toBe("General Manager");
  });

  it("does not generate turnover from a vacant-dirty housekeeping flag without a departure",()=>{
    const snapshot:CloudbedsTodaySnapshot={...baseSnapshot(),counts:{...baseSnapshot().counts,dirtyUnits:1,vacantDirtyUnits:1},rooms:[{roomID:"48095529787554-2",roomName:"26 PR la kissing test f3",roomTypeID:"48095529787554",roomTypeName:"Superior Double Bed Private Ensuite",isVirtual:false,dormRoomName:null}],housekeeping:[{roomID:"48095529787554-2",roomName:"26 PR la kissing test f3",roomTypeID:"48095529787554",roomTypeName:"Superior Double Bed Private Ensuite",roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}]};
    const queue=buildCloudbedsOperationsQueue(snapshot);
    expect(queue.counts.turnoverItems).toBe(0);
    expect(queue.counts.vacantDirtyGenerated).toBe(0);
    expect(queue.turnover).toHaveLength(0);
  });

  it("creates one Front Desk exception for contradictory current stays on a physical unit",()=>{
    const snapshot=baseSnapshot();
    snapshot.inHouse=[stay("R-1","Guest One","checked_in","2026-08-28","2026-08-30"),stay("R-2","Guest Two","checked_in","2026-08-28","2026-08-30")];
    snapshot.housekeeping=[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:true,roomCondition:"clean",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false,occupancyState:"INCOMPLETE",occupancyBasis:"CONTRADICTORY"}];
    const queue=buildCloudbedsOperationsQueue(snapshot);
    expect(queue.turnover).toHaveLength(1);
    expect(queue.turnover[0]).toMatchObject({kind:"RECONCILE",readinessReason:"OCCUPANCY_CONFLICT",ownerFunction:"Front Desk",mappingConfidence:"EXACT_LABEL"});
    expect(queue.turnover[0].outcome).toContain("one authoritative physical-unit occupant");
    const ids=["cb-24-1","another-bed"];
    const activity=cloudbedsActivity(snapshot.date,[],[],[]);
    snapshot.activity={...activity,inHouseUnits:2,inHouseUnitIds:ids};
    expect(buildCloudbedsOperationsQueue(snapshot).turnover).toEqual([]);
    snapshot.activity.inHouseUnitIds=["cb-24-1","cb-24-1"];
    expect(buildCloudbedsOperationsQueue(snapshot).turnover).toHaveLength(1);
    snapshot.activity.inHouseUnitIds=["cb-24-1"];
    expect(buildCloudbedsOperationsQueue(snapshot).turnover).toHaveLength(1);
  });

  it("keeps a dirty housekeeping flag informational even when the exact bed has a pending arrival",()=>{
    const snapshot=baseSnapshot();
    snapshot.arrivals=[stay("ARR-1","Next Guest","confirmed","2026-08-29","2026-08-31")];
    snapshot.counts={...snapshot.counts,arrivals:1,arrivalUnits:1,pendingArrivalUnits:1,dirtyUnits:1,vacantDirtyUnits:1};
    snapshot.housekeeping=[{roomID:"cb-24-1",roomName:"24 - bed 1",roomTypeID:null,roomTypeName:null,roomOccupied:false,roomCondition:"dirty",roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}];
    const queue=buildCloudbedsOperationsQueue(snapshot);
    expect(queue.turnover).toHaveLength(0);
    expect(queue.counts.vacantDirtyGenerated).toBe(0);
    expect(queue.arrivalReadiness).toHaveLength(1);
    expect(queue.arrivalReadiness[0].priority).toBe("STANDARD");
    expect(queue.arrivalReadiness[0].nextGuest).toBe("Next Guest");
  });

  it("uses property route order before numeric room order inside the same urgency band",()=>{
    const rows=[routeItem(19,7),routeItem(20,2)].sort(compareCloudbedsTurnoverRoute);
    expect(rows.map(row=>row.houseRoomNumber)).toEqual([20,19]);
  });
});
