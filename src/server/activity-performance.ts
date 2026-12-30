import {activityCandidates,activityDates,activityWindow,buildActivityReport,type ActivitySales,type ActivityReport,type ActivityResult} from '@/domain/activity-performance';
import {BAR_REPORT_PROPERTY} from '@/domain/bar-performance-access';
import {briefingKey,type BriefRecord} from '@/domain/event-board';
import {activityOutcomes} from '@/domain/activity-outcomes';
import {activityMoney} from '@/domain/activity-money';
import {eventCommandHref} from '@/domain/event-builder-navigation';
import {completionTime} from '@/domain/preflight-timing';
import {shiftServiceDate} from '@/domain/reporting-period';
import {programmingCheckKeys,programmingScope} from '@/domain/frontdesk-programming';
import type {CalendarEvent,EventPlan} from '@/domain/tools';
import {getSharedDocumentsRaw,readSharedDocumentFields,readSharedDocumentFieldsMany} from './house-store';
import {finishedOrdersByCreation} from './bar-overnight-sales';
import {getArchivedParrotDays,type ArchivedParrotDay} from './parrot-history-read';

const minute=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',minute:'2-digit'});
// Use Bar Performance's validated finished checks. Its hourly totals cannot
// distinguish a 19:30 start from a 19:00 start, so retain the minute here.
export function closedSales(archives:Map<string,ArchivedParrotDay>,dates:string[]){
 const days:ActivitySales=new Map();
 for(const date of dates){
  const day=archives.get(date);
  if(!day?.itemDetail||day.date!==date)continue;
  const checks=finishedOrdersByCreation(date,day.itemDetail);
  if(!checks||checks.length!==day.orders)continue;
  const opened=new Map(day.itemDetail.orders.map(o=>[o.uuid,o.createdAt]));
  const orders=checks.map(check=>({
   minute:check.hour*60+Number(minute.format(new Date(String(opened.get(check.id))))),
   net:check.net
  }));
  if(orders.some(o=>!Number.isInteger(o.minute)))continue;
  if(orders.reduce((sum,o)=>sum+Math.round(o.net*100),0)!==Math.round(day.revenue*100))continue;
  days.set(date,orders);
 }
 return days;
}

function deskChecks(e:CalendarEvent,state:Record<string,unknown>):ActivityResult['desk']{
 const values=programmingCheckKeys.map(key=>state[e.id+':'+key]);
 const start=Date.parse(e.date+'T'+e.start+':00-06:00');
 const receipt=Date.parse(completionTime(state,e.id,undefined,start)??'');
 if(!values.some(v=>typeof v==='boolean')&&!Number.isFinite(receipt))return null;
 return {checked:values.filter(v=>v===true).length,total:values.length,
  beforeStart:Number.isFinite(receipt)&&Number.isFinite(start)?receipt<start:null};
}

export async function readActivityPerformance(range:'week'|'month',date:string,today:string,details?:{financial:boolean}):Promise<ActivityReport>{
 if((process.env.CLOUDBEDS_PROPERTY_ID||BAR_REPORT_PROPERTY)!==BAR_REPORT_PROPERTY)throw new Error('Property unavailable');
 const doc=await readSharedDocumentFields('tools',details?['calendarEvents','eventPlans']:['calendarEvents']);
 const tools=doc?.state as {calendarEvents?:CalendarEvent[];eventPlans?:EventPlan[]}|undefined;
 const events=tools?.calendarEvents;
 if(doc?.scope!=='tools'||!Array.isArray(events))throw new Error('Calendar unavailable');
 const bounds=activityWindow(range,date);
 const selected=activityCandidates(events,bounds.start,bounds.end);
 const scopes=[...new Set(selected.map(e=>programmingScope(e.date)))];
 const briefs=details?await getSharedDocumentsRaw(scopes):await readSharedDocumentFieldsMany(scopes,[briefingKey]);
 const noGo=new Set<string>();
 const results:ActivityResult[]=[];
 const plans=tools?.eventPlans??[];
 for(const e of selected){
  const state=(briefs.get(programmingScope(e.date))?.state??{}) as Record<string,unknown>;
  const brief=(state[briefingKey] as Record<string,BriefRecord>|undefined)?.[e.id];
  if(brief?.decision?.value==='NO GO')noGo.add(e.id);
  if(!details||e.date<bounds.start||e.date>bounds.end||e.date>=today)continue;
  const matches=plans.filter(p=>p.eventId===e.id);
  const plan=matches.length===1&&matches[0].id&&plans.filter(p=>p.id===matches[0].id).length===1?matches[0]:undefined;
  results.push({
   eventId:e.id,kind:e.type,title:e.title.trim(),date:e.date,start:e.start,end:e.end,
   href:eventCommandHref(e)+(plan&&plan.status!=='ARCHIVED'?'#event-results':''),
   outcomes:activityOutcomes(e,plan,brief),desk:deskChecks(e,state),
   ...(details.financial?{money:activityMoney(e,plans)}:{}),
  });
 }
 // A user viewing operational results alone never queries the Bar archive.
 if(details&&!details.financial){
  const through=bounds.start>=today?null:bounds.end<today?bounds.end:shiftServiceDate(today,-1);
  return {ok:true,range,...bounds,today,through,financial:false,rankings:[],excluded:[],results};
 }
 const needed=activityDates(range,date,today,events,noGo);
 let sales:ActivitySales,barUnavailable=false;
 try{
  const archives=needed.length?await getArchivedParrotDays(needed[0],needed[needed.length-1],true):new Map<string,ArchivedParrotDay>();
  sales=closedSales(archives,needed);
 }catch(error){
  if(!details)throw error;
  sales=new Map();
  barUnavailable=true;
 }
 const report=buildActivityReport(range,date,today,events,sales,noGo,bounds,Boolean(details));
 return details?{...report,financial:true,barUnavailable,results}:report;
}
