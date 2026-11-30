import type {ScheduleAssignment,ToolsState,ToolStatus} from "@/domain/tools";
import {canonicalScheduleAssignment,scheduleEditedState,validateScheduleCandidate,validateScheduleWeek,weekStartForDate} from "@/domain/schedule-roster";
import {scheduleCoverageForWeek,schedulePropertyId} from "@/domain/schedule-templates";
import {ensureOperatingWeek,isOperatingWeek} from "@/domain/schedule-responsibilities";
import {operatingScheduleCutover} from "@/config/operations/schedule-responsibilities";
import {matchesOpenCoverage,unacknowledgedScheduleBlockers,type ScheduleOpenCoverage} from './schedule-open-coverage';

/** One shared-document write: a failed copy never saves a partial pattern. */
export function appendScheduleAssignments(state:ToolsState,input:Omit<ScheduleAssignment,"id">[],nextId:()=>string):ToolsState {
 if(!input.length)throw new Error("There are no shifts to copy.");
 const created=input.map(row=>({...canonicalScheduleAssignment(row),status:"DRAFT" as const,id:nextId()}));
 const combined=[...state.scheduleAssignments,...created];
 for(const row of created){const errors=validateScheduleCandidate(combined,state.people,weekStartForDate(row.date),row);if(errors.length)throw new Error(errors.map(issue=>issue.message).join("\n"));}
 return scheduleEditedState(state,combined,new Set(created.map(row=>weekStartForDate(row.date))),created.every(row=>state.scheduleTemplateWeeks?.some(week=>week.weekStart===weekStartForDate(row.date)&&isOperatingWeek(week,state))));
}
export function publishScheduleWeek(state:ToolsState,weekStart:string,status:ToolStatus,actor:string,openCoverage?:ScheduleOpenCoverage):ToolsState {
 if(status==="PUBLISHED"&&weekStart>=operatingScheduleCutover)state=ensureOperatingWeek(state,weekStart);
 if(status==="PUBLISHED"){const result=validateScheduleWeek(state.scheduleAssignments,state.people,weekStart,scheduleCoverageForWeek(state,weekStart));if(openCoverage&&!matchesOpenCoverage(openCoverage,result.issues))throw new Error('Required Open coverage changed. Review the week again.');const blockers=unacknowledgedScheduleBlockers(result.issues,openCoverage);if(blockers.length)throw new Error(blockers.map(issue=>issue.message).join("\n"));}
 return {...state,scheduleStatus:status,scheduleAssignments:state.scheduleAssignments.map(row=>weekStartForDate(row.date)===weekStart?{...row,status}:row),...(status==="PUBLISHED"?{scheduleTemplateWeeks:state.scheduleTemplateWeeks?.map(snapshot=>snapshot.weekStart===weekStart&&snapshot.propertyId===schedulePropertyId?{...snapshot,published:true}:snapshot)}:{}),schedulePublications:{...state.schedulePublications,[weekStart]:{weekStart,status,publishedAt:status==="PUBLISHED"?new Date().toISOString():undefined,publishedBy:status==="PUBLISHED"?actor:undefined,...(status==='PUBLISHED'&&openCoverage?{openCoverage}:{})}}};
}
