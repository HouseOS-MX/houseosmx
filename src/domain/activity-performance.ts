import {shiftServiceDate} from './reporting-period';
import type {ActivityOutcomes} from './activity-outcomes';
import type {ActivityMoney} from './activity-money';
import type {CalendarEvent} from './tools';

type Range='week'|'month';
type Kind='ACTIVITY'|'EVENT';
export type ActivityResult={
 eventId:string;title:string;kind:Kind;date:string;start:string;end:string;
 outcomes:ActivityOutcomes;money?:ActivityMoney;href:string;
 desk:{checked:number;total:number;beforeStart:boolean|null}|null;
};
type Showing={eventId?:string;date:string;start:string;end:string;sales:number};
type Ranking={
 name:string;kind:Kind;average:number;total:number;perHour:number;count:number;
 weekdays:{day:string;average:number;count:number}[];events:Showing[];
};
export type ActivityReport={
 ok:true;range:Range;start:string;end:string;today:string;through:string|null;
 financial?:boolean;results?:ActivityResult[];barUnavailable?:boolean;
 rankings:Ranking[];excluded:{eventId?:string;name:string;kind:Kind;date:string;reason:string}[];
};
// A date in the map certifies a complete POS day. An empty list means no sales.
export type ActivitySales=Map<string,{minute:number;net:number}[]>;
type Occurrence=CalendarEvent&{type:Kind};
const weekday=(date:string)=>(new Date(date+'T12:00Z').getUTCDay()+6)%7;
const names=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const validDate=(date:string)=>/^20\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&shiftServiceDate(date,0)===date;

export function activityWindow(range:Range,date:string){
 if(!validDate(date))throw new Error('Choose a valid date.');
 if(range==='week'){
  const start=shiftServiceDate(date,-weekday(date));
  return {start,end:shiftServiceDate(start,6)};
 }
 if(range!=='month')throw new Error('Choose Week or Month.');
 const start=date.slice(0,7)+'-01';
 const last=new Date(start+'T12:00Z');
 last.setUTCMonth(last.getUTCMonth()+1,0);
 return {start,end:last.toISOString().slice(0,10)};
}

const title=(e:Occurrence)=>e.title.trim().replace(/\s+/g,' ');
// Include the adjacent dates to detect shared hours over a week/month boundary.
// Use the published occurrence date, including moves, never the series template.
export function activityCandidates(events:CalendarEvent[],start:string,end:string){
 const first=shiftServiceDate(start,-1),last=shiftServiceDate(end,1);
 const byId=new Map<string,Occurrence>();
 for(const e of events){
  if(e.status!=='PUBLISHED'||e.briefArchive||e.recurrenceArchived||(e.type!=='ACTIVITY'&&e.type!=='EVENT'))continue;
  if(e.date<first||e.date>last)continue;
  if(!e.id||!validDate(e.date)||!e.title?.trim())throw new Error('Invalid calendar entry.');
  const old=byId.get(e.id);
  if(old&&(old.date!==e.date||old.start!==e.start||old.end!==e.end||old.endDate!==e.endDate||old.type!==e.type||old.title!==e.title))
   throw new Error('Conflicting calendar entries.');
  byId.set(e.id,e as Occurrence);
 }
 return [...byId.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
}
const clock=(s:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
function interval(e:Occurrence){
 const from=clock(e.start),to=clock(e.end);
 if(from===null||to===null||from===to)return null;
 const next=shiftServiceDate(e.date,1);
 if(e.endDate&&e.endDate!==e.date&&e.endDate!==next)return null;
 const overnight=e.endDate===next||to<from;
 const duration=to-from+(overnight?1440:0);
 if(duration>1440)return null;
 // Compare local wall-clock minutes, including across midnight, without a
 // server-local timezone conversion. Midnight itself is the exclusive end.
 const start=Date.parse(e.date+'T00:00Z')/60000+from;
 const spans=overnight&&to>0?[{date:e.date,from,to:1440},{date:next,from:0,to}]:[{date:e.date,from,to:overnight?1440:to}];
 return {start,end:start+duration,duration,spans};
}

function prepare(range:Range,date:string,today:string,events:CalendarEvent[],noGo:ReadonlySet<string>,bounds=activityWindow(range,date),includeIds=false){
 const {start,end}=bounds;
 const through=start>=today?null:end<today?end:shiftServiceDate(today,-1);
 const selected=activityCandidates(events,start,end);
 const slots=selected.map(event=>({event,time:noGo.has(event.id)?null:interval(event)}));
 const excluded:ActivityReport['excluded']=[];
 const eligible:{event:Occurrence;time:NonNullable<ReturnType<typeof interval>>}[]=[];
 for(const slot of slots){
  const {event:e,time}=slot;
  if(e.date<start||e.date>end||e.date>=today)continue;
  const exclude=(reason:string)=>excluded.push({...(includeIds?{eventId:e.id}:{}),name:title(e),kind:e.type,date:e.date,reason});
  if(noGo.has(e.id))exclude('No go');
  else if(!time)exclude('Check times');
  else if(time.spans.some(span=>span.date>=today))exclude('Awaiting close');
  else if(slots.some(other=>other!==slot&&other.time&&other.time.start<time.end&&time.start<other.time.end))exclude('Overlapping events');
  else eligible.push({event:e,time});
 }
 return {start,end,through,excluded,eligible};
}

export function activityDates(range:Range,date:string,today:string,events:CalendarEvent[],noGo?:ReadonlySet<string>){
 const {start,end}=activityWindow(range,date);
 if(!noGo)return [...new Set(activityCandidates(events,start,end).map(e=>e.date))];
 const {eligible}=prepare(range,date,today,events,noGo);
 return [...new Set(eligible.flatMap(item=>item.time.spans.map(s=>s.date)))].sort();
}

export function buildActivityReport(range:Range,date:string,today:string,events:CalendarEvent[],days:ActivitySales,noGo:ReadonlySet<string>=new Set(),bounds=activityWindow(range,date),includeIds=false):ActivityReport{
 const {start,end,through,eligible,excluded}=prepare(range,date,today,events,noGo,bounds,includeIds);
 const groups=new Map<string,{name:string;kind:Kind;cents:number;minutes:number;events:Showing[]}>();
 // Keep moved and renamed occurrences of a series together. Standalone copies
 // with the same normalized title join the group even without a series ID.
 const series=new Map<string,string>();
 for(const {event:e} of eligible)if(e.recurrenceSeriesId)series.set(e.recurrenceSeriesId,title(e));
 for(const {event:e,time} of eligible){
  const name=e.recurrenceSeriesId?series.get(e.recurrenceSeriesId)!:title(e);
  let cents=0,complete=true;
  for(const span of time.spans){
   const orders=days.get(span.date);
   if(!orders){complete=false;break}
   for(const order of orders){
    if(order.minute>=span.from&&order.minute<span.to)cents+=Math.round(order.net*100);
   }
  }
  if(!complete||!Number.isSafeInteger(cents)){
   excluded.push({...(includeIds?{eventId:e.id}:{}),date:e.date,name,kind:e.type,reason:'Missing Bar sales'});
   continue;
  }
  const key=e.type+':'+name.normalize('NFKC').toLowerCase();
  const group=groups.get(key)??{name,kind:e.type,cents:0,minutes:0,events:[] as Showing[]};
  group.cents+=cents;
  group.minutes+=time.duration;
  group.events.push({...(includeIds?{eventId:e.id}:{}),date:e.date,start:e.start,end:e.end,sales:cents/100});
  groups.set(key,group);
 }
 const rankings=[...groups.values()].map(({name,kind,cents,minutes,events})=>{
  const count=events.length;
  const weekdays=names.flatMap((day,index)=>{
   const rows=events.filter(row=>weekday(row.date)===index);
   if(!rows.length)return [];
   const net=rows.reduce((sum,row)=>sum+Math.round(row.sales*100),0);
   return [{day,count:rows.length,average:Math.round(net/rows.length)/100}];
  });
  return {name,kind,count,total:cents/100,average:Math.round(cents/count)/100,perHour:Math.round(cents*60/minutes)/100,weekdays,events};
 }).sort((a,b)=>b.average-a.average||b.count-a.count||a.name.localeCompare(b.name));
 return {ok:true,range,start,end,today,through,rankings,excluded:excluded.sort((a,b)=>a.date.localeCompare(b.date))};
}
