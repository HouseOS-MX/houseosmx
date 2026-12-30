import {activityCandidates,activityNight,activityDates,activityWindow,buildActivityReport,type ActivitySales,type ActivityReport,type ActivityResult} from '@/domain/activity-performance';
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
import {closedNightSales} from './activity-night-sales';
import {operatingDateFor} from '@/domain/operating-day';
import {getArchivedParrotDays,type ArchivedParrotDay} from './parrot-history-read';

function deskChecks(e:CalendarEvent,state:Record<string,unknown>):ActivityResult['desk']{
 const values=programmingCheckKeys.map(key=>state[e.id+':'+key]);
 const start=Date.parse(e.date+'T'+e.start+':00-06:00');
 const receipt=Date.parse(completionTime(state,e.id,undefined,start)??'');
 if(!values.some(v=>typeof v==='boolean')&&!Number.isFinite(receipt))return null;
 return {checked:values.filter(v=>v===true).length,total:values.length,
  beforeStart:Number.isFinite(receipt)&&Number.isFinite(start)?receipt<start:null};
}

export async function readActivityPerformance(range:ActivityReport['range'],date:string,today:string,details?:{financial:boolean}):Promise<ActivityReport>{
 if((process.env.CLOUDBEDS_PROPERTY_ID||BAR_REPORT_PROPERTY)!==BAR_REPORT_PROPERTY)throw new Error('Property unavailable');
 const doc=await readSharedDocumentFields('tools',details?['calendarEvents','eventPlans']:['calendarEvents']);
 const tools=doc?.state as {calendarEvents?:CalendarEvent[];eventPlans?:EventPlan[]}|undefined;
 const events=tools?.calendarEvents;
 if(doc?.scope!=='tools'||!Array.isArray(events))throw new Error('Calendar unavailable');
 const bounds=activityWindow(range,date);
 const openNight=operatingDateFor();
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
  if(!details||activityNight(e)>=today)continue;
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
  const through=bounds.start>=openNight?null:bounds.end<openNight?bounds.end:shiftServiceDate(openNight,-1);
  return {ok:true,range,...bounds,today,through,financial:false,rankings:[],excluded:[],results};
 }
 const needed=activityDates(range,date,openNight,events,noGo);
 let sales:ActivitySales,barUnavailable=false;
 try{
  const archives=needed.length?await getArchivedParrotDays(needed[0],shiftServiceDate(needed[needed.length-1],1),true):new Map<string,ArchivedParrotDay>();
  sales=await closedNightSales(archives,needed,openNight);
 }catch(error){
  if(!details)throw error;
  sales=new Map();
  barUnavailable=true;
 }
 const report=buildActivityReport(range,date,today,events,sales,noGo,bounds,Boolean(details),openNight);
 return details?{...report,financial:true,barUnavailable,results}:report;
}
