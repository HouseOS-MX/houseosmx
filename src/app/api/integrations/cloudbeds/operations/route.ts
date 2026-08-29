import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getCloudbedsTodaySnapshot,type CloudbedsAssignedUnit,type CloudbedsStay} from "@/server/cloudbeds";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {compareCloudbedsWork,type CloudbedsWorkItem} from "@/domain/cloudbeds-work";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const DEFAULT_CHECKIN="14:00";

function clock(value:string|null){
  if(!value)return null;
  const match=value.match(/(?:T|\s)?(\d{1,2}):(\d{2})/);
  if(match){const hour=Number(match[1]),minute=Number(match[2]);if(hour>=0&&hour<=23&&minute>=0&&minute<=59)return `${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}`}
  const parsed=new Date(value);if(!Number.isNaN(parsed.getTime()))return new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(parsed);
  return null;
}
const clockMinutes=(value:string)=>{const [h,m]=value.split(":").map(Number);return h*60+m};
const mappedLocation=(mapping:ReturnType<typeof mapCloudbedsUnit>,fallback:string)=>mapping.houseRoomNumber&&mapping.houseRoomName?`Room ${String(mapping.houseRoomNumber).padStart(2,"0")} · ${mapping.houseRoomName}${mapping.bedNumber?` · Bed ${mapping.bedNumber}`:""}`:fallback;
const pendingArrival=(stay:CloudbedsStay)=>!["checked_in","checked_out"].includes(stay.status.toLowerCase());

type ArrivalUnit={stay:CloudbedsStay;unit:CloudbedsAssignedUnit;arrivalTime:string|null;deadline:string;etaKnown:boolean};

export async function GET(){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});

  try{
    const snapshot=await getCloudbedsTodaySnapshot();
    const housekeepingByRoom=new Map(snapshot.housekeeping.map(unit=>[unit.roomID,unit]));
    const pendingArrivals=snapshot.arrivals.filter(pendingArrival);
    const arrivalUnits:ArrivalUnit[]=[];
    for(const stay of pendingArrivals){
      const arrivalTime=clock(stay.estimatedArrivalTime);const deadline=arrivalTime||DEFAULT_CHECKIN;
      for(const unit of stay.assignedRooms)arrivalUnits.push({stay,unit,arrivalTime,deadline,etaKnown:Boolean(arrivalTime)});
    }
    const arrivalsByRoom=new Map<string,ArrivalUnit[]>();
    for(const row of arrivalUnits){const list=arrivalsByRoom.get(row.unit.roomID)??[];list.push(row);arrivalsByRoom.set(row.unit.roomID,list)}
    for(const list of arrivalsByRoom.values())list.sort((a,b)=>clockMinutes(a.deadline)-clockMinutes(b.deadline));

    // A turnover is work on one physical Cloudbeds accommodation unit for one operating date.
    // Its identity must not change when Cloudbeds changes the source signal from departure to
    // vacant+dirty, otherwise House OS would lose IN_PROGRESS/SUBMITTED state and show START again.
    const turnoverByRoom=new Map<string,CloudbedsWorkItem>();
    const departureRoomIDs=new Set<string>();
    const addTurnover=(unit:CloudbedsAssignedUnit,reservationID:string,guestName:string,source:"DEPARTURE"|"VACANT_DIRTY")=>{
      const next=arrivalsByRoom.get(unit.roomID)?.[0];const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);const hk=housekeepingByRoom.get(unit.roomID);const mapped=mapping.confidence!=="UNMAPPED";const sameDay=Boolean(next);const location=mappedLocation(mapping,unit.roomName);
      const item:CloudbedsWorkItem={
        id:`turnover-${snapshot.date}-${unit.roomID}`,
        kind:mapped?"TURNOVER":"RECONCILE",
        reservationID,
        guestName,
        roomID:unit.roomID,
        roomName:unit.roomName,
        units:1,
        priority:mapped?(sameDay?"SAME_DAY_ARRIVAL":"STANDARD"):"UNASSIGNED",
        ownerFunction:mapped?"Cleaning":"Front Desk",
        dueAt:!mapped?"Reconcile now":next?(next.etaKnown?`Before ${next.deadline}`:`Before ${DEFAULT_CHECKIN} · ETA unknown`):"Today",
        outcome:!mapped
          ?`Map Cloudbeds unit ${unit.roomName} (${unit.roomID}) to its exact House OS room/bed before Cleaning acts on it.`
          :`${location} is cleaned, submitted for inspection, independently verified, and reaches VERIFIED READY before release.`,
        evidence:mapped?"Deferred":"Confirmed Cloudbeds → House OS mapping",
        nextGuest:next?.stay.guestName,
        nextArrivalTime:next?.arrivalTime,
        arrivalDeadline:next?.deadline??null,
        etaKnown:next?.etaKnown??false,
        houseRoomId:mapping.houseRoomId,
        houseRoomNumber:mapping.houseRoomNumber,
        houseRoomName:mapping.houseRoomName,
        floor:mapping.floor,
        bedNumber:mapping.bedNumber,
        mappingConfidence:mapping.confidence,
        housekeepingCondition:hk?.roomCondition??null,
        roomOccupied:hk?.roomOccupied??false,
        roomBlocked:hk?.roomBlocked??false,
      };
      const existing=turnoverByRoom.get(unit.roomID);
      if(!existing||source==="DEPARTURE")turnoverByRoom.set(unit.roomID,item);
    };

    const unassignedDepartureRows:CloudbedsWorkItem[]=[];
    for(const departure of snapshot.departures){
      if(departure.assignedRooms.length){
        for(const unit of departure.assignedRooms){departureRoomIDs.add(unit.roomID);addTurnover(unit,departure.reservationID,departure.guestName,"DEPARTURE")}
      }else unassignedDepartureRows.push({id:`turnover-${snapshot.date}-unassigned-${departure.reservationID}`,kind:"RECONCILE",reservationID:departure.reservationID,guestName:departure.guestName,roomID:null,roomName:null,units:Math.max(1,departure.occupiedUnits||departure.guestCount||1),priority:"UNASSIGNED",ownerFunction:"Front Desk",dueAt:"Reconcile now",outcome:`Cloudbeds inventory assignment for departing reservation ${departure.reservationID} is confirmed before the turnover list is released.`,evidence:"Confirmed Cloudbeds assignment",mappingConfidence:"UNMAPPED"});
    }

    let vacantDirtyGenerated=0;
    for(const hk of snapshot.housekeeping){
      if(hk.roomOccupied||hk.roomCondition!=="dirty"||departureRoomIDs.has(hk.roomID))continue;
      vacantDirtyGenerated++;
      addTurnover({roomID:hk.roomID,roomName:hk.roomName},`housekeeping-${hk.roomID}`,"Vacant dirty unit","VACANT_DIRTY");
    }

    const turnover=[...turnoverByRoom.values(),...unassignedDepartureRows];
    const turnoverRoomIDs=new Set(turnover.filter(x=>x.kind==="TURNOVER"&&x.roomID).map(x=>x.roomID as string));
    const arrivalReadiness:CloudbedsWorkItem[]=[];
    for(const arrival of pendingArrivals){
      if(!arrival.assignedRooms.length){arrivalReadiness.push({id:`arrival-ready-${snapshot.date}-unassigned-${arrival.reservationID}`,kind:"RECONCILE",reservationID:arrival.reservationID,guestName:arrival.guestName,roomID:null,roomName:null,units:Math.max(1,arrival.occupiedUnits||arrival.guestCount||1),priority:"UNASSIGNED",ownerFunction:"Front Desk",dueAt:"Reconcile now",outcome:`Arrival ${arrival.reservationID} receives a confirmed physical inventory assignment before Reception promises readiness.`,evidence:"Confirmed Cloudbeds assignment",mappingConfidence:"UNMAPPED"});continue}
      const arrivalTime=clock(arrival.estimatedArrivalTime);const deadline=arrivalTime||DEFAULT_CHECKIN;
      for(const unit of arrival.assignedRooms){
        const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);const hk=housekeepingByRoom.get(unit.roomID);const mapped=mapping.confidence!=="UNMAPPED";const requiresTurnover=turnoverRoomIDs.has(unit.roomID);const location=mappedLocation(mapping,unit.roomName);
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
          bedNumber:mapping.bedNumber,
          mappingConfidence:mapping.confidence,
          housekeepingCondition:hk?.roomCondition??null,
          roomOccupied:hk?.roomOccupied??false,
          roomBlocked:hk?.roomBlocked??false,
        });
      }
    }

    turnover.sort(compareCloudbedsWork);arrivalReadiness.sort(compareCloudbedsWork);
    const sameDayTurnarounds=turnover.filter(x=>x.kind==="TURNOVER"&&x.priority==="SAME_DAY_ARRIVAL").length;
    const unassignedDepartures=turnover.filter(x=>x.kind==="RECONCILE").length;
    const unassignedArrivals=arrivalReadiness.filter(x=>x.kind==="RECONCILE").length;
    const mappedTurnovers=turnover.filter(x=>x.kind==="TURNOVER"&&x.mappingConfidence!=="UNMAPPED").length;
    const unmappedTurnovers=turnover.filter(x=>x.mappingConfidence==="UNMAPPED").length;

    return Response.json({
      ok:true,source:"cloudbeds",property:snapshot.property,date:snapshot.date,asOf:snapshot.asOf,
      counts:{departures:snapshot.counts.departures,arrivals:snapshot.counts.arrivals,turnoverItems:turnover.length,arrivalReadinessItems:arrivalReadiness.length,sameDayTurnarounds,unassignedDepartures,unassignedArrivals,mappedTurnovers,unmappedTurnovers,vacantDirtyGenerated},
      turnover,arrivalReadiness,
      policy:{
        cloudbeds:"Reservation, assignment and housekeeping source of truth",
        houseOS:"Operational ownership, verification and release source of truth",
        priority:"Same-day turnover is ordered by operational arrival deadline. Known ETAs use the guest ETA; unknown ETAs default to the 14:00 check-in deadline.",
        lifecycle:"Once Cloudbeds reports an arrival as checked in, House OS removes it from active arrival-readiness work and current occupancy becomes the live room state. Cleaning and verification history remains preserved in shared House OS state.",
        writeBoundary:"Read-only: House OS does not modify Cloudbeds reservations or guest records.",
        inventoryBoundary:"Turnover work has one stable identity per physical Cloudbeds accommodation unit per operating date. Cloudbeds unit labels are mapped deterministically to House OS room/floor/bed; unresolved units become Front Desk reconciliation instead of being guessed.",
      },
    },{status:200,headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Cloudbeds operations queue failed."},{status:502,headers:{"cache-control":"no-store"}});
  }
}