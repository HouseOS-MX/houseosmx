import type {CloudbedsAssignedUnit,CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {cloudbedsDepartureSubjects} from "@/server/cloudbeds-departures";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {compareCloudbedsTurnoverRoute,compareCloudbedsWork,type CloudbedsWorkItem,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";

const DEFAULT_CHECKIN="14:00";

function clock(value:string|null){
  if(!value)return null;
  const match=value.match(/(?:T|\s)?(\d{1,2}):(\d{2})/);
  if(match){
    const hour=Number(match[1]),minute=Number(match[2]);
    if(hour>=0&&hour<=23&&minute>=0&&minute<=59)return `${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}`;
  }
  const parsed=new Date(value);
  if(!Number.isNaN(parsed.getTime()))return new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(parsed);
  return null;
}

const clockMinutes=(value:string)=>{const [h,m]=value.split(":").map(Number);return h*60+m};
const mappedLocation=(mapping:ReturnType<typeof mapCloudbedsUnit>,fallback:string)=>mapping.houseRoomNumber&&mapping.houseRoomName?`Room ${String(mapping.houseRoomNumber).padStart(2,"0")} · ${mapping.houseRoomName}${mapping.bedNumber?` · Bed ${mapping.bedNumber}`:""}`:fallback;
const pendingArrival=(stay:CloudbedsStay)=>!["checked_in","checked_out"].includes(stay.status.toLowerCase());
const dirtyCondition=(value:string)=>value.trim().toLowerCase()==="dirty";

type ArrivalUnit={stay:CloudbedsStay;unit:CloudbedsAssignedUnit;arrivalTime:string|null;deadline:string;etaKnown:boolean};

export type CloudbedsOperationsQueue=CloudbedsWorkQueue&{
  source:"cloudbeds";
  property:{id:string;name:string};
  counts:CloudbedsWorkQueue["counts"]&{departures:number;arrivals:number};
  policy:{cloudbeds:string;houseOS:string;priority:string;lifecycle:string;writeBoundary:string;inventoryBoundary:string};
};

export function buildCloudbedsOperationsQueue(snapshot:CloudbedsTodaySnapshot):CloudbedsOperationsQueue{
  const housekeepingByRoom=new Map(snapshot.housekeeping.map(unit=>[unit.roomID,unit]));
  const pendingArrivals=snapshot.arrivals.filter(pendingArrival);
  const arrivalUnits:ArrivalUnit[]=[];

  for(const stay of pendingArrivals){
    const arrivalTime=clock(stay.estimatedArrivalTime),deadline=arrivalTime||DEFAULT_CHECKIN;
    for(const unit of stay.assignedRooms)arrivalUnits.push({stay,unit,arrivalTime,deadline,etaKnown:Boolean(arrivalTime)});
  }

  const arrivalsByRoom=new Map<string,ArrivalUnit[]>();
  for(const row of arrivalUnits){
    const list=arrivalsByRoom.get(row.unit.roomID)??[];
    list.push(row);
    arrivalsByRoom.set(row.unit.roomID,list);
  }
  for(const list of arrivalsByRoom.values())list.sort((a,b)=>clockMinutes(a.deadline)-clockMinutes(b.deadline));

  const turnoverByRoom=new Map<string,CloudbedsWorkItem>();
  const reconciliationRows:CloudbedsWorkItem[]=[];

  const addTurnover=(unit:CloudbedsAssignedUnit,reservationID:string,guestName:string)=>{
    const next=arrivalsByRoom.get(unit.roomID)?.[0];
    const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);
    const hk=housekeepingByRoom.get(unit.roomID);
    const mapped=mapping.confidence!=="UNMAPPED";
    const sameDay=Boolean(next);
    const location=mappedLocation(mapping,unit.roomName);
    const item:CloudbedsWorkItem={
      id:`turnover-${snapshot.date}-${unit.roomID}`,
      kind:mapped?"TURNOVER":"RECONCILE",
      readinessReason:"DEPARTURE",
      reservationID,
      guestName,
      roomID:unit.roomID,
      roomName:unit.roomName,
      units:1,
      priority:mapped?(sameDay?"SAME_DAY_ARRIVAL":"STANDARD"):"UNASSIGNED",
      ownerFunction:mapped?"Cleaning":"Front Desk",
      dueAt:!mapped?"Reconcile now":next?(next.etaKnown?`Before ${next.deadline}`:`Before ${DEFAULT_CHECKIN} · ETA unknown`):"Today",
      outcome:!mapped?`Map Cloudbeds unit ${unit.roomName} (${unit.roomID}) to its exact House OS room/bed before Cleaning acts on it.`:`${location} is stripped/reset after checkout, cleaned, submitted for inspection, independently verified, and reaches VERIFIED READY before release.`,
      evidence:mapped?"Departure confirmed by Cloudbeds":"Confirmed Cloudbeds → House OS mapping",
      nextGuest:next?.stay.guestName,
      nextArrivalTime:next?.arrivalTime,
      arrivalDeadline:next?.deadline??null,
      etaKnown:next?.etaKnown??false,
      houseRoomId:mapping.houseRoomId,
      houseRoomNumber:mapping.houseRoomNumber,
      houseRoomName:mapping.houseRoomName,
      floor:mapping.floor,
      turnoverRouteOrder:mapping.turnoverRouteOrder,
      bedNumber:mapping.bedNumber,
      mappingConfidence:mapping.confidence,
      housekeepingCondition:hk?.roomCondition??null,
      roomOccupied:hk?.roomOccupied??false,
      roomBlocked:hk?.roomBlocked??false,
    };
    if(!turnoverByRoom.has(unit.roomID))turnoverByRoom.set(unit.roomID,item);
  };

  for(const subject of cloudbedsDepartureSubjects(snapshot)){
    const departure=subject.stay;
    if(subject.state==="EXTENDED")continue;
    if(subject.state==="OVERDUE"){
      const unit=departure.assignedRooms[0]??null;
      const mapping=unit?mapCloudbedsUnit(unit.roomID,unit.roomName):null;
      reconciliationRows.push({
        id:`departure-reconcile-${snapshot.date}-${subject.key}`,
        kind:"RECONCILE",
        readinessReason:"DEPARTURE",
        reservationID:departure.reservationID,
        guestName:departure.guestName,
        roomID:unit?.roomID??null,
        roomName:unit?.roomName??null,
        units:1,
        priority:"UNASSIGNED",
        ownerFunction:"Front Desk",
        dueAt:"Departure unresolved",
        outcome:`The current physical stay state for ${unit?.roomName||`reservation ${departure.reservationID}`} is reconciled with Cloudbeds before the unit is released to Cleaning.`,
        evidence:"Current Cloudbeds checked-in state reconciled",
        houseRoomId:mapping?.houseRoomId??null,
        houseRoomNumber:mapping?.houseRoomNumber??null,
        houseRoomName:mapping?.houseRoomName??null,
        floor:mapping?.floor??null,
        turnoverRouteOrder:mapping?.turnoverRouteOrder??null,
        bedNumber:mapping?.bedNumber??null,
        mappingConfidence:mapping?.confidence??"UNMAPPED",
      });
      continue;
    }
    if(departure.assignedRooms.length){
      for(const unit of departure.assignedRooms)addTurnover(unit,departure.reservationID,departure.guestName);
    }else{
      reconciliationRows.push({
        id:`turnover-${snapshot.date}-unassigned-${departure.reservationID}`,
        kind:"RECONCILE",
        readinessReason:"DEPARTURE",
        reservationID:departure.reservationID,
        guestName:departure.guestName,
        roomID:null,
        roomName:null,
        units:Math.max(1,departure.occupiedUnits||departure.guestCount||1),
        priority:"UNASSIGNED",
        ownerFunction:"Front Desk",
        dueAt:"Reconcile now",
        outcome:`Cloudbeds inventory assignment for departing reservation ${departure.reservationID} is confirmed before any turnover bed is released to Cleaning.`,
        evidence:"Confirmed Cloudbeds assignment",
        mappingConfidence:"UNMAPPED",
      });
    }
  }

  // Readiness is a property of the physical bed, not of an arrival. A bed that
  // Cloudbeds reports as vacant + dirty enters the same clean → submit → verify
  // lifecycle even when no checkout or next guest is attached to that bed.
  let vacantDirtyGenerated=0;
  for(const hk of snapshot.housekeeping){
    if(hk.roomOccupied||hk.roomBlocked||!dirtyCondition(hk.roomCondition)||turnoverByRoom.has(hk.roomID))continue;
    const mapping=mapCloudbedsUnit(hk.roomID,hk.roomName);
    const mapped=mapping.confidence!=="UNMAPPED";
    const next=arrivalsByRoom.get(hk.roomID)?.[0];
    if(!mapped){
      reconciliationRows.push({
        id:`vacant-dirty-reconcile-${snapshot.date}-${hk.roomID}`,
        kind:"RECONCILE",
        readinessReason:"VACANT_DIRTY",
        reservationID:`HOUSEKEEPING-${hk.roomID}`,
        guestName:"Vacant dirty inventory",
        roomID:hk.roomID,
        roomName:hk.roomName,
        units:1,
        priority:"UNASSIGNED",
        ownerFunction:"Front Desk",
        dueAt:"Reconcile now",
        outcome:`Map vacant-dirty Cloudbeds unit ${hk.roomName} (${hk.roomID}) to its exact House OS room/bed before Cleaning acts on it.`,
        evidence:"Cloudbeds housekeeping reports vacant dirty",
        mappingConfidence:"UNMAPPED",
        housekeepingCondition:hk.roomCondition,
        roomOccupied:hk.roomOccupied,
        roomBlocked:hk.roomBlocked,
      });
      continue;
    }
    const location=mappedLocation(mapping,hk.roomName);
    turnoverByRoom.set(hk.roomID,{
      id:`turnover-${snapshot.date}-${hk.roomID}`,
      kind:"TURNOVER",
      readinessReason:"VACANT_DIRTY",
      reservationID:`HOUSEKEEPING-${hk.roomID}`,
      guestName:"Vacant dirty inventory",
      roomID:hk.roomID,
      roomName:hk.roomName,
      units:1,
      priority:next?"SAME_DAY_ARRIVAL":"STANDARD",
      ownerFunction:"Cleaning",
      dueAt:next?(next.etaKnown?`Before ${next.deadline}`:`Before ${DEFAULT_CHECKIN} · ETA unknown`):"Today",
      outcome:`${location} is cleaned, submitted for inspection, independently verified, and reaches VERIFIED READY before release to inventory.`,
      evidence:"Cloudbeds housekeeping reports vacant dirty",
      nextGuest:next?.stay.guestName,
      nextArrivalTime:next?.arrivalTime,
      arrivalDeadline:next?.deadline??null,
      etaKnown:next?.etaKnown??false,
      houseRoomId:mapping.houseRoomId,
      houseRoomNumber:mapping.houseRoomNumber,
      houseRoomName:mapping.houseRoomName,
      floor:mapping.floor,
      turnoverRouteOrder:mapping.turnoverRouteOrder,
      bedNumber:mapping.bedNumber,
      mappingConfidence:mapping.confidence,
      housekeepingCondition:hk.roomCondition,
      roomOccupied:hk.roomOccupied,
      roomBlocked:hk.roomBlocked,
    });
    vacantDirtyGenerated+=1;
  }

  const turnover=[...turnoverByRoom.values(),...reconciliationRows];
  const turnoverRoomIDs=new Set(turnover.filter(x=>x.kind==="TURNOVER"&&x.roomID).map(x=>x.roomID as string));
  const arrivalReadiness:CloudbedsWorkItem[]=[];

  for(const arrival of pendingArrivals){
    if(!arrival.assignedRooms.length){
      arrivalReadiness.push({
        id:`arrival-ready-${snapshot.date}-unassigned-${arrival.reservationID}`,
        kind:"RECONCILE",
        reservationID:arrival.reservationID,
        guestName:arrival.guestName,
        roomID:null,
        roomName:null,
        units:Math.max(1,arrival.occupiedUnits||arrival.guestCount||1),
        priority:"UNASSIGNED",
        ownerFunction:"Front Desk",
        dueAt:"Reconcile now",
        outcome:`Arrival ${arrival.reservationID} receives a confirmed physical inventory assignment before Reception promises readiness.`,
        evidence:"Confirmed Cloudbeds assignment",
        mappingConfidence:"UNMAPPED",
      });
      continue;
    }
    const arrivalTime=clock(arrival.estimatedArrivalTime),deadline=arrivalTime||DEFAULT_CHECKIN;
    for(const unit of arrival.assignedRooms){
      const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);
      const hk=housekeepingByRoom.get(unit.roomID);
      const mapped=mapping.confidence!=="UNMAPPED";
      const requiresTurnover=turnoverRoomIDs.has(unit.roomID);
      const location=mappedLocation(mapping,unit.roomName);
      arrivalReadiness.push({
        id:`arrival-ready-${snapshot.date}-${arrival.reservationID}-${unit.roomID}`,
        kind:mapped?"ARRIVAL_READY":"RECONCILE",
        reservationID:arrival.reservationID,
        guestName:arrival.guestName,
        roomID:unit.roomID,
        roomName:unit.roomName,
        units:1,
        priority:mapped?(requiresTurnover?"SAME_DAY_ARRIVAL":"STANDARD"):"UNASSIGNED",
        ownerFunction:"Front Desk",
        dueAt:mapped?(arrivalTime?`Before ${deadline}`:`Before ${DEFAULT_CHECKIN} · ETA unknown`):"Reconcile now",
        outcome:!mapped?`Map Cloudbeds unit ${unit.roomName} to its exact House OS room/bed before Reception promises readiness.`:`${location} is VERIFIED READY before ${arrival.guestName} is released for check-in.`,
        evidence:"Deferred",
        nextGuest:arrival.guestName,
        nextArrivalTime:arrivalTime,
        arrivalDeadline:deadline,
        etaKnown:Boolean(arrivalTime),
        houseRoomId:mapping.houseRoomId,
        houseRoomNumber:mapping.houseRoomNumber,
        houseRoomName:mapping.houseRoomName,
        floor:mapping.floor,
        turnoverRouteOrder:mapping.turnoverRouteOrder,
        bedNumber:mapping.bedNumber,
        mappingConfidence:mapping.confidence,
        housekeepingCondition:hk?.roomCondition??null,
        roomOccupied:hk?.roomOccupied??false,
        roomBlocked:hk?.roomBlocked??false,
      });
    }
  }

  turnover.sort(compareCloudbedsTurnoverRoute);
  arrivalReadiness.sort(compareCloudbedsWork);

  const departureTurnovers=turnover.filter(x=>x.kind==="TURNOVER"&&x.readinessReason!=="VACANT_DIRTY");
  const sameDayTurnarounds=departureTurnovers.filter(x=>x.priority==="SAME_DAY_ARRIVAL").length;
  const unassignedDepartures=turnover.filter(x=>x.kind==="RECONCILE"&&x.readinessReason==="DEPARTURE").length;
  const unassignedArrivals=arrivalReadiness.filter(x=>x.kind==="RECONCILE").length;
  const mappedTurnovers=departureTurnovers.filter(x=>x.mappingConfidence!=="UNMAPPED").length;
  const unmappedTurnovers=turnover.filter(x=>x.kind==="RECONCILE"&&x.mappingConfidence==="UNMAPPED").length;

  return{
    ok:true,
    source:"cloudbeds",
    property:snapshot.property,
    date:snapshot.date,
    asOf:snapshot.asOf,
    counts:{
      departures:snapshot.counts.departures,
      arrivals:snapshot.counts.arrivals,
      turnoverItems:mappedTurnovers,
      arrivalReadinessItems:arrivalReadiness.length,
      sameDayTurnarounds,
      unassignedDepartures,
      unassignedArrivals,
      mappedTurnovers,
      unmappedTurnovers,
      vacantDirtyGenerated,
    },
    turnover,
    arrivalReadiness,
    policy:{
      cloudbeds:"Reservation, assignment and housekeeping source of truth",
      houseOS:"Operational ownership, verification and release source of truth",
      priority:"Readiness route is urgency aware. Beds with a same-day arrival outrank normal work; within the same urgency band, Cleaning follows the property's floor and physical route order. Known ETAs use the guest ETA; unknown ETAs default to the 14:00 check-in deadline.",
      lifecycle:"Departure state is reconciled per physical stay/unit, not per reservation header. A confirmed departed unit enters the readiness cycle. Independently, any mapped bed that Cloudbeds reports vacant + dirty also enters the readiness cycle even with no arrival attached. Every such bed must be cleaned, submitted and verified before it is considered VERIFIED READY.",
      writeBoundary:"Read-only: House OS does not modify Cloudbeds reservations or guest records.",
      inventoryBoundary:"Readiness work keeps one stable identity per mapped physical Cloudbeds accommodation unit per operating date. Arrival demand changes urgency, not whether a cleaned bed requires verification.",
    },
  };
}

export async function getCloudbedsOperationsQueue():Promise<CloudbedsOperationsQueue>{
  const snapshot=await getCanonicalCloudbedsToday();
  return buildCloudbedsOperationsQueue(snapshot.data);
}
