import {withConditionChecks} from './turnover-condition-checks';
import {turnoverObservations} from './turnover-observations';
import {operatingDateFor} from '@/domain/operating-day';
import {bedEntryHold,exactUnitCounts,pendingArrivalCounts} from '@/domain/room-physical-state';
import {mergeUnitUses,useTag} from './map-unit-use';
import {reconcileDepartureSubjects,type DepartureSubjectState} from "@/domain/front-desk-controls";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";

export type CloudbedsDepartureSubject={
 key:string;state:DepartureSubjectState;stay:CloudbedsStay;current:CloudbedsStay|null;sourceStatus:string;
};

const normalizedStatus=(value:string)=>value.toLowerCase().replaceAll("-","_").replaceAll(" ","_");
const checkedIn=(value:string)=>["checked_in","in_house","inhouse"].includes(normalizedStatus(value));
const checkedOut=(value:string)=>["checked_out","checkedout"].includes(normalizedStatus(value));
const authoritativeCheckedOut=(stay:CloudbedsStay)=>checkedOut(stay.sourceStatus??stay.status);

type DepartureSnapshot=Pick<CloudbedsTodaySnapshot,'date'|'departures'|'inHouse'> &
 Partial<Pick<CloudbedsTodaySnapshot,'housekeeping'|'counts'|'activity'|'completedMapUses'|'arrivals'>>;

// A booking can still list a bed that was checked out before a block.
// Require the same unique physical checkout in both histories plus a current
// sibling. This restores the condition check, never a departure or a pass.
function endedBlockOnFormerBed(snapshot:CloudbedsTodaySnapshot,unit:CloudbedsTodaySnapshot['housekeeping'][number],
 stay:CloudbedsStay,occupied:Map<string,number>,pending:Map<string,number>){
 const {activity:a,turnoverDay:day,mapUseHistory:history,date,property}=snapshot;
 const id=unit.roomID;
 if(property?.id!=='8335835769864192'||!day?.unblocked?.includes(id)||!Array.isArray(day.blocked)||day.blocked.includes(id)||
    !Array.isArray(day.due)||day.due.includes(id)||!Number.isFinite(Date.parse(date))||
    !a||!history||!snapshot.counts.housekeepingAvailable||unit.roomBlocked!==false||unit.blockKnown!==true||
    bedEntryHold(unit,property.id)||unit.occupancyState==='INCOMPLETE'||unit.sourceRoomOccupied===true||
    (unit.occupancyState==='OCCUPIED'&&unit.occupancyBasis!=='CURRENT_IN_HOUSE')||
    (unit.roomOccupied!==false&&!(unit.occupancyBasis==='CURRENT_IN_HOUSE'&&unit.sourceRoomOccupied===false))||
    snapshot.housekeeping.filter(u=>u.roomID===id).length!==1)return false;
 if(![a.diagnostics?.inHouse,a.diagnostics?.departures].every(d=>d?.state==='COMPLETE'&&d.unassignedUnits===0)||
    a.diagnostics?.arrivals?.state!=='COMPLETE'||a.diagnostics.arrivals.unassignedUnits!==(a.unassignedPendingArrivalUnits??0)||
    !Array.isArray(a.checkoutUnitIds)||a.checkoutUnitIds.includes(id)||a.unusedDepartureUnitIds?.includes(id)||
    !Array.isArray(a.lateArrivalUnitIds)||a.lateArrivalUnitIds.includes(id)||pending.has(id)||occupied.has(id)||
    !stay.assignedRooms.some(other=>other.roomID!==id&&occupied.get(other.roomID)===1))return false;
 const use=snapshot.completedMapUses?.[id],prior=history.units[id];
 const last=Date.parse(snapshot.lastOccupiedAt?.[id]??'');
 return !!use?.segment&&!!stay.reservationID&&stay.reservationID!=='unknown'&&use.stay===useTag(stay.reservationID)&&
   history.through===new Date(Date.parse(date)-86400000).toISOString().slice(0,10)&&
   use.date>=history.from&&use.date<date&&prior?.date===use.date&&prior.stay===use.stay&&prior.segment===use.segment&&
   Number.isFinite(last)&&operatingDateFor(new Date(last))<=use.date;
}

// Reservation-wide assignments include past and future beds on split stays.
// Only a unique checked-out segment, matched to its original booking, can
// override that overlap. Both independent occupancy sources must agree.
function releasedSegments(snapshot:DepartureSnapshot){
 const released=new Map<string,CloudbedsStay>();
 const occupied=exactUnitCounts(snapshot.activity?.inHouseUnitIds,snapshot.activity?.inHouseUnits);
 const inventory=snapshot.housekeeping;
 if(!occupied||!snapshot.completedMapUses||!snapshot.counts?.housekeepingAvailable||!inventory)return released;
 const bookings=new Map<string,CloudbedsStay>();
 for(const stay of [...snapshot.inHouse,...(snapshot.arrivals??[]),...snapshot.departures]){
  if(!stay.reservationID||stay.reservationID==='unknown'||['cancelled','canceled','no_show'].includes(normalizedStatus(stay.sourceStatus??stay.status)))continue;
  bookings.set(useTag(stay.reservationID),stay);
 }
 for(const [id,use] of Object.entries(snapshot.completedMapUses)){
  if(use.date!==snapshot.date||!use.stay||!use.segment||occupied.has(id))continue;
  const stay=bookings.get(use.stay);
  const rows=inventory.filter(unit=>unit.roomID===id);
  if(!stay||rows.length!==1)continue;
  const unit=rows[0];
  if((unit.sourceRoomOccupied??unit.roomOccupied)!==false)continue;
  const room={roomID:id,roomName:unit.roomName};
  released.set(id,{...stay,...room,assignedRooms:[room],occupiedUnits:1,
   status:'checked_out',sourceStatus:'checked_out',checkOut:snapshot.date});
 }
 return released;
}

// A checkout followed by a separate confirmed booking can be a continuation
// even before reception checks the second booking in. Only change work demand,
// never the source departure, the occupancy record or inspection evidence.
export function sameBedExtensions(snapshot:DepartureSnapshot){
 const result=new Map<string,CloudbedsStay>();
 const {date,activity,arrivals,departures,housekeeping}=snapshot;
 const pending=pendingArrivalCounts(activity);
 const occupied=exactUnitCounts(activity?.inHouseUnitIds,activity?.inHouseUnits);
 if(!pending||!occupied||!arrivals||!housekeeping||!snapshot.counts?.housekeepingAvailable||
    !activity?.checkoutUnitIds||!snapshot.completedMapUses||activity.diagnostics?.departures?.state==='INCOMPLETE'||
    activity.diagnostics?.arrivals?.state==='INCOMPLETE'||activity.diagnostics?.inHouse?.state==='INCOMPLETE')return result;
 const validDay=(day:string|null)=>!!day&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
 const name=(stay:CloudbedsStay)=>stay.guestName.trim().normalize('NFC').replace(/\s+/g,' ').toLowerCase();
 const single=(stay:CloudbedsStay,id:string)=>stay.reservationID&&stay.reservationID!=='unknown'&&
  stay.guestCount===1&&stay.guestCountEstimated===false&&stay.occupiedUnits===1&&
  stay.roomID===id&&stay.assignedRooms.length===1&&stay.assignedRooms[0].roomID===id;
 for(const prior of departures){
  const id=prior.roomID;
  if(!id||!single(prior,id)||!authoritativeCheckedOut(prior)||prior.checkOut!==date||
     !prior.checkIn||!validDay(prior.checkIn)||prior.checkIn>=date||pending.get(id)!==1||occupied.has(id)||
     activity.lateArrivalUnitIds?.includes(id)||activity.checkoutUnitIds.filter(x=>x===id).length!==1)continue;
  const use=snapshot.completedMapUses[id];
  if(use?.date!==date||!use.segment||use.stay!==useTag(prior.reservationID))continue;
  const inventory=housekeeping.filter(unit=>unit.roomID===id);
  if(inventory.length!==1||inventory[0].occupancyState!=='VACANT'||inventory[0].roomOccupied)continue;
  const candidates=arrivals.filter(stay=>stay.assignedRooms.some(unit=>unit.roomID===id));
  const next=candidates[0];
  if(candidates.length!==1||!single(next,id)||next.reservationID===prior.reservationID||
     normalizedStatus(next.status)!=='confirmed'||normalizedStatus(next.sourceStatus??next.status)!=='confirmed'||
     next.checkIn!==date||!next.checkOut||!validDay(next.checkOut)||next.checkOut<=date)continue;
  // The saved snapshot has reservation IDs, not a persistent guest ID.
  // Refuse placeholder names, shared bookings and ambiguous matches.
  const key=name(prior);
  if(!/^\p{L}.* \p{L}/u.test(key)||/^(guest|unknown|test|no name|not provided)\b/.test(key)||name(next)!==key||
     arrivals.some(row=>row!==next&&name(row)===key)||
     departures.some(row=>row!==prior&&(name(row)===key||row.assignedRooms.some(unit=>unit.roomID===id)))||
     snapshot.inHouse.some(row=>name(row)===key||row.assignedRooms.some(unit=>unit.roomID===id)))continue;
  result.set(id,next);
 }
 return result;
}

export function cloudbedsDepartureSubjects(snapshot:DepartureSnapshot,extensions=sameBedExtensions(snapshot)):CloudbedsDepartureSubject[]{
 return departureSubjects(snapshot,releasedSegments(snapshot)).map(subject=>{
  const next=subject.stay.roomID&&extensions.get(subject.stay.roomID);
  return next?{...subject,state:'EXTENDED' as const,current:next}:subject;
 });
}

function departureSubjects(snapshot:DepartureSnapshot,released:Map<string,CloudbedsStay>):CloudbedsDepartureSubject[]{
 const subjects=reconcileDepartureSubjects(snapshot.departures,snapshot.inHouse,snapshot.date)
 .filter(subject=>!subject.unitID||!released.has(subject.unitID)).map(subject=>{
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
 for(const [id,stay] of released)subjects.push({key:stay.reservationID+':'+id,state:'DEPARTED',stay,current:null,sourceStatus:'checked_out'});
 return subjects;
}

/**
 * Public operational view of today's PMS truth. Extended physical stay units
 * no longer masquerade as overdue departures, while truly overdue units remain
 * explicit Front Desk obligations.
 */
export function reconcileCloudbedsTodaySnapshot(snapshot:CloudbedsTodaySnapshot):CloudbedsTodaySnapshot{
 const released=releasedSegments(snapshot);
 const subjects=departureSubjects(snapshot,released);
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
 const exact=exactUnitCounts(snapshot.activity?.inHouseUnitIds,snapshot.activity?.inHouseUnits);
 const pending=pendingArrivalCounts(snapshot.activity);
 const housekeeping=snapshot.housekeeping.map(unit=>{
  if(released.has(unit.roomID))return{...unit,sourceRoomOccupied:false,roomOccupied:false,occupancyState:'VACANT' as const,occupancyBasis:'CONFIRMED_CHECKOUT' as const,currentGuestName:null};
  const current=[...(currentByUnit.get(unit.roomID)?.values()??[])];
  // One group reservation can include both checked-in and pending beds.
  // Never transfer a sibling's occupancy to a physically vacant pending bed.
  if(current.length===1&&exact&&!exact.has(unit.roomID)&&pending?.get(unit.roomID)===1&&
     (unit.sourceRoomOccupied??(unit.occupancyBasis==='CURRENT_IN_HOUSE'?undefined:unit.roomOccupied))===false&&
     unit.occupancyState!=='INCOMPLETE'&&snapshot.counts.housekeepingAvailable)
   return {...unit,roomOccupied:false,occupancyState:'VACANT' as const,occupancyBasis:'HOUSEKEEPING' as const,currentGuestName:null};
  if(current.length===1&&exact&&pending&&endedBlockOnFormerBed(snapshot,unit,current[0],exact,pending))
   return {...unit,sourceRoomOccupied:false,roomOccupied:false,occupancyState:'VACANT' as const,occupancyBasis:'HOUSEKEEPING' as const,currentGuestName:null};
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
 next={...next,completedMapUses,lastOccupiedAt,turnoverDay:turnoverObservations(previous,next)};
 if(!previous||previous.date!==next.date||previous.property.id!==next.property.id)return withConditionChecks(reconcileCloudbedsTodaySnapshot(next));
 const departures=next.departures.map(stay=>({...stay,assignedRooms:[...stay.assignedRooms]}));
 for(const prior of previous.departures.filter(authoritativeCheckedOut)){
  const current=departures.find(stay=>stay.reservationID===prior.reservationID&&authoritativeCheckedOut(stay));
  if(!current){departures.push(prior);continue;}
  const ids=new Set(current.assignedRooms.map(unit=>unit.roomID));
  current.assignedRooms.push(...prior.assignedRooms.filter(unit=>!ids.has(unit.roomID)));
  current.occupiedUnits=current.assignedRooms.length;
 }
 return withConditionChecks(reconcileCloudbedsTodaySnapshot({...next,departures}));
}
