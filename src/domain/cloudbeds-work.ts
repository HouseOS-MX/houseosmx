import {humanAttributionOf,type HumanAttributed} from '@/domain/human-attribution';
import type {TurnoverGovernance} from "./turnover-governance";
import type {TaskStatus} from "@/domain/types";
import {turnoverArrivalRisk} from "@/domain/turnover-arrival-risk";
import {turnoverAcceptanceRecord,type TurnoverAcceptanceRecord} from "@/domain/turnover-acceptance";

export type CloudbedsPriority="SAME_DAY_ARRIVAL"|"STANDARD"|"UNASSIGNED";
export type CloudbedsWorkKind="TURNOVER"|"ARRIVAL_READY"|"RECONCILE";
export type CloudbedsReadinessReason="DEPARTURE"|"PRIOR_RELEASE"|"ROOM_MOVE"|"VACANT_DIRTY"|"OCCUPANCY_CONFLICT";
export type CloudbedsMappingConfidence="EXACT_ID"|"EXACT_LABEL"|"UNMAPPED";
export type CloudbedsWorkRisk="OVERDUE"|"CRITICAL"|"AT_RISK"|"ATTENTION"|"ON_TRACK"|"NO_DEADLINE";
export type TurnoverReleaseState="RELEASED"|"LATE_CHECKOUT_HOLD"|"DEPARTURE_CONFIRMATION_REQUIRED";

export type CloudbedsEvidence=HumanAttributed&{id:string;name:string;path:string|null;contentType:string|null;size:number|null;uploadedAt:string|null;uploadedBy:string|null;uploadedByUserId?:string;legacy?:boolean;};

export type CloudbedsWorkItem={
  confirmedCheckIn?:boolean;
  entryHold?:string;
  roomMoveVacancyConfirmed?:boolean;
  departureCheckout?:import('./departure-checkout-timing').DepartureCheckoutTiming;
  sourceObservedAt?:string;
  conditionCheck?:'BLOCK_ENDED'|'OCCUPANCY_ENDED'|'DAILY_VACANCY';
  conditionCheckAfter?:string;
  priorReleaseDate?:string;
  id:string;kind:CloudbedsWorkKind;reservationID:string;guestName:string;roomID:string|null;roomName:string|null;units:number;priority:CloudbedsPriority;ownerFunction:"Cleaning"|"Front Desk";dueAt:string;outcome:string;evidence:string;
  readinessReason?:CloudbedsReadinessReason;nextGuest?:string;nextArrivalTime?:string|null;arrivalDeadline?:string|null;etaKnown?:boolean;houseRoomId?:string|null;houseRoomNumber?:number|null;houseRoomName?:string|null;floor?:number|null;turnoverRouteOrder?:number|null;bedNumber?:number|null;mappingConfidence?:CloudbedsMappingConfidence;housekeepingCondition?:string|null;roomOccupied?:boolean;roomBlocked?:boolean;
  workReleased?:boolean;releaseState?:TurnoverReleaseState;departureReleaseTime?:string|null;departureReleaseMinute?:number|null;lateCheckoutApprovedBy?:string|null;lateCheckoutApprovedAt?:string|null;lateCheckoutNote?:string|null;
  roomMoveId?:string|null;assignmentChangedAt?:string|null;previousRoomIDs?:string[];requirementSourceRef?:string|null;
};

export type CloudbedsWorkQueue={inventoryMapPending?:boolean;inventoryMap?:import("./house-inventory-map").InventoryMap|null;roomMoveDestinations?:RoomMoveDestination[];ok:true;property?:{id:string;name:string};prelaunchCalendarAdmission?:boolean;turnoverTraining?:import('./turnover-training').TurnoverTrainingPolicy;date:string;asOf:string;sourceFreshness?:string;housekeepingAvailable?:boolean;turnoverGovernance?:TurnoverGovernance;physicalBlocks?:{status:'CURRENT';unitIds:string[]}|{status:'UNAVAILABLE';unitIds:null};counts:{turnoverItems:number;arrivalReadinessItems:number;sameDayTurnarounds:number;unassignedDepartures:number;unassignedArrivals:number;mappedTurnovers?:number;unmappedTurnovers?:number;vacantDirtyGenerated?:number;lateCheckoutHolds?:number;departureConfirmationRequired?:number;roomMoves?:number;roomMoveTurnovers?:number};turnover:CloudbedsWorkItem[];arrivalReadiness:CloudbedsWorkItem[];};
export type CloudbedsWorkState=HumanAttributed&{status:TaskStatus;evidence:CloudbedsEvidence[];rejectionReason?:string;verifier?:string;acceptance?:TurnoverAcceptanceRecord;updatedAt?:string;updatedBy?:string;};

/** Read-only consequences of the latest still-current in-house assignment move.
 * These are not new work, an acknowledgment or proof of physical handover. */
export type RoomMoveDestination={moveId:string;changedAt:string;reservationID:string;guestName:string;unitId:string;label:string;houseRoomId:string|null;assignmentConfirmed:boolean;occupancyKnown:boolean;sourceBlocked:boolean;mappingConfirmed:boolean;latestVacatedAt:string|null;};


const statuses=new Set<TaskStatus>(["OPEN","IN_PROGRESS","SUBMITTED","VERIFIED","REJECTED"]);
const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():null;
const number=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)?value:null;
export const defaultCloudbedsWorkState=():CloudbedsWorkState=>({status:"OPEN",evidence:[]});
export const cloudbedsWorkStateKey=(date:string)=>`houseos-cloudbeds-work-${date}`;
export const cloudbedsWorkScope=(date:string)=>`housekeeping-${date}`;
export const cloudbedsRequirementSourceRef=(item:CloudbedsWorkItem)=>item.requirementSourceRef||item.id;

export function normalizeCloudbedsEvidence(value:unknown,index=0):CloudbedsEvidence|null{if(typeof value==="string"&&value.trim())return{id:`legacy-${index}-${value}`,name:value,path:null,contentType:null,size:null,uploadedAt:null,uploadedBy:null,legacy:true};const row=record(value);if(!row)return null;const name=text(row.name);if(!name)return null;return{...humanAttributionOf(row),id:text(row.id)||`evidence-${index}-${name}`,name,path:text(row.path),contentType:text(row.contentType),size:number(row.size),uploadedAt:text(row.uploadedAt),uploadedBy:text(row.uploadedBy),uploadedByUserId:text(row.uploadedByUserId)||undefined,legacy:Boolean(row.legacy)};}
export function normalizeCloudbedsWorkState(value:unknown):CloudbedsWorkState{const row=record(value);if(!row)return defaultCloudbedsWorkState();const rawStatus=text(row.status) as TaskStatus|null;const evidence=Array.isArray(row.evidence)?row.evidence.map((item,index)=>normalizeCloudbedsEvidence(item,index)).filter(Boolean) as CloudbedsEvidence[]:[];const acceptance=turnoverAcceptanceRecord(row.acceptance)||undefined;return{...humanAttributionOf(row),status:rawStatus&&statuses.has(rawStatus)?rawStatus:"OPEN",evidence,rejectionReason:text(row.rejectionReason)||undefined,verifier:text(row.verifier)||undefined,acceptance,updatedAt:text(row.updatedAt)||undefined,updatedBy:text(row.updatedBy)||undefined};}
export function normalizeCloudbedsWorkRecord(value:unknown):Record<string,CloudbedsWorkState>{const row=record(value);if(!row)return{};const out:Record<string,CloudbedsWorkState>={};for(const [id,state] of Object.entries(row))out[id]=normalizeCloudbedsWorkState(state);return out;}
export function mergeCloudbedsWorkRecords(remoteValue:unknown,currentValue:Record<string,CloudbedsWorkState>,confirmed?:{remoteRevision:number;revisions:Record<string,number>}){
 const remote=normalizeCloudbedsWorkRecord(remoteValue),current=normalizeCloudbedsWorkRecord(currentValue),out:Record<string,CloudbedsWorkState>={...remote};
 const time=(value?:string)=>{const parsed=value?Date.parse(value):0;return Number.isFinite(parsed)?parsed:0};
 for(const [id,local] of Object.entries(current)){
  const revision=confirmed?.revisions[id];
  // Older polls cannot undo a canonical POST acknowledgement. A newer shared
  // revision can still carry an independent verification or source invalidation.
  if(revision!==undefined){if(confirmed!.remoteRevision<=revision)out[id]=local;continue;}
  const server=remote[id];if(!server){out[id]=local;continue;}
  const localTime=time(local.updatedAt),serverTime=time(server.updatedAt);
  if(localTime>serverTime||(confirmed&&localTime===serverTime))out[id]=local;
 }
 return out;
}
export function evidenceUrl(evidence:CloudbedsEvidence){return evidence.path?`/api/evidence?path=${encodeURIComponent(evidence.path)}`:null}
export function parseClockMinutes(value?:string|null){if(!value)return null;const match=value.match(/(\d{1,2}):(\d{2})/);if(!match)return null;const hour=Number(match[1]),minute=Number(match[2]);if(hour<0||hour>23||minute<0||minute>59)return null;return hour*60+minute;}
export function mexicoCityMinuteNow(){const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());const hour=Number(parts.find(x=>x.type==="hour")?.value||0);const minute=Number(parts.find(x=>x.type==="minute")?.value||0);return hour*60+minute;}
export function deadlineMinutes(item:CloudbedsWorkItem){return parseClockMinutes(item.arrivalDeadline)??parseClockMinutes(item.nextArrivalTime)??parseClockMinutes(item.dueAt);}
export function effectiveTurnoverWindowMinutes(item:CloudbedsWorkItem,nowMinute=mexicoCityMinuteNow()){
  const deadline=deadlineMinutes(item);if(deadline===null)return null;
  const plannedRelease=item.workReleased===false&&typeof item.departureReleaseMinute==="number"&&item.departureReleaseMinute>nowMinute?item.departureReleaseMinute:nowMinute;
  return deadline-plannedRelease;
}

/** Approved turnover timing policy: >3h on track, <=3h attention, <=90m at risk, <=30m critical. A future approved late-checkout release compresses the usable turnover window. */
export function workRisk(item:CloudbedsWorkItem,status:TaskStatus,nowMinute=mexicoCityMinuteNow()):CloudbedsWorkRisk{
  if(status==="VERIFIED")return"ON_TRACK";
  const minutes=effectiveTurnoverWindowMinutes(item,nowMinute);if(minutes===null)return"NO_DEADLINE";
  const risk=turnoverArrivalRisk(minutes,false);
  return risk==="NORMAL"?"ON_TRACK":risk==="READY"?"ON_TRACK":risk;
}

export function turnoverUrgencyRank(item:CloudbedsWorkItem,nowMinute=mexicoCityMinuteNow()){
  if(item.priority==="SAME_DAY_ARRIVAL"){
    const risk=workRisk(item,"OPEN",nowMinute);
    return risk==="OVERDUE"?0:risk==="CRITICAL"?1:risk==="AT_RISK"?2:risk==="ATTENTION"?3:4;
  }
  if(item.priority==="UNASSIGNED")return 5;
  return 6;
}
export function compareCloudbedsTurnoverRoute(a:CloudbedsWorkItem,b:CloudbedsWorkItem){const ua=turnoverUrgencyRank(a),ub=turnoverUrgencyRank(b);if(ua!==ub)return ua-ub;const fa=a.floor??99,fb=b.floor??99;if(fa!==fb)return fa-fb;const routeA=a.turnoverRouteOrder??a.houseRoomNumber??999,routeB=b.turnoverRouteOrder??b.houseRoomNumber??999;if(routeA!==routeB)return routeA-routeB;const da=deadlineMinutes(a),db=deadlineMinutes(b);if(da!==null&&db!==null&&da!==db)return da-db;if(da!==null&&db===null)return-1;if(da===null&&db!==null)return 1;const ra=a.houseRoomNumber??999,rb=b.houseRoomNumber??999;if(ra!==rb)return ra-rb;return (a.bedNumber??999)-(b.bedNumber??999);}
export function compareCloudbedsWork(a:CloudbedsWorkItem,b:CloudbedsWorkItem){if(a.kind==="TURNOVER"&&b.kind==="TURNOVER")return compareCloudbedsTurnoverRoute(a,b);const priority=(item:CloudbedsWorkItem)=>item.priority==="SAME_DAY_ARRIVAL"?0:item.priority==="UNASSIGNED"?1:2;const pa=priority(a),pb=priority(b);if(pa!==pb)return pa-pb;const da=deadlineMinutes(a),db=deadlineMinutes(b);if(da!==null&&db!==null&&da!==db)return da-db;if(da!==null&&db===null)return-1;if(da===null&&db!==null)return 1;const fa=a.floor??99,fb=b.floor??99;if(fa!==fb)return fa-fb;const ra=a.houseRoomNumber??999,rb=b.houseRoomNumber??999;if(ra!==rb)return ra-rb;return (a.bedNumber??999)-(b.bedNumber??999);}

export function workLocation(item:CloudbedsWorkItem){const room=item.houseRoomNumber?`Room ${String(item.houseRoomNumber).padStart(2,"0")}`:item.roomName||item.roomID||"Unassigned inventory";const floor=item.floor?`Floor ${item.floor}`:null;const bed=item.bedNumber?`Bed ${item.bedNumber}`:null;return [floor,room,bed].filter(Boolean).join(" · ");}
export function workTitle(item:CloudbedsWorkItem){if(item.houseRoomNumber&&item.houseRoomName)return `${String(item.houseRoomNumber).padStart(2,"0")} · ${item.houseRoomName}${item.bedNumber?` · Bed ${item.bedNumber}`:""}`;return item.roomName||item.roomID||`Reservation ${item.reservationID}`;}
