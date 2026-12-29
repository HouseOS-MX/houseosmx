import type {MaintenanceTicket} from './tools';
import {requirementDeadline,requirementTimestamp} from './requirement-timestamp';

export function isScoredRepair(ticket:MaintenanceTicket):boolean{
 return !ticket.ownerClosure&&['OPEN','DIAGNOSING','ASSIGNED','SUBMITTED'].includes(ticket.status)
   &&['NORMAL','URGENT','CRITICAL'].includes(ticket.severity);
}

/** Normal repairs run for 72 elapsed hours from the original report.
 * A date alone or a relative label such as "Today" cannot establish that instant.
 * Urgent and critical repairs keep their original, property-local SLA. */
export function repairDeadline(ticket:MaintenanceTicket):number|null{
 try{
  if(ticket.severity==='NORMAL'){
   const report=ticket.reportedAt?.trim();
   if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(report))return null;
   return Date.parse(requirementTimestamp(report))+72*60*60*1000;
  }
  if(ticket.severity!=='URGENT'&&ticket.severity!=='CRITICAL')return null;
  const deadline=requirementDeadline(ticket.due,ticket.reportedAt);
  return deadline?Date.parse(deadline):null;
 }catch{return null;}
}
