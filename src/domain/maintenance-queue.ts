import {maintenanceStage} from './maintenance-stage';
import {nextMaintenanceStep} from './maintenance-steps';
import type {MaintenanceTicket} from './tools';

// The queue describes what is left. The saved lifecycle and the log stay unchanged.
export function repairStage(ticket:MaintenanceTicket) {
  if(ticket.status==='CLOSED'||ticket.ownerClosure)return maintenanceStage(ticket);
  if(ticket.status==='VERIFIED')return 'Needs closure';
  if(ticket.status==='SUBMITTED')return ticket.evidence.length?'Needs verification':'Needs evidence';
  if(nextMaintenanceStep(ticket.workSteps)?.status==='BLOCKED')return 'Blocked';
  if(!ticket.assignedPersonId)return 'Unassigned';
  if(!ticket.assignmentDue?.trim()||!ticket.requiredOutcome?.trim())return 'Finish assignment';
  if(nextMaintenanceStep(ticket.workSteps)?.status==='IN_PROGRESS')return 'In progress';
  return 'Assigned';
}

const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'});
const dayMs=86_400_000;
export const maintenanceToday=(now:number)=>localDay.format(now);
export const tomorrowFrom=(day:string)=>new Date(Date.parse(day)+dayMs).toISOString().slice(0,10);

function dateNumber(value?:string) {
  if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
  const time=Date.parse(value);
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time/dayMs:NaN;
}

function reportedDay(value?:string) {
  if(!value||!Number.isFinite(dateNumber(value.slice(0,10))))return NaN;
  if(value.length===10)return dateNumber(value);
  if(!/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i.test(value))return NaN;
  const time=Date.parse(value);
  return Number.isFinite(time)?dateNumber(localDay.format(time)):NaN;
}

const dueLabel=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
export function repairTiming(ticket:MaintenanceTicket,today:string) {
  const now=dateNumber(today);
  const age=now-reportedDay(ticket.reportedAt);
  // A service target ("Within 3 days") and an undated promise ("Friday") are not calendar deadlines.
  const due=ticket.assignmentDue?.trim();
  const day=dateNumber(due);
  const late=now-day;
  return {
    daysOpen:age>=0?age:null,
    daysLate:late>0?late:null,
    due:late===0?'today':late===-1?'tomorrow':Number.isFinite(day)?dueLabel.format(day*dayMs):due,
  };
}
