import type {RosterPerson,ScheduleAssignment,ToolFunction} from "@/domain/tools";

export type ScheduleIssueKind="TIME"|"WEEK"|"PERSON"|"ELIGIBILITY"|"OVERLAP"|"INCOMPLETE";
export type ScheduleIssue={kind:ScheduleIssueKind;assignmentId?:string;message:string};
export type ScheduleDepartment="ALL"|ToolFunction;
export type ScheduleResizeEdge="start"|"end";

export const scheduleFunctions:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
export const scheduleSnapMinutes=30;
export const isoDate=(date:Date)=>date.toISOString().slice(0,10);
export const scheduleDepartmentViews:ScheduleDepartment[]=["ALL","Front Desk","Bar","Cleaning"];
export const weekStartForDate=(date:string)=>{const parsed=new Date(`${date}T12:00:00Z`);if(Number.isNaN(parsed.getTime()))return date;const day=parsed.getUTCDay();parsed.setUTCDate(parsed.getUTCDate()-(day===0?6:day-1));return isoDate(parsed);};
export const monday=(date=new Date())=>weekStartForDate(isoDate(new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),12))));
export const addScheduleDays=(date:string,days:number)=>{const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return isoDate(value);};
export const scheduleWeekDates=(weekStart:string)=>Array.from({length:7},(_,index)=>addScheduleDays(weekStart,index));
export const timeMinutes=(value:string)=>{const match=value.match(/^(\d{1,2}):(\d{2})$/);if(!match)return null;const minutes=Number(match[1])*60+Number(match[2]);return Number(match[1])<24&&Number(match[2])<60?minutes:null;};
export const minutesTime=(value:number)=>`${String(Math.floor(Math.max(0,Math.min(1439,value))/60)).padStart(2,"0")}:${String(Math.max(0,Math.min(1439,value))%60).padStart(2,"0")}`;
export const scheduleDuration=(row:Pick<ScheduleAssignment,"start"|"end">)=>{const start=timeMinutes(row.start),end=timeMinutes(row.end);return start===null||end===null||end<=start?null:end-start;};

export function scheduleIssues(assignments:ScheduleAssignment[],people:RosterPerson[],weekStart:string):ScheduleIssue[]{
 const dates=new Set(scheduleWeekDates(weekStart)),peopleById=new Map(people.map(person=>[person.id,person])),issues:ScheduleIssue[]=[];
 for(const row of assignments){
  const label=`${row.date} · ${row.person||row.function}`;
  const start=timeMinutes(row.start),end=timeMinutes(row.end);
  if(!dates.has(row.date))issues.push({kind:"WEEK",assignmentId:row.id,message:`${label}: assignment is outside the selected week.`});
  if(start===null||end===null||end<=start)issues.push({kind:"TIME",assignmentId:row.id,message:`${label}: end time must be after start time.`});
  if(!row.personId||!row.person.trim())issues.push({kind:"INCOMPLETE",assignmentId:row.id,message:`${label}: select a canonical Person.`});
  const person=row.personId?peopleById.get(row.personId):undefined;
  if(row.personId&&!person)issues.push({kind:"PERSON",assignmentId:row.id,message:`${label}: linked Person no longer exists.`});
  if(person&&(!person.active||!person.functions.includes(row.function)))issues.push({kind:"ELIGIBILITY",assignmentId:row.id,message:`${label}: ${person.name} is not eligible for ${row.function}.`});
  if(!row.position.trim()||!row.location.trim())issues.push({kind:"INCOMPLETE",assignmentId:row.id,message:`${label}: position and location are required.`});
 }
 const byPersonDay=new Map<string,ScheduleAssignment[]>();
 for(const row of assignments){if(!row.personId)continue;const key=`${row.date}:${row.personId}`;byPersonDay.set(key,[...(byPersonDay.get(key)||[]),row]);}
 for(const rows of byPersonDay.values())for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
  const a1=timeMinutes(rows[i].start),a2=timeMinutes(rows[i].end),b1=timeMinutes(rows[j].start),b2=timeMinutes(rows[j].end);
  if(a1!==null&&a2!==null&&b1!==null&&b2!==null&&a1<b2&&b1<a2)issues.push({kind:"OVERLAP",assignmentId:rows[j].id,message:`${rows[i].date} · ${rows[i].person}: ${rows[i].start}–${rows[i].end} overlaps ${rows[j].start}–${rows[j].end}.`});
 }
 return issues.filter((issue,index,all)=>all.findIndex(candidate=>candidate.kind===issue.kind&&candidate.message===issue.message)===index);
}

export function validateScheduleCandidate(assignments:ScheduleAssignment[],people:RosterPerson[],weekStart:string,candidate:ScheduleAssignment){
 const weekRows=[...assignments.filter(row=>row.id!==candidate.id&&weekStartForDate(row.date)===weekStart),candidate];
 return scheduleIssues(weekRows,people,weekStart).filter(issue=>issue.assignmentId===candidate.id||issue.kind==="OVERLAP"&&issue.message.includes(candidate.person));
}

export function movedScheduleAssignment(row:ScheduleAssignment,date:string,start:string):ScheduleAssignment{
 const duration=scheduleDuration(row);const startValue=timeMinutes(start);
 if(duration===null||startValue===null)return{...row,date,start};
 const endValue=startValue+duration;
 return{...row,date,start,end:endValue>=1440?"24:00":minutesTime(endValue),status:"DRAFT"};
}

export function resizedScheduleAssignment(row:ScheduleAssignment,edge:ScheduleResizeEdge,time:string):ScheduleAssignment{
 return{...row,[edge]:time,status:"DRAFT"};
}

export function assignmentsForDepartment(assignments:ScheduleAssignment[],department:ScheduleDepartment){
 return department==="ALL"?assignments:assignments.filter(row=>row.function===department);
}

export function peopleForDepartment(people:RosterPerson[],department:ScheduleDepartment){
 return people.filter(person=>person.active&&(department==="ALL"||person.functions.includes(department)));
}
