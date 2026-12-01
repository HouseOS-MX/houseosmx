import type {CoverageShift} from './staff-overview';
import {scheduleInterval} from './schedule-roster';
import {coverageShiftStatus} from './house-coverage';

const monthDay=(date:string,year=false)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',...(year?{year:'numeric'}:{})}).format(new Date(date+'T12:00:00Z'));
const day=(date:string)=>Date.parse(date+'T00:00:00Z')/86400000;
function dates(start:string,end:string,context:string){
 const year=start.slice(0,4)!==context.slice(0,4)||end.slice(0,4)!==context.slice(0,4);
 if(start===end)return monthDay(start,year);
 if(!year&&start.slice(0,7)===end.slice(0,7))return `${monthDay(start)}–${Number(end.slice(8))}`;
 return `${monthDay(start,year)}–${monthDay(end,year)}`;
}
/** Remove only the surrounding department and this record's delimited date,
 * plus generic shift/coverage captions. Unknown dates and meaningful roles stay. */
function role(row:CoverageShift){
 let value=row.position.trim(),date=row.date;
 if(date){for(const suffix of [date,monthDay(date),monthDay(date,true)]){if(value.toLowerCase().endsWith(' · '+suffix.toLowerCase())){value=value.slice(0,-suffix.length-3).trim();break;}}}
 const escaped=row.function.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 value=value.replace(new RegExp('^'+escaped+'\\b[\\s·:–-]*','i'),'').replace(/\b(?:coverage|shift)\b/gi,'').replace(/\s+/g,' ').replace(/^[\s·:–-]+|[\s·:–-]+$/g,'');
 // The split Bar summary already identifies the department/person. These
 // volunteer captions are not additional responsibilities; source detail stays.
 if(row.function==='Bar'&&/^volunteer(?: late)?$/i.test(value))return '';
 return value?value[0].toUpperCase()+value.slice(1):'';
}
/** Display-only compaction of an already authorized, identity-bound group. */
export function compactCoverageSegments(rows:readonly CoverageShift[],date:string,showStatus:boolean,now=new Date()){
 const segments=rows.map(row=>{
  const range=row.date?scheduleInterval({...row,date:row.date}):null;
  if(!range)return{row,role:row.position,label:row.start&&row.end?`${row.start}–${row.end}`:'Hours not set',status:showStatus?coverageShiftStatus(row,date,now):null};
  const endDate=new Date(Math.floor(range.end/1440)*86400000).toISOString().slice(0,10),days=day(endDate)-day(row.date!);
  let status:string|null=showStatus?coverageShiftStatus(row,date,now):null;
  let dated=row.function==='Night'||row.date!==date;
  // Only a current, confirmed overnight interval can use relative wording.
  // Retained/other-day coverage keeps explicit dates instead of implying now.
  if(row.function==='Night'&&days===1&&status){
   if(endDate===date&&status==='Ended'){dated=false;status='Ended today';}
   else if(endDate===date&&status==='Scheduled now'){dated=false;status='Scheduled now · from yesterday';}
   else if(row.date===date&&status==='Next scheduled'){dated=false;status=Number(row.start.slice(0,2))>=18?'Starts tonight':'Starts today';}
   else if(row.date===date&&status==='Scheduled now'){dated=false;status='Scheduled now · overnight';}
  }
  const detailLabel=`${dates(row.date!,endDate,date)} · ${row.start}–${row.end}`;
  return{row,role:role(row),label:`${dated?dates(row.date!,endDate,date)+' · ':''}${row.start}–${row.end}${!dated&&days>1?' · until '+monthDay(endDate,true):''}`,detailLabel,status};
 });
 const sameDate=rows.every(row=>row.date===rows[0]?.date),sharedStatus=sameDate&&segments[0]?.status&&segments.every(s=>s.status===segments[0].status)?segments[0].status:null;
 const sharedRole=segments[0]?.role&&segments.every(s=>s.role===segments[0].role)?segments[0].role:null;
 return{segments,sharedStatus,sharedRole};
}
