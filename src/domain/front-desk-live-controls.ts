import type {CloudbedsStay} from "@/server/cloudbeds";
import {reconcileDepartureSubjects} from "@/domain/front-desk-controls";
import type {CloudbedsEvidence} from "@/domain/cloudbeds-work";

export type LateCheckoutOverride={checkoutMinute?:number};
export type AssignmentUnit={roomID:string;roomName:string};
export type AssignmentRecord={reservationID:string;guestName:string;units:AssignmentUnit[];observedAt:string};
export type RoomMoveSignal={reservationID:string;guestName:string;oldUnit:AssignmentUnit;newUnits:AssignmentUnit[]};
export type ClosingSourceStatus="LIVE"|"AUTH_REQUIRED"|"UNAVAILABLE";
export type ClosingControlStatus="VARIANCE_OPEN"|"RECONCILED_PENDING_VERIFICATION";
export type ClosingReconciliationRecord={
  date:string;
  cloudbedsCardTotal:number;
  terminalTotal:number;
  expectedCash:number;
  countedCash:number;
  submittedAt:string;
  submittedBy:string;
  currency?:string;
  sourceStatus?:ClosingSourceStatus;
  sourceFetchedAt?:string;
  sourceMessage?:string;
  evidence?:CloudbedsEvidence[];
  controlStatus?:ClosingControlStatus;
  submissionId?:string;
};

const dateOnly=(value:string|null)=>value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0]??null;
const status=(value:string)=>value.trim().toLowerCase();
const cancelled=new Set(["cancelled","canceled"]);
const finite=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)?value:null;
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():null;
const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;

export function lateCheckoutSignals(input:{departures:CloudbedsStay[];inHouse:CloudbedsStay[];operatingDate:string;nowMinute:number;normalCheckoutMinute:number;overrides?:Record<string,LateCheckoutOverride>}){
  return reconcileDepartureSubjects(input.departures,input.inHouse,input.operatingDate).filter(subject=>{
    if(subject.state!=="OVERDUE")return false;
    const approved=input.overrides?.[subject.reservationID]?.checkoutMinute;
    const effective=typeof approved==="number"&&Number.isFinite(approved)?Math.max(input.normalCheckoutMinute,approved):input.normalCheckoutMinute;
    return input.nowMinute>=effective;
  });
}

export function isNoShowSignal(stay:CloudbedsStay,operatingDate:string){
  const current=status(stay.status);
  if(cancelled.has(current)||current==="checked_in"||current==="checked_out")return false;
  if(current==="no_show"||current==="no-show"||current==="noshow")return true;
  const checkIn=dateOnly(stay.checkIn);
  return Boolean(checkIn&&checkIn<operatingDate);
}

export function currentAssignments(inHouse:CloudbedsStay[],observedAt:string){
  const rows:Record<string,AssignmentRecord>={};
  for(const stay of inHouse){
    if(status(stay.status)!=="checked_in")continue;
    const units=stay.assignedRooms.map(unit=>({roomID:unit.roomID,roomName:unit.roomName})).sort((a,b)=>a.roomID.localeCompare(b.roomID));
    rows[stay.reservationID]={reservationID:stay.reservationID,guestName:stay.guestName,units,observedAt};
  }
  return rows;
}

export function detectRoomMoves(previous:Record<string,AssignmentRecord>,current:Record<string,AssignmentRecord>){
  const occupiedNow=new Set(Object.values(current).flatMap(row=>row.units.map(unit=>unit.roomID)));
  const out:RoomMoveSignal[]=[];
  for(const [reservationID,next] of Object.entries(current)){
    const prior=previous[reservationID];if(!prior)continue;
    const nextIds=new Set(next.units.map(unit=>unit.roomID));
    const priorIds=new Set(prior.units.map(unit=>unit.roomID));
    const removed=prior.units.filter(unit=>!nextIds.has(unit.roomID));
    const added=next.units.filter(unit=>!priorIds.has(unit.roomID));
    if(!removed.length||!added.length)continue;
    for(const oldUnit of removed){
      if(occupiedNow.has(oldUnit.roomID))continue;
      out.push({reservationID,guestName:next.guestName,oldUnit,newUnits:added});
    }
  }
  return out;
}

export function closingVariance(record:Pick<ClosingReconciliationRecord,"cloudbedsCardTotal"|"terminalTotal"|"expectedCash"|"countedCash">){
  const cardVariance=Math.round((record.terminalTotal-record.cloudbedsCardTotal)*100)/100;
  const cashVariance=Math.round((record.countedCash-record.expectedCash)*100)/100;
  return{cardVariance,cashVariance,reconciled:cardVariance===0&&cashVariance===0};
}

export function closingControlStatus(record:Pick<ClosingReconciliationRecord,"cloudbedsCardTotal"|"terminalTotal"|"expectedCash"|"countedCash">):ClosingControlStatus{return closingVariance(record).reconciled?"RECONCILED_PENDING_VERIFICATION":"VARIANCE_OPEN";}

export function normalizeClosingReconciliationRecord(value:unknown):ClosingReconciliationRecord|null{
  const row=record(value);if(!row)return null;
  const cloudbedsCardTotal=finite(row.cloudbedsCardTotal),terminalTotal=finite(row.terminalTotal),expectedCash=finite(row.expectedCash),countedCash=finite(row.countedCash);
  const date=text(row.date),submittedAt=text(row.submittedAt),submittedBy=text(row.submittedBy);
  if(cloudbedsCardTotal===null||terminalTotal===null||expectedCash===null||countedCash===null||!date||!submittedAt||!submittedBy)return null;
  const evidence=Array.isArray(row.evidence)?row.evidence.filter(item=>{const r=record(item);return Boolean(r&&text(r.id)&&text(r.name)&&text(r.path));}) as CloudbedsEvidence[]:[];
  const sourceStatus:ClosingSourceStatus|undefined=row.sourceStatus==="LIVE"||row.sourceStatus==="AUTH_REQUIRED"||row.sourceStatus==="UNAVAILABLE"?row.sourceStatus as ClosingSourceStatus:undefined;
  const base={date,cloudbedsCardTotal,terminalTotal,expectedCash,countedCash,submittedAt,submittedBy,currency:text(row.currency)||undefined,sourceStatus,sourceFetchedAt:text(row.sourceFetchedAt)||undefined,sourceMessage:text(row.sourceMessage)||undefined,evidence,submissionId:text(row.submissionId)||undefined};
  return{...base,controlStatus:closingControlStatus(base)};
}
