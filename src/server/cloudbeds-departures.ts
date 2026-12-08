import {mergeUnitUses} from './map-unit-use';
import {reconcileDepartureSubjects,type DepartureSubjectState} from "@/domain/front-desk-controls";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";

export type CloudbedsDepartureSubject={
 key:string;state:DepartureSubjectState;stay:CloudbedsStay;current:CloudbedsStay|null;sourceStatus:string;
};

const normalizedStatus=(value:string)=>value.toLowerCase().replaceAll("-","_").replaceAll(" ","_");
const checkedIn=(value:string)=>["checked_in","in_house","inhouse"].includes(normalizedStatus(value));
const checkedOut=(value:string)=>["checked_out","checkedout"].includes(normalizedStatus(value));
const authoritativeCheckedOut=(stay:CloudbedsStay)=>checkedOut(stay.sourceStatus??stay.status);

export function cloudbedsDepartureSubjects(snapshot:Pick<CloudbedsTodaySnapshot,"date"|"departures"|"inHouse">):CloudbedsDepartureSubject[]{
 return reconcileDepartureSubjects(snapshot.departures,snapshot.inHouse,snapshot.date).map(subject=>{
  const assignedRooms=subject.unitID?[{roomID:subject.unitID,roomName:subject.unitName||subject.unitID}]:[];
  const current=subject.current;
  const stay:CloudbedsStay={
   ...subject.departure,
   roomID:assignedRooms[0]?.roomID??null,
   roomName:assignedRooms[0]?.roomName??null,
   assignedRooms,
   occupiedUnits:assignedRooms.length||Math.max(1,subject.departure.occupiedUnits||1),
   status:subject.state==="DEPARTED"?"checked_out":subject.state==="EXTENDED"?"extended":subject.departure.status,
   sourceStatus:subject.departure.sourceStatus??subject.departure.status,
   checkOut:subject.state==="EXTENDED"&&current?.checkOut?current.checkOut:subject.departure.checkOut,
  };
  return{key:subject.key,state:subject.state,stay,current,sourceStatus:subject.departure.sourceStatus??subject.departure.status};
 });
}

/**
 * Public operational view of today's PMS truth. Extended physical stay units
 * no longer masquerade as overdue departures, while truly overdue units remain
 * explicit Front Desk obligations.
 */
export function reconcileCloudbedsTodaySnapshot(snapshot:CloudbedsTodaySnapshot):CloudbedsTodaySnapshot{
 const subjects=cloudbedsDepartureSubjects(snapshot);
 const activeDepartureSubjects=subjects.filter(subject=>subject.state!=="EXTENDED");
 const departures=activeDepartureSubjects.map(subject=>subject.stay);
 const pendingDepartureUnits=activeDepartureSubjects.filter(subject=>subject.state==="OVERDUE").length;
 const departureUnits=activeDepartureSubjects.reduce((sum,subject)=>sum+Math.max(1,subject.stay.occupiedUnits||1),0);
 const departureReservations=new Set(activeDepartureSubjects.map(subject=>subject.stay.reservationID)).size;
 const currentByUnit=new Map<string,Map<string,CloudbedsStay>>();
 for(const stay of snapshot.inHouse.filter(stay=>checkedIn(stay.status))){
  for(const unit of stay.assignedRooms){const rows=currentByUnit.get(unit.roomID)??new Map<string,CloudbedsStay>();rows.set(stay.reservationID,stay);currentByUnit.set(unit.roomID,rows);}
 }
 const confirmedDepartureUnits=new Set(subjects.filter(subject=>subject.state==="DEPARTED"&&checkedOut(subject.sourceStatus)).map(subject=>subject.stay.roomID).filter((id):id is string=>Boolean(id)));
 const housekeeping=snapshot.housekeeping.map(unit=>{
  const current=[...(currentByUnit.get(unit.roomID)?.values()??[])];
  if(current.length===1)return{...unit,sourceRoomOccupied:unit.sourceRoomOccupied??(unit.occupancyBasis===undefined?unit.roomOccupied:undefined),roomOccupied:true,occupancyState:"OCCUPIED" as const,occupancyBasis:"CURRENT_IN_HOUSE" as const,currentGuestName:current[0].guestName};
  if(current.length>1)return{...unit,occupancyState:"INCOMPLETE" as const,occupancyBasis:"CONTRADICTORY" as const,currentGuestName:null};
  if(confirmedDepartureUnits.has(unit.roomID))return{...unit,roomOccupied:false,occupancyState:"VACANT" as const,occupancyBasis:"CONFIRMED_CHECKOUT" as const,currentGuestName:null};
  return{...unit,occupancyState:unit.roomOccupied?"OCCUPIED" as const:"VACANT" as const,occupancyBasis:"HOUSEKEEPING" as const,currentGuestName:null};
 });
 const occupiedUnits=snapshot.counts.housekeepingAvailable?housekeeping.filter(unit=>unit.roomOccupied).length:snapshot.counts.occupiedUnits;
 const vacantDirtyUnits=housekeeping.filter(unit=>!unit.roomOccupied&&unit.roomCondition==="dirty").length;
 return{...snapshot,departures,housekeeping,counts:{...snapshot.counts,departures:departureReservations,departureUnits,pendingDepartureUnits,occupiedUnits,vacantDirtyUnits}};
}

/** Preserve stronger same-service-day checkout evidence across a partial refresh. */
export function mergeCloudbedsTodaySnapshots(previous:CloudbedsTodaySnapshot|null,next:CloudbedsTodaySnapshot):CloudbedsTodaySnapshot{
 // Remember observed physical use across midnight, including a stay that
 // moved away before checkout. A subsequent fresh inspection can supersede it.
 const sameProperty=previous?.property.id===next.property.id;
 const lastOccupiedAt={...(sameProperty?previous?.lastOccupiedAt:{})};
 for(const unit of next.housekeeping??[]){
  if(unit.roomOccupied)lastOccupiedAt[unit.roomID]=next.asOf;
 }
 for(const id of next.activity?.inHouseUnitIds??[])lastOccupiedAt[id]=next.asOf;
 let completedMapUses=next.completedMapUses;
 if(completedMapUses&&sameProperty&&previous?.date===next.date){
  completedMapUses={...previous.completedMapUses};
  mergeUnitUses(completedMapUses,next.completedMapUses!);
 }
 next={...next,completedMapUses,lastOccupiedAt};
 if(!previous||previous.date!==next.date||previous.property.id!==next.property.id)return reconcileCloudbedsTodaySnapshot(next);
 const departures=next.departures.map(stay=>({...stay,assignedRooms:[...stay.assignedRooms]}));
 for(const prior of previous.departures.filter(authoritativeCheckedOut)){
  const current=departures.find(stay=>stay.reservationID===prior.reservationID&&authoritativeCheckedOut(stay));
  if(!current){departures.push(prior);continue;}
  const ids=new Set(current.assignedRooms.map(unit=>unit.roomID));
  current.assignedRooms.push(...prior.assignedRooms.filter(unit=>!ids.has(unit.roomID)));
  current.occupiedUnits=current.assignedRooms.length;
 }
 return reconcileCloudbedsTodaySnapshot({...next,departures});
}
