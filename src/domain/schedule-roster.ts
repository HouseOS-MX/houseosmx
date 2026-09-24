import type {RosterPerson,ScheduleAssignment,ToolFunction} from "@/domain/tools";

export type ScheduleIssueKind="TIME"|"WEEK"|"PERSON"|"ELIGIBILITY"|"OVERLAP"|"INCOMPLETE"|"LONG_SHIFT"|"DAILY_HOURS"|"WEEKLY_HOURS"|"CONSECUTIVE_DAYS"|"COVERAGE";
export type ScheduleIssueSeverity="BLOCKING"|"WARNING";
export type ScheduleIssue={kind:ScheduleIssueKind;severity:ScheduleIssueSeverity;assignmentId?:string;personId?:string;date?:string;message:string};
export type ScheduleDepartment="ALL"|ToolFunction;
export type ScheduleResizeEdge="start"|"end";
export type ScheduleProjection="PERSON"|"DAY";
export type CoverageState="COVERED"|"UNDER_COVERED"|"OVER_COVERED"|"UNKNOWN";
export type CoveragePolicy={id:string;function:ToolFunction;start:string;end:string;minimum:number;blocking:boolean;label:string};
export type CoverageResult={policy:CoveragePolicy;date:string;actual:number;gap:number;state:CoverageState;personIds:string[]};
export type ShiftTemplate={id:string;label:string;function:ToolFunction;position:string;start:string;end:string;location:string};
export type ScheduleOperatingPolicy={maxShiftHours:number;maxDailyHours:number;maxWeeklyHours:number;maxConsecutiveDays:number;coverage:CoveragePolicy[]};

export const scheduleFunctions:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
export const scheduleSnapMinutes=30;
export const isoDate=(date:Date)=>date.toISOString().slice(0,10);
export const scheduleDepartmentViews:ScheduleDepartment[]=["ALL","Front Desk","Bar","Cleaning"];
export const scheduleTemplates:ShiftTemplate[]=[
 {id:"FD-0700-1400",label:"Front Desk · Morning",function:"Front Desk",position:"Front Desk",start:"07:00",end:"14:00",location:"Front Desk"},
 {id:"FD-1400-2100",label:"Front Desk · Evening",function:"Front Desk",position:"Front Desk",start:"14:00",end:"21:00",location:"Front Desk"},
 {id:"FDV-1100-1600",label:"FD Volunteer · Midday",function:"Front Desk",position:"FD Volunteer",start:"11:00",end:"16:00",location:"Front Desk"},
 {id:"FDV-1600-2100",label:"FD Volunteer · Evening",function:"Front Desk",position:"FD Volunteer",start:"16:00",end:"21:00",location:"Front Desk"},
];
// Operating-policy defaults. These are management review thresholds, not legal-compliance rules.
export const defaultSchedulePolicy:ScheduleOperatingPolicy={
 maxShiftHours:12,maxDailyHours:12,maxWeeklyHours:48,maxConsecutiveDays:6,
 coverage:[
  {id:"FD-AM",function:"Front Desk",start:"07:00",end:"14:00",minimum:1,blocking:true,label:"Front Desk morning"},
  {id:"FD-PM",function:"Front Desk",start:"14:00",end:"21:00",minimum:1,blocking:true,label:"Front Desk evening"},
 ],
};

export const weekStartForDate=(date:string)=>{const parsed=new Date(`${date}T12:00:00Z`);if(Number.isNaN(parsed.getTime()))return date;const day=parsed.getUTCDay();parsed.setUTCDate(parsed.getUTCDate()-(day===0?6:day-1));return isoDate(parsed);};
export const monday=(date=new Date())=>weekStartForDate(isoDate(new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),12))));
export const addScheduleDays=(date:string,days:number)=>{const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return isoDate(value);};
export const scheduleWeekDates=(weekStart:string)=>Array.from({length:7},(_,index)=>addScheduleDays(weekStart,index));
export const timeMinutes=(value:string)=>{const match=value.match(/^(\d{1,2}):(\d{2})$/);if(!match)return null;const minutes=Number(match[1])*60+Number(match[2]);return Number(match[1])<24&&Number(match[2])<60?minutes:null;};
export const minutesTime=(value:number)=>{const normalized=((Math.round(value)%1440)+1440)%1440;return`${String(Math.floor(normalized/60)).padStart(2,"0")}:${String(normalized%60).padStart(2,"0")}`;};
export const scheduleDuration=(row:Pick<ScheduleAssignment,"start"|"end">)=>{const start=timeMinutes(row.start),end=timeMinutes(row.end);if(start===null||end===null||end===start)return null;return end>start?end-start:1440-start+end;};
export const isOvernightShift=(row:Pick<ScheduleAssignment,"start"|"end">)=>{const start=timeMinutes(row.start),end=timeMinutes(row.end);return start!==null&&end!==null&&end<start;};
export function coverageStateFor(actual:number,minimum?:number):{state:CoverageState;gap:number}{if(minimum===undefined)return{state:"UNKNOWN",gap:0};return actual<minimum?{state:"UNDER_COVERED",gap:minimum-actual}:actual>minimum?{state:"OVER_COVERED",gap:0}:{state:"COVERED",gap:0};}

const dateIndex=(date:string)=>Math.floor(Date.parse(`${date}T00:00:00Z`)/86400000);
const absoluteSpan=(row:Pick<ScheduleAssignment,"date"|"start"|"end">)=>{const start=timeMinutes(row.start),duration=scheduleDuration(row);if(start===null||duration===null)return null;const from=dateIndex(row.date)*1440+start;return{from,to:from+duration,duration};};
const windowSpan=(date:string,startValue:string,endValue:string)=>{const start=timeMinutes(startValue),end=timeMinutes(endValue);if(start===null||end===null||start===end)return null;const from=dateIndex(date)*1440+start;return{from,to:from+(end>start?end-start:1440-start+end)};};
const overlaps=(a:{from:number;to:number},b:{from:number;to:number})=>a.from<b.to&&b.from<a.to;
const blocking=(kind:ScheduleIssueKind,message:string,extra:Partial<ScheduleIssue>={}):ScheduleIssue=>({kind,severity:"BLOCKING",message,...extra});
const warning=(kind:ScheduleIssueKind,message:string,extra:Partial<ScheduleIssue>={}):ScheduleIssue=>({kind,severity:"WARNING",message,...extra});

export function weeklyMinutesByPerson(assignments:ScheduleAssignment[]){
 const grouped=new Map<string,{from:number;to:number}[]>();
 for(const row of assignments){if(!row.personId)continue;const span=absoluteSpan(row);if(!span)continue;grouped.set(row.personId,[...(grouped.get(row.personId)||[]),span]);}
 const totals=new Map<string,number>();
 for(const [personId,spans] of grouped){const ordered=spans.sort((a,b)=>a.from-b.from);let total=0,current=ordered[0];for(const span of ordered.slice(1)){if(span.from<=current.to)current={from:current.from,to:Math.max(current.to,span.to)};else{total+=current.to-current.from;current=span;}}totals.set(personId,total+(current?current.to-current.from:0));}
 return totals;
}

function minutesByPersonDay(assignments:ScheduleAssignment[]){
 const grouped=new Map<string,{from:number;to:number}[]>();
 for(const row of assignments){if(!row.personId)continue;const span=absoluteSpan(row);if(!span)continue;for(let cursor=span.from;cursor<span.to;){const day=Math.floor(cursor/1440),end=Math.min(span.to,(day+1)*1440),key=`${row.personId}:${day}`;grouped.set(key,[...(grouped.get(key)||[]),{from:cursor,to:end}]);cursor=end;}}
 const totals=new Map<string,number>();
 for(const [key,spans] of grouped){const ordered=spans.sort((a,b)=>a.from-b.from);let total=0,current=ordered[0];for(const span of ordered.slice(1)){if(span.from<=current.to)current={from:current.from,to:Math.max(current.to,span.to)};else{total+=current.to-current.from;current=span;}}totals.set(key,total+(current?current.to-current.from:0));}
 return totals;
}

export function scheduleCoverage(assignments:ScheduleAssignment[],weekStart:string,policy:ScheduleOperatingPolicy=defaultSchedulePolicy):CoverageResult[]{
 const rows=assignments.map(row=>({row,span:absoluteSpan(row)})).filter((value):value is {row:ScheduleAssignment;span:{from:number;to:number;duration:number}}=>Boolean(value.span));
 return scheduleWeekDates(weekStart).flatMap(date=>policy.coverage.map(rule=>{const window=windowSpan(date,rule.start,rule.end);if(!window)return{policy:rule,date,actual:0,gap:rule.minimum,state:"UNKNOWN" as const,personIds:[]};const personIds=[...new Set(rows.filter(({row,span})=>row.function===rule.function&&row.personId&&overlaps(span,window)).map(({row})=>row.personId!))];const actual=personIds.length,{state,gap}=coverageStateFor(actual,rule.minimum);return{policy:rule,date,actual,gap,state,personIds};}));
}

export function scheduleIssues(assignments:ScheduleAssignment[],people:RosterPerson[],weekStart:string,policy:ScheduleOperatingPolicy={...defaultSchedulePolicy,coverage:[]}):ScheduleIssue[]{
 const dates=new Set(scheduleWeekDates(weekStart)),peopleById=new Map(people.map(person=>[person.id,person])),issues:ScheduleIssue[]=[];
 for(const row of assignments){
  const label=`${row.date} · ${row.person||row.function}`,duration=scheduleDuration(row);
  if(!dates.has(row.date))issues.push(blocking("WEEK",`${label}: assignment is outside the selected week.`,{assignmentId:row.id,date:row.date}));
  if(duration===null)issues.push(blocking("TIME",`${label}: start and end must define a non-zero shift.`,{assignmentId:row.id,date:row.date}));
  if(!row.personId||!row.person.trim())issues.push(blocking("INCOMPLETE",`${label}: select a canonical Person.`,{assignmentId:row.id,date:row.date}));
  const person=row.personId?peopleById.get(row.personId):undefined;
  if(row.personId&&!person)issues.push(blocking("PERSON",`${label}: linked Person no longer exists.`,{assignmentId:row.id,personId:row.personId,date:row.date}));
  if(person&&(!person.active||!person.functions.includes(row.function)))issues.push(blocking("ELIGIBILITY",`${label}: ${person.name} is not eligible for ${row.function}.`,{assignmentId:row.id,personId:person.id,date:row.date}));
  if(!row.position.trim()||!row.location.trim())issues.push(blocking("INCOMPLETE",`${label}: position and location are required.`,{assignmentId:row.id,personId:row.personId,date:row.date}));
  if(duration!==null&&duration>policy.maxShiftHours*60)issues.push(warning("LONG_SHIFT",`${label}: ${(duration/60).toFixed(1)}h exceeds the ${policy.maxShiftHours}h operating-policy default.`,{assignmentId:row.id,personId:row.personId,date:row.date}));
 }
 const byPerson=new Map<string,ScheduleAssignment[]>();
 for(const row of assignments){if(!row.personId)continue;byPerson.set(row.personId,[...(byPerson.get(row.personId)||[]),row]);}
 for(const rows of byPerson.values())for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){const a=absoluteSpan(rows[i]),b=absoluteSpan(rows[j]);if(a&&b&&overlaps(a,b))issues.push(blocking("OVERLAP",`${rows[i].person}: ${rows[i].date} ${rows[i].start}–${rows[i].end} overlaps ${rows[j].date} ${rows[j].start}–${rows[j].end}.`,{assignmentId:rows[j].id,personId:rows[j].personId,date:rows[j].date}));}
 const weekly=weeklyMinutesByPerson(assignments);for(const [personId,minutes] of weekly)if(minutes>policy.maxWeeklyHours*60){const person=peopleById.get(personId);issues.push(warning("WEEKLY_HOURS",`${person?.name||personId}: ${(minutes/60).toFixed(1)}h exceeds the ${policy.maxWeeklyHours}h weekly operating-policy default.`,{personId}));}
 const daily=minutesByPersonDay(assignments);for(const [key,minutes] of daily)if(minutes>policy.maxDailyHours*60){const [personId,dayValue]=key.split(":"),date=isoDate(new Date(Number(dayValue)*86400000)),person=peopleById.get(personId);issues.push(warning("DAILY_HOURS",`${date} · ${person?.name||personId}: ${(minutes/60).toFixed(1)}h exceeds the ${policy.maxDailyHours}h daily operating-policy default.`,{personId,date}));}
 for(const [personId,rows] of byPerson){const touched=new Set<number>();for(const row of rows){const span=absoluteSpan(row);if(!span)continue;for(let day=Math.floor(span.from/1440);day<Math.ceil(span.to/1440);day++)touched.add(day);}const ordered=[...touched].sort((a,b)=>a-b);let run=ordered.length?1:0,best=run;for(let index=1;index<ordered.length;index++){run=ordered[index]===ordered[index-1]+1?run+1:1;best=Math.max(best,run);}if(best>policy.maxConsecutiveDays)issues.push(warning("CONSECUTIVE_DAYS",`${peopleById.get(personId)?.name||personId}: ${best} consecutive workdays exceeds the ${policy.maxConsecutiveDays}-day operating-policy default.`,{personId}));}
 for(const result of scheduleCoverage(assignments,weekStart,policy)){if(result.state==="UNDER_COVERED")issues.push((result.policy.blocking?blocking:warning)("COVERAGE",`${result.date} · ${result.policy.label}: ${result.actual}/${result.policy.minimum} scheduled; ${result.gap} coverage gap.`,{date:result.date}));else if(result.state==="OVER_COVERED")issues.push(warning("COVERAGE",`${result.date} · ${result.policy.label}: ${result.actual} scheduled for minimum ${result.policy.minimum}; review excess coverage.`,{date:result.date}));}
 return issues.filter((issue,index,all)=>all.findIndex(candidate=>candidate.kind===issue.kind&&candidate.message===issue.message)===index);
}

export function publishReadiness(issues:ScheduleIssue[]){const blockingCount=issues.filter(issue=>issue.severity==="BLOCKING").length,warningCount=issues.filter(issue=>issue.severity==="WARNING").length;return{state:blockingCount?"BLOCKING" as const:warningCount?"WARNING" as const:"CLEAR" as const,blockingCount,warningCount};}
export function validateScheduleCandidate(assignments:ScheduleAssignment[],people:RosterPerson[],weekStart:string,candidate:ScheduleAssignment){const weekRows=[...assignments.filter(row=>row.id!==candidate.id&&weekStartForDate(row.date)===weekStart),candidate];return scheduleIssues(weekRows,people,weekStart,{...defaultSchedulePolicy,coverage:[]}).filter(issue=>issue.severity==="BLOCKING"&&(issue.assignmentId===candidate.id||issue.kind==="OVERLAP"&&issue.personId===candidate.personId));}
export function movedScheduleAssignment(row:ScheduleAssignment,date:string,start:string):ScheduleAssignment{const duration=scheduleDuration(row),startValue=timeMinutes(start);if(duration===null||startValue===null)return{...row,date,start};return{...row,date,start,end:minutesTime(startValue+duration),status:"DRAFT"};}
export function resizedScheduleAssignment(row:ScheduleAssignment,edge:ScheduleResizeEdge,time:string):ScheduleAssignment{return{...row,[edge]:time,status:"DRAFT"};}
export function assignmentsForDepartment(assignments:ScheduleAssignment[],department:ScheduleDepartment){return department==="ALL"?assignments:assignments.filter(row=>row.function===department);}
export function peopleForDepartment(people:RosterPerson[],department:ScheduleDepartment){return people.filter(person=>person.active&&(department==="ALL"||person.functions.includes(department)));}
export function templatesForDepartment(department:ScheduleDepartment){return scheduleTemplates.filter(template=>department==="ALL"||template.function===department);}
