import {occurrenceWork} from '@/domain/weekly-action-dates';
import {readSharedDocumentFields,readSharedDocumentFieldsMany,type SharedDocument} from '@/server/house-store';
import {buildNationalityHistoryDay,NATIONALITY_HISTORY_FIELDS} from '@/server/nationality-history';
import {BAR_REPORT_PROPERTY,type BarReportDay,type BarRosterRow,type BarReportEvent} from '@/domain/bar-performance-report';
import type {CalendarEvent,EventPlan,ScheduleAssignment} from '@/domain/tools';
import {eventPerformanceRows} from '@/domain/event-performance';
import {shiftServiceDate} from '@/domain/reporting-period';

const fields=[...NATIONALITY_HISTORY_FIELDS,'data.today.date','data.today.counts'];
const record=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
const count=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null;
const time=(s:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?Number(s.slice(0,2))*60+Number(s.slice(3)):null;

export function withSavedGuestContext(day:BarReportDay,document:SharedDocument|null):BarReportDay{
 if(!document)return{...day,contextNote:(day.contextNote??'')+' No saved dated guest brief.'};
 const s=record(document.state),country=buildNationalityHistoryDay(day.date,document),counts=record(s['data.today.counts']);
 if(document.scope!=='daily-house-brief:'+day.date||s.version!==1||s.date!==day.date||s['data.today.date']!==day.date||s['data.today.property.id']!==BAR_REPORT_PROPERTY||!country.briefRefreshedAt)return{...day,contextNote:(day.contextNote??'')+' Saved guest scope or confirmation unavailable.'};
 const represented=country.represented,nationality=country.nationality;
 const countries=represented&&nationality?represented.countries.map(c=>{const explicit=nationality.countries.find(n=>(n.code??n.name)===(c.code??c.name))?.count??0;return{code:c.code??c.name,name:c.name,nationality:explicit,represented:c.count,residenceFallback:c.count-explicit,taps:null}}):null;
 return{...day,guestAt:country.briefRefreshedAt,guests:count(counts.inHouseGuests),arrivals:count(counts.arrivals),occupancy:typeof counts.occupancyPct==='number'&&Number.isFinite(counts.occupancyPct)&&counts.occupancyPct>=0&&counts.occupancyPct<=100?counts.occupancyPct:null,countries,unknownNationality:nationality?.unknownGuests??null,unknownCountry:represented?.unknownGuests??null,contextNote:(day.contextNote??'')+` Saved daily brief revision ${document.revision}; ${country.limitation}`};
}
export function withSavedToolsContext(day:BarReportDay,document:SharedDocument|null):BarReportDay{
 const state=record(document?.state);
 if(!document||document.scope!=='tools'||!Array.isArray(state.scheduleAssignments)||!Array.isArray(state.calendarEvents)||!Array.isArray(state.eventPlans))return{...day,contextNote:(day.contextNote??'')+' Saved roster and event context unavailable.'};
 const next=shiftServiceDate(day.date,1),previous=shiftServiceDate(day.date,-1);
 const from=Date.parse(day.date+'T07:00:00-06:00'),to=from+86400000;
 const assignments=(state.scheduleAssignments as ScheduleAssignment[]).filter(r=>r.status==='PUBLISHED');
 const rows=assignments.filter(r=>[previous,day.date,next].includes(r.date)&&['Bar','Front Desk','Night'].includes(r.function));
 const roster:BarRosterRow[]=rows.map(r=>({date:r.date,start:r.start,end:r.end,endDate:r.endDate??(r.end<r.start?shiftServiceDate(r.date,1):r.date),person:r.person,function:r.function,position:r.position,status:r.status,knownIdentity:Boolean(r.personId),location:r.location})).filter(r=>{
  const a=time(r.start),b=time(r.end);
  if(a===null||b===null)return false;
  const start=Date.parse(r.date+'T00:00:00-06:00')+a*60000,end=Date.parse(r.endDate+'T00:00:00-06:00')+b*60000;
  return end>start&&start<to&&end>from;
 });
 const plans=state.eventPlans as EventPlan[],events:BarReportEvent[]=(state.calendarEvents as CalendarEvent[]).filter(e=>e.date===day.date&&e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&['ACTIVITY','EVENT'].includes(e.type)).map(e=>{
  const p=plans.find(p=>p.eventId===e.id),facts=p?.performance?.facts??{},invites=occurrenceWork(e,p?.departmentWork??[]).filter(w=>/invit|promot|check.?in|announce/i.test(w.task));
  const leads=assignments.filter(r=>r.date===e.date&&r.activityId===e.id&&r.person).map(r=>r.person);
  const [outcome]=eventPerformanceRows([e],p?[p]:[]);
  const result={participants:outcome.participants,barRevenue:outcome.eventBarRevenue,basis:facts.EVENT_ATTRIBUTED_BAR_REVENUE?.revenueSalesBasis};
  return{result,lead:[...new Set(leads)].join(', ')||undefined,id:e.id,title:e.title,type:e.type,start:e.start,end:e.end,status:e.status,unique:facts.UNIQUE_EVENT_PARTICIPANTS?.value??null,peak:facts.PEAK_ATTENDANCE?.value??null,average:facts.AVERAGE_ATTENDANCE?.value??null,notes:Object.entries(p?.debrief??{}).filter(([,v])=>typeof v==='string'&&v).map(([k,v])=>k+': '+v).join('\n'),facts:Object.entries(facts).map(([metric,f])=>({metric,value:f?.value,source:f?.source,verification:f?.verification,at:f?.recordedAt,salesBasis:f?.revenueSalesBasis})),invitationTasks:invites.map(w=>({task:w.task,status:w.status,department:w.department,scheduledAt:w.scheduledAt})),doneInvites:invites.filter(w=>w.status==='DONE').length,allInvites:invites.length};
 });
 const hours=day.hours.map(h=>{
  const start=Date.parse(h.calendarDate+'T00:00:00-06:00')+h.hour*3600000,end=start+3600000;
  const relevant=roster.filter(r=>{const s=time(r.start),e=time(r.end);if(s===null||e===null)return false;const a=Date.parse(r.date+'T00:00:00-06:00')+s*60000,b=Date.parse(r.endDate+'T00:00:00-06:00')+e*60000;return Number.isFinite(a)&&Number.isFinite(b)&&a<end&&b>start;});
  const names=(functions:string[])=>relevant.filter(r=>functions.includes(r.function)).map(r=>`${r.person} (${r.position} · ${r.start}–${r.end}${r.endDate!==r.date?' ends '+r.endDate:''})`).join('; ');
  return{...h,bar:names(['Bar']),fd:names(['Front Desk','Night'])};
 });
 return{...day,roster,events,hours,contextAt:document.updatedAt,contextNote:(day.contextNote??'')+` Current saved Tools revision ${document.revision}, confirmed ${document.updatedAt}; dated plans and debrief, not actual attendance.`};
}
/** Additional dates use field-projected saved documents only; never producer/reconcile helpers. */
export async function additionalBarContext(days:BarReportDay[]):Promise<BarReportDay[]>{
 if(!days.length)return days;
 const [guestResult,toolsResult]=await Promise.allSettled([readSharedDocumentFieldsMany(days.map(d=>'daily-house-brief:'+d.date),fields),readSharedDocumentFields('tools',['scheduleAssignments','calendarEvents','eventPlans'])]);
 return days.map(d=>withSavedToolsContext(withSavedGuestContext(d,guestResult.status==='fulfilled'?guestResult.value.get('daily-house-brief:'+d.date)??null:null),toolsResult.status==='fulfilled'?toolsResult.value:null));
}
