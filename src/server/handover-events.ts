import {occurrenceWork} from '@/domain/weekly-action-dates';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {operatingDateFor} from '@/domain/operating-day';
import {eventWorkAnchor} from '@/domain/handover-event-link';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import type {WorkItem,WorkRead} from '@/domain/handover-work';
import {actionForTeam,actionTeam,briefingTeam as resolveBriefingTeam,briefingKey,briefTeams,captureTeam,checkLabels,currentBrief,eventEnded,eventStage,stages,validDay,type BriefRecord,type Team} from '@/domain/event-board';
import {buildEventDaySheet,mexicoCityMinute} from '@/domain/event-day-sheet';
import {hasPendingExtraChecks} from '@/domain/event-extra-checks';
import {eventCommandHref} from '@/domain/event-builder-navigation';
import {eventOwnerRole,type EventRole} from '@/domain/event-role-schedule';
import {programmingCheckKeys,programmingScope} from '@/domain/frontdesk-programming';
import {scheduleInterval,weekStartForDate} from '@/domain/schedule-roster';
import type {CalendarEvent,EventDepartmentWork,EventPlan,ScheduleAssignment,ToolsState} from '@/domain/tools';
import {getSharedDocumentsRaw,readSharedDocumentFields,getSharedDocumentMetadata,type SharedDocument} from './house-store';

type Source=Pick<ToolsState,'calendarEvents'|'eventPlans'|'scheduleAssignments'|'schedulePublications'> & Partial<Pick<ToolsState,'people'>>;
type EventRecipients=ReadonlyMap<string,{userId:string;deskOnly:boolean}>;
type State=Record<string,unknown>;
type Routing=Pick<WorkItem,'ownerId'|'suggestedId'|'gap'>;
const text=(value:unknown):value is string=>typeof value==='string'&&!!value.trim();
const object=(value:unknown):value is State=>!!value&&typeof value==='object'&&!Array.isArray(value);
const clock=(time:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const instant=(value:string)=>/^\d{4}-\d{2}-\d{2}T/.test(value)&&validDay(value.slice(0,10))&&clock(value.slice(11));
const eligibleEvent=(e:CalendarEvent)=>e.status==='PUBLISHED'&&['EVENT','ACTIVITY','SPECIAL_DATE'].includes(e.type)&&!e.briefArchive&&!e.recurrenceArchived;

function byId<T>(rows:T[],key:(row:T)=>string){
 const map=new Map<string,T|null>();
 for(const row of rows){
  const id=key(row);
  map.set(id,map.has(id)?null:row);
 }
 return map;
}

function role(label?:string):EventRole|undefined{
 const key=label?.trim().toLowerCase().replace(/[_\s-]+/g,' ');
 if(key==='night reception'||key==='night front desk'||key==='front desk lead')return 'Front Desk';
 if(key==='night guard'||key==='night staff')return 'Night';
 if(key==='cleaning lead')return 'Cleaning';
 if(key==='activity'||key==='events')return 'Event Lead';
 return eventOwnerRole(key);
}
function shiftRole(shift:ScheduleAssignment){
 // A Night assignment might be Reception or a guard. Do not mix the two.
 if(shift.function==='Night'&&/^(night reception|reception|front desk|night front desk)$/i.test(shift.position.split('·',1)[0].trim()))return 'Front Desk';
 return role(shift.function);
}

/** Match a published shift at the action minute. The UTC suffix is only the
 * wall-minute arithmetic used by scheduleInterval, never a timezone conversion.
 * A scheduled owner is a projection for Handover only. No rights in Event
 * Command or staff assignments are written to the event or the roster. */
function coverage(state:Source,eligible:Set<string>,today:string,recipients?:EventRecipients){
 const people=byId(state.people??[],p=>p.id);
 const bindings=byId((state.people??[]).filter(p=>p.authUserId),p=>p.authUserId!);
 const volunteer=/(?:^|[^a-z])(?:volunteers?|voluntari[oa]s?)(?:$|[^a-z])/i;
 const shifts=new Map<number,Array<{start:number;end:number;row:ScheduleAssignment;role?:EventRole}>>();
 const titleSlots=byId(state.calendarEvents.filter(eligibleEvent),e=>e.date+':'+e.title);
 for(const row of state.scheduleAssignments??[]){
  if(row.status!=='PUBLISHED')continue;
  // A volunteer may assist at the same time as the responsible staff shift.
  if(volunteer.test(row.position)||volunteer.test(row.templateSlotId||'')||
    row.personId&&people.get(row.personId)?.staffType==='VOLUNTEER')continue;
  const week=weekStartForDate(row.date),publication=state.schedulePublications?.[week];
  if(publication&&(publication.weekStart!==week||publication.status!=='PUBLISHED'))continue;
  const span=scheduleInterval(row);
  if(!span)continue;
  const entry={...span,row,role:shiftRole(row)};
  // Index both days of overnight shifts once, including Sunday into Monday.
  for(let day=Math.floor(span.start/1440);day*1440<span.end;day++){
   if(!shifts.has(day))shifts.set(day,[]);
   shifts.get(day)!.push(entry);
  }
 }
 return (e:CalendarEvent,job:EventRole|undefined,due:string|null,department:string):Routing=>{
  if(job==='Event Lead'&&e.eventLeadPersonId){
   return eligible.has(e.eventLeadPersonId)?{ownerId:e.eventLeadPersonId}:{ownerId:null,gap:'Check event lead'};
  }
  if(!job)return {ownerId:null,gap:'Confirm owner'};
  if(!due||!instant(due))return {ownerId:null,gap:'Confirm time'};
  const minute=Date.parse(due+':00Z')/60000;
  let candidates=(shifts.get(Math.floor(minute/1440))??[]).filter(s=>s.role===job&&s.start<=minute&&minute<s.end&&(!s.row.activityId||s.row.activityId===e.id));
  if(job==='Event Lead'){
   const linked=candidates.filter(s=>s.row.activityId===e.id);
   // Match a legacy title only when its dated occurrence is unambiguous.
   const named=candidates.filter(s=>!s.row.activityId&&s.row.date===e.date&&s.row.position===e.title);
   if(!linked.length&&named.length&&!titleSlots.get(e.date+':'+e.title))return {ownerId:null,gap:'Confirm event host'};
   candidates=linked.length?linked:named.length?named:candidates.filter(s=>!s.row.activityId&&
    /^(?:(?:activity|activities|event) (?:lead|host|staffing|shift)|activities|host|shift)$/i.test(s.row.position.trim()));
  }
  if(candidates.length>1)return {ownerId:null,gap:'Overlapping shifts'};
  const row=candidates[0]?.row;
  if(!row)return {ownerId:null,gap:'No published cover'};
  const id=row.personId;
  if(!id||!eligible.has(id))return {ownerId:null,gap:'Check staff account'};
  // Preserve suggestions for legacy shifts and old work. A schedule alone
  // never makes somebody the Event Lead or resolves a conflicting role.
  if(!recipients||!state.schedulePublications?.[weekStartForDate(row.date)]||
    job==='Event Lead'||role(department)!==job||e.date<today&&due<today+'T07:00'){
   return {ownerId:null,suggestedId:id,gap:'Confirm cover'};
  }
  const login=recipients.get(id),person=people.get(id);
  if(!login||!person?.active||!person.authUserId||login.userId!==person.authUserId||
    bindings.get(login.userId)!==person||login.deskOnly&&job!=='Front Desk'){
   return {ownerId:null,gap:'Check staff account'};
  }
  return {ownerId:id,suggestedId:id};
 };
}

function actionDue(e:CalendarEvent,a:EventDepartmentWork){
 if(a.scheduledAt)return instant(a.scheduledAt)?a.scheduledAt:null;
 // Legacy day offsets do not establish an execution minute.
 const offset=a.daysBefore;
 if(offset===undefined||!Number.isSafeInteger(offset)||offset<0)return null;
 const day=new Date(Date.parse(e.date)-offset*86400000);
 if(!Number.isFinite(day.getTime()))return null;
 const date=day.toISOString().slice(0,10);
 return validDay(date)?date:null;
}

function occurrence(e:CalendarEvent,plan:EventPlan|undefined,saved:State,route:ReturnType<typeof coverage>,eligible:Set<string>,now:Date):WorkRead{
 const items:WorkItem[]=[],issues:string[]=[];
 const records=saved[briefingKey];
 if(records!=null&&!object(records))throw Error('Invalid opening records.');
 const raw=records&&Object.hasOwn(records,e.id)?records[e.id]:{};
 if(!object(raw))throw Error('Invalid opening record.');
 const record=currentBrief(raw as BriefRecord);
 if(record.decision?.value==='NO GO')return {items,issues};
 if(record.decision!=null&&record.decision.value!=='GO')throw Error('Invalid opening decision.');
 const leadId=e.eventLeadPersonId&&eligible.has(e.eventLeadPersonId)?e.eventLeadPersonId:null;
 const prefix='event:'+encodeURIComponent(e.id)+':';
 function add(kind:'action'|'check'|'extra'|'team',key:string,title:string,department:string,job:EventRole|undefined,
  due:string|null,status:string,blocked:string|null=null,createdAt:string|null=null,ownerRole?:string){
  const id=prefix+kind+':'+encodeURIComponent(key);
  const routing=route(e,job,due,department);
  const briefingTeam=kind==='team'?resolveBriefingTeam(key):kind==='check'&&key==='brief'?'Front Desk':undefined;
  items.push({id,source:'Event',sourceRef:id,occurrenceDate:e.date,...(kind==='check'?{deskStart:e.start}:{}),leadId,department,due,createdAt,blocked,briefingTeam,ownerRole:ownerRole||job,
   status:briefingTeam?(record.instructions?.[briefingTeam]?'Brief saved · pending':'Briefing pending'):status,
   title:e.title+' · '+(briefingTeam?'Confirm '+briefingTeam+' briefing':title),permission:'EVENTS_VIEW',href:plan?eventCommandHref(e)+'#'+eventWorkAnchor(kind,key):null,
   ...routing,gap:routing.gap||(!due||!instant(due)?'Confirm time':null)});
 }
 const sheet=buildEventDaySheet(e,plan??{},now);
 const rows=[...sheet.rows,...sheet.unscheduled];
 const actions=byId(plan?.departmentWork??[],a=>a.id);
 for(const {action:a,unresolvedDependencies} of rows){
  if(!text(a.id)||!actions.get(a.id)||!text(a.task)||!text(a.department)||!['OPEN','DONE','BLOCKED'].includes(a.status)){
   issues.push('An event checklist action needs review.');continue;
  }
  if(a.status==='DONE')continue;
  const due=actionDue(e,a);
  if(a.scheduledAt&&!due)issues.push('An event action has invalid timing.');
  const blocked=a.status==='BLOCKED'?'Blocked in Event Command':
   unresolvedDependencies.length||a.dependencyIds?.some(id=>actions.get(id)?.status!=='DONE')?'Waiting on a prerequisite':null;
  const stage=stages[eventStage(e,a)];
  // A free-text name or supporting department never creates a second assignment.
  const team=actionTeam(a);
  add('action',a.id,a.task,team,role(a.owner?.trim()||team),due,stage,blocked,null,a.owner?.trim());
 }

 // Opening and team receipts are locked after the occurrence. In contrast,
 // open plan actions above remain canonical until done, even months later.
 if(e.type==='SPECIAL_DATE'||eventEnded(e,sheet.nowLocal))return {items,issues};
 if(!clock(e.start)||!clock(e.end))return {items,issues:[...issues,'Event opening time is unavailable.']};
 const due=e.date+'T'+e.start;
 for(const key of programmingCheckKeys){
  const flag=saved[e.id+':'+key];
  if(flag!==undefined&&typeof flag!=='boolean'){issues.push('An event opening check is unconfirmed.');continue;}
  if(flag===true)continue;
  // Front Desk cannot override the lead's hold on event-specific checks.
  const held=key==='readiness'&&record.extraChecks?.length&&(record.decision?.value!=='GO'||hasPendingExtraChecks(record));
  add('check',key,checkLabels[key],'Front Desk','Front Desk',due,'Preflight',held?'Awaiting Go in Event Command':null);
 }
 if(!plan)return {items,issues};
 const extras=record.extraChecks??[],extraById=byId(extras,x=>x.id);
 for(const check of extras){
  if(!text(check.id)||!extraById.get(check.id)||!text(check.label)){issues.push('An event-specific check needs review.');continue;}
  if(!check.done)add('extra',check.id,check.label,'Event Lead','Event Lead',due,'Preflight',null,check.added?.at??null);
 }
 // Mirrors EventOpening's required team receipts. Front Desk is already
 // represented by the single shared "brief" check, not by a second receipt.
 for(const team of Object.keys(briefTeams) as Team[]){
  if(team==='Front Desk'||record.teams?.[team])continue;
  if(record.instructions?.[team]||team==='Security'&&plan.securityPlan?.trim()||
    team===captureTeam&&plan.contentCapture?.length||rows.some(r=>actionForTeam(r.action,team))){
   add('team',team,'Brief '+team,'Event Lead','Event Lead',due,'Preflight');
  }
 }
 return {items,issues};
}

// Briefs are the largest part of Tools. Reuse an immutable snapshot only after
// checking the current canonical revision. Never cache access, decisions or results.
let briefSnapshot:SharedDocument|null=null;
async function calendarSnapshot(){
 if((process.env.CLOUDBEDS_PROPERTY_ID||HANDOVER_PROPERTY)!==HANDOVER_PROPERTY)throw Error('Event property unavailable.');
 if(briefSnapshot){
  const revision=await getSharedDocumentMetadata('tools');
  if(!revision)throw Error('Event calendar unavailable.');
  if(revision.revision===briefSnapshot.revision&&revision.updatedAt===briefSnapshot.updatedAt)return briefSnapshot;
 }
 const current=await readSharedDocumentFields('tools',['calendarEvents','eventPlans','scheduleAssignments','schedulePublications','people']);
 if(current?.updatedAt&&current.revision>0)briefSnapshot=current;
 return current;
}

/** Read the persisted calendar, never a drag/parking preview or the template.
 * Every dated action ID is namespaced by occurrence and stable across moves. */
export async function readHandoverEvents(eligible:Set<string>,recipients?:EventRecipients):Promise<WorkRead>{
 return readDatedWork(eligible,await calendarSnapshot(),undefined,recipients);
}

// A watch read and its Person binding must use one revision. Resolve only
// published assignments on the server, never a name or an ID from the browser.
export async function watchEventLead(actor:{id:string;userCode:string}){
 const doc=await calendarSnapshot();
 const state=doc?.state as ToolsState|undefined;
 if(!Array.isArray(state?.people))throw Error('People unavailable.');
 const lead=explicitPersonForAuthUser(state.people,actor.id,actor.userCode);
 if(!lead||lead.staffType==='VOLUNTEER')return {cues:[],incomplete:false};
 if(state.people.filter(p=>p.id===lead.id).length!==1)throw Error('Ambiguous lead assignment.');
 const now=new Date(),start=operatingDateFor(now)+'T07:00',local=mexicoCityMinute(now);
 const until=mexicoCityMinute(new Date(now.getTime()+600000));
 const result=await readDatedWork(new Set([lead.id]),doc,{id:lead.id,start,until,now});
 const cues=result.items.flatMap(item=>{
  if(item.leadId!==lead.id||!item.href||!item.due||!instant(item.due)||item.due<start||item.due>until)return [];
  return [{href:item.href,title:item.title,due:item.due,blocked:!!item.blocked,
   status:item.due<local?'Overdue':item.due===local?'Due now':'Due soon'}];
 }).sort((a,b)=>a.due.localeCompare(b.due)||a.title.localeCompare(b.title));
 return {cues,incomplete:result.issues.length>0};
}

async function readDatedWork(eligible:Set<string>,doc:SharedDocument|null,watch?:{id:string;start:string;until:string;now:Date},recipients?:EventRecipients):Promise<WorkRead>{
 const items:WorkItem[]=[],issues=new Set<string>();
 const state=doc?.state as Source|undefined;
 if(doc?.scope!=='tools'||!Array.isArray(state?.calendarEvents)||!Array.isArray(state.eventPlans))throw Error('Event calendar unavailable.');
 if(!watch&&!Array.isArray(state.scheduleAssignments))issues.add('Event shift coverage is unavailable.');
 if(state.schedulePublications!=null&&!object(state.schedulePublications))throw Error('Event schedule publication unavailable.');
 const eventById=byId(state.calendarEvents,e=>e.id),byEvent=byId(state.eventPlans,p=>p.eventId),plans=byId(state.eventPlans,p=>p.id);
 const now=watch?.now??new Date(),local=mexicoCityMinute(now),dates=new Map<string,CalendarEvent[]>();
 const route=watch?()=>({ownerId:null}):coverage(state,eligible,operatingDateFor(now),recipients);
 for(const e of state.calendarEvents){
  if(!eligibleEvent(e))continue;
  if(watch&&(e.eventLeadPersonId!==watch.id||e.type==='SPECIAL_DATE'))continue;
  const plan=byEvent.get(e.id);
  if(!text(e.id)||!text(e.title)||!eventById.get(e.id)||!validDay(e.date)||plan===null||plan&&(!text(plan.id)||!plans.get(plan.id))){
   issues.add('An event or brief could not be uniquely identified.');continue;
  }
  if(plan&&plan.status!=='PUBLISHED'||!plan&&e.type==='SPECIAL_DATE')continue;
  if(watch){
   // Older pending work remains in Handover. Keep prompts to this service
   // day and the next ten minutes, including after midnight and next-day prep.
   const start=e.date+'T'+e.start;
   if(!plan||(start<watch.start||start>watch.until)&&!occurrenceWork(e,plan.departmentWork??[]).some(a=>
     a.executionRequired!==false&&a.status!=='DONE'&&a.scheduledAt&&a.scheduledAt.slice(0,10)>=watch.start.slice(0,10)&&a.scheduledAt.slice(0,10)<=watch.until.slice(0,10)))continue;
  }
  // Closed opening receipts are locked. Skip historical document reads only
  // when there is also no executable department work left to inspect.
  if(eventEnded(e,local)&&!plan?.departmentWork?.some(a=>a.executionRequired!==false&&a.status!=='DONE'))continue;
  if(!dates.has(e.date))dates.set(e.date,[]);
  dates.get(e.date)!.push(e);
 }
 const days=[...dates.keys()];
 // The store bounds batches at 80 scopes. A failed batch must not silently
 // clear the board or create tasks for events that might be on No-Go.
 for(let start=0;start<days.length;start+=80){
  const batch=days.slice(start,start+80);
  let docs;
  try{docs=await getSharedDocumentsRaw(batch.map(programmingScope));}
  catch{issues.add('Some event opening decisions could not be checked.');continue;}
  for(const date of batch){
   const scope=programmingScope(date),source=docs.get(scope),saved=source?source.state:{};
   if(!object(saved)||source&&(source.scope!==scope||!Number.isSafeInteger(source.revision)||source.revision<1)){issues.add('Some event opening decisions could not be checked.');continue;}
   for(const event of dates.get(date)!){
    try{
     const read=occurrence(event,byEvent.get(event.id)??undefined,saved,route,eligible,now);
     items.push(...read.items);
     for(const issue of read.issues)issues.add(issue);
    }catch{issues.add('An event checklist could not be confirmed.');}
   }
  }
 }
 return {items,issues:[...issues]};
}
