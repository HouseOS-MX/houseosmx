import type {CalendarEvent,EventDepartmentWork as Work,StandardTemplateDefinition} from './tools';
import {isWeeklyOccurrence,serviceDates,shiftServiceDate} from './weekly-action-dates';

export type RevisionHistory={calendarEvents:CalendarEvent[];standards?:StandardTemplateDefinition[]};

// A legacy edit of a previously unmapped BEFORE action could leave its new
// live time on the selected calendar night. Require both the actual series
// occurrence and the previous published checklist to prove that exact case.
// A second weekday by itself is never authority to combine two dates.
export function datedRevision(anchors:string[],work:Work[],seriesId?:string,history?:RevisionHistory,
 standard?:StandardTemplateDefinition){
 const [original,selected]=anchors;
 const definition=standard?.activityDefinition;
 if(!seriesId||!definition||!history?.standards||anchors.length!==2||selected<=shiftServiceDate(original,7))return false;
 const events=history.calendarEvents.filter(e=>e.recurrenceSeriesId===seriesId&&e.recurrenceDate===selected);
 const event=events[0];
 if(events.length!==1||event.type!=='ACTIVITY')return false;
 // Once applied, the original series date remains evidence even if that
 // occurrence is later moved or skipped. Its new date is never projected.
 const pinned=(s:StandardTemplateDefinition)=>event.activityStandardId===s.id&&event.activityStandardVersion===s.version;
 let confirmed=!!isWeeklyOccurrence(event)&&event.status==='PUBLISHED'||pinned(standard);
 let changed=work.filter(r=>r.phase==='DURING'&&r.stage!=='after'&&r.executionRequired!==false&&r.scheduledAt?.startsWith(selected));
 if(!changed.length||changed.some(r=>r.stage!=='live'||r.daysBefore||r.scheduledAt!.slice(11)<definition.start||
    definition.end>definition.start&&r.scheduledAt!.slice(11)>definition.end))return false;
 // A later clone can carry the same mixed dates. Follow its action identities
 // back only through consecutive published versions. Never skip a conflict.
 for(let v=standard.version-1;v>0;v--){
  const previous=history.standards.filter(s=>s.status==='PUBLISHED'&&s.version===v&&
   s.activityDefinition?.activityKey===definition.activityKey);
  const prior=previous[0]?.activityDefinition;
  if(previous.length!==1||!prior||prior.sourceEvent?.date)return false;
  const old=prior.departmentWork.filter(r=>r.executionRequired!==false);
  const baseline=serviceDates(prior,old);
  if(!baseline||baseline[0]!==original)return false;
  const matches=changed.map(r=>old.filter(o=>o.id===r.id&&(o.sourceActionId||o.id)===(r.sourceActionId||r.id)));
  if(matches.some(m=>m.length!==1))return false;
  if(baseline.length===1)return confirmed&&matches.every(([r],i)=>r.phase==='BEFORE'&&!r.daysBefore&&
   r.scheduledAt===shiftServiceDate(original,7)+changed[i].scheduledAt!.slice(10));
  if(baseline.length!==2||baseline[1]!==selected||
    matches.some(([r])=>r.phase!=='DURING'||r.stage!=='live'||!r.scheduledAt?.startsWith(selected)))return false;
  confirmed||=pinned(previous[0]);
  changed=matches.map(([r])=>r);
 }
 return false;
}
