import type {GuestCase,UiRole} from "@/domain/types";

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
 const currentCheckedIn=inHouse.filter(stay=>stay.status.toLowerCase()==="checked_in");
 const currentByUnit=new Map<string,T[]>();
 for(const stay of currentCheckedIn)for(const unit of stay.assignedRooms){const rows=currentByUnit.get(unit.roomID)??[];rows.push(stay);currentByUnit.set(unit.roomID,rows);}
 const currentByReservation=new Map<string,T[]>();
 for(const stay of currentCheckedIn){const rows=currentByReservation.get(stay.reservationID)??[];rows.push(stay);currentByReservation.set(stay.reservationID,rows);}
 const out:ReconciledDepartureSubject<T>[]=[];const seen=new Set<string>();
 for(const departure of departures){
  const units=departure.assignedRooms.length?departure.assignedRooms:[null];
  for(const unit of units){
   const key=`${departure.reservationID}:${unit?.roomID??"unassigned"}`;if(seen.has(key))continue;seen.add(key);
   const unitCandidates=unit?currentByUnit.get(unit.roomID)??[]:[];
   const reservationCandidates=currentByReservation.get(departure.reservationID)??[];
   const current=(unitCandidates.find(stay=>stay.reservationID===departure.reservationID)??unitCandidates[0]??reservationCandidates[0]??null);
   const state:DepartureSubjectState=!current?"DEPARTED":afterOperatingDate(current.checkOut,operatingDate)?"EXTENDED":"OVERDUE";
   out.push({key,reservationID:departure.reservationID,unitID:unit?.roomID??null,unitName:unit?.roomName??null,state,departure,current});
  }
 }
 return out;
}

/** @deprecated Legacy 3.11 UI timing. Do not use this to create new operational policy. */
export type LateCheckoutStage="BEFORE_CHECKOUT"|"OVERDUE"|"BELONGINGS_DUE"|"EXTRA_NIGHT_DUE";
/** @deprecated Legacy 3.11 UI timing. Do not use this to create new operational policy. */
export type LateCheckoutSchedule={checkoutMinute:number;belongingsMinute:number;extraNightMinute:number};
/** @deprecated Timing will move to an explicitly published Standard. */
export function lateCheckoutSchedule(checkoutMinute=11*60):LateCheckoutSchedule{return{checkoutMinute,belongingsMinute:checkoutMinute+60,extraNightMinute:checkoutMinute+150};}
/** @deprecated Timing will move to an explicitly published Standard. */
export function lateCheckoutStage(nowMinute:number,checkoutMinute=11*60):LateCheckoutStage{const schedule=lateCheckoutSchedule(checkoutMinute);if(nowMinute<schedule.checkoutMinute)return"BEFORE_CHECKOUT";if(nowMinute<schedule.belongingsMinute)return"OVERDUE";if(nowMinute<schedule.extraNightMinute)return"BELONGINGS_DUE";return"EXTRA_NIGHT_DUE";}
export function lateCheckoutStageLabel(stage:LateCheckoutStage){return stage==="BEFORE_CHECKOUT"?"Checkout not due":stage==="OVERDUE"?"Checkout overdue":stage==="BELONGINGS_DUE"?"Belongings action due":"Extra-night action due";}

export function canVerifyTurnoverBed(role:UiRole){return role==="Reception"||role==="Front Desk Lead"||role==="Operations Manager"||role==="General Manager"||role==="Owner";}
export function openBedBlockUnitIds(cases:GuestCase[]){const ids=new Set<string>();for(const item of cases){if(item.status==="RESOLVED")continue;for(const id of item.blockedUnitIds??[])if(id)ids.add(id);}return ids;}
export function activeBedDiscrepancies(cases:GuestCase[]){return cases.filter(item=>item.status!=="RESOLVED"&&(item.blockedUnitIds?.length??0)>0);}
