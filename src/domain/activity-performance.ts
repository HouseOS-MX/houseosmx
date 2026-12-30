import {HOUSE_DAY_START_HOUR} from './operating-day';
import {shiftServiceDate} from './reporting-period';
import type {ActivityOutcomes} from './activity-outcomes';
import type {ActivityMoney} from './activity-money';
import type {CalendarEvent} from './tools';

type Range='week'|'month'|'weekEnding';
type Kind='ACTIVITY'|'EVENT';
export type ActivityResult={
 eventId:string;title:string;kind:Kind;date:string;start:string;end:string;
 outcomes:ActivityOutcomes;money?:ActivityMoney;href:string;
 desk:{checked:number;total:number;beforeStart:boolean|null}|null;
};
type Showing={eventId?:string;date:string;serviceDate:string;start:string;end:string;sales:number;shared:boolean};
type Ranking={
 name:string;kind:Kind;average:number;total:number;count:number;
 weekdays:{day:string;average:number;count:number}[];events:Showing[];
};
export type ActivityReport={
 ok:true;range:Range;start:string;end:string;today:string;through:string|null;
 financial?:boolean;results?:ActivityResult[];barUnavailable?:boolean;
 rankings:Ranking[];excluded:{eventId?:string;name:string;kind:Kind;date:string;reason:string}[];
};
// Only complete Bar service nights belong in this map. A real zero is valid.
export type ActivitySales=ReadonlyMap<string,number>;
type Occurrence=CalendarEvent&{type:Kind};
const weekday=(date:string)=>(new Date(date+'T12:00Z').getUTCDay()+6)%7;
const names=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const validDate=(date:string)=>/^20\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&shiftServiceDate(date,0)===date;

export function activityWindow(range:Range,date:string){
 if(!validDate(date))throw new Error('Choose a valid date.');
 // A Learning Report can end on any weekday. Keep its exact seven service dates.
 if(range==='weekEnding')return {start:shiftServiceDate(date,-6),end:date};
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
const clock=(s:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):null;

// Keep the published date for the event link and briefing. A 01:00 start
// belongs to the previous Bar night even across a week or month boundary.
export function activityNight(event:CalendarEvent){
 const from=clock(event.start);
 return from!==null&&from<HOUSE_DAY_START_HOUR*60?shiftServiceDate(event.date,-1):event.date;
}
export function activityCandidates(events:CalendarEvent[],start:string,end:string){
 const last=shiftServiceDate(end,1);
 const byId=new Map<string,Occurrence>();
 for(const e of events){
  if(e.status!=='PUBLISHED'||e.briefArchive||e.recurrenceArchived||(e.type!=='ACTIVITY'&&e.type!=='EVENT'))continue;
  if(e.date<start||e.date>last)continue;
  if(!e.id||!validDate(e.date)||!e.title?.trim())throw new Error('Invalid calendar entry.');
  const old=byId.get(e.id);
  if(old&&(old.date!==e.date||old.start!==e.start||old.end!==e.end||old.endDate!==e.endDate||old.type!==e.type||old.title!==e.title))
   throw new Error('Conflicting calendar entries.');
  byId.set(e.id,e as Occurrence);
 }
 return [...byId.values()].filter(e=>{const night=activityNight(e);return night>=start&&night<=end}).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
}
function validTimes(e:Occurrence){
 const from=clock(e.start),to=clock(e.end);
 if(from===null||to===null||from===to)return false;
 return !e.endDate||e.endDate===e.date||(e.endDate===shiftServiceDate(e.date,1)&&to<from);
}

function prepare(events:CalendarEvent[],bounds:{start:string;end:string},today:string,noGo:ReadonlySet<string>,includeIds:boolean,openNight:string){
 const {start,end}=bounds;
 const through=start>=openNight?null:end<openNight?end:shiftServiceDate(openNight,-1);
 const excluded:ActivityReport['excluded']=[];
 const eligible:{event:Occurrence;serviceDate:string}[]=[];
 for(const e of activityCandidates(events,start,end)){
  const serviceDate=activityNight(e);
  if(serviceDate>=today)continue;
  const exclude=(reason:string)=>excluded.push({...(includeIds?{eventId:e.id}:{}),name:title(e),kind:e.type,date:e.date,reason});
  if(noGo.has(e.id))exclude('No go');
  else if(!validTimes(e))exclude('Check times');
  else if(serviceDate>=openNight)exclude('Awaiting close');
  else eligible.push({event:e,serviceDate});
 }
 return {start,end,through,excluded,eligible};
}

export function activityDates(range:Range,date:string,openNight:string,events:CalendarEvent[],noGo:ReadonlySet<string>){
 const {eligible}=prepare(events,activityWindow(range,date),openNight,noGo,false,openNight);
 return [...new Set(eligible.map(item=>item.serviceDate))].sort();
}

export function buildActivityReport(range:Range,date:string,today:string,events:CalendarEvent[],sales:ActivitySales,noGo:ReadonlySet<string>=new Set(),bounds=activityWindow(range,date),includeIds=false,openNight=today):ActivityReport{
 const {start,end,through,eligible,excluded}=prepare(events,bounds,today,noGo,includeIds,openNight);
 const groups=new Map<string,{name:string;kind:Kind;nights:Map<string,number>;events:Showing[]}>();
 const series=new Map<string,string>(),occurrences=new Map<string,number>();
 for(const {event:e,serviceDate} of eligible){
  if(e.recurrenceSeriesId)series.set(e.recurrenceSeriesId,title(e));
  occurrences.set(serviceDate,(occurrences.get(serviceDate)??0)+1);
 }
 for(const {event:e,serviceDate} of eligible){
  const name=e.recurrenceSeriesId?series.get(e.recurrenceSeriesId)!:title(e);
  const net=sales.get(serviceDate);
  if(net===undefined||!Number.isSafeInteger(Math.round(net*100))){
   excluded.push({...(includeIds?{eventId:e.id}:{}),date:e.date,name,kind:e.type,reason:'Missing Bar sales'});
   continue;
  }
  const key=e.type+':'+name.normalize('NFKC').toLowerCase();
  const group=groups.get(key)??{name,kind:e.type,nights:new Map<string,number>(),events:[] as Showing[]};
  // Keep the drill-down for every occurrence, but a second slot of the same
  // activity on the same night must never increase its revenue or night count.
  group.nights.set(serviceDate,Math.round(net*100));
  group.events.push({...(includeIds?{eventId:e.id}:{}),date:e.date,serviceDate,start:e.start,end:e.end,sales:net,shared:occurrences.get(serviceDate)!>1});
  groups.set(key,group);
 }
 const rankings=[...groups.values()].map(({name,kind,nights,events})=>{
  const count=nights.size;
  const cents=[...nights.values()].reduce((sum,n)=>sum+n,0);
  const weekdays=names.flatMap((day,index)=>{
   const rows=[...nights].filter(([night])=>weekday(night)===index);
   if(!rows.length)return [];
   const net=rows.reduce((sum,[,amount])=>sum+amount,0);
   return [{day,count:rows.length,average:Math.round(net/rows.length)/100}];
  });
  return {name,kind,count,total:cents/100,average:Math.round(cents/count)/100,weekdays,events};
 }).sort((a,b)=>b.average-a.average||b.count-a.count||a.name.localeCompare(b.name));
 return {ok:true,range,start,end,today,through,rankings,excluded:excluded.sort((a,b)=>a.date.localeCompare(b.date))};
}
