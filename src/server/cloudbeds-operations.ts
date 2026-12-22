import {dailyVacancyFilter} from './turnover-condition-checks';
import type {CloudbedsAssignedUnit,CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {getCanonicalCloudbedsToday} from "@/server/cloudbeds-sync";
import {cloudbedsDepartureSubjects,sameBedExtensions} from "@/server/cloudbeds-departures";
import {bedEntryHold,confirmedUnitCheckIn,currentBedOccupancy,exactUnitCounts} from "@/domain/room-physical-state";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {compareCloudbedsTurnoverRoute,compareCloudbedsWork,type CloudbedsWorkItem,type CloudbedsWorkQueue,type TurnoverReleaseState} from "@/domain/cloudbeds-work";
import {lateCheckoutDisposition,lateCheckoutScope,normalizeLateCheckoutState,type LateCheckoutRecord} from "@/domain/late-checkout";
import {physicalInHouseRoomMove,type RoomMoveEvent} from "@/domain/room-move";
import {getSharedDocument} from "@/server/house-store";
import {reconcileCloudbedsRoomMoves,getCloudbedsRoomMoveLedger} from "@/server/room-move-store";
import {liveSourceRefreshAllowed,LIVE_REFRESH_MS} from './live-source-policy';
import {roomMovesForOperatingDate} from '@/domain/room-move';
import {apapacho} from '@/config/properties/apapacho';
import {operatingDateFor} from '@/domain/operating-day';
import {departureCheckoutTiming} from '@/domain/departure-checkout-timing';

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
import {readTurnoverTrainingPolicy} from './turnover-training';
import {TURNOVER_TRAINING_START_DATE,type TurnoverTrainingPolicy} from '@/domain/turnover-training';
type BuildOptions={trainingPolicy?:TurnoverTrainingPolicy;lateCheckoutState?:unknown;nowMinute?:number;roomMoves?:RoomMoveEvent[];sourceConfirmation?:{at:string;current:boolean};at?:Date};

export type CloudbedsOperationsQueue=CloudbedsWorkQueue&{
  source:"cloudbeds";
  property:{id:string;name:string};
  counts:CloudbedsWorkQueue["counts"]&{departures:number;arrivals:number};
  policy:{cloudbeds:string;houseOS:string;priority:string;lifecycle:string;writeBoundary:string;inventoryBoundary:string};
};

export function buildCloudbedsOperationsQueue(snapshot:CloudbedsTodaySnapshot,options:BuildOptions={}):CloudbedsOperationsQueue{
  const nowMinute=options.nowMinute??mexicoMinute();
  const lateCheckouts=normalizeLateCheckoutState(options.lateCheckoutState);
  const roomMoves=(options.roomMoves??[]).filter(move=>move.operatingDate===snapshot.date);
  const latestMoveByReservation=new Map<string,RoomMoveEvent>();
  for(const move of roomMoves){const prior=latestMoveByReservation.get(move.reservationID);if(!prior||Date.parse(move.detectedAt)>=Date.parse(prior.detectedAt))latestMoveByReservation.set(move.reservationID,move);}
  const housekeepingByRoom=new Map(snapshot.housekeeping.map(unit=>[unit.roomID,unit]));
  const currentUnits=exactUnitCounts(snapshot.activity?.inHouseUnitIds,snapshot.activity?.inHouseUnits);
  const extensions=sameBedExtensions(snapshot);
  const pendingArrivals=snapshot.arrivals.filter(stay=>pendingArrival(stay)&&(!stay.roomID||!extensions.has(stay.roomID)));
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

  const addTurnover=(unit:CloudbedsAssignedUnit,reservationID:string,guestName:string,release:TurnoverRelease={released:true,state:"RELEASED"},reason:"DEPARTURE"|"PRIOR_RELEASE"|"ROOM_MOVE"="DEPARTURE",move?:RoomMoveEvent)=>{
    // A saved move must not reintroduce a continuing guest's current bed.
    if(extensions.has(unit.roomID))return;
    const next=arrivalsByRoom.get(unit.roomID)?.[0];
    const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);
    const hk=housekeepingByRoom.get(unit.roomID);
    const mapped=mapping.confidence!=="UNMAPPED";
    const sameDay=Boolean(next);
    const location=mappedLocation(mapping,unit.roomName);
    const late=release.lateCheckout??null;
    const holdLabel=release.state==="LATE_CHECKOUT_HOLD"&&late?`Approved late checkout until ${late.checkoutTime}; Cleaning is held until Cloudbeds confirms departure.`:release.state==="DEPARTURE_CONFIRMATION_REQUIRED"&&late?`Approved late checkout ended at ${late.checkoutTime}, but Cloudbeds still shows the guest checked in. Front Desk departure confirmation is required before Cleaning starts.`:null;
    const roomMoveLabel=reason==="ROOM_MOVE"&&move?`Cloudbeds moved ${guestName} away from this physical unit at ${new Date(move.detectedAt).toLocaleTimeString("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"})}. The vacated unit requires a fresh turnover cycle.`:null;
    const id=`turnover-${snapshot.date}-${unit.roomID}`+(reason==="PRIOR_RELEASE"?"_prior":"");
    const entryHold=hk&&bedEntryHold(hk,snapshot.property?.id);
    const item:CloudbedsWorkItem={
      id,
      kind:mapped?"TURNOVER":"RECONCILE",
      readinessReason:reason,
      ...(reason==='PRIOR_RELEASE'?{priorReleaseDate:snapshot.unfinishedReleases?.[unit.roomID]?.date}:{}),
      ...(reason==='PRIOR_RELEASE'&&snapshot.unfinishedReleases?.[unit.roomID]?.checkAfter?{
        conditionCheck:snapshot.unfinishedReleases[unit.roomID].checkReason,
        conditionCheckAfter:snapshot.unfinishedReleases[unit.roomID].checkAfter,
      }:{}),
      reservationID,
      guestName,
      roomID:unit.roomID,
      roomName:unit.roomName,
      units:1,
      priority:mapped?(sameDay?"SAME_DAY_ARRIVAL":"STANDARD"):"UNASSIGNED",
      ownerFunction:mapped?"Cleaning":"Front Desk",
      dueAt:!mapped?"Reconcile now":release.released?(next?(next.etaKnown?`Before ${next.deadline}`:`Before ${DEFAULT_CHECKIN} · ETA unknown`):"Today"):late?`Release after confirmed departure · approved through ${late.checkoutTime}`:"Await confirmed departure",
      outcome:reason==="PRIOR_RELEASE"?`${location} needs a physical inspection after its last release. Confirm readiness before use.`:!mapped?`Map Cloudbeds unit ${unit.roomName} (${unit.roomID}) to its exact House OS room/bed before Cleaning acts on it.`:roomMoveLabel?`${roomMoveLabel} ${location} is cleaned, submitted for inspection, independently verified, and reaches VERIFIED READY before its next use.`:holdLabel?`${holdLabel} After release, ${location} is cleaned, submitted for inspection, independently verified, and reaches VERIFIED READY before the next arrival.`:`${location} is stripped/reset after checkout, cleaned, submitted for inspection, independently verified, and reaches VERIFIED READY before release.`,
      evidence:reason==="PRIOR_RELEASE"&&snapshot.unfinishedReleases?.[unit.roomID]?.checkReason==="DAILY_VACANCY"?"Daily vacancy check · clean only if needed":reason==="PRIOR_RELEASE"?"Previous release · no passing inspection recorded":mapped?(roomMoveLabel?`Cloudbeds assignment change · ${move?.id}`:release.released?"Departure confirmed by Cloudbeds":late?`Authorized late checkout · ${late.checkoutTime} · Cloudbeds still checked in`:"Cloudbeds departure confirmation pending"):"Confirmed Cloudbeds → House OS mapping",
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
      ...(entryHold?{entryHold}:{}),
      ...(hk&&options.sourceConfirmation?.current&&snapshot.counts.housekeepingAvailable&&
        confirmedUnitCheckIn(hk,currentUnits?.get(unit.roomID))&&snapshot.housekeeping.filter(row=>row.roomID===unit.roomID).length===1
        ?{confirmedCheckIn:true}:{}),
      roomBlocked:hk?.roomBlocked??false,
      workReleased:release.released,
      releaseState:release.state,
      departureReleaseTime:release.released?null:late?.checkoutTime??null,
      departureReleaseMinute:release.released?null:late?.checkoutMinute??null,
      lateCheckoutApprovedBy:late?.approvedBy??null,
      lateCheckoutApprovedAt:late?.approvedAt??null,
      lateCheckoutNote:late?.note??null,
      roomMoveId:move?.id??null,
      ...(move?{roomMoveVacancyConfirmed:Boolean(snapshot.counts.housekeepingAvailable&&
        hk?.occupancyState==="VACANT"&&hk.roomOccupied===false&&hk.roomBlocked===false&&
        currentUnits&&!currentUnits.has(unit.roomID)&&
        snapshot.housekeeping.filter(row=>row.roomID===unit.roomID).length===1&&
        Date.parse(move.detectedAt)<=Date.parse(snapshot.asOf))}:{}),
      assignmentChangedAt:move?.detectedAt??null,
      previousRoomIDs:move?.fromUnits.map(row=>row.roomID),
      requirementSourceRef:move?`${id}:move:${move.id}`:null,
    };
    if(reason==="ROOM_MOVE"||!turnoverByRoom.has(unit.roomID))turnoverByRoom.set(unit.roomID,item);
  };

  for(const subject of cloudbedsDepartureSubjects(snapshot,extensions)){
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
      const physical=unit?snapshot.housekeeping.find(room=>room.roomID===unit.roomID):null;
      const occupants=unit?snapshot.inHouse.filter(stay=>stay.assignedRooms.some(room=>room.roomID===unit.roomID)&&['checked_in','in_house','inhouse'].includes(stay.status.toLowerCase().replaceAll('-','_').replaceAll(' ','_'))):[];
      const departureCheckout=departureCheckoutTiming({propertyId:snapshot.property.id,serviceDate:snapshot.date,sourceAsOf:snapshot.asOf,
        confirmedAt:options.sourceConfirmation?.at,sourceCurrent:options.sourceConfirmation?.current===true,planningMaxAgeMs:LIVE_REFRESH_MS,complete:snapshot.counts.housekeepingAvailable===true&&Boolean(physical),
        normalCheckout:apapacho.operatingRhythm.checkout,departureCheckout:departure.checkOut,currentCheckout:subject.current?.checkOut??null,
        exactCurrentStay:Boolean(unit&&mapping?.houseRoomId&&mapping.confidence!=='UNMAPPED'&&occupants.length===1&&subject.current?.reservationID===departure.reservationID
          &&!physical?.roomBlocked),lateCheckout:late,at:options.at})??undefined;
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
        dueAt:departureCheckout?`${departureCheckout.state==='NOT_DUE'?'Checkout':'Confirm departure'} · ${departureCheckout.checkoutTime}`:late?`Now · approved checkout ended ${late.checkoutTime}`:"Resolve now",
        departureCheckout,
        outcome:`Front Desk confirms whether ${departure.guestName} is still occupying ${unit?.roomName||`reservation ${departure.reservationID}`}; only a confirmed checkout releases that physical unit to Cleaning.`,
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

  for(const move of roomMoves.filter(physicalInHouseRoomMove)){
    for(const unit of move.removedUnits)addTurnover(unit,move.reservationID,move.guestName,{released:true,state:"RELEASED"},"ROOM_MOVE",move);
  }

  // A prior release is inspection work, never a new guest departure. An
  // independent work key prevents a later same-day checkout inheriting a pass.
  const history=snapshot.mapUseHistory;
  if(snapshot.unfinishedReleases&&history&&snapshot.completedMapUses&&snapshot.lastOccupiedAt&&
     currentUnits&&snapshot.counts.housekeepingAvailable&&options.sourceConfirmation?.current&&
     history.through===new Date(Date.parse(snapshot.date)-86400000).toISOString().slice(0,10)){
    const eligibleDaily=dailyVacancyFilter(snapshot);
    const seen=new Set<string>();
    const repeated=new Set<string>();
    for(const unit of snapshot.housekeeping){
      const m=mapCloudbedsUnit(unit.roomID,unit.roomName);
      const key=m.houseRoomId+'-'+m.bedNumber;
      if(seen.has(key))repeated.add(key);
      seen.add(key);
    }
    for(const unit of snapshot.housekeeping){
      const id=unit.roomID,prior=snapshot.unfinishedReleases[id];
      if(!prior||prior.date<history.from||(prior.date>history.through&&!(prior.date===snapshot.date&&prior.checkAfter))||!prior.token||
         turnoverByRoom.has(id)||reconciliationRows.some(r=>r.roomID===id)||currentUnits.has(id)||
         snapshot.completedMapUses[id]?.date===snapshot.date||snapshot.activity?.checkoutUnitIds?.includes(id)||
         unit.roomOccupied!==false||unit.sourceRoomOccupied===true||unit.occupancyState!=='VACANT'||
         unit.roomBlocked!==false||bedEntryHold(unit,snapshot.property?.id)||
         snapshot.housekeeping.filter(row=>row.roomID===id).length!==1)continue;
      const last=snapshot.lastOccupiedAt[id];
      if(prior.checkReason==='DAILY_VACANCY'&&!eligibleDaily(id))continue;
      if(prior.checkAfter){
        const after=Date.parse(prior.checkAfter);
        if(!prior.checkReason||!(after<=Date.parse(snapshot.asOf))||
          (last&&!(Date.parse(last)<after)))continue;
      }else if(last&&(!Number.isFinite(Date.parse(last))||operatingDateFor(new Date(last))>prior.date))continue;
      const m=mapCloudbedsUnit(id,unit.roomName);
      const room=apapacho.rooms.find(r=>r.id===m.houseRoomId);
      if(!room||m.confidence==='UNMAPPED'||repeated.has(m.houseRoomId+'-'+m.bedNumber)||
         (room.kind==='PRIVATE'?m.bedNumber!==null:!m.bedNumber))continue;
      addTurnover(unit,prior.token,prior.checkReason==='BLOCK_ENDED'?'Block ended':prior.checkReason?'Check condition':'Previous release',{released:true,state:'RELEASED'},'PRIOR_RELEASE');
    }
  }

  // Apapacho does not maintain Cloudbeds housekeeping condition as an operational
  // workflow. Vacant + dirty stays informational; confirmed departure or a
  // confirmed in-house assignment move is the authoritative turnover trigger.
  const vacantDirtyGenerated=0;
  for(const unit of snapshot.housekeeping.filter(row=>row.occupancyState==="INCOMPLETE")){
    const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);
    turnoverByRoom.delete(unit.roomID);
    const resolved=currentBedOccupancy(unit,currentUnits?.get(unit.roomID)??0)==="OCCUPIED";
    if(resolved&&snapshot.counts.housekeepingAvailable&&mapping.confidence!=="UNMAPPED"&&snapshot.housekeeping.filter(row=>row.roomID===unit.roomID).length===1)continue;
    for(let index=reconciliationRows.length-1;index>=0;index--)if(reconciliationRows[index].roomID===unit.roomID)reconciliationRows.splice(index,1);
    const current=snapshot.inHouse.filter(stay=>stay.assignedRooms.some(room=>room.roomID===unit.roomID));
    reconciliationRows.push({
      id:`occupancy-reconcile-${snapshot.date}-${unit.roomID}`,
      kind:"RECONCILE",
      readinessReason:"OCCUPANCY_CONFLICT",
      reservationID:current.map(stay=>stay.reservationID).sort().join("+")||`unit-${unit.roomID}`,
      guestName:current.map(stay=>stay.guestName).join(" / ")||"Multiple current stays",
      roomID:unit.roomID,
      roomName:unit.roomName,
      units:1,
      priority:"UNASSIGNED",
      ownerFunction:"Front Desk",
      dueAt:"Resolve now",
      outcome:`Front Desk reconciles the conflicting current stays for ${unit.roomName} to one authoritative physical-unit occupant before operational work continues.`,
      evidence:`${current.length||"Multiple"} current Cloudbeds stays reference the same physical unit.`,
      houseRoomId:mapping.houseRoomId,
      houseRoomNumber:mapping.houseRoomNumber,
      houseRoomName:mapping.houseRoomName,
      floor:mapping.floor,
      turnoverRouteOrder:mapping.turnoverRouteOrder,
      bedNumber:mapping.bedNumber,
      mappingConfidence:mapping.confidence,
      roomOccupied:unit.roomOccupied,
      roomBlocked:unit.roomBlocked,
      housekeepingCondition:unit.roomCondition,
      workReleased:false,
    });
  }
  const turnover=[...turnoverByRoom.values(),...reconciliationRows];
  const turnoverRoomIDs=new Set(turnover.filter(x=>x.kind==="TURNOVER"&&x.roomID).map(x=>x.roomID as string));
  const arrivalReadiness:CloudbedsWorkItem[]=[];

  for(const arrival of pendingArrivals){
    const assignmentMove=latestMoveByReservation.get(arrival.reservationID);
    if(!arrival.assignedRooms.length){
      arrivalReadiness.push({id:`arrival-ready-${snapshot.date}-unassigned-${arrival.reservationID}`,kind:"RECONCILE",reservationID:arrival.reservationID,guestName:arrival.guestName,roomID:null,roomName:null,units:Math.max(1,arrival.occupiedUnits||arrival.guestCount||1),priority:"UNASSIGNED",ownerFunction:"Front Desk",dueAt:"Reconcile now",outcome:`Arrival ${arrival.reservationID} receives a confirmed physical inventory assignment before Reception promises readiness.`,evidence:"Confirmed Cloudbeds assignment",mappingConfidence:"UNMAPPED",roomMoveId:assignmentMove?.id??null,assignmentChangedAt:assignmentMove?.detectedAt??null,previousRoomIDs:assignmentMove?.fromUnits.map(row=>row.roomID)});
      continue;
    }
    const arrivalTime=clock(arrival.estimatedArrivalTime),deadline=arrivalTime||DEFAULT_CHECKIN;
    for(const unit of arrival.assignedRooms){
      const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName),hk=housekeepingByRoom.get(unit.roomID),mapped=mapping.confidence!=="UNMAPPED",requiresTurnover=turnoverRoomIDs.has(unit.roomID),location=mappedLocation(mapping,unit.roomName);
      const linkedTurnover=turnoverByRoom.get(unit.roomID);
      const moveApplies=assignmentMove?.toUnits.some(row=>row.roomID===unit.roomID)?assignmentMove:null;
      arrivalReadiness.push({
        id:`arrival-ready-${snapshot.date}-${arrival.reservationID}-${unit.roomID}`,kind:mapped?"ARRIVAL_READY":"RECONCILE",reservationID:arrival.reservationID,guestName:arrival.guestName,roomID:unit.roomID,roomName:unit.roomName,units:1,priority:mapped?(requiresTurnover?"SAME_DAY_ARRIVAL":"STANDARD"):"UNASSIGNED",ownerFunction:"Front Desk",dueAt:mapped?(arrivalTime?`Before ${deadline}`:`Before ${DEFAULT_CHECKIN} · ETA unknown`):"Reconcile now",outcome:!mapped?`Map Cloudbeds unit ${unit.roomName} to its exact House OS room/bed before Reception promises readiness.`:`${location} is VERIFIED READY before ${arrival.guestName} is released for check-in${moveApplies?" after the Cloudbeds room assignment changed":""}.`,evidence:moveApplies?`Cloudbeds assignment changed · ${moveApplies.id}`:"Deferred",nextGuest:arrival.guestName,nextArrivalTime:arrivalTime,arrivalDeadline:deadline,etaKnown:Boolean(arrivalTime),houseRoomId:mapping.houseRoomId,houseRoomNumber:mapping.houseRoomNumber,houseRoomName:mapping.houseRoomName,floor:mapping.floor,turnoverRouteOrder:mapping.turnoverRouteOrder,bedNumber:mapping.bedNumber,mappingConfidence:mapping.confidence,housekeepingCondition:hk?.roomCondition??null,roomOccupied:hk?.roomOccupied??false,roomBlocked:hk?.roomBlocked??false,workReleased:linkedTurnover?.workReleased,releaseState:linkedTurnover?.releaseState,departureReleaseTime:linkedTurnover?.departureReleaseTime,departureReleaseMinute:linkedTurnover?.departureReleaseMinute,lateCheckoutApprovedBy:linkedTurnover?.lateCheckoutApprovedBy,lateCheckoutApprovedAt:linkedTurnover?.lateCheckoutApprovedAt,lateCheckoutNote:linkedTurnover?.lateCheckoutNote,roomMoveId:moveApplies?.id??null,assignmentChangedAt:moveApplies?.detectedAt??null,previousRoomIDs:moveApplies?.fromUnits.map(row=>row.roomID),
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
  const roomMoveTurnovers=departureTurnovers.filter(x=>x.readinessReason==="ROOM_MOVE").length;
  // Read-only destination exceptions reuse the same saved assignment/physical
  // source. They are not another turnover or a Reception acknowledgment task.
  const roomMoveDestinations=[...latestMoveByReservation.values()].filter(move=>physicalInHouseRoomMove(move)&&snapshot.inHouse.some(stay=>stay.reservationID===move.reservationID&&stay.status.toLowerCase()==='checked_in')).flatMap(move=>move.addedUnits.map(unit=>{
    const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName),hk=housekeepingByRoom.get(unit.roomID);
    const priorVacancies=roomMoves.filter(physicalInHouseRoomMove).filter(prior=>prior.removedUnits.some(removed=>removed.roomID===unit.roomID)).map(prior=>prior.detectedAt);
    const latestVacatedAt=priorVacancies.some(stamp=>!Number.isFinite(Date.parse(stamp)))?'UNCONFIRMED':priorVacancies.sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??null;
    const occupants=snapshot.inHouse.filter(stay=>stay.status.toLowerCase()==='checked_in'&&stay.assignedRooms.some(assigned=>assigned.roomID===unit.roomID));
    return{moveId:move.id,changedAt:move.detectedAt,reservationID:move.reservationID,guestName:move.guestName,unitId:unit.roomID,label:unit.roomName,
      houseRoomId:mapping.houseRoomId,assignmentConfirmed:occupants.length===1&&occupants[0].reservationID===move.reservationID,
      occupancyKnown:Boolean(snapshot.counts.housekeepingAvailable&&hk&&hk.occupancyState!=='INCOMPLETE'),
      sourceBlocked:hk?.roomBlocked===true,mappingConfirmed:mapping.confidence!=='UNMAPPED',latestVacatedAt};
  }));

  return{
    ok:true,...(options.trainingPolicy?{turnoverTraining:options.trainingPolicy}:{}),source:"cloudbeds",property:snapshot.property,date:snapshot.date,asOf:snapshot.asOf,housekeepingAvailable:snapshot.counts.housekeepingAvailable,
    counts:{departures:snapshot.counts.departures,arrivals:snapshot.counts.arrivals,turnoverItems:mappedTurnovers,arrivalReadinessItems:arrivalReadiness.length,sameDayTurnarounds,unassignedDepartures,unassignedArrivals,mappedTurnovers,unmappedTurnovers,vacantDirtyGenerated,lateCheckoutHolds,departureConfirmationRequired,roomMoves:roomMoves.length,roomMoveTurnovers},
    turnover:turnover.map(item=>({...item,sourceObservedAt:snapshot.asOf})),arrivalReadiness:arrivalReadiness.map(item=>({...item,sourceObservedAt:snapshot.asOf})),roomMoveDestinations,
    policy:{
      cloudbeds:"Reservation assignment, occupancy, departure and block source of truth. Housekeeping condition is informational at Apapacho.",
      houseOS:"Operational ownership, room-move consequence tracking, approved late-checkout release controls, cleaning state, verification and release source of truth",
      priority:"Readiness route is urgency aware. A future approved late-checkout release compresses the usable turnover window; an in-house room move creates new turnover demand on the vacated physical unit without changing that unit's stable work identity.",
      lifecycle:"Departure state is reconciled per physical stay/unit. Cloudbeds assignment changes are remembered across syncs. A pre-arrival reassignment supersedes stale readiness for the former unit. A confirmed in-house move creates a fresh turnover cycle on the vacated unit. Cleaning still cannot act on an occupied/held unit, and VERIFIED READY never transfers from one physical unit to another.",
      writeBoundary:"Read-only to Cloudbeds: House OS reacts to assignment and departure truth without modifying the Cloudbeds reservation or guest record.",
      inventoryBoundary:"Physical work keeps one stable operating-date + Cloudbeds-unit identity. Material room moves create a new demand cycle and Requirement provenance on that same work identity rather than cloning the physical unit or carrying stale verification forward.",
    },
  };
}

export async function getCloudbedsOperationsContext(force=false,onSavedDay?:(date:string,propertyId:string)=>void){
  const snapshot=await getCanonicalCloudbedsToday(force);
  onSavedDay?.(snapshot.data.date,snapshot.data.property.id);
  const [trainingPolicy,lateCheckout,roomMoveState]=await Promise.all([
    snapshot.data.date>=TURNOVER_TRAINING_START_DATE?readTurnoverTrainingPolicy():undefined,
    getSharedDocument(lateCheckoutScope(snapshot.data.date)),
    liveSourceRefreshAllowed('CLOUDBEDS',snapshot.data.property.id)?reconcileCloudbedsRoomMoves(snapshot.data):getCloudbedsRoomMoveLedger().then(ledger=>({moves:roomMovesForOperatingDate(ledger,snapshot.data.date)})),
  ]);
  const queue:CloudbedsOperationsQueue={...buildCloudbedsOperationsQueue(snapshot.data,{trainingPolicy,lateCheckoutState:lateCheckout?.state,roomMoves:roomMoveState.moves,sourceConfirmation:{at:snapshot.sync.syncedAt,current:snapshot.sync.freshness==='LIVE'}}),sourceFreshness:snapshot.sync.freshness};
  return {queue,today:snapshot};
}
export async function getCloudbedsOperationsQueue(force=false):Promise<CloudbedsOperationsQueue>{return (await getCloudbedsOperationsContext(force)).queue;}
