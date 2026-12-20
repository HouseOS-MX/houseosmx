import type {RosterPerson,ScheduleAssignment,ToolFunction,ToolsState} from "@/domain/tools";
import {governedScheduleCoverageRules,type ScheduleCoverageRule} from "@/config/operations/schedule-coverage";

export type ScheduleIssueKind="TIME"|"WEEK"|"PERSON"|"ELIGIBILITY"|"OVERLAP"|"INCOMPLETE"|"COVERAGE"|"POLICY";
export type ScheduleIssue={kind:ScheduleIssueKind;severity:"BLOCKER"|"WARNING"|"INFORM";assignmentId?:string;relatedAssignmentIds?:string[];message:string};
export type ScheduleDepartment="ALL"|ToolFunction;
export type ScheduleResizeEdge="start"|"end";
type ShiftTime=Pick<ScheduleAssignment,"date"|"start"|"end"|"endDate">;
export const scheduleFunctions:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
export const scheduleSnapMinutes=30;
export const isoDate=(date:Date)=>date.toISOString().slice(0,10);
export const scheduleDepartmentViews:ScheduleDepartment[]=["ALL","Front Desk","Bar","Cleaning","Maintenance","Night"];
const validDate=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&!Number.isNaN(Date.parse(`${date}T12:00:00Z`))&&isoDate(new Date(`${date}T12:00:00Z`))===date;
export const weekStartForDate=(date:string)=>{if(!validDate(date))return date;const parsed=new Date(`${date}T12:00:00Z`),day=parsed.getUTCDay();parsed.setUTCDate(parsed.getUTCDate()-(day===0?6:day-1));return isoDate(parsed);};
/** Drafting another week must not withdraw a published week through the legacy summary flag. */
export function scheduleDraftSummary(state:Pick<ToolsState,"scheduleStatus"|"schedulePublications"|"scheduleAssignments">,affectedWeeks:ReadonlySet<string>){
 const publications=state.schedulePublications??{};
 const affectsPublished=[...affectedWeeks].some(week=>publications[week]?.status==="PUBLISHED"||state.scheduleAssignments.some(row=>weekStartForDate(row.date)===week&&row.status==="PUBLISHED"));
 const retainsPublished=Object.entries(publications).some(([week,row])=>!affectedWeeks.has(week)&&row.status==="PUBLISHED");
 return state.scheduleStatus==="PUBLISHED"&&!affectsPublished&&retainsPublished?"PUBLISHED" as const:"DRAFT" as const;
}
// Roster clocks are property wall times; UTC-noon arithmetic preserves calendar dates.
export const monday=(date=new Date())=>weekStartForDate(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(date));
/** Auditable planned-shift amendments retain the original publication. New weeks remain drafts. */
export function scheduleEditedState(state:ToolsState,assignments:ScheduleAssignment[],affected:ReadonlySet<string>,preservePastPublication=false):ToolsState{
 const publications={...state.schedulePublications};
 const remainsShared=new Set([...affected].filter(week=>(week>=monday()||preservePastPublication)&&state.schedulePublications?.[week]?.status==="PUBLISHED"));
 for(const week of affected)if(!remainsShared.has(week))publications[week]={weekStart:week,status:"DRAFT"};
 return {...state,scheduleStatus:remainsShared.size?state.scheduleStatus:scheduleDraftSummary(state,affected),
  schedulePublications:publications,scheduleAssignments:assignments.map(row=>affected.has(weekStartForDate(row.date))&&!state.scheduleAssignments.some(prior=>prior.id===row.id&&JSON.stringify(prior)===JSON.stringify(row))
   ?{...row,status:remainsShared.has(weekStartForDate(row.date))?"PUBLISHED":"DRAFT"}:row)};
}
export const addScheduleDays=(date:string,days:number)=>{const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return isoDate(value);};
export const scheduleWeekDates=(weekStart:string)=>validDate(weekStart)?Array.from({length:7},(_,index)=>addScheduleDays(weekStart,index)):[];
export const timeMinutes=(value:string)=>{const match=typeof value==="string"?value.match(/^(\d{1,2}):(\d{2})$/):null;if(!match)return null;return Number(match[1])<24&&Number(match[2])<60?Number(match[1])*60+Number(match[2]):null;};
export const minutesTime=(value:number)=>{const minute=((value%1440)+1440)%1440;return `${String(Math.floor(minute/60)).padStart(2,"0")}:${String(minute%60).padStart(2,"0")}`;};
export const scheduleDuration=(row:Pick<ScheduleAssignment,"start"|"end">)=>{const start=timeMinutes(row.start),end=timeMinutes(row.end);return start===null||end===null||end===start?null:(end-start+1440)%1440;};
export function scheduleEndDate(row:ShiftTime){const start=timeMinutes(row.start),end=timeMinutes(row.end);return validDate(row.date)&&start!==null&&end!==null?addScheduleDays(row.date,end<start?1:0):row.date;}
export function canonicalScheduleAssignment<T extends ShiftTime>(row:T):T{return {...row,endDate:scheduleEndDate(row)};}
export function scheduleInterval(row:ShiftTime){
 const duration=scheduleDuration(row);if(!validDate(row.date)||duration===null||row.endDate!==undefined&&row.endDate!==scheduleEndDate(row))return null;
 const start=Date.parse(`${row.date}T00:00:00Z`)/60000+timeMinutes(row.start)!;
 return {start,end:start+duration};
}
export function scheduleTouchesDate(row:ShiftTime,date:string){const range=scheduleInterval(row),start=Date.parse(`${date}T00:00:00Z`)/60000;return !!range&&range.start<start+1440&&range.end>start;}
export function scheduleActiveAt(row:ShiftTime,date:string,minute:number){const range=scheduleInterval(row),now=Date.parse(`${date}T00:00:00Z`)/60000+minute;return !!range&&now>=range.start&&now<range.end;}
export function scheduleHoursOnDate(row:ShiftTime,date:string){const range=scheduleInterval(row),start=Date.parse(`${date}T00:00:00Z`)/60000;return range?Math.max(0,Math.min(range.end,start+1440)-Math.max(range.start,start))/60:0;}
export function scheduleTapePlacement(row:ShiftTime,weekStart:string){const range=scheduleInterval(row),start=Date.parse(`${weekStart}T00:00:00Z`)/60000;if(!range)return {left:0,width:0};const left=Math.max(start,range.start),end=Math.min(start+10080,range.end);return {left:(left-start)/10080*100,width:Math.max(0,end-left)/10080*100};}
export const scheduleTimeLabel=(row:ShiftTime)=>`${row.start}–${row.end}${scheduleEndDate(row)!==row.date?` (+1 day · ${scheduleEndDate(row)})`:""}`;

export function scheduleIssues(assignments:ScheduleAssignment[],people:RosterPerson[],weekStart:string,allAssignments=assignments):ScheduleIssue[]{
 const dates=new Set(scheduleWeekDates(weekStart)),peopleById=new Map(people.map(person=>[person.id,person])),issues:ScheduleIssue[]=[];
 const issue=(kind:ScheduleIssueKind,row:ScheduleAssignment,message:string)=>issues.push({kind,severity:"BLOCKER",assignmentId:row.id,message:`${row.date} · ${row.person||row.function} · ${row.start}–${row.end}: ${message}`});
 for(const row of assignments){
  if(!dates.has(row.date))issue("WEEK",row,"assignment is outside the selected week.");
  if(!scheduleInterval(row))issue("TIME",row,"use a valid date and unequal start/end times; an earlier end time ends the next day. End date must match.");
  if(!row.personId||!row.person?.trim())issue("INCOMPLETE",row,"select a canonical Person.");
  const person=row.personId?peopleById.get(row.personId):undefined;
  if(row.personId&&!person)issue("PERSON",row,"linked Person no longer exists.");
  if(person&&(!person.active||!person.functions?.includes(row.function)))issue("ELIGIBILITY",row,`${person.name} is not eligible for ${row.function}.`);
  if(!row.position?.trim()||!row.location?.trim())issue("INCOMPLETE",row,"position and location are required.");
 }
 const relevant=new Set(assignments.map(row=>row.id));
 for(let i=0;i<allAssignments.length;i++)for(let j=i+1;j<allAssignments.length;j++){
  const a=allAssignments[i],b=allAssignments[j];if(!a.personId||a.personId!==b.personId||!relevant.has(a.id)&&!relevant.has(b.id))continue;
  const left=scheduleInterval(a),right=scheduleInterval(b);
  if(left&&right&&left.start<right.end&&right.start<left.end)issues.push({kind:"OVERLAP",severity:"BLOCKER",assignmentId:relevant.has(b.id)?b.id:a.id,relatedAssignmentIds:[a.id,b.id],message:`${a.person} · ${a.date} ${scheduleTimeLabel(a)} overlaps ${b.date} ${scheduleTimeLabel(b)}.`});
 }
 return issues;
}
export function validateScheduleCandidate(assignments:ScheduleAssignment[],people:RosterPerson[],weekStart:string,candidate:ScheduleAssignment){
 const all=[...assignments.filter(row=>row.id!==candidate.id),candidate];return scheduleIssues([candidate],people,weekStart,all);
}
export function validateScheduleWeek(assignments:ScheduleAssignment[],people:RosterPerson[],weekStart:string,rules:readonly ScheduleCoverageRule[]=governedScheduleCoverageRules){
 const rows=assignments.filter(row=>weekStartForDate(row.date)===weekStart),issues=scheduleIssues(rows,people,weekStart,assignments);
 if(!rows.length)issues.push({kind:"INCOMPLETE",severity:"BLOCKER",message:"This week has no assignments to publish."});
 if(!rules.length)issues.push({kind:"POLICY",severity:"WARNING",message:"Coverage standard required from Mario. Minimum staffing, daily-hours, rest and split-shift limits have not been defined; no numeric limits are inferred."});
 for(const rule of rules)for(const date of scheduleWeekDates(weekStart)){
  if(!rule.weekdays.includes(new Date(`${date}T12:00:00Z`).getUTCDay()))continue;
  const target=scheduleInterval({date,start:rule.start,end:rule.end});
  if(!target||!Number.isInteger(rule.minimumPeople)||rule.minimumPeople<0||!rule.source.trim()||!["BLOCKER","WARNING","INFORM"].includes(rule.severity)){issues.push({kind:"POLICY",severity:"BLOCKER",message:`Coverage rule ${rule.id} is invalid; correct its governed configuration.`});continue;}
  const eligible=assignments.filter(row=>row.function===rule.department&&(!rule.requiredPosition||row.position===rule.requiredPosition||rule.allowLegacyTimeMatch&&!row.templateWeekId&&["Shift","Reception"].includes(row.position)&&row.start===rule.start&&row.end===rule.end)&&people.some(p=>p.id===row.personId&&p.active&&p.functions.includes(row.function)&&(!rule.eligibleFunctions?.length||rule.eligibleFunctions.some(fn=>p.functions.includes(fn)))&&(!rule.eligibleStaffType||p.staffType===rule.eligibleStaffType))).flatMap(row=>{const interval=scheduleInterval(row);return interval&&interval.start<target.end&&interval.end>target.start?[{...interval,personId:row.personId}]:[];});
  const points=[...new Set([target.start,target.end,...eligible.flatMap(row=>[Math.max(row.start,target.start),Math.min(row.end,target.end)])])].sort((a,b)=>a-b);
  const gaps=points.slice(0,-1).filter((point,index)=>point<points[index+1]&&new Set(eligible.filter(row=>row.start<=point&&row.end>=points[index+1]).map(row=>row.personId)).size<rule.minimumPeople);
  if(gaps.length)issues.push({kind:"COVERAGE",severity:rule.severity,message:`${date} · ${rule.department} · ${rule.start}–${rule.end}: requires ${rule.minimumPeople} people${rule.requiredPosition?` in ${rule.requiredPosition}`:""} throughout this daypart (${rule.source}).`});
 }
 return {issues,blockers:issues.filter(row=>row.severity==="BLOCKER"),warnings:issues.filter(row=>row.severity==="WARNING"),information:issues.filter(row=>row.severity==="INFORM"),valid:rows.filter(row=>!issues.some(issue=>issue.assignmentId===row.id||issue.relatedAssignmentIds?.includes(row.id))).length};
}
export function movedScheduleAssignment(row:ScheduleAssignment,date:string,start:string):ScheduleAssignment{
 const duration=scheduleDuration(row),startValue=timeMinutes(start);if(duration===null||startValue===null)return{...row,date,start};
 return canonicalScheduleAssignment({...row,date,start,end:minutesTime(startValue+duration),status:"DRAFT"});
}
export function resizedScheduleAssignment(row:ScheduleAssignment,edge:ScheduleResizeEdge,time:string):ScheduleAssignment{return canonicalScheduleAssignment({...row,[edge]:time,status:"DRAFT"});}
export function copiedScheduleAssignments(rows:ScheduleAssignment[],days:number):Omit<ScheduleAssignment,"id">[]{return rows.map(({id:_,templateWeekId:_week,templateSlotId:_slot,templateSeat:_seat,...row})=>canonicalScheduleAssignment({...row,date:addScheduleDays(row.date,days),status:"DRAFT"}));}
export const frontDeskPresets={AM:{start:"07:00",end:"14:00"},PM:{start:"14:00",end:"21:00"}} as const;
export function frontDeskPreset(person:RosterPerson,date:string,preset:keyof typeof frontDeskPresets):Omit<ScheduleAssignment,"id">{return canonicalScheduleAssignment({date,function:"Front Desk",position:"Reception",person:person.name,personId:person.id,...frontDeskPresets[preset],location:"Apapacho",status:"DRAFT"});}
export function assignmentsForDepartment(assignments:ScheduleAssignment[],department:ScheduleDepartment){return department==="ALL"?assignments:assignments.filter(row=>row.function===department);}
export function peopleForDepartment(people:RosterPerson[],department:ScheduleDepartment){return people.filter(person=>person.active&&(department==="ALL"||person.functions.includes(department)));}
