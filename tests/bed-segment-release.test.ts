import {describe,expect,it} from 'vitest';
import {cloudbedsActivity} from '@/domain/cloudbeds-activity';
import {verificationBedList} from '@/domain/turnover-training';
import {completedUnitUses} from '@/server/map-unit-use';
import {mergeCloudbedsTodaySnapshots} from '@/server/cloudbeds-departures';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import type {CloudbedsStay,CloudbedsTodaySnapshot} from '@/server/cloudbeds';

const date='2026-12-10', propertyId='8335835769864192';
const units=['8-1','8-3','9-3','9-4','12-2','13-1','13-2','17-4','25-2'];
const room=(id:string)=>({roomID:id,roomName:id.replace('-',' - bed ')});
function fixture(time='12:10'):CloudbedsTodaySnapshot{
 const asOf=date+'T'+time+':00-06:00';
 const assignedRooms=[...units,'2-5','8-2'].map(room);
 const booking:CloudbedsStay={reservationID:'group',guestName:'Synthetic',guestCount:11,occupiedUnits:11,
   guestCountEstimated:false,...assignedRooms[0],assignedRooms,status:'checked_in',checkIn:'2026-12-09',checkOut:'2026-12-12',estimatedArrivalTime:null};
 const arrival={...booking,reservationID:'incoming',status:'confirmed',checkIn:date,assignedRooms:units.map(room)};
 const raw={...booking,rooms:assignedRooms.map(unit=>({...unit,reservationRoomID:'segment-'+unit.roomID,roomCheckIn:booking.checkIn,
    roomCheckOut:unit.roomID==='8-2'?booking.checkOut:date,roomStatus:unit.roomID==='8-2'?'in_house':'checked_out',adults:1,children:0}))};
 const housekeeping=assignedRooms.map(unit=>({...unit,roomTypeID:null,roomTypeName:null,roomOccupied:unit.roomID==='8-2',
    roomCondition:'dirty',roomBlocked:false,doNotDisturb:false,refusedService:false,vacantPickup:false}));
 return {ok:true,source:'cloudbeds',date,asOf,property:{id:propertyId,name:'Fixture'},arrivals:[arrival],inHouse:[booking],departures:[booking],
    rooms:[],housekeeping,counts:{housekeepingAvailable:true,arrivals:1,departures:1,arrivalUnits:9,pendingArrivalUnits:9,
      departureUnits:10,pendingDepartureUnits:0,inHouseReservations:1,inHouseGuests:1,occupiedUnits:1,availableUnits:10,
      bookedUnits:1,configuredBedCapacity:11,liveRoomUnits:11,occupancyPct:9,occupancyEstimated:false,dirtyUnits:11,vacantDirtyUnits:10},activity:cloudbedsActivity(date,[],[raw],[raw]),
    completedMapUses:completedUnitUses([raw],date,date)} satisfies CloudbedsTodaySnapshot;
}
function lists(input:CloudbedsTodaySnapshot){
 const first=mergeCloudbedsTodaySnapshots(null,input);
 const saved=mergeCloudbedsTodaySnapshots(first,input);
 const queue={...buildCloudbedsOperationsQueue(saved,{trainingPolicy:{propertyId,enabled:true,available:true,revision:1}}),sourceFreshness:'LIVE' as const};
 const list=(preview:boolean,blocked:string[]=[])=>verificationBedList(queue,{},new Set(blocked),new Date(saved.asOf),preview).map(item=>item.roomID);
 return {saved,queue,list};
}
describe('Cloudbeds physical checkout on split bookings',()=>{
 it.each(['10:15','12:10','13:30'])('lists each released bed once at %s, including beds with no next arrival',time=>{
    const {queue,saved,list}=lists(fixture(time));
    expect(saved.departures).toHaveLength(10);
    expect(queue.turnover.map(item=>item.roomID).sort()).toEqual([...units,'2-5'].sort());
    expect(list(true)).toEqual(['2-5',...units]);
    expect(list(false)).toEqual(time==='13:30'?['2-5',...units]:[]);
    expect(list(true,['8-3'])).not.toContain('8-3');
    expect(saved.housekeeping.find(row=>row.roomID==='8-2')?.roomOccupied).toBe(true);
 });
 it('requires matching, same-day completion, vacancy and no block',()=>{
    const input=fixture();
    input.housekeeping[0].roomOccupied=true;
    input.housekeeping[1].roomBlocked=true;
    input.completedMapUses!['9-3'].date='2026-12-09';
    input.completedMapUses!['9-4'].segment=null;
    input.completedMapUses!['12-2'].stay='unknown';
    input.activity!.inHouseUnitIds!.push('13-1');
    input.activity!.inHouseUnits=2;
    expect(lists(input).list(true)).toEqual(['2-5','13-2','17-4','25-2']);
 });
 it('does not infer a release from incomplete occupancy, an incoming assignment or a cancelled reservation',()=>{
    const input=fixture();
    input.activity!.inHouseUnitIds=null;
    expect(lists(input).list(true)).toEqual([]);
    const cancelled=fixture();
    cancelled.departures=[];
    cancelled.inHouse=[];
    cancelled.arrivals.push({...fixture().departures[0],status:'canceled'});
    expect(lists(cancelled).list(true)).toEqual([]);
 });
});
