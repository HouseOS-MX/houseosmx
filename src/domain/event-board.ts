import type {CalendarEvent,EventDepartmentWork,EventPlan} from './tools';
import {eventLocalBounds,mexicoCityMinute} from './event-day-sheet';

export type Move={id:string;from:string;to:string};
export type Stage='prep'|'flight'|'live';
export const stages={prep:'Preparation',flight:'Preflight',live:'Live execution'};
export const briefTeams={
 'Front Desk':'Invitation, meeting point, inclusions, guest questions and changes.',
 Bar:'Stock, offers, prices, rush periods, last call and alternatives.',
 Security:'Entry, capacity, exits, escalation contact and response to incidents.',
 Service:'Serving times, plate and portion standards, dietary alternatives and verified allergens. Confirm unknowns with the supplier before serving.',
 Activities:'Guest welcome, host cues, entertainment and handoffs.',
 Operations:'Setup, supplier arrivals, equipment, backup plans and escalation.',
 'External partners':'Arrival, site rules, deliverables, timing, contacts and contingencies.'
};
export type Team=keyof typeof briefTeams;
export type Stamp={by:string;at:string;note:string};
export type BriefRecord={teams?:Partial<Record<Team,Stamp>>;decision?:Stamp&{value:'GO'|'NO GO'}};
export type BriefView={eventId:string;date:string;revision:number;checks:Record<string,boolean>;record:BriefRecord;canWrite:boolean;hold?:string};
export const briefingKey='__eventBriefsV1';
export const shiftDay=(date:string,by:number)=>new Date(Date.parse(date+'T12:00Z')+by*86400000).toISOString().slice(0,10);
export const validDay=(day:string)=>typeof day==='string'&&/^20\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&shiftDay(day,0)===day;
export function canMove(e:CalendarEvent,now:string){
 return ['EVENT','ACTIVITY'].includes(e.type)&&!e.briefArchive&&!e.recurrenceArchived&&e.status!=='ARCHIVED'&&
 validDay(e.date)&&(e.date>now.slice(0,10)||(e.date===now.slice(0,10)&&!!eventLocalBounds(e)&&e.date+'T'+e.start>now));
}
export function eventStage(event:CalendarEvent,action:EventDepartmentWork):Stage{
 if(action.stage&&Object.hasOwn(stages,action.stage))return action.stage;
 if(action.scheduledAt?.slice(0,10)&&action.scheduledAt.slice(0,10)<event.date||Number(action.daysBefore)>0)return 'prep';
 if(action.phase==='DURING'||action.phase==='AFTER')return 'live';
 if(action.phase==='BEFORE')return 'flight';
 return action.scheduledAt&&action.scheduledAt<event.date+'T'+event.start?'flight':'live';
}
export function openingBlockers(event:CalendarEvent,plan:EventPlan){
 const required=(plan.departmentWork??[]).filter(a=>a.executionRequired!==false);
 return required.filter(a=>a.status==='BLOCKED'||(eventStage(event,a)!=='live'&&a.status!=='DONE'));
}
export function eventEnded(e:CalendarEvent,now=mexicoCityMinute()){
 const bounds=eventLocalBounds(e);
 return bounds?now>=(e.endDate&&e.endDate>e.date?e.endDate+'T'+e.end:bounds.end):(e.endDate||e.date)<now.slice(0,10);
}
export const checkLabels={details:'Time, place and guest promise',owner:'Lead and escalation contact',brief:'Front Desk briefed','guest-impact':'Guest impact and contingencies',readiness:'Ready to open'};
