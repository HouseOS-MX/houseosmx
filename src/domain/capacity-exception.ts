export type CapacitySignalState="CONFIRMED_OVERBOOKING"|"CAPACITY_RISK";
export type CapacitySignalScope="PROPERTY"|"ROOM_TYPE"|"CATEGORY_UNCERTAINTY";

export type CapacityRoomType={roomTypeID:string;roomTypeName:string;capacity:number;};
export type CapacityReservationRoomTypeDemand={roomTypeID:string;roomTypeName:string;units:number;};
export type CapacityReservationDemand={
 reservationID:string;
 guestName:string;
 checkIn:string;
 checkOut:string;
 /** Minimum physical accommodation units definitely required by the source row. */
 units:number;
 /** Maximum plausible physical units when Cloudbeds did not return an exact unit count. */
 maxUnits:number;
 unitCountExact:boolean;
 roomTypes:CapacityReservationRoomTypeDemand[];
 unknownCategoryUnits:number;
 unknownCategoryMaxUnits:number;
};

export type CapacitySignalReservation={
 reservationID:string;guestName:string;checkIn:string;checkOut:string;
 totalUnits:number;maxUnits:number;scopeUnits:number;unknownCategoryUnits:number;unitCountExact:boolean;
};

export type CapacitySignal={
 id:string;
 state:CapacitySignalState;
 scope:CapacitySignalScope;
 date:string;
 roomTypeID?:string;
 roomTypeName?:string;
 capacity:number;
 demandUnits:number;
 maxDemandUnits:number;
 excessUnits:number;
 propertyCapacity:number;
 propertyDemandUnits:number;
 propertyMaxDemandUnits:number;
 unknownPhysicalCategoryUnits:number;
 unknownReservationCategoryUnits:number;
 pressureRoomTypes:Array<{roomTypeID:string;roomTypeName:string;capacity:number;knownDemand:number}>;
 reservations:CapacitySignalReservation[];
 reason:string;
};

export type CapacityEvaluation={
 signals:CapacitySignal[];
 datesScanned:number;
 confirmedDates:number;
 riskDates:number;
};

const DAY_MS=86_400_000;
const dateMs=(value:string)=>Date.parse(`${value}T00:00:00Z`);
const activeOn=(reservation:CapacityReservationDemand,date:string)=>reservation.checkIn<=date&&date<reservation.checkOut;
const signalId=(date:string,scope:CapacitySignalScope,roomTypeID?:string)=>scope==="PROPERTY"?`capacity:${date}:PROPERTY`:scope==="ROOM_TYPE"?`capacity:${date}:ROOM_TYPE:${roomTypeID||"unknown"}`:`capacity:${date}:CATEGORY_RISK`;

function reservationView(reservation:CapacityReservationDemand,scopeUnits:number):CapacitySignalReservation{return{reservationID:reservation.reservationID,guestName:reservation.guestName,checkIn:reservation.checkIn,checkOut:reservation.checkOut,totalUnits:reservation.units,maxUnits:reservation.maxUnits,scopeUnits,unknownCategoryUnits:reservation.unknownCategoryUnits,unitCountExact:reservation.unitCountExact};}

/**
 * Conservative capacity proof engine.
 * - Property overbooking is CONFIRMED only when minimum provable demand exceeds physical capacity.
 * - Room-type overbooking is CONFIRMED only when known demand exceeds even the maximum possible
 *   capacity after assigning every physically uncategorized unit to that room type.
 * - Uncertainty can create CAPACITY_RISK, never a false confirmed overbooking.
 */
export function evaluateCapacitySignals(input:{
 from:string;
 to:string;
 physicalCapacity:number;
 unknownPhysicalCategoryUnits:number;
 roomTypes:CapacityRoomType[];
 reservations:CapacityReservationDemand[];
}):CapacityEvaluation{
 const start=dateMs(input.from),end=dateMs(input.to);if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return{signals:[],datesScanned:0,confirmedDates:0,riskDates:0};
 const signals:CapacitySignal[]=[];let datesScanned=0;const confirmedDates=new Set<string>(),riskDates=new Set<string>();
 for(let cursor=start;cursor<=end;cursor+=DAY_MS){
  datesScanned++;const date=new Date(cursor).toISOString().slice(0,10),active=input.reservations.filter(row=>activeOn(row,date));
  const propertyDemand=active.reduce((sum,row)=>sum+row.units,0),propertyMaxDemand=active.reduce((sum,row)=>sum+Math.max(row.units,row.maxUnits),0);
  const unknownReservationCategoryUnits=active.reduce((sum,row)=>sum+row.unknownCategoryUnits,0);
  const typeDemand=new Map<string,number>();for(const reservation of active)for(const group of reservation.roomTypes)typeDemand.set(group.roomTypeID,(typeDemand.get(group.roomTypeID)||0)+group.units);
  const pressureRoomTypes=input.roomTypes.map(type=>({...type,knownDemand:typeDemand.get(type.roomTypeID)||0})).filter(type=>type.capacity>0&&type.knownDemand>=type.capacity);
  const confirmedForDate:CapacitySignal[]=[];
  if(propertyDemand>input.physicalCapacity){
   const excess=propertyDemand-input.physicalCapacity;
   confirmedForDate.push({id:signalId(date,"PROPERTY"),state:"CONFIRMED_OVERBOOKING",scope:"PROPERTY",date,capacity:input.physicalCapacity,demandUnits:propertyDemand,maxDemandUnits:propertyMaxDemand,excessUnits:excess,propertyCapacity:input.physicalCapacity,propertyDemandUnits:propertyDemand,propertyMaxDemandUnits:propertyMaxDemand,unknownPhysicalCategoryUnits:input.unknownPhysicalCategoryUnits,unknownReservationCategoryUnits,pressureRoomTypes,reservations:active.map(row=>reservationView(row,row.units)),reason:`Cloudbeds minimum provable demand is ${propertyDemand} physical unit${propertyDemand===1?"":"s"} against ${input.physicalCapacity} physical unit${input.physicalCapacity===1?"":"s"} of catalog capacity. The property is overbooked by at least ${excess} unit${excess===1?"":"s"}.`});
  }
  for(const type of input.roomTypes){
   const knownDemand=typeDemand.get(type.roomTypeID)||0,maxPossibleCapacity=type.capacity+input.unknownPhysicalCategoryUnits;
   if(knownDemand<=maxPossibleCapacity)continue;
   const excess=knownDemand-maxPossibleCapacity,rows=active.map(row=>({row,scopeUnits:row.roomTypes.find(group=>group.roomTypeID===type.roomTypeID)?.units||0})).filter(entry=>entry.scopeUnits>0);
   confirmedForDate.push({id:signalId(date,"ROOM_TYPE",type.roomTypeID),state:"CONFIRMED_OVERBOOKING",scope:"ROOM_TYPE",date,roomTypeID:type.roomTypeID,roomTypeName:type.roomTypeName,capacity:type.capacity,demandUnits:knownDemand,maxDemandUnits:knownDemand,excessUnits:excess,propertyCapacity:input.physicalCapacity,propertyDemandUnits:propertyDemand,propertyMaxDemandUnits:propertyMaxDemand,unknownPhysicalCategoryUnits:input.unknownPhysicalCategoryUnits,unknownReservationCategoryUnits,pressureRoomTypes,reservations:rows.map(entry=>reservationView(entry.row,entry.scopeUnits)),reason:`Known Cloudbeds demand for ${type.roomTypeName} is ${knownDemand}. Verified category capacity is ${type.capacity}; even if all ${input.unknownPhysicalCategoryUnits} uncategorized physical unit${input.unknownPhysicalCategoryUnits===1?"":"s"} belonged to this type, demand would still exceed maximum possible capacity by ${excess}.`});
  }
  if(confirmedForDate.length){signals.push(...confirmedForDate);confirmedDates.add(date);continue;}

  const countUncertainty=propertyMaxDemand>input.physicalCapacity;
  const categoryPressure=pressureRoomTypes.length>0&&(unknownReservationCategoryUnits>0||input.unknownPhysicalCategoryUnits>0||pressureRoomTypes.some(type=>type.knownDemand>type.capacity));
  if(countUncertainty||categoryPressure){
   const uncertainReservations=active.filter(row=>!row.unitCountExact||row.unknownCategoryMaxUnits>0);
   const reason=countUncertainty?`Cloudbeds proves at least ${propertyDemand} units of demand, but incomplete unit counts allow as many as ${propertyMaxDemand} against ${input.physicalCapacity} physical units. House OS cannot confirm overbooking until unit demand is exact.`:`Known room-type demand is at capacity while ${unknownReservationCategoryUnits} reservation unit${unknownReservationCategoryUnits===1?"":"s"} and ${input.unknownPhysicalCategoryUnits} physical unit${input.unknownPhysicalCategoryUnits===1?"":"s"} lack exact category proof. A room-type conflict cannot be ruled out, but it is not confirmed.`;
   signals.push({id:signalId(date,"CATEGORY_UNCERTAINTY"),state:"CAPACITY_RISK",scope:"CATEGORY_UNCERTAINTY",date,capacity:input.physicalCapacity,demandUnits:propertyDemand,maxDemandUnits:propertyMaxDemand,excessUnits:0,propertyCapacity:input.physicalCapacity,propertyDemandUnits:propertyDemand,propertyMaxDemandUnits:propertyMaxDemand,unknownPhysicalCategoryUnits:input.unknownPhysicalCategoryUnits,unknownReservationCategoryUnits,pressureRoomTypes,reservations:uncertainReservations.map(row=>reservationView(row,row.units)),reason});riskDates.add(date);
  }
 }
 return{signals,datesScanned,confirmedDates:confirmedDates.size,riskDates:riskDates.size};
}

export type CapacityResolutionOutcome="REASSIGNED_WITHIN_PROPERTY"|"RELOCATED_EXTERNAL"|"CANCELLATION_CONFIRMED"|"SOURCE_CORRECTION_CONFIRMED"|"OTHER_CONFIRMED";
export type CapacityResolutionItem={reservationID:string;units:number;outcome:CapacityResolutionOutcome;note:string;};
export const capacityResolutionCoverage=(items:readonly CapacityResolutionItem[])=>items.reduce((sum,item)=>sum+Math.max(0,Math.trunc(item.units)),0);

export function validateCapacityResolution(input:{items:readonly CapacityResolutionItem[];requiredUnits:number;allowedUnits:Record<string,number>}){
 const errors:string[]=[];const seen=new Set<string>();
 for(const item of input.items){
  if(!item.reservationID.trim())errors.push("Every capacity resolution needs a reservation ID.");
  if(seen.has(item.reservationID))errors.push(`Reservation ${item.reservationID} appears more than once.`);seen.add(item.reservationID);
  const allowed=input.allowedUnits[item.reservationID]??0;if(!Number.isInteger(item.units)||item.units<1)errors.push(`Reservation ${item.reservationID} needs a positive whole-unit resolution count.`);else if(item.units>allowed)errors.push(`Reservation ${item.reservationID} resolves ${item.units} units but only ${allowed} unit${allowed===1?" is":"s are"} in the confirmed conflict set.`);
  if(!item.note.trim())errors.push(`Reservation ${item.reservationID} needs a confirmed outcome note.`);
 }
 const covered=capacityResolutionCoverage(input.items);if(covered<input.requiredUnits)errors.push(`Resolution covers ${covered} unit${covered===1?"":"s"}; at least ${input.requiredUnits} unit${input.requiredUnits===1?" is":"s are"} required.`);
 return{ok:errors.length===0,errors,coveredUnits:covered};
}
