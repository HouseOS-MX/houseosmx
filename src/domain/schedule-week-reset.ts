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
export function scheduleWeekSnapshot(state:ToolsState,week:string){return {propertyDate:propertyToday(),assignments:state.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week),publication:state.schedulePublications?.[week]??null,definition:operatingWeek(state,week)};}
const clearableWeekRows=(state:ToolsState,week:string,today:string)=>state.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week&&row.date>=today&&['DRAFT','PUBLISHED'].includes(row.status));
function clearWeekDenial(state:ToolsState,week:string,today:string):string|null{
 if(weekStartForDate(week)!==week||!scheduleWeekDates(week).length||week<monday(new Date(`${today}T18:00:00Z`))||week<operatingScheduleCutover)return 'Historical schedules are protected. Choose a current or future week.';
 const publication=state.schedulePublications?.[week];
 return publication&&!['DRAFT','PUBLISHED'].includes(publication.status)?'This week has a protected publication status. Bulk clear is unavailable.':null;
}
export function clearWeekPreview(state:ToolsState,week:string,today=propertyToday()){
 const rows=state.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week),snapshot=operatingWeek(state,week);
 const removable=clearableWeekRows(state,week,today),ids=new Set(removable.map(row=>row.id));
 const empty={...state,scheduleAssignments:state.scheduleAssignments.filter(row=>!ids.has(row.id)),scheduleTemplateWeeks:[snapshot]};
 const summary=(row:ToolsState['scheduleAssignments'][number])=>({id:row.id,date:row.date,department:row.function,position:row.position,person:row.person,start:row.start,end:row.end,status:row.status});
 return {propertyId:schedulePropertyId,property:'Apapacho',from:week,to:scheduleWeekDates(week)[6],eligibleDates:scheduleWeekDates(week).filter(date=>date>=today),removableRows:removable.map(summary),protectedRows:rows.filter(row=>!ids.has(row.id)).map(summary),assignments:removable.length,protectedAssignments:rows.length-removable.length,published:snapshot.published||state.schedulePublications?.[week]?.status==='PUBLISHED'||rows.some(row=>row.status==='PUBLISHED'),departments:[...new Set(removable.map(row=>row.function))],coverageGaps:validateScheduleWeek(empty.scheduleAssignments,empty.people,week,scheduleCoverageForWeek(empty,week)).issues.filter(issue=>issue.kind==='COVERAGE').map(issue=>issue.message),denial:clearWeekDenial(state,week,today)};
}
export function cleanScheduleWeek(state:ToolsState,week:string,mode:'NEW'|'CLEAR'):ToolsState{
 const today=propertyToday(),denial=mode==='NEW'?draftWeekDenial(state,week,today):clearWeekDenial(state,week,today);if(denial)throw Error(denial);
 if(mode==='NEW'&&state.scheduleAssignments.some(row=>weekStartForDate(row.date)===week))throw Error('This week already has assignments. Use Clear This Week and review its confirmation first.');
 const configured=mode==='NEW'?ensureOperatingWeek(state,week):state;
 const removed=new Set(clearableWeekRows(configured,week,today).map(row=>row.id));
 return {...configured,scheduleAssignments:configured.scheduleAssignments.filter(row=>!removed.has(row.id)),schedulePublications:{...configured.schedulePublications,[week]:{weekStart:week,status:'DRAFT'}}};
}
