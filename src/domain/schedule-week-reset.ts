import type {ToolsState} from './tools';
import {monday,scheduleWeekDates,validateScheduleWeek,weekStartForDate} from './schedule-roster';
import {ensureOperatingWeek,operatingWeek} from './schedule-responsibilities';
import {operatingScheduleCutover} from '@/config/operations/schedule-responsibilities';
import {scheduleCoverageForWeek,schedulePropertyId} from './schedule-templates';
export const propertyToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function draftWeekDenial(state:ToolsState,week:string,today=propertyToday()):string|null{
 if(weekStartForDate(week)!==week||!scheduleWeekDates(week).length||week<monday(new Date(`${today}T18:00:00Z`))||week<operatingScheduleCutover)return 'Historical schedules are protected. Choose a current or future draft week.';
 const rows=state.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week),snapshot=operatingWeek(state,week);
 if(snapshot.published||state.schedulePublications?.[week]?.status==='PUBLISHED'||rows.some(row=>row.status==='PUBLISHED'))return 'Published work requires a separately governed amendment or unpublish workflow. Bulk clear is unavailable.';
 if(state.schedulePublications?.[week]&&state.schedulePublications[week].status!=='DRAFT'||rows.some(row=>row.status!=='DRAFT'||row.date<today))return 'This week contains protected historical or non-draft work. Bulk clear is unavailable.';
 return null;
}
export function scheduleWeekSnapshot(state:ToolsState,week:string){return {assignments:state.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week),publication:state.schedulePublications?.[week]??null,definition:operatingWeek(state,week)};}
export function clearWeekPreview(state:ToolsState,week:string){
 const rows=state.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week),snapshot=operatingWeek(state,week);
 const empty={...state,scheduleAssignments:state.scheduleAssignments.filter(row=>weekStartForDate(row.date)!==week),scheduleTemplateWeeks:[snapshot]};
 return {propertyId:schedulePropertyId,property:'Apapacho',from:week,to:scheduleWeekDates(week)[6],assignments:rows.length,departments:[...new Set(rows.map(row=>row.function))],coverageGaps:validateScheduleWeek(empty.scheduleAssignments,empty.people,week,scheduleCoverageForWeek(empty,week)).issues.filter(issue=>issue.kind==='COVERAGE').map(issue=>issue.message),denial:draftWeekDenial(state,week)};
}
export function cleanScheduleWeek(state:ToolsState,week:string,mode:'NEW'|'CLEAR'):ToolsState{
 const denial=draftWeekDenial(state,week);if(denial)throw Error(denial);
 if(mode==='NEW'&&state.scheduleAssignments.some(row=>weekStartForDate(row.date)===week))throw Error('This week already has assignments. Use Clear This Week and review its confirmation first.');
 const configured=mode==='NEW'?ensureOperatingWeek(state,week):state;
 return {...configured,scheduleAssignments:configured.scheduleAssignments.filter(row=>weekStartForDate(row.date)!==week),schedulePublications:{...configured.schedulePublications,[week]:{weekStart:week,status:'DRAFT'}}};
}
