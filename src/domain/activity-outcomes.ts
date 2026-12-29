import {validDay,type BriefRecord} from './event-board';
import {eventDebriefComplete} from './event-closeout';
import {buildEventDaySheet,mexicoCityMinute} from './event-day-sheet';
import {hasPendingExtraChecks} from './event-extra-checks';
import {eventPerformanceRows} from './event-performance';
import type {CalendarEvent,EventPlan} from './tools';

export type ActivityOutcomes={
 participants:number|null;
 participationRatePct:number|null;
 decision:'GO'|'NO GO'|null;
 decisionAt:string|null;
 beforeStart:boolean|null;
 execution:{done:number;total:number;blocked:number}|null;
 debrief:{worked:string;improve:string;surprised:string;nextChange:string;improvementOwner:string;complete:boolean}|null;
};

type LeadDecision=Pick<ActivityOutcomes,'decision'|'decisionAt'|'beforeStart'>;
const unconfirmed:LeadDecision={decision:null,decisionAt:null,beforeStart:null};

// The lead decision and the Front Desk readiness receipt are different records.
// A missing lead decision cannot establish a missed scorecard check.
function leadDecision(event:CalendarEvent,brief?:BriefRecord):LeadDecision{
 const stamp=brief?.decision;
 if(!stamp||!['GO','NO GO'].includes(stamp.value)||typeof stamp.at!=='string'||
   !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(stamp.at)||
   !validDay(stamp.at.slice(0,10))||!Number.isFinite(Date.parse(stamp.at)))return unconfirmed;
 const at=new Date(stamp.at),local=mexicoCityMinute(at);
 // The board permits a hold before event day, whereas a GO must belong to
 // this local event date and cannot survive reopening an extra check.
 if(stamp.value==='GO'&&(local.slice(0,10)!==event.date||
   brief?.extraChecks!==undefined&&(!Array.isArray(brief.extraChecks)||brief.extraChecks.some(c=>!c)||hasPendingExtraChecks(brief))))return unconfirmed;
 const timed=/^([01]\d|2[0-3]):[0-5]\d$/.test(event.start);
 return {decision:stamp.value,decisionAt:at.toISOString(),beforeStart:timed?local<event.date+'T'+event.start:null};
}

function daySheet(event:CalendarEvent,plan:EventPlan):ActivityOutcomes['execution']{
 if(!Array.isArray(plan.departmentWork)||plan.departmentWork.some(row=>!row))return null;
 const required=plan.departmentWork.filter(row=>row.executionRequired!==false);
 if(!required.length||required.some(row=>!row.id||!['DONE','OPEN','BLOCKED'].includes(row.status)||
   row.dependencyIds!==undefined&&!Array.isArray(row.dependencyIds))||
   new Set(required.map(row=>row.id)).size!==required.length)return null;
 // The reference time affects upcoming/overdue labels only. Count blocked
 // dependencies and unscheduled rows exactly as Event Command does.
 const sheet=buildEventDaySheet(event,plan,new Date(event.date+'T12:00Z'));
 const rows=[...sheet.rows,...sheet.unscheduled];
 return {done:rows.filter(r=>r.presentationState==='COMPLETED').length,total:rows.length,
   blocked:rows.filter(r=>r.presentationState==='BLOCKED').length};
}

const text=(value?:string)=>typeof value==='string'?value.trim():'';
function debrief(plan:EventPlan):ActivityOutcomes['debrief']{
 const d=plan.debrief;
 // Match Learning and the Business Plan for "filed". A notes-only debrief
 // counts as filed even though its private notes stay inside Event Command.
 if(!d||![d.worked,d.improve,d.surprised,d.nextChange,d.notes].some(text))return null;
 const fields={worked:text(d.worked),improve:text(d.improve),surprised:text(d.surprised),
   nextChange:text(d.nextChange),improvementOwner:text(d.improvementOwner)};
 return {...fields,complete:eventDebriefComplete({...fields,standardRevisionNeeded:d.standardRevisionNeeded,
   standardRevision:text(d.standardRevision)})};
}

/** The caller must select the dated briefing by this occurrence's ID in its
 * own programming scope. Never carry over a prior run or same-title plan. */
export function activityOutcomes(event:CalendarEvent,plan:EventPlan|undefined,brief:BriefRecord|undefined):ActivityOutcomes{
 const empty={participants:null,participationRatePct:null,execution:null,debrief:null};
 if(!event.id||!validDay(event.date)||!['ACTIVITY','EVENT'].includes(event.type)||event.status!=='PUBLISHED'||
   event.briefArchive||event.recurrenceArchived)return {...empty,...unconfirmed};
 const decision=leadDecision(event,brief);
 if(!plan||plan.eventId!==event.id||plan.status==='ARCHIVED')return {...empty,...decision};
 const [{participants,participationRatePct}]=eventPerformanceRows([event],[plan]);
 return {participants,participationRatePct,...decision,execution:daySheet(event,plan),debrief:debrief(plan)};
}
