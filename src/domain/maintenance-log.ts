import type {MaintenanceTicket} from './tools';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';

export const canReadMaintenanceLog=(profile?:AccessProfile|null)=>!!profile&&
  hasPermission(profile,'TOOLS_REPORTS')&&hasPermission(profile,'REPORT_MAINTENANCE_VIEW')&&
  hasPermission(profile,'MAINTENANCE_VIEW');

export const routes={IN_HOUSE:'In-house',ESCALATE:'Escalate'} as const;
export type RepairRoute=keyof typeof routes;
export const isClosed=(t:MaintenanceTicket)=>Boolean(t.ownerClosure||t.status==='CLOSED');
export const routeLabel=(t:MaintenanceTicket)=>t.repairRoute?routes[t.repairRoute]:
  isClosed(t)||t.status==='VERIFIED'?'Not recorded':'Needs decision';
export const statusLabel=(t:MaintenanceTicket)=>t.status==='CLOSED'?'Verified and closed':
  t.ownerClosure?'Closed without verification':({
    OPEN:'Open',DIAGNOSING:'Diagnosing',ASSIGNED:'Assigned',SUBMITTED:'Awaiting verification',VERIFIED:'Verified'
  })[t.status];
const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'});
export function reportDay(value?:string){
  if(!value||!Number.isFinite(Date.parse(value)))return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(value)?value:localDay.format(new Date(value));
}
export type LogFilter={from:string;to:string;status:'ALL'|'OPEN'|'CLOSED';route:'ALL'|RepairRoute|'NONE'};
export function selectRepairs(tickets:MaintenanceTicket[],filter:LogFilter){
  return tickets.map(ticket=>({ticket,day:reportDay(ticket.reportedAt)}))
    .filter(({ticket,day})=>
      (!filter.from||day>=filter.from)&&(!filter.to||!!day&&day<=filter.to)&&
      (filter.status==='ALL'||isClosed(ticket)===(filter.status==='CLOSED'))&&
      (filter.route==='ALL'||(ticket.repairRoute??'NONE')===filter.route))
    .sort((a,b)=>b.day.localeCompare(a.day)||b.ticket.reportedAt?.localeCompare(a.ticket.reportedAt));
}
function cell(value?:string){
  const raw=value||'';
  const safe=/^[\s\u0000-\u001f]*[=+@-]/.test(raw)?"'"+raw:raw;
  return '"'+safe.replaceAll('"','""')+'"';
}
export function maintenanceCsv(rows:ReturnType<typeof selectRepairs>){
  return [
    ['Ticket','Reported (CDMX)','Location','What needs fixing','Handling','Priority','Current status','Assigned to','Due commitment','Service target','Required outcome','Details','Work recorded','Verification','Closed (CDMX)'],
    ...rows.map(({ticket:t,day})=>[t.id,day,t.area,t.title,routeLabel(t),t.severity,statusLabel(t),t.assignedPersonName,
      t.assignmentDue,t.due,t.requiredOutcome,t.detail!==t.title?t.detail:'',t.evidence.join(' / '),t.verification,reportDay(t.closedAt??t.ownerClosure?.at)])
  ].map(row=>row.map(cell).join(',')).join('\r\n');
}
