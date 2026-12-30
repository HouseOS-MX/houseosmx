import type {CalendarEvent,EventDepartmentWork,EventPlan,ToolsState} from '@/domain/tools';
import {eventActionKey,occurrenceActionFromApproved,pinnedActivityStandard} from '@/domain/event-action-readiness';
import {sameEventResults} from '@/domain/event-results-draft';

export async function restoreApprovedAction(event:CalendarEvent,canonical:EventPlan,source:EventDepartmentWork,
  readToolsConfirmed:()=>Promise<{state:ToolsState}>,refreshToolsConfirmed:()=>Promise<void>){
  const restored=occurrenceActionFromApproved(event.id,source);
  if(event.type==='ACTIVITY'&&event.recurrenceSeriesId){
   const [{state},{appliedActivityPlan}]=await Promise.all([readToolsConfirmed(),import('@/domain/activity-recurrence')]);
   const standard=pinnedActivityStandard(state,canonical),current=state.calendarEvents.find(row=>row.id===event.id);
   if(!standard||!sameEventResults(current,event)||!standard.activityDefinition?.departmentWork.some(row=>sameEventResults(row,source)))
    throw Error('The dated activity or its approved checklist changed. Refresh before restoring this action.');
   // Derive only the missing deadline and its occurrence dependency IDs.
   // Preserve the raw planning baseline and all other rows for the save.
   const matches=appliedActivityPlan(state,event,standard,canonical).departmentWork?.filter(row=>eventActionKey(row)===eventActionKey(source));
   if(matches?.length!==1)throw Error('The dated action could not be uniquely identified.');
   if(matches[0].scheduledAt)restored.scheduledAt=matches[0].scheduledAt;
   if(matches[0].dependencyIds)restored.dependencyIds=matches[0].dependencyIds;
  }else await refreshToolsConfirmed();
  return restored;
}
