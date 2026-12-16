import type {ToolsState} from './tools';
import {responsibilityHistory,type ScheduleResponsibilityDefinition} from './schedule-responsibility-definitions';
import {assignResponsibility,ensureOperatingWeek,isOperatingWeek,responsibilityAppliesOnDate,responsibilityAssignments} from './schedule-responsibilities';
import {scheduleWeekDates,validateScheduleCandidate,weekStartForDate} from './schedule-roster';
import {regularSlotDay,personEligibleForSlot,templateEqual,templateWeekFor} from './schedule-templates';
import {scheduleWeekSnapshot} from './schedule-week-reset';
export type RecurringStaffingCommand={week:string;responsibilityId:string;expectedDefinition:ScheduleResponsibilityDefinition;expectedWeek:ReturnType<typeof scheduleWeekSnapshot>};
export function recurringStaffingDefinition(state:ToolsState,week:string,id:string){
 let found:ScheduleResponsibilityDefinition|undefined;
 for(const row of responsibilityHistory(state))if(row.responsibilityId===id&&!row.oneDay&&row.effectiveFrom<=week)found=row;
 return found;
}
/** One explicit requested week, no screen-read writes, horizon or publication. */
export function applyRecurringStaffing(state:ToolsState,week:string,id:string,nextId:()=>string):ToolsState{
 if(weekStartForDate(week)!==week||!scheduleWeekDates(week).length)throw Error('Choose one valid Monday week.');
 const definition=recurringStaffingDefinition(state,week,id);
 if(!definition?.active||definition.propertyId!=='8335835769864192'||definition.slot.department!=='Management'||!definition.recurringPersonId)throw Error('No effective saved repeating Management assignment for this week.');
 const prior=templateWeekFor(state,week);if(prior&&!isOperatingWeek(prior,state))throw Error('Saved week definitions differ. Review before applying repeating staffing.');
 let next=ensureOperatingWeek(state,week);const snapshot=templateWeekFor(next,week)!,slot=snapshot.slots.find(s=>s.id===id);
 if(!slot||!templateEqual(slot,definition.slot)||slot.headcount!==1)throw Error('The selected week no longer matches the saved Management position.');
 const people=state.people.filter(p=>p.id===definition.recurringPersonId);
 if(people.length!==1||!personEligibleForSlot(people[0],slot))throw Error('Repeating Person is no longer active and eligible.');
 for(const date of scheduleWeekDates(week).filter(date=>regularSlotDay(slot,date)&&responsibilityAppliesOnDate(snapshot,slot,date))){
  const existing=responsibilityAssignments(next,snapshot,slot,date);
  if(existing.length){if(existing.length!==1||existing[0].personId!==people[0].id||existing[0].status==='ARCHIVED')throw Error(`Existing staffing conflicts on ${date}. Nothing was overwritten.`);const issues=validateScheduleCandidate(next.scheduleAssignments,next.people,week,existing[0]);if(issues.length)throw Error(issues[0].message);continue;}
  next=assignResponsibility(next,week,id,date,people[0].id,nextId);
 }
 return next;
}
export function previewRecurringStaffing(state:ToolsState,week:string,id:string){
 let serial=0;const previewId=()=>{let candidate:string;do{candidate=`PREVIEW-${id}-${week}-${++serial}`;}while(state.scheduleAssignments.some(r=>r.id===candidate));return candidate;};
 const next=applyRecurringStaffing(state,week,id,previewId),definition=recurringStaffingDefinition(state,week,id)!;
 const dates=new Set(scheduleWeekDates(week)),rows=next.scheduleAssignments.filter(r=>dates.has(r.date)&&r.templateSlotId===id);
 return {command:{week,responsibilityId:id,expectedDefinition:structuredClone(definition),expectedWeek:scheduleWeekSnapshot(state,week)} satisfies RecurringStaffingCommand,
  rows,additions:rows.filter(r=>!state.scheduleAssignments.some(old=>old.id===r.id)).length,person:state.people.find(p=>p.id===definition.recurringPersonId)!};
}
