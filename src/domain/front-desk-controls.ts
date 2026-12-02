import type {GuestCase,UiRole} from "@/domain/types";
import {rolePermissionDraft} from "@/config/access/permissions";
import {commissioningRoomMoveHistory} from '@/domain/commissioning-room-move';
import {roomMovePhysicalReconciled,type PhysicalBlockContext} from './room-move-physical-reconciliation';
import {roomMoveHandledByTurnover} from './room-move-handoff';

export type DepartureUnitLike={roomID:string;roomName:string};
export type DepartureStayLike={reservationID:string;status:string;checkOut:string|null;assignedRooms:DepartureUnitLike[]};
export type DepartureSubjectState="DEPARTED"|"EXTENDED"|"OVERDUE";
export type ReconciledDepartureSubject<T extends DepartureStayLike=DepartureStayLike>={
 key:string;reservationID:string;unitID:string|null;unitName:string|null;state:DepartureSubjectState;departure:T;current:T|null;
};

const dateOnly=(value:string|null)=>value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0]??null;
const afterOperatingDate=(value:string|null,operatingDate:string)=>{const date=dateOnly(value);return Boolean(date&&date>operatingDate);};

/**
 * Reconcile a date-scoped Cloudbeds departure record against what is actually
 * checked in now. The operational subject is the physical stay/unit, not the
 * reservation header: one guest/bed may depart while another bed on the same
 * reservation continues or is extended.
 */
export function reconcileDepartureSubjects<T extends DepartureStayLike>(departures:T[],inHouse:T[],operatingDate:string):ReconciledDepartureSubject<T>[] {
 const currentCheckedIn=inHouse.filter(stay=>["checked_in","in_house","inhouse"].includes(stay.status.toLowerCase().replaceAll("-","_").replaceAll(" ","_")));
 const currentByUnit=new Map<string,T[]>();
 for(const stay of currentCheckedIn)for(const unit of stay.assignedRooms){const rows=currentByUnit.get(unit.roomID)??[];rows.push(stay);currentByUnit.set(unit.roomID,rows);}
 const currentByReservation=new Map<string,T[]>();
 for(const stay of currentCheckedIn){const rows=currentByReservation.get(stay.reservationID)??[];rows.push(stay);currentByReservation.set(stay.reservationID,rows);}
 const out:ReconciledDepartureSubject<T>[]=[];const seen=new Set<string>();
 for(const departure of departures){
  const units=departure.assignedRooms.length?departure.assignedRooms:[null];
  for(const unit of units){
   const key=`${departure.reservationID}:${unit?.roomID??"unassigned"}`;if(seen.has(key))continue;seen.add(key);
   const current=unit
    ?((currentByUnit.get(unit.roomID)??[]).find(stay=>stay.reservationID===departure.reservationID)??(currentByUnit.get(unit.roomID)??[])[0]??null)
    :((currentByReservation.get(departure.reservationID)??[])[0]??null);
   const state:DepartureSubjectState=!current?"DEPARTED":afterOperatingDate(current.checkOut,operatingDate)?"EXTENDED":"OVERDUE";
   out.push({key,reservationID:departure.reservationID,unitID:unit?.roomID??null,unitName:unit?.roomName??null,state,departure,current});
  }
 }
 return out;
}

/** Permission is resolved from the centralized access model, never a local role whitelist. */
export function canVerifyTurnoverBed(role:UiRole){return (rolePermissionDraft[role]||[]).includes("BED_READY_VERIFY");}

/**
 * Bed-discrepancy helpers are state mechanics only. They do not assign severity,
 * deadlines, owners or escalation. Those decisions belong to a published Standard.
 */
export function openBedBlockUnitIds(cases:GuestCase[],current?:PhysicalBlockContext){const ids=new Set<string>();for(const item of cases){if(item.status==="RESOLVED"||commissioningRoomMoveHistory(item)||current&&(roomMovePhysicalReconciled(item,current)||roomMoveHandledByTurnover(item,current)))continue;for(const id of item.blockedUnitIds??[])if(id)ids.add(id);}return ids;}
export function activeBedDiscrepancies(cases:GuestCase[]){return cases.filter(item=>!item.cleaningObstruction&&item.status!=="RESOLVED"&&!commissioningRoomMoveHistory(item)&&(item.blockedUnitIds?.length??0)>0);}
