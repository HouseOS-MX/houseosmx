import type {CloudbedsStay} from "@/server/cloudbeds";
import {reconcileDepartureSubjects} from "@/domain/front-desk-controls";

export type LateCheckoutOverride={checkoutMinute?:number};
export type AssignmentUnit={roomID:string;roomName:string};
export type AssignmentRecord={reservationID:string;guestName:string;units:AssignmentUnit[];observedAt:string};
export type RoomMoveSignal={reservationID:string;guestName:string;oldUnit:AssignmentUnit;newUnits:AssignmentUnit[]};
export type ClosingReconciliationRecord={date:string;cloudbedsCardTotal:number;terminalTotal:number;expectedCash:number;countedCash:number;submittedAt:string;submittedBy:string};

const dateOnly=(value:string|null)=>value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0]??null;
const status=(value:string)=>value.trim().toLowerCase();
const cancelled=new Set(["cancelled","canceled"]);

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
      // A unit reassigned to another currently checked-in reservation is occupied,
      // not a vacant turnover subject. Do not fabricate Cleaning work for it.
      if(occupiedNow.has(oldUnit.roomID))continue;
      out.push({reservationID,guestName:next.guestName,oldUnit,newUnits:added});
    }
  }
  return out;
}

export function closingVariance(record:ClosingReconciliationRecord){
  const cardVariance=Math.round((record.terminalTotal-record.cloudbedsCardTotal)*100)/100;
  const cashVariance=Math.round((record.countedCash-record.expectedCash)*100)/100;
  return{cardVariance,cashVariance,reconciled:cardVariance===0&&cashVariance===0};
}
