export const MAX_REPORT_DAYS=366;
export const MAX_BAR_DETAIL_DAYS=62;

export const validServiceDate=(value:string|null|undefined)=>Boolean(value&&/^\d{4}-\d{2}-\d{2}$/.test(value));
const utc=(value:string)=>new Date(`${value}T12:00:00Z`);
export const shiftServiceDate=(value:string,days:number)=>{const d=utc(value);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
export const periodDays=(startDate:string,endDate:string)=>Math.round((utc(endDate).getTime()-utc(startDate).getTime())/86400000)+1;

export function reportingDates(startDate:string,endDate:string,maxDays=MAX_REPORT_DAYS){
 if(!validServiceDate(startDate)||!validServiceDate(endDate))throw new Error("Reporting period dates must be YYYY-MM-DD.");
 if(endDate<startDate)throw new Error("Reporting period end date cannot be before the start date.");
 const days=periodDays(startDate,endDate);if(days>maxDays)throw new Error(`Reporting period cannot exceed ${maxDays} days.`);
 return Array.from({length:days},(_,index)=>shiftServiceDate(startDate,index));
}

export function previousYearDate(date:string){
 const [year,month,day]=date.split("-").map(Number);if(!year||!month||!day)return date;
 const candidate=new Date(Date.UTC(year-1,month-1,day,12));
 if(candidate.getUTCMonth()!==month-1)return `${year-1}-02-28`;
 return candidate.toISOString().slice(0,10);
}
export const previousYearPeriod=(startDate:string,endDate:string)=>({startDate:previousYearDate(startDate),endDate:previousYearDate(endDate)});
export const reportingPeriodLabel=(startDate:string,endDate:string)=>startDate===endDate?startDate:`${startDate} → ${endDate}`;

export async function mapWithConcurrency<T,R>(values:T[],limit:number,worker:(value:T,index:number)=>Promise<R>){
 const results=new Array<R>(values.length);let cursor=0;
 async function run(){for(;;){const index=cursor++;if(index>=values.length)return;results[index]=await worker(values[index],index)}}
 await Promise.all(Array.from({length:Math.min(Math.max(1,limit),values.length)},()=>run()));return results;
}
