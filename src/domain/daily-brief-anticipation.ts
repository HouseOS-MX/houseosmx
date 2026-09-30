import {scheduleTouchesDate} from "@/domain/schedule-roster";
export const DAILY_BRIEF_COVERAGE_FUNCTIONS=["Front Desk","Cleaning","Activities","Bar","Night"] as const;

export type DailyBriefCoverageFunction=(typeof DAILY_BRIEF_COVERAGE_FUNCTIONS)[number];
export type BriefAssignmentLike={date:string;status:string;function:string;start?:string;end?:string;endDate?:string};

export const nextOperatingDate=(date:string)=>{
 const [year,month,day]=date.split("-").map(Number);
 if(!year||!month||!day)return date;
 return new Date(Date.UTC(year,month-1,day+1)).toISOString().slice(0,10);
};

export const dateValue=(value:string|null|undefined)=>{
 const match=value?.match(/^\d{4}-\d{2}-\d{2}/);
 return match?.[0]??null;
};

export function tomorrowCoverage(assignments:readonly BriefAssignmentLike[],operatingDate:string){
 const date=nextOperatingDate(operatingDate);
 const published=assignments.filter(row=>row.status==="PUBLISHED"&&(row.start&&row.end?scheduleTouchesDate({...row,start:row.start,end:row.end},date):row.date===date));
 const missingFunctions=DAILY_BRIEF_COVERAGE_FUNCTIONS.filter(fn=>!published.some(row=>row.function===fn));
 return{date,publishedCount:published.length,schedulePublished:published.length>0,missingFunctions};
}

export const dueOnDate=(value:string|null|undefined,date:string)=>dateValue(value)===date;
