import type {ScheduleAssignment,ToolsState,ToolStatus} from "@/domain/tools";
import {canonicalScheduleAssignment,scheduleDraftSummary,validateScheduleCandidate,validateScheduleWeek,weekStartForDate} from "@/domain/schedule-roster";
import {scheduleCoverageForWeek,schedulePropertyId} from "@/domain/schedule-templates";

/** One shared-document write: a failed copy never saves a partial pattern. */
export function appendScheduleAssignments(state:ToolsState,input:Omit<ScheduleAssignment,"id">[],nextId:()=>string):ToolsState {
 if(!input.length)throw new Error("There are no shifts to copy.");
 const created=input.map(row=>({...canonicalScheduleAssignment(row),status:"DRAFT" as const,id:nextId()}));
 const combined=[...state.scheduleAssignments,...created];
 for(const row of created){const errors=validateScheduleCandidate(combined,state.people,weekStartForDate(row.date),row);if(errors.length)throw new Error(errors.map(issue=>issue.message).join("\n"));}
 const affected=new Set(created.map(row=>weekStartForDate(row.date))),publications={...state.schedulePublications};
 for(const weekStart of affected)publications[weekStart]={weekStart,status:"DRAFT"};
 return {...state,scheduleStatus:scheduleDraftSummary(state,affected),scheduleAssignments:combined.map(row=>affected.has(weekStartForDate(row.date))?{...row,status:"DRAFT"}:row),schedulePublications:publications};
}
export function publishScheduleWeek(state:ToolsState,weekStart:string,status:ToolStatus,actor:string):ToolsState {
 if(status==="PUBLISHED"){const result=validateScheduleWeek(state.scheduleAssignments,state.people,weekStart,scheduleCoverageForWeek(state,weekStart));if(result.blockers.length)throw new Error(result.blockers.map(issue=>issue.message).join("\n"));}
 return {...state,scheduleStatus:status,scheduleAssignments:state.scheduleAssignments.map(row=>weekStartForDate(row.date)===weekStart?{...row,status}:row),...(status==="PUBLISHED"?{scheduleTemplateWeeks:state.scheduleTemplateWeeks?.map(snapshot=>snapshot.weekStart===weekStart&&snapshot.propertyId===schedulePropertyId?{...snapshot,published:true}:snapshot)}:{}),schedulePublications:{...state.schedulePublications,[weekStart]:{weekStart,status,publishedAt:status==="PUBLISHED"?new Date().toISOString():undefined,publishedBy:status==="PUBLISHED"?actor:undefined}}};
}
