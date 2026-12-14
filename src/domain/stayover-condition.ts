import {usesCloudbedsDnd} from './room-physical-state';

export interface StayoverAssignedUnitSource{roomID:string;roomName:string;}
export interface StayoverReservationSource{
  reservationID:string;
  guestName:string;
  roomID:string|null;
  roomName:string|null;
  assignedRooms:StayoverAssignedUnitSource[];
  checkIn:string|null;
  checkOut:string|null;
}
export interface StayoverHousekeepingSource{
  roomID:string;
  roomName:string;
  roomOccupied:boolean;
  roomCondition:string;
  roomBlocked:boolean;
  doNotDisturb:boolean;
  refusedService:boolean;
}

export interface StayoverConditionSource{
  sourceRef:string;
  reservationID:string;
  guestName:string;
  operatingDate:string;
  roomID:string;
  roomName:string;
  checkIn:string|null;
  checkOut:string|null;
  daysElapsed:number|null;
  isArrivalDate:boolean;
  isDepartureDate:boolean;
  stayingAnotherNight:boolean;
  housekeepingObserved:boolean;
  roomOccupied:boolean|null;
  housekeepingCondition:string;
  roomBlocked:boolean|null;
  doNotDisturb:boolean|null;
  refusedService:boolean|null;
}

const DATE=/^\d{4}-\d{2}-\d{2}/;
const dateOnly=(value:string|null)=>value&&DATE.test(value)?value.slice(0,10):null;
const utcDay=(value:string)=>Date.parse(`${value}T00:00:00Z`);

export function stayDaysElapsed(checkIn:string|null,operatingDate:string){
  const arrival=dateOnly(checkIn);if(!arrival||!DATE.test(operatingDate))return null;
  const start=utcDay(arrival),current=utcDay(operatingDate);if(!Number.isFinite(start)||!Number.isFinite(current)||current<start)return null;
  return Math.floor((current-start)/86_400_000);
}

function assignedUnits(stay:StayoverReservationSource){
  const rows=stay.assignedRooms?.length?stay.assignedRooms:stay.roomID?[{roomID:stay.roomID,roomName:stay.roomName||stay.roomID}]:[];
  const seen=new Set<string>();return rows.filter(row=>row.roomID&&(!seen.has(row.roomID)&&Boolean(seen.add(row.roomID))));
}

/**
 * Source projection only. This function never decides whether stayover service is due.
 * A published executable Standard must make that decision from these facts.
 */
export function stayoverConditionSources(
  stays:StayoverReservationSource[],
  housekeeping:StayoverHousekeepingSource[],
  operatingDate:string,
  propertyId?:string,
):StayoverConditionSource[]{
  const housekeepingByRoom=new Map(housekeeping.map(row=>[row.roomID,row]));
  const out:StayoverConditionSource[]=[];
  for(const stay of stays){
    const arrival=dateOnly(stay.checkIn),departure=dateOnly(stay.checkOut);
    for(const unit of assignedUnits(stay)){
      const condition=housekeepingByRoom.get(unit.roomID);
      out.push({
        sourceRef:`stayover:${stay.reservationID}:${unit.roomID}:${operatingDate}`,
        reservationID:stay.reservationID,
        guestName:stay.guestName,
        operatingDate,
        roomID:unit.roomID,
        roomName:unit.roomName,
        checkIn:stay.checkIn,
        checkOut:stay.checkOut,
        daysElapsed:stayDaysElapsed(stay.checkIn,operatingDate),
        isArrivalDate:arrival===operatingDate,
        isDepartureDate:departure===operatingDate,
        stayingAnotherNight:Boolean(departure&&departure>operatingDate),
        housekeepingObserved:Boolean(condition),
        roomOccupied:condition?.roomOccupied??null,
        housekeepingCondition:condition?.roomCondition?.trim().toLowerCase()||"unknown",
        roomBlocked:condition?.roomBlocked??null,
        doNotDisturb:usesCloudbedsDnd(propertyId)?condition?.doNotDisturb??null:null,
        refusedService:condition?.refusedService??null,
      });
    }
  }
  return out;
}

export function stayoverContext(source:StayoverConditionSource):Record<string,unknown>{return{...source};}
