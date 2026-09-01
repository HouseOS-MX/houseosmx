import {reconcileDepartureSubjects,type DepartureSubjectState} from "@/domain/front-desk-controls";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";

export type CloudbedsDepartureSubject={
 key:string;state:DepartureSubjectState;stay:CloudbedsStay;current:CloudbedsStay|null;
};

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
   checkOut:subject.state==="EXTENDED"&&current?.checkOut?current.checkOut:subject.departure.checkOut,
  };
  return{key:subject.key,state:subject.state,stay,current};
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
 return{...snapshot,departures,counts:{...snapshot.counts,departures:departureReservations,departureUnits,pendingDepartureUnits}};
}
