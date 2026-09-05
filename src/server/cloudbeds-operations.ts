import type {CloudbedsAssignedUnit,CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {cloudbedsDepartureSubjects} from "@/server/cloudbeds-departures";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {compareCloudbedsTurnoverRoute,compareCloudbedsWork,type CloudbedsWorkItem,type CloudbedsWorkQueue,type TurnoverReleaseState} from "@/domain/cloudbeds-work";
import {lateCheckoutDisposition,lateCheckoutScope,normalizeLateCheckoutState,type LateCheckoutRecord} from "@/domain/late-checkout";
import {getSharedDocument} from "@/server/house-store";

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
const mexicoMinute=()=>{const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(parts.find(x=>x.type==="hour")?.value||0)*60+Number(parts.find(x=>x.type==="minute")?.value||0)};

type ArrivalUnit={stay:CloudbedsStay;unit:CloudbedsAssignedUnit;arrivalTime:string|null;deadline:string;etaKnown:boolean};
type TurnoverRelease={released:boolean;state:TurnoverReleaseState;lateCheckout?:LateCheckoutRecord|null};
type BuildOptions={lateCheckoutState?:unknown;nowMinute?:number};

export type CloudbedsOperationsQueue=CloudbedsWorkQueue&{
  source:"cloudbeds";
  property:{id:string;name:string};
  counts:CloudbedsWorkQueue["counts"]&{departures:number;arrivals:number};
  policy:{cloudbeds:string;houseOS:string;priority:string;lifecycle:string;writeBoundary:string;inventoryBoundary:string};
};

export function buildCloudbedsOperationsQueue(snapshot:CloudbedsTodaySnapshot,options:BuildOptions={}):CloudbedsOperationsQueue{
  const nowMinute=options.nowMinute??mexicoMinute();
  const lateCheckouts=normalizeLateCheckoutState(options.lateCheckoutState);
  const housekeepingByRoom=new Map(snapshot.housekeeping.map(unit=>[unit.roomID,unit]));
  const pendingArrivals=snapshot.arrivals.filter(pendingArrival);
  const arrivalUnits:ArrivalUnit[]=[];

  for(const stay of pendingArrivals){
    const arrivalTime=clock(stay.estimatedArrivalTime),deadline=arrivalTime||DEFAULT_CHECKIN;
    for(const unit of stay.assignedRooms)arrivalUnits.push({stay,unit,arrivalTime,deadline,etaKnown:Boolean(arrivalTime)});
  }

  const arrivalsByRoom=new Map<string,ArrivalUnit[]>();
  for(const row of arrivalUnits){const list=arrivalsByRoom.get(row.unit.roomID)??[];list.push(row);arrivalsByRoom.set(row.unit.roomID,list);}
  for(const list of arrivalsByRoom.values())list.sort((a,b)=>clockMinutes(a.deadline)-clockMinutes(b.deadline));

  const turnoverByRoom=new Map<string,CloudbedsWorkItem>();
  const reconciliationRows:CloudbedsWorkItem[]=[];

  const addTurnover=(unit:CloudbedsAssignedUnit,reservationID:string,guestName:string,release:TurnoverRelease={released:true,state:"RELEASED"})=>{
    const next=arrivalsByRoom.get(unit.roomID)?.[0];
    const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);
    const hk=housekeepingByRoom.get(unit.roomID);
    const mapped=mapping.confidence!=="UNMAPPED";
    const sameDay=Boolean(next);
    const location=mappedLocation(mapping,unit.roomName);
    const late=release.lateCheckout??null;
    const holdLabel=release.state==="LATE_CHECKOUT_HOLD"&&late?`Approved late checkout until ${late.checkoutTime}; Cleaning is held until Cloudbeds confirms departure.`:release.state==="DEPARTURE_CONFIRMATION_REQUIRED"&&late?`Approved late checkout ended at ${late.checkoutTime}, but Cloudbeds still shows the guest checked in. Front Desk departure confirmation is required before Cleaning starts.`:null;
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
      dueAt:!mapped?"Reconcile now":release.released?(next?(next.etaKnown?`Before ${next.deadline}`:`Before ${DEFAULT_CHECKIN} · ETA unknown`):"Today"):late?`Release after confirmed departure · approved through ${late.checkoutTime}`:"Await confirmed departure",
      outcome:!mapped?`Map Cloudbeds unit ${unit.roomName} (${unit.roomID}) to its exact House OS room/bed before Cleaning acts on it.`:holdLabel?`${holdLabel} After release, ${location} is cleaned, submitted for inspection, independently verified, and reaches VERIFIED READY before the next arrival.`:`${location} is stripped/reset after checkout, cleaned, submitted for inspection, independently verified, and reaches VERIFIED READY before release.`,
      evidence:mapped?(release.released?"Departure confirmed by Cloudbeds":late?`Authorized late checkout · ${late.checkoutTime} · Cloudbeds still checked in`:"Cloudbeds departure confirmation pending"):"Confirmed Cloudbeds → House OS mapping",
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
      workReleased:release.released,
      releaseState:release.state,
      departureReleaseTime:release.released?null:late?.checkoutTime??null,
      departureReleaseMinute:release.released?null:late?.checkoutMinute??null,
      lateCheckoutApprovedBy:late?.approvedBy??null,
      lateCheckoutApprovedAt:late?.approvedAt??null,
      lateCheckoutNote:late?.note??null,
    };
    if(!turnoverByRoom.has(unit.roomID))turnoverByRoom.set(unit.roomID,item);
  };

  for(const subject of cloudbedsDepartureSubjects(snapshot)){
    const departure=subject.stay;
    if(subject.state==="EXTENDED")continue;
    const late=lateCheckouts[departure.reservationID]??null;
    if(subject.state==="OVERDUE"){
      const lateState=late?lateCheckoutDisposition(late,nowMinute):null;
      if(late&&departure.assignedRooms.length){
        const state:TurnoverReleaseState=lateState==="ACTIVE"?"LATE_CHECKOUT_HOLD":"DEPARTURE_CONFIRMATION_REQUIRED";
        for(const unit of departure.assignedRooms)addTurnover(unit,departure.reservationID,departure.guestName,{released:false,state,lateCheckout:late});
        if(lateState==="ACTIVE")continue;
      }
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
        dueAt:late?`Late checkout ended ${late.checkoutTime} · departure unresolved`:"Departure unresolved",
        outcome:`The current physical stay state for ${unit?.roomName||`reservation ${departure.reservationID}`} is reconciled with Cloudbeds before the unit is released to Cleaning.`,
        evidence:late?`Approved late checkout ${late.checkoutTime}; current Cloudbeds checked-in state reconciled`:"Current Cloudbeds checked-in state reconciled",
        houseRoomId:mapping?.houseRoomId??null,
        houseRoomNumber:mapping?.houseRoomNumber??null,
        houseRoomName:mapping?.houseRoomName??null,
        floor:mapping?.floor??null,
        turnoverRouteOrder:mapping?.turnoverRouteOrder??null,
        bedNumber:mapping?.bedNumber??null,
        mappingConfidence:mapping?.confidence??"UNMAPPED",
        lateCheckoutApprovedBy:late?.approvedBy??null,
        lateCheckoutApprovedAt:late?.approvedAt??null,
        lateCheckoutNote:late?.note??null,
        departureReleaseTime:late?.checkoutTime??null,
        departureReleaseMinute:late?.checkoutMinute??null,
        workReleased:false,
        releaseState:late?"DEPARTURE_CONFIRMATION_REQUIRED":undefined,
      });
      continue;
    }
    if(departure.assignedRooms.length){
      for(const unit of departure.assignedRooms)addTurnover(unit,departure.reservationID,departure.guestName,{released:true,state:"RELEASED",lateCheckout:late});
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
        lateCheckoutApprovedBy:late?.approvedBy??null,
        lateCheckoutApprovedAt:late?.approvedAt??null,
        lateCheckoutNote:late?.note??null,
      });
    }
  }

  // Apapacho does not maintain Cloudbeds housekeeping condition as an operational
  // workflow. Vacant + dirty stays informational; confirmed departure is the
  // authoritative release trigger. An approved late checkout may pre-materialize
  // the stable turnover Requirement, but it remains non-executable until departure.
  const vacantDirtyGenerated=0;
  const turnover=[...turnoverByRoom.values(),...reconciliationRows];
  const turnoverRoomIDs=new Set(turnover.filter(x=>x.kind==="TURNOVER"&&x.roomID).map(x=>x.roomID as string));
  const arrivalReadiness:CloudbedsWorkItem[]=[];

  for(const arrival of pendingArrivals){
    if(!arrival.assignedRooms.length){
      arrivalReadiness.push({id:`arrival-ready-${snapshot.date}-unassigned-${arrival.reservationID}`,kind:"RECONCILE",reservationID:arrival.reservationID,guestName:arrival.guestName,roomID:null,roomName:null,units:Math.max(1,arrival.occupiedUnits||arrival.guestCount||1),priority:"UNASSIGNED",ownerFunction:"Front Desk",dueAt:"Reconcile now",outcome:`Arrival ${arrival.reservationID} receives a confirmed physical inventory assignment before Reception promises readiness.`,evidence:"Confirmed Cloudbeds assignment",mappingConfidence:"UNMAPPED"});
      continue;
    }
    const arrivalTime=clock(arrival.estimatedArrivalTime),deadline=arrivalTime||DEFAULT_CHECKIN;
    for(const unit of arrival.assignedRooms){
      const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName),hk=housekeepingByRoom.get(unit.roomID),mapped=mapping.confidence!=="UNMAPPED",requiresTurnover=turnoverRoomIDs.has(unit.roomID),location=mappedLocation(mapping,unit.roomName);
      const linkedTurnover=turnoverByRoom.get(unit.roomID);
      arrivalReadiness.push({
        id:`arrival-ready-${snapshot.date}-${arrival.reservationID}-${unit.roomID}`,kind:mapped?"ARRIVAL_READY":"RECONCILE",reservationID:arrival.reservationID,guestName:arrival.guestName,roomID:unit.roomID,roomName:unit.roomName,units:1,priority:mapped?(requiresTurnover?"SAME_DAY_ARRIVAL":"STANDARD"):"UNASSIGNED",ownerFunction:"Front Desk",dueAt:mapped?(arrivalTime?`Before ${deadline}`:`Before ${DEFAULT_CHECKIN} · ETA unknown`):"Reconcile now",outcome:!mapped?`Map Cloudbeds unit ${unit.roomName} to its exact House OS room/bed before Reception promises readiness.`:`${location} is VERIFIED READY before ${arrival.guestName} is released for check-in.`,evidence:"Deferred",nextGuest:arrival.guestName,nextArrivalTime:arrivalTime,arrivalDeadline:deadline,etaKnown:Boolean(arrivalTime),houseRoomId:mapping.houseRoomId,houseRoomNumber:mapping.houseRoomNumber,houseRoomName:mapping.houseRoomName,floor:mapping.floor,turnoverRouteOrder:mapping.turnoverRouteOrder,bedNumber:mapping.bedNumber,mappingConfidence:mapping.confidence,housekeepingCondition:hk?.roomCondition??null,roomOccupied:hk?.roomOccupied??false,roomBlocked:hk?.roomBlocked??false,workReleased:linkedTurnover?.workReleased,releaseState:linkedTurnover?.releaseState,departureReleaseTime:linkedTurnover?.departureReleaseTime,departureReleaseMinute:linkedTurnover?.departureReleaseMinute,lateCheckoutApprovedBy:linkedTurnover?.lateCheckoutApprovedBy,lateCheckoutApprovedAt:linkedTurnover?.lateCheckoutApprovedAt,lateCheckoutNote:linkedTurnover?.lateCheckoutNote,
      });
    }
  }

  turnover.sort(compareCloudbedsTurnoverRoute);arrivalReadiness.sort(compareCloudbedsWork);
  const departureTurnovers=turnover.filter(x=>x.kind==="TURNOVER");
  const sameDayTurnarounds=departureTurnovers.filter(x=>x.priority==="SAME_DAY_ARRIVAL").length;
  const unassignedDepartures=turnover.filter(x=>x.kind==="RECONCILE"&&x.readinessReason==="DEPARTURE").length;
  const unassignedArrivals=arrivalReadiness.filter(x=>x.kind==="RECONCILE").length;
  const mappedTurnovers=departureTurnovers.filter(x=>x.mappingConfidence!=="UNMAPPED").length;
  const unmappedTurnovers=turnover.filter(x=>x.kind==="RECONCILE"&&x.mappingConfidence==="UNMAPPED").length;
  const lateCheckoutHolds=departureTurnovers.filter(x=>x.releaseState==="LATE_CHECKOUT_HOLD").length;
  const departureConfirmationRequired=departureTurnovers.filter(x=>x.releaseState==="DEPARTURE_CONFIRMATION_REQUIRED").length;

  return{
    ok:true,source:"cloudbeds",property:snapshot.property,date:snapshot.date,asOf:snapshot.asOf,
    counts:{departures:snapshot.counts.departures,arrivals:snapshot.counts.arrivals,turnoverItems:mappedTurnovers,arrivalReadinessItems:arrivalReadiness.length,sameDayTurnarounds,unassignedDepartures,unassignedArrivals,mappedTurnovers,unmappedTurnovers,vacantDirtyGenerated,lateCheckoutHolds,departureConfirmationRequired},
    turnover,arrivalReadiness,
    policy:{
      cloudbeds:"Reservation, assignment, occupancy and block source of truth. Housekeeping condition is informational at Apapacho.",
      houseOS:"Operational ownership, approved late-checkout release controls, cleaning state, verification and release source of truth",
      priority:"Readiness route is urgency aware. A future approved late-checkout release compresses the usable turnover window against the next arrival deadline; the existing turnover risk ladder applies to that usable window.",
      lifecycle:"Departure state is reconciled per physical stay/unit. An approved late checkout may pre-materialize the stable turnover Requirement while the guest remains checked in, but Cleaning cannot start until Cloudbeds confirms departure. If the approved time passes and Cloudbeds still shows checked in, Front Desk receives a departure-confirmation obligation. The same turnover identity survives release.",
      writeBoundary:"Read-only to Cloudbeds: House OS records the authorized late-checkout operating decision without modifying the Cloudbeds reservation or guest record.",
      inventoryBoundary:"Readiness work keeps one stable identity per mapped physical Cloudbeds accommodation unit per operating date. Arrival demand and approved release time change urgency, never identity.",
    },
  };
}

export async function getCloudbedsOperationsQueue():Promise<CloudbedsOperationsQueue>{
  const snapshot=await getCanonicalCloudbedsToday();
  const lateCheckout=await getSharedDocument(lateCheckoutScope(snapshot.data.date));
  return buildCloudbedsOperationsQueue(snapshot.data,{lateCheckoutState:lateCheckout?.state});
}
