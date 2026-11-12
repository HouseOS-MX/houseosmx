import {HOUSE_TIME_ZONE,operatingDateFor} from './operating-day';

export function housekeepingCalendarDate(at=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:HOUSE_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at);
 const get=(key:string)=>parts.find(p=>p.type===key)?.value;
 return `${get('year')}-${get('month')}-${get('day')}`;
}
/** Inspect retained raw proof, not normalizeOperatingModeState's DEVELOPMENT fallback. */
export function confirmedPrelaunchMode(value:unknown,propertyId:string,revision:number){
 if(!value||typeof value!=='object'||Array.isArray(value)||!Number.isSafeInteger(revision)||revision<1)return false;
 const row=value as Record<string,unknown>;
 if(row.propertyId!==propertyId||row.mode!=='DEVELOPMENT'||row.goLiveAt!=null&&row.goLiveAt!==''||!Array.isArray(row.history))return false;
 return row.history.every(entry=>{
  if(!entry||typeof entry!=='object'||Array.isArray(entry))return false;
  const h=entry as Record<string,unknown>;
  return (h.from===null||['DEVELOPMENT','PILOT'].includes(String(h.from)))&&['DEVELOPMENT','PILOT'].includes(String(h.to));
 });
}
export function housekeepingWorkDateAllowed(date:string,houseDate:string,prelaunch:boolean,at=new Date()){
 if(!Number.isFinite(at.getTime())||houseDate!==operatingDateFor(at))return false;
 return date===(prelaunch?housekeepingCalendarDate(at):houseDate);
}
/** Existing Front Desk actions follow their exact canonical queue, including pre07 continuity. */
export function canonicalHousekeepingActionDateAllowed(date:string,at=new Date()){
 return Number.isFinite(at.getTime())&&(date===housekeepingCalendarDate(at)||date===operatingDateFor(at));
}
