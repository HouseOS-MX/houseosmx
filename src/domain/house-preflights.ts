import {programmingCheckKeys} from './frontdesk-programming';
import {bookedBirthdayRows,type BookedBirthday} from './booked-birthdays';
import {BIRTHDAY_CONFIRMATION_MS} from './birthday-source';
import {guestMomentKey,type GuestMomentRecord} from './guest-moments';
import type {TaskInstance} from './types';

export type Preflight={eventId?:string;kind:'ACTIVITY'|'EVENT'|'BIRTHDAY';name:string;ready:boolean;expiresAt?:number};
export type PreflightList={operatingDate:string;calendarDate:string;items:Preflight[];partial:boolean};
type Program={id:string;type:string;title:string;readiness?:string};
export function programPreflights(rows:Program[],checks:Record<string,unknown>|null):Preflight[]{
 return rows.flatMap<Preflight>(row=>{
  if(row.type!=='ACTIVITY'&&row.type!=='EVENT')return [];
  const ready=!!row.id&&programmingCheckKeys.every(key=>checks?.[row.id+':'+key]===true)
   &&(!row.readiness||row.readiness==='UNKNOWN'||row.readiness==='READY');
  return [{eventId:row.id,kind:row.type,name:row.title,ready}];
 }).sort((a,b)=>a.kind.localeCompare(b.kind));
}
export function birthdayReady(guest:BookedBirthday,record:GuestMomentRecord|undefined,tasks:Pick<TaskInstance,'id'|'status'|'verifier'|'verifiedByUserId'>[]){
 if(!record||record.kind!=='BIRTHDAY'||record.celebrationForKey||record.guestID!==guest.guestID||
  record.reservationID!==guest.reservationID||record.birthdayDate!==guest.birthdayDate||
  record.key!==guestMomentKey(guest.reservationID,guest.guestID,guest.guestName)||record.retentionCleanupPending)return false;
 const done=record.completion;
 if(done)return record.status===done.disposition&&done.recognitionRecorded===true&&!!done.completedBy?.trim()&&Number.isFinite(Date.parse(done.completedAt))&&
  (done.disposition==='PREFERS_NO_ATTENTION'?done.preference==='NO_ATTENTION':
   done.disposition==='COMPLETED'&&done.preference==='WANTS_ATTENTION'&&done.mandatoryPlanActionsComplete===true&&!!record.decision);
 const plan=record.decision,ids=plan?.generatedTaskIds;
 return record.status==='AUTHORIZED'&&!!record.executionRequirementId&&!!plan?.work?.length&&!!ids?.length&&
  ids.length===plan.work.length&&new Set(ids).size===ids.length&&ids.every(id=>{
   const matches=tasks.filter(task=>task.id===id);
   return !!id&&matches.length===1&&matches[0].status==='VERIFIED'&&!!(matches[0].verifier?.trim()||matches[0].verifiedByUserId?.trim());
  });
}
export function birthdayPreflights(rows:BookedBirthday[]|undefined,date:string,failed=false,now=Date.now()):Preflight[]{
 return bookedBirthdayRows(rows,date,now,failed).filter(g=>g.birthdayDate===date).map(g=>({
  kind:'BIRTHDAY',name:g.guestName,expiresAt:Date.parse(g.confirmedAt)+BIRTHDAY_CONFIRMATION_MS,
  ready:g.phase==='CURRENT'&&g.preflightReady===true&&g.checkIn<=date&&g.checkOut>=date
 }));
}
