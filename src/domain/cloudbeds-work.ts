import type {TaskStatus} from "@/domain/types";

export type CloudbedsPriority="SAME_DAY_ARRIVAL"|"STANDARD"|"UNASSIGNED";
export type CloudbedsWorkKind="TURNOVER"|"ARRIVAL_READY"|"RECONCILE";
export type CloudbedsMappingConfidence="EXACT_ID"|"EXACT_LABEL"|"UNMAPPED";
export type CloudbedsWorkRisk="OVERDUE"|"CRITICAL"|"AT_RISK"|"ON_TRACK"|"NO_DEADLINE";

export type CloudbedsWorkItem={
  id:string;
  kind:CloudbedsWorkKind;
  reservationID:string;
  guestName:string;
  roomID:string|null;
  roomName:string|null;
  units:number;
  priority:CloudbedsPriority;
  ownerFunction:"Cleaning"|"Front Desk";
  dueAt:string;
  outcome:string;
  evidence:string;
  nextGuest?:string;
  nextArrivalTime?:string|null;
  arrivalDeadline?:string|null;
  etaKnown?:boolean;
  houseRoomId?:string|null;
  houseRoomNumber?:number|null;
  houseRoomName?:string|null;
  floor?:number|null;
  bedNumber?:number|null;
  mappingConfidence?:CloudbedsMappingConfidence;
  housekeepingCondition?:string|null;
  roomOccupied?:boolean;
  roomBlocked?:boolean;
};

export type CloudbedsWorkQueue={
  ok:true;
  date:string;
  asOf:string;
  counts:{turnoverItems:number;arrivalReadinessItems:number;sameDayTurnarounds:number;unassignedDepartures:number;unassignedArrivals:number;mappedTurnovers?:number;unmappedTurnovers?:number;vacantDirtyGenerated?:number};
  turnover:CloudbedsWorkItem[];
  arrivalReadiness:CloudbedsWorkItem[];
};

export type CloudbedsWorkState={status:TaskStatus;evidence:string[];rejectionReason?:string;verifier?:string};
export const defaultCloudbedsWorkState=():CloudbedsWorkState=>({status:"OPEN",evidence:[]});
export const cloudbedsWorkStateKey=(date:string)=>`houseos-cloudbeds-work-${date}`;

export function parseClockMinutes(value?:string|null){
  if(!value)return null;
  const match=value.match(/(\d{1,2}):(\d{2})/);
  if(!match)return null;
  const hour=Number(match[1]),minute=Number(match[2]);
  if(hour<0||hour>23||minute<0||minute>59)return null;
  return hour*60+minute;
}

export function mexicoCityMinuteNow(){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const hour=Number(parts.find(x=>x.type==="hour")?.value||0);const minute=Number(parts.find(x=>x.type==="minute")?.value||0);
  return hour*60+minute;
}

export function deadlineMinutes(item:CloudbedsWorkItem){
  return parseClockMinutes(item.arrivalDeadline)||parseClockMinutes(item.nextArrivalTime)||parseClockMinutes(item.dueAt);
}

export function workRisk(item:CloudbedsWorkItem,status:TaskStatus,nowMinute=mexicoCityMinuteNow()):CloudbedsWorkRisk{
  if(status==="VERIFIED")return "ON_TRACK";
  const deadline=deadlineMinutes(item);if(deadline===null)return "NO_DEADLINE";
  const remaining=deadline-nowMinute;
  if(remaining<=0)return "OVERDUE";
  if(remaining<=30)return "CRITICAL";
  if(remaining<=60)return "AT_RISK";
  return "ON_TRACK";
}

export function compareCloudbedsWork(a:CloudbedsWorkItem,b:CloudbedsWorkItem){
  const priority=(item:CloudbedsWorkItem)=>item.priority==="SAME_DAY_ARRIVAL"?0:item.priority==="UNASSIGNED"?1:2;
  const pa=priority(a),pb=priority(b);if(pa!==pb)return pa-pb;
  const da=deadlineMinutes(a),db=deadlineMinutes(b);
  if(da!==null&&db!==null&&da!==db)return da-db;
  if(da!==null&&db===null)return-1;if(da===null&&db!==null)return 1;
  const fa=a.floor??99,fb=b.floor??99;if(fa!==fb)return fa-fb;
  const ra=a.houseRoomNumber??999,rb=b.houseRoomNumber??999;if(ra!==rb)return ra-rb;
  return (a.bedNumber??999)-(b.bedNumber??999);
}

export function workLocation(item:CloudbedsWorkItem){
  const room=item.houseRoomNumber?`Room ${String(item.houseRoomNumber).padStart(2,"0")}`:item.roomName||item.roomID||"Unassigned inventory";
  const floor=item.floor?`Floor ${item.floor}`:null;
  const bed=item.bedNumber?`Bed ${item.bedNumber}`:null;
  return [floor,room,bed].filter(Boolean).join(" · ");
}

export function workTitle(item:CloudbedsWorkItem){
  if(item.houseRoomNumber&&item.houseRoomName)return `${String(item.houseRoomNumber).padStart(2,"0")} · ${item.houseRoomName}${item.bedNumber?` · Bed ${item.bedNumber}`:""}`;
  return item.roomName||item.roomID||`Reservation ${item.reservationID}`;
}
