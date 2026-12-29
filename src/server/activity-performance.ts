import {activityDates,buildActivityReport,type ActivitySales} from '@/domain/activity-performance';
import {BAR_REPORT_PROPERTY} from '@/domain/bar-performance-access';
import {briefingKey,type BriefRecord} from '@/domain/event-board';
import {programmingScope} from '@/domain/frontdesk-programming';
import type {CalendarEvent} from '@/domain/tools';
import {readSharedDocumentFields,readSharedDocumentFieldsMany} from './house-store';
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

export async function readActivityPerformance(range:'week'|'month',date:string,today:string){
 if((process.env.CLOUDBEDS_PROPERTY_ID||BAR_REPORT_PROPERTY)!==BAR_REPORT_PROPERTY)throw new Error('Property unavailable');
 const doc=await readSharedDocumentFields('tools',['calendarEvents']);
 const events=(doc?.state as {calendarEvents?:CalendarEvent[]}|undefined)?.calendarEvents;
 if(doc?.scope!=='tools'||!Array.isArray(events))throw new Error('Calendar unavailable');
 const dates=activityDates(range,date,today,events);
 const briefs=await readSharedDocumentFieldsMany(dates.map(programmingScope),[briefingKey]);
 const noGo=new Set<string>();
 for(const e of events){
  const state=briefs.get(programmingScope(e.date))?.state as Record<string,Record<string,BriefRecord>>|undefined;
  if(state?.[briefingKey]?.[e.id]?.decision?.value==='NO GO')noGo.add(e.id);
 }
 const needed=activityDates(range,date,today,events,noGo);
 const archives=needed.length?await getArchivedParrotDays(needed[0],needed[needed.length-1],true):new Map<string,ArchivedParrotDay>();
 return buildActivityReport(range,date,today,events,closedSales(archives,needed),noGo);
}
