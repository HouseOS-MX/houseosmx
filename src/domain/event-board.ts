import {occurrenceWork} from '@/domain/weekly-action-dates';
import {eventOwnerRole,type EventRoleSchedule} from './event-role-schedule';
import type {ExtraCheck} from './event-extra-checks';
import type {CalendarEvent,EventDepartmentWork,EventPlan} from './tools';
import {eventLocalBounds,mexicoCityMinute} from './event-day-sheet';

export type Move={id:string;from:string;to:string};
export type Stage='prep'|'flight'|'live'|'after';
export const stages={prep:'Preparation',flight:'Preflight',live:'Live execution',after:'Day After'};
export const captureTeam='Content creators / photographers';
export const briefTeams={
 'Event Lead':'Run of show, team handoffs, host cues, changes, backup plan and escalation contact.',
 'Front Desk':'Invitation, meeting point, inclusions, guest questions and changes.',
 Bar:'Stock, offers, prices, rush periods, last call and alternatives.',
 Security:'Entry, capacity, exits, escalation contact and response to incidents.',
 Service:'Serving times, plate and portion standards, dietary alternatives and verified allergens. Confirm unknowns with the supplier before serving.',
 Operations:'Setup, supplier arrivals, equipment, backup plans and escalation.',
 'Food providers / catering':'Delivery time, menu, portions, plating, service times, confirmed allergens and dietary alternatives.',
 'Table and chair providers':'Quantities, floor plan, delivery, setup, collection and site contact.',
 DJs:'Arrival, sound check, equipment, set times, volume limits and handover.',
 'External waiters':'Arrival, stations, service sequence, dietary requests and supervisor.',
 'External bartenders':'Arrival, stations, menu, service rules, stock, last call and handover.',
 'External cleaning staff':'Arrival, assigned areas, supplies, waste removal and final inspection.',
 [captureTeam]:'Priority shots, timing, guest consent, delivery deadline and file location.',
 'External partners':'Arrival, site rules, deliverables, timing, contacts and contingencies.'
};
export type Team=keyof typeof briefTeams;
export type Stamp={by:string;at:string;note:string};
export type BriefRecord={
 extraChecks?:ExtraCheck[];
 teams?:Partial<Record<Team,Stamp>>;
 instructions?:Partial<Record<Team,Stamp>>;
 decision?:Stamp&{value:'GO'|'NO GO'};
};
export type BriefView={canAccessFiles?:boolean;eventId:string;date:string;revision:number;checks:Record<string,boolean>;record:BriefRecord;canWrite:boolean;hold?:string;schedule?:EventRoleSchedule};
export const briefingLimit=2000;
export function briefingTeam(raw:unknown):Team|undefined{
 if(raw==='Activities')return 'Event Lead';
 return typeof raw==='string'&&Object.hasOwn(briefTeams,raw)?raw as Team:undefined;
}
// Reading a legacy receipt must not change its author, time or confirmation.
export function currentBrief(record:BriefRecord):BriefRecord{
 const saved=record.teams as (BriefRecord['teams'] & {Activities?:Stamp});
 if(!saved?.Activities)return record;
 const {Activities,...teams}=saved;
 return {...record,teams:{'Event Lead':Activities,...teams}};
}
export function eventTeamLabel(department:string){
 return department==='Activities'?'Event Lead':department;
}
export function actionTeam(action:EventDepartmentWork){
 // Older briefs put the lead's work under Operations. Keep the saved
 // department unchanged for standards, recurrence and historical audit.
 if(action.department==='Operations'&&eventOwnerRole(action.owner)==='Event Lead')return 'Event Lead';
 return eventTeamLabel(action.department);
}
// Partner workstreams route the same checklist item to an external briefing.
// Keep the responsible department internal so a planner can edit and save it.
export function partnerWorkstream(action:EventDepartmentWork):Team|undefined{
 const label=action.workstream?.trim();
 return label==='DJs'||label==='External cleaning staff'||label==='External bartenders'?label:undefined;
}
export function actionForTeam(action:EventDepartmentWork,team:string){
 return actionTeam(action)===team||partnerWorkstream(action)===team||action.supportingDepartments?.some(d=>eventTeamLabel(d)===team)||
  (team===captureTeam&&/^(content capture|photography|content creator|photographer)$/i.test(action.workstream?.trim()||''));
}
export const briefingKey='__eventBriefsV1';
export const shiftDay=(date:string,by:number)=>new Date(Date.parse(date+'T12:00Z')+by*86400000).toISOString().slice(0,10);
export const validDay=(day:string)=>typeof day==='string'&&/^20\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&shiftDay(day,0)===day;
export function canMove(e:CalendarEvent,now:string){
 return ['EVENT','ACTIVITY'].includes(e.type)&&!e.briefArchive&&!e.recurrenceArchived&&e.status!=='ARCHIVED'&&
 validDay(e.date)&&(e.date>now.slice(0,10)||(e.date===now.slice(0,10)&&!!eventLocalBounds(e)&&e.date+'T'+e.start>now));
}
// Older briefs had only three stages. Re-group dated follow-ups on read,
// without touching the actual timestamps, IDs, phase, or completion history.
// A 03:00 reset still belongs to the event even though the date has rolled over.
export function dayAfterTime(event:CalendarEvent,at?:string){
 if(!at||!validDay(event.date)||at.slice(0,10)<=event.date||!validDay(at.slice(0,10))||
    !/^T(?:[01]\d|2[0-3]):[0-5]\d$/.test(at.slice(10)))return false;
 const bounds=eventLocalBounds(event);
 return !!bounds&&at>bounds.end&&at>=shiftDay(event.date,1)+'T07:00';
}
export function eventStage(event:CalendarEvent,action:EventDepartmentWork):Stage{
 if((!action.stage||action.stage==='live')&&dayAfterTime(event,action.scheduledAt))return 'after';
 if(action.stage&&Object.hasOwn(stages,action.stage))return action.stage;
 if(action.scheduledAt?.slice(0,10)&&action.scheduledAt.slice(0,10)<event.date||Number(action.daysBefore)>0)return 'prep';
 if(action.phase==='DURING'||action.phase==='AFTER')return 'live';
 if(action.phase==='BEFORE')return 'flight';
 return action.scheduledAt&&action.scheduledAt<event.date+'T'+event.start?'flight':'live';
}
export function openingBlockers(event:CalendarEvent,plan:EventPlan){
 const required=occurrenceWork(event,plan.departmentWork??[]).filter(a=>a.executionRequired!==false);
 return required.filter(a=>{
  const stage=eventStage(event,a);
  return stage!=='after'&&(a.status==='BLOCKED'||(stage!=='live'&&a.status!=='DONE'));
 });
}
export function eventEnded(e:CalendarEvent,now=mexicoCityMinute()){
 const bounds=eventLocalBounds(e);
 return bounds?now>=(e.endDate&&e.endDate>e.date?e.endDate+'T'+e.end:bounds.end):(e.endDate||e.date)<now.slice(0,10);
}
export const checkLabels={details:'Time, place and guest promise',owner:'Lead and escalation contact',brief:'Front Desk briefed','guest-impact':'Guest impact and contingencies',readiness:'Ready to open'};
