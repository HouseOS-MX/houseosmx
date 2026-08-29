import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getCloudbedsTodaySnapshot} from "@/server/cloudbeds";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

type Priority="SAME_DAY_ARRIVAL"|"STANDARD"|"UNASSIGNED";

type QueueItem={
  id:string;
  kind:"TURNOVER"|"ARRIVAL_READY"|"RECONCILE";
  reservationID:string;
  guestName:string;
  roomID:string|null;
  roomName:string|null;
  units:number;
  priority:Priority;
  ownerFunction:"Cleaning"|"Front Desk";
  dueAt:string;
  outcome:string;
  evidence:string;
  nextGuest?:string;
  nextArrivalTime?:string|null;
};

const loc=(roomName:string|null,roomID:string|null)=>roomName||roomID||"Unassigned inventory";

export async function GET(){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});

  try{
    const snapshot=await getCloudbedsTodaySnapshot();
    const arrivalsByRoom=new Map<string,typeof snapshot.arrivals[number]>();
    for(const arrival of snapshot.arrivals){if(arrival.roomID&&!arrivalsByRoom.has(arrival.roomID))arrivalsByRoom.set(arrival.roomID,arrival)}

    const turnover:QueueItem[]=snapshot.departures.map((departure)=>{
      const next=departure.roomID?arrivalsByRoom.get(departure.roomID):undefined;
      const assigned=Boolean(departure.roomID||departure.roomName);
      return{
        id:`turnover-${snapshot.date}-${departure.reservationID}`,
        kind:assigned?"TURNOVER":"RECONCILE",
        reservationID:departure.reservationID,
        guestName:departure.guestName,
        roomID:departure.roomID,
        roomName:departure.roomName,
        units:Math.max(1,departure.occupiedUnits||departure.guestCount||1),
        priority:!assigned?"UNASSIGNED":next?"SAME_DAY_ARRIVAL":"STANDARD",
        ownerFunction:assigned?"Cleaning":"Front Desk",
        dueAt:!assigned?"11:20":next?"13:50":"Before 14:00",
        outcome:!assigned
          ?`Cloudbeds inventory assignment for departing reservation ${departure.reservationID} is reconciled before the turnover list is released.`
          :`${loc(departure.roomName,departure.roomID)} is reset after departure, independently inspected, and not released until the required condition is verified.`,
        evidence:assigned?"Photo + independent inspection":"Confirmed Cloudbeds assignment",
        nextGuest:next?.guestName,
        nextArrivalTime:next?.estimatedArrivalTime,
      };
    });

    const arrivalReadiness:QueueItem[]=snapshot.arrivals.map((arrival)=>{
      const assigned=Boolean(arrival.roomID||arrival.roomName);
      const sameDayDeparture=arrival.roomID?snapshot.departures.some(d=>d.roomID===arrival.roomID):false;
      return{
        id:`arrival-ready-${snapshot.date}-${arrival.reservationID}`,
        kind:assigned?"ARRIVAL_READY":"RECONCILE",
        reservationID:arrival.reservationID,
        guestName:arrival.guestName,
        roomID:arrival.roomID,
        roomName:arrival.roomName,
        units:Math.max(1,arrival.occupiedUnits||arrival.guestCount||1),
        priority:!assigned?"UNASSIGNED":sameDayDeparture?"SAME_DAY_ARRIVAL":"STANDARD",
        ownerFunction:"Front Desk",
        dueAt:arrival.estimatedArrivalTime?`Before ${arrival.estimatedArrivalTime}`:"Before check-in",
        outcome:!assigned
          ?`Arrival ${arrival.reservationID} has a confirmed inventory assignment before Reception promises readiness.`
          :`${loc(arrival.roomName,arrival.roomID)} is confirmed arrival-ready in House OS before ${arrival.guestName} is checked in.`,
        evidence:sameDayDeparture?"Verified turnover + Reception release":"Reception readiness confirmation",
      };
    });

    const sameDayTurnarounds=turnover.filter(x=>x.priority==="SAME_DAY_ARRIVAL").length;
    const unassignedDepartures=turnover.filter(x=>x.priority==="UNASSIGNED").length;
    const unassignedArrivals=arrivalReadiness.filter(x=>x.priority==="UNASSIGNED").length;

    return Response.json({
      ok:true,
      source:"cloudbeds",
      property:snapshot.property,
      date:snapshot.date,
      asOf:snapshot.asOf,
      counts:{
        departures:snapshot.counts.departures,
        arrivals:snapshot.counts.arrivals,
        turnoverItems:turnover.length,
        arrivalReadinessItems:arrivalReadiness.length,
        sameDayTurnarounds,
        unassignedDepartures,
        unassignedArrivals,
      },
      turnover,
      arrivalReadiness,
      policy:{
        cloudbeds:"Reservation and guest-movement source of truth",
        houseOS:"Operational ownership and verified-readiness source of truth",
        writeBoundary:"Read-only: this queue does not modify Cloudbeds reservations or guest records.",
        inventoryBoundary:"Queue generation is reservation-level. House OS does not auto-change internal room status until Cloudbeds unit-to-House-OS room mapping is verified.",
      },
    },{status:200,headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,source:"cloudbeds",error:error instanceof Error?error.message:"Cloudbeds operations queue failed."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
