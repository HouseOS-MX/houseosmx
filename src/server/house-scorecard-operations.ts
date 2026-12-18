import {BAR_REPORT_PROPERTY as property} from '@/domain/bar-performance-access';
import type {Operations} from '@/domain/house-scorecard';
import {checkIds} from '@/domain/house-manager-day';
import {weekStartForDate} from '@/domain/schedule-roster';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from '@/domain/cloudbeds-work';
import {completedBedInspections} from '@/domain/inspection-day-summary';
import type {ScheduleAssignment,SchedulePublication} from '@/domain/tools';
import {readSharedDocumentFieldsMany,getSharedDocumentsRaw} from './house-store';

export type ReviewRights={moments?:boolean;manager:boolean;notes:boolean;schedule:boolean;inspections:boolean;briefs:boolean};
const manager=(d:string)=>'house-manager-day:'+property+':'+d;
const brief=(d:string)=>'published-daily-house-brief:'+d;
const usedChecks=[...checkIds.filter(key=>/^(afternoon-huddle|handover|bar-activity)-/.test(key)),'bar-activity-1'];

export function shiftSummary(date:string,value:unknown):Operations['staff']{
  const tools=value as {scheduleAssignments:ScheduleAssignment[];schedulePublications?:Record<string,SchedulePublication>;calendarEvents?:{id:string;date:string;type:string;status:string;briefArchive?:unknown;recurrenceArchived?:boolean}[]};
  if(!Array.isArray(tools?.scheduleAssignments))return null;
  const week=weekStartForDate(date),publication=tools.schedulePublications?.[week];
  const shifts=tools.scheduleAssignments.filter(r=>r.date===date&&r.status==='PUBLISHED');
  const byFunction:Record<string,number>={};
  for(const s of shifts)byFunction[s.function]=(byFunction[s.function]??0)+1;
  const people=(rows:ScheduleAssignment[])=>Array.from(new Set(rows.map(r=>r.person?.trim()).filter(Boolean)));
  const activities=shifts.filter(r=>r.function==='Activities');
  const events=new Set(tools.calendarEvents?.filter(e=>e.date===date&&e.status==='PUBLISHED'&&['ACTIVITY','EVENT'].includes(e.type)&&!e.briefArchive&&!e.recurrenceArchived).map(e=>e.id));
  const unmatched=activities.filter(r=>!r.activityId||!events.has(r.activityId));
  return {published:publication?.weekStart===week&&publication.status==='PUBLISHED',shifts:shifts.length,byFunction,
    managers:people(shifts.filter(r=>r.function==='Management'&&/house manager|house responsible|gerente de casa/i.test(r.position))),
    closers:people(shifts.filter(r=>r.function==='Bar'&&/clos(e|ing)|cierre/i.test(r.position))),
    morningVolunteer:shifts.some(r=>r.function==='Front Desk'&&/volunt/i.test(r.position)&&r.start<'12:00'),
    unlinked:unmatched.length,activityLabels:[...new Set(unmatched.map(r=>r.position).filter(Boolean))]};
}

export async function operatingRows(dates:string[],tools:unknown,rights:ReviewRights,now:Date):Promise<Operations[]>{
  const [checkRows,workRows,briefs]=await Promise.all([
    rights.manager?readSharedDocumentFieldsMany(dates.map(manager),[...usedChecks,'closing']).catch(()=>null):null,
    rights.inspections?getSharedDocumentsRaw(dates.map(cloudbedsWorkScope)).catch(()=>null):null,
    rights.briefs?readSharedDocumentFieldsMany(dates.map(brief),['date','generatedAt','version']).catch(()=>null):null
  ]);
  return dates.map(date=>{
    const checked=checkRows?.get(manager(date))?.state as Record<string,unknown>|undefined;
    const count=(prefix:string)=>usedChecks.filter(k=>k.startsWith(prefix+'-')&&checked?.[k]==='yes').length;
    const checks=checked?{huddle:count('afternoon-huddle'),hand:count('handover'),ready:count('bar-activity'),
      filed:typeof checked.closing==='string'?!!checked.closing.trim():null,
      note:rights.notes&&typeof checked.closing==='string'?checked.closing.trim():null}:null;
    const raw=workRows?.get(cloudbedsWorkScope(date))?.state;
    const work=raw&&typeof raw==='object'&&!Array.isArray(raw)?normalizeCloudbedsWorkRecord(raw):null;
    const verified=work?completedBedInspections(work,date,now.getTime()):null;
    const logged=work?Object.keys(work).filter(k=>k.startsWith('turnover-'+date+'-')&&k.length>('turnover-'+date+'-').length).length:0;
    const saved=briefs?.get(brief(date))?.state as {date:string;version:number;generatedAt:string}|undefined;
    return {date,staff:rights.schedule?shiftSummary(date,tools):null,checks,turnover:verified!==null&&logged>=verified&&logged>0?{verified,logged}:null,
      brief:saved?.date===date&&saved.version===1&&Date.parse(saved.generatedAt)<=now.getTime()?saved.generatedAt:null};
  });
}
