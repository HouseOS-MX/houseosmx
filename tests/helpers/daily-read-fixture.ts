import {apapacho} from '@/config/properties/apapacho';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {staffSourceFixture,staffDate,staffInstant} from './staff-overview-fixture';

/** Synthetic busy day, not a claimed PMS population or real staffing plan. */
export function dailyReadFixture(){
 const fixture=staffSourceFixture(),unit=fixture.today.housekeeping[0],departure=fixture.today.departures[0],arrival=fixture.today.arrivals[0];
 const rooms=apapacho.rooms.filter(r=>r.kind==='DORM'&&r.id!=='room-11');
 fixture.today.housekeeping=Array.from({length:80},(_,n)=>({...unit,roomID:`synthetic-unit-${n}`,roomName:n<60?`${rooms[n%rooms.length].id.slice(5)} - bed ${1+Math.floor(n/rooms.length)}`:`Unmapped synthetic unit ${n}`}));
 fixture.today.departures=fixture.today.housekeeping.map((u,n)=>({...departure,reservationID:`synthetic-departure-${n}`,roomID:u.roomID,roomName:u.roomName,assignedRooms:[{roomID:u.roomID,roomName:u.roomName}]}));
 fixture.today.arrivals=fixture.today.housekeeping.slice(0,40).map((u,n)=>({...arrival,reservationID:`synthetic-arrival-${n}`,roomID:u.roomID,roomName:u.roomName,assignedRooms:[{roomID:u.roomID,roomName:u.roomName}]}));
 const shift=fixture.tools.scheduleAssignments![0];fixture.tools.scheduleAssignments=Array.from({length:80},(_,n)=>({...shift,id:`synthetic-shift-${n}`,personId:`synthetic-person-${n}`,person:`Synthetic operator ${n}`,function:n%2?'Cleaning':'Front Desk',position:n%2?'Cleaning':'Front Desk',status:'PUBLISHED'}));
 return {fixture,queue:buildCloudbedsOperationsQueue(fixture.today,{at:new Date(staffInstant),nowMinute:13*60})};
}
