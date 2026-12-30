import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {HANDOVER_PROPERTY,existingHandoverAccess,personalHandoverAccess,type HandoverContext,type HandoverSummary} from '@/domain/handover-context';
import {frontDeskEventHref} from '@/domain/handover-event-link';
import {sections} from '@/domain/house-manager-checklist';
import {isOperatingDate} from '@/domain/house-manager-day';
import {operatingDateFor} from '@/domain/operating-day';
import {requirementTimestamp} from '@/domain/requirement-timestamp';
import type {WorkItem,WorkBoard,WorkView,WorkRow,WorkRead} from '@/domain/handover-work';
import type {StoredUser} from './house-store';
import {canAccessAssignedTask} from './assigned-task-access';
import {readHandoverAccess} from './handover-access';
import {readHandoverEvents} from './handover-events';
import {readHandoverSources} from './handover-sources';
import {availableActions,checkSectionOrigin,digest,newTask,ownTask,readLedger,saveTrack,transition,WorkError,type Actor,type Track} from './handover-followups';

const desk=/^(front desk( lead)?|reception( manager)?|night( staff| guard)?)$/i;
type Directory=Awaited<ReturnType<typeof readHandoverAccess>>;
function dateValue(value:string|null,deadline=false){
 if(!value)return null;
 // Dated events after Mexico City's last daylight-saving transition use UTC−6.
 if(/^20(2[3-9]|[3-9]\d)-\d\d-\d\dT\d\d:\d\d$/.test(value)&&Number.isFinite(Date.parse(value+'-06:00')))
  return new Date(value+'-06:00').toISOString();
 try{return requirementTimestamp(value.length===10&&deadline?value+'T23:59:59':value)}
 catch{return null}
}
function permittedLink(profile:AccessProfile,item:WorkItem,day:string,mine:boolean){
 if(hasPermission(profile,'FRONT_DESK_VIEW')&&hasPermission(profile,'EVENTS_VIEW')&&hasPermission(profile,'SHIFT_EXECUTION')&&(!item.href?.startsWith('/operations/events/')||!hasPermission(profile,'EVENT_EDIT'))){
  const link=frontDeskEventHref(item,day);
  if(link)return link;
 }
 if(!item.href||!item.href.startsWith('/')||item.href.startsWith('//'))return null;
 if(item.href.startsWith('/operations/staff-overview/handoff/')){
  if(!mine||!personalHandoverAccess(profile))return null;
  return profile.frontDeskOnly?'/app?handoff='+encodeURIComponent(item.requirementId!):item.href;
 }
 if(item.permission&&!hasPermission(profile,item.permission))return null;
 return canAccessProductionPath(profile,item.href.split(/[?#]/)[0])?item.href:null;
}

export function projectBoard(access:Directory,profile:AccessProfile,actor:Actor,records:Record<string,Track>,source:WorkRead,day:string|null,now:string){
 const {team,people,eligible,onDuty,personId}=access;
 const wide=existingHandoverAccess(profile);
 const canCreate=actor.manager&&!!day;
 const names=new Map(people.map(p=>[p.id,p.name]));
 const teamIds=new Set(team.map(p=>p.id));
 const views:WorkView[]=[];
 if(personId)views.push('mine','team');
 views.push('following');
 if(personId)views.push('duty');
 if(wide)views.push('house','front-desk');
 const owned=Object.values(records).filter(t=>t.task).map(t=>[t.key,ownTask(t)] as const);
 const candidates=new Map([...source.items.map(i=>[digest([HANDOVER_PROPERTY,i.id]),i] as const),...owned]);
 const items=new Map<string,WorkItem>();
 const rows:WorkRow[]=[],today=operatingDateFor(new Date(now)),clock=Date.parse(now);
 const issues=[...new Set([...access.issues,...source.issues])];
 const name=(id?:string|null)=>id?names.get(id)||'Check staff profile':'Unassigned';
 for(const [key,base] of candidates){
  const t=records[key];
  // The published shift fills a vacancy, never a named assignment or accepted transfer.
  const scheduled=base.source==='Event'&&!!base.ownerId&&base.suggestedId===base.ownerId;
  const ownerId=scheduled&&t?.assigned?t.assigned:base.ownerId||(base.source==='Event'?t?.assigned:null)||null;
  const item:WorkItem={...base,ownerId,nextId:base.nextId||t?.offered||null};
  const assigned=!!personId&&ownerId===personId;
  const incoming=!!personId&&item.nextId===personId;
  const lead=!!personId&&item.leadId===personId;
  const following=t?.requester===actor.id||!!personId&&item.requesterId===personId;
  const returnWork=item.source==='Guest Care'&&item.status?.startsWith('Guest return · ');
  const canSeeReturn=returnWork&&hasPermission(profile,'GUEST_CASE_VIEW')&&canAccessProductionPath(profile,'/operations/guest-care');
  const reports=[...new Set([ownerId,item.nextId,returnWork?item.leadId:null])].filter((id):id is string=>!!id&&teamIds.has(id));
  const links:WorkView[]=[];
  if(assigned||incoming||lead&&(item.source==='Maintenance'||returnWork))links.push('mine');
  if(reports.length)links.push('team');
  if(following||lead&&item.source==='Event')links.push('following');
  if(onDuty(item))links.push('duty');
  const ownRepair=assigned||item.requesterId===personId&&!!personId;
  const scopedRepair=item.source==='Maintenance'&&!ownRepair&&!(['TOOLS','MAINTENANCE_ASSIGN','MAINTENANCE_VERIFY','MAINTENANCE_HISTORY_VIEW'] as const).some(p=>hasPermission(profile,p));
  // The shift screen filters tasks by their original assignment. A linked
  // requirement can transfer independently and cannot confer task access.
  const scopedShift=item.source==='Shift'&&!canAccessAssignedTask({assignedPersonId:base.shiftOwnerId===undefined?base.ownerId:base.shiftOwnerId,function:base.department},profile,personId);
  const restricted=scopedRepair||scopedShift;
  if(restricted){const i=links.indexOf('duty');if(i>=0)links.splice(i,1);}
  const readSource=!restricted&&(!item.permission||hasPermission(profile,item.permission));
  if(wide&&(readSource||item.source==='Requirement'||item.source==='House Manager'||item.source==='Event'&&hasPermission(profile,'EVENTS_VIEW'))){
   links.push('house');
   if(desk.test(item.department.replaceAll('_',' ')))links.push('front-desk');
  }
  if(!links.length||day&&!links.includes('house')&&!following)continue;
  const privateRow=!!item.sensitive||item.source==='Requirement'&&!hasPermission(profile,'OPERATIONS_VIEW');
  const visibleDetail=!privateRow&&(readSource||item.source==='House Manager'||item.source==='Event'&&(assigned||incoming));
  const detail=visibleDetail&&(assigned||incoming||actor.manager||following||lead||reports.length>0);
  const due=dateValue(item.due,true),created=dateValue(item.createdAt);
  const gap=ownerId&&!eligible.has(ownerId)?'Check owner access':item.nextId&&!eligible.has(item.nextId)?'Receiver unavailable':
    t?.assigned&&item.source==='Event'?(item.suggestedId&&item.suggestedId!==t.assigned?'Different from Schedule':null):item.gap||(!ownerId?'Needs owner':null);
  const actions=availableActions(item,t,actor,canCreate);
  const allowed=visibleDetail?actions:actions.filter(a=>a==='link');
  const blocked=t?.blocker||item.blocked;
  const sourceStatus=returnWork&&!canSeeReturn?'Open':item.status;
  const status=t?.closed?'Closed':item.nextId?'Awaiting acceptance':t?.review?item.source==='Event'?'Check in Event Command':'Awaiting verification':
   blocked?'Blocked':(sourceStatus||'Open').replaceAll('_',' ');
  const href=restricted||item.source==='Training'&&!assigned?null:permittedLink(profile,item,today,assigned||incoming);
  const eventDay=item.occurrenceDate||item.due?.slice(0,10);
  // A reminder may leave Current only when the original system identifies it
  // as historical and nobody has taken ownership or recorded a follow-up.
  const past=!t&&!ownerId&&!item.nextId&&!blocked&&item.priority!=='CRITICAL'&&item.pastReminder;
  // Every source uses the same CDMX operating day. Date-only deadlines
  // keep their original local day, even when the UTC instant is tomorrow.
  const dueDay=due?(item.due?.length===10?item.due:operatingDateFor(new Date(due))):null;
  const dated=item.source==='Event'||(item.source==='Marketing'&&!!item.occurrenceDate);
  const review=!!t?.review||/^(needs|waiting|awaiting) verification$/i.test(status);
  // A handoff or a submitted result needs a decision now, even when the
  // underlying deadline is later. Historical reminders keep their own home.
  const period=t?.closed?'History':past?'Past reminders':item.nextId||review||t?.blocker?'Current':
   dated&&eventDay&&eventDay<today&&(!dueDay||dueDay<today)?'Past events':
   item.priority==='CRITICAL'||blocked?'Current':
   dueDay&&dueDay>today?'Upcoming':'Current';
  const group=period!=='Current'?undefined:
   item.priority==='CRITICAL'?'Urgent':item.nextId?'Handoffs':review?'Waiting for verification':
   due&&Date.parse(due)<clock?'Overdue':blocked?'Blocked':dueDay?'Today':'No deadline';
  const version=digest([item.id,item.due,item.title,item.outcome,item.ownerRole,item.ownerId,item.status,item.blocked,item.nextId,item.suggestedId,t?.history.length,t?.history.at(-1)?.at]);
  items.set(key,item);
  const section=t?.task?.sectionId&&sections.find(s=>s.gapId===t.task?.sectionId);
  rows.push({
   ...(section?{managerSection:{id:section.gapId,title:section.title}}:{}),
   key,version,source:item.source,department:item.department,views:links,reports,
   ...(scheduled&&!t?.assigned?{scheduledOwner:true}:{}),
   ...(canSeeReturn&&item.leadId&&item.leadId!==ownerId?{returnOwner:name(item.leadId)}:{}),
   ...(visibleDetail&&dated?{occurrenceDate:item.occurrenceDate,briefingTeam:item.briefingTeam}:{}),
   ...(visibleDetail&&item.ownerRole?{ownerRole:item.ownerRole}:{}),
   ...(!past&&item.outcome&&(visibleDetail||item.source==='Training'&&assigned&&readSource)?{outcome:item.outcome}:{}),
   title:visibleDetail||item.sensitive&&readSource&&item.source!=='Training'?past||item.title:item.source==='Training'&&assigned?item.title:'Assigned '+item.source.toLowerCase()+' work',
   status,priority:item.priority||'NORMAL',owner:name(ownerId),next:item.nextId?name(item.nextId):null,
   due:item.due?.length===10?item.due:due,overdue:!!due&&!past&&!t?.closed&&Date.parse(due)<clock,
   age:created?Math.max(0,Math.floor((clock-Date.parse(created))/60000)):null,createdAt:created,
   gap:past?null:gap,blocked:blocked?detail?blocked:'Blocked at source':null,
   requester:detail?t?.requesterName||(item.requesterId?name(item.requesterId):null):null,
   suggestion:actor.manager&&item.suggestedId&&!ownerId?item.suggestedId:null,href,
   requirementId:item.requirementId&&(wide||incoming)&&hasPermission(profile,'SHIFT_EXECUTION')?item.requirementId:null,
   incoming,actions:allowed,closed:!!t?.closed,linked:!!t?.day,linkedDay:t?.day||null,period,group,
   history:detail&&t?t.history.map(({at,actor,label,note})=>({at,actor,label,note})):[]
  });
 }
 // Linking a source never duplicates the original. If the source stops returning
 // the item, preserve the saved link and distinguish uncertainty from success.
 for(const track of Object.values(records)){
  if(candidates.has(track.key)||!track.day||(!actor.manager&&track.requester!==actor.id))continue;
  issues.push('A linked item from '+track.day+' left the pending list. Check the original record for its final status.');
 }
 const weight=(r:WorkRow)=>r.closed?8:r.priority==='CRITICAL'?0:r.incoming?1:r.overdue?2:r.blocked?3:r.priority==='HIGH'?4:r.due?5:6;
 rows.sort((a,b)=>weight(a)-weight(b)||(a.due||'9999').localeCompare(b.due||'9999')||a.title.localeCompare(b.title));
 const board:WorkBoard={missingManagers:access.missingManagers,day:day||today,now,rows,issues:[...new Set(issues)],team,views,canCreate,bound:!!personId,
  recipients:actor.manager||rows.some(r=>r.actions.includes('handoff'))?people.filter(p=>eligible.has(p.id)):[]};
 return {board,items,names};
}

export function boardSummary(board:WorkBoard,context:HandoverContext):HandoverSummary{
 const scoped=board.rows.filter(r=>r.period==='Current'&&r.views.includes(context==='personal'?'mine':context));
 const own=scoped.filter(r=>r.views.includes('mine')&&!r.incoming);
 const incomplete=board.issues.length>0;
 return {context,current:scoped.length,owned:board.bound?own.length:null,pending:scoped.filter(r=>r.next).length,
  incoming:board.bound?scoped.filter(r=>r.incoming).length:null,outgoing:board.bound?own.filter(r=>r.next).length:null,
  personBound:board.bound,readiness:incomplete?'INCOMPLETE':'COMPLETE',
  coverage:incomplete?'Some sources need review. Counts show confirmed records only.':'Current work · upcoming and past events are listed separately.'};
}
async function loadSources(access:Directory){
 const events=await readHandoverEvents(access.eligible,access.eventRecipients).catch(()=>({items:[],issues:['Event Command unavailable.']}));
 const data=await readHandoverSources(events.items).catch(()=>({items:events.items,issues:['Operational work unavailable.']}));
 return {items:data.items,issues:[...events.issues,...data.issues]};
}
export async function workService(user:StoredUser,profile:AccessProfile,day:string|null,body?:Record<string,unknown>,context?:HandoverContext){
 const daily=hasPermission(profile,'HOUSE_MANAGER_DAILY');
 const wide=existingHandoverAccess(profile);
 if(!hasPropertyAccess(profile,HANDOVER_PROPERTY)||(!wide&&!personalHandoverAccess(profile)&&!(day&&daily))||
   day&&(!daily||!isOperatingDate(day)||day>operatingDateFor()))throw new WorkError('Handover access required.',403);
 const [access,book]=await Promise.all([readHandoverAccess(user,profile),readLedger()]);
 if(!access.personId&&(!wide&&!day||context==='personal'))throw new WorkError('Personal work needs an active People link.',409);
 const actor:Actor={id:user.id,name:user.displayName,personId:access.personId,eligible:access.eligible,
  manager:wide&&daily&&(hasPermission(profile,'HANDOVER_ASSIGN')||hasPermission(profile,'RESPONSIBLE_PERSON_SET'))};
 const now=new Date().toISOString();
 if(body?.action==='create'){
  if(!day)throw new WorkError('Open House Manager and select the day.',400);
  const track=newTask(body,actor,day,now);
  const existing=book.records[track.key];
  if(existing){
   if(existing.day===track.day&&existing.task?.sectionId===track.task?.sectionId&&existing.history[0].note===track.history[0].note&&existing.task?.title===track.task?.title&&existing.assigned===track.assigned&&existing.task?.due===track.task?.due)
    return {ok:true,key:track.key};
   throw new WorkError('This form was already saved. Check Follow-ups.');
  }
  if(track.task?.sectionId)await checkSectionOrigin(day,track.task.sectionId);
  if(Object.values(book.records).some(t=>t.task&&!t.closed&&t.assigned===track.assigned&&t.task.due===track.task?.due&&
    t.task.title.toLowerCase()===track.task.title.toLowerCase()))throw new WorkError('That follow-up already exists. Review the saved assignment.');
  track.history[0].label+=' · '+access.people.find(p=>p.id===track.assigned)?.name;
  await saveTrack(book,track,actor);
  return {ok:true,key:track.key};
 }
 const source=await loadSources(access);
 const {board,items,names}=projectBoard(access,profile,actor,book.records,source,day,now);
 if(!body)return {ok:true,board,summary:context?boardSummary(board,context):undefined};
 const key=String(body.key);
 const row=board.rows.find(r=>r.key===key),item=items.get(key);
 if(!row||!item||row.version!==body.version)throw new WorkError('This task changed or is unavailable. Refresh before continuing.');
 if(!row.actions.some(a=>a===body.action))throw new WorkError('Action unavailable under your current access.',403);
 const track=transition(item,book.records[key],key,actor,body,day,now,names);
 await saveTrack(book,track,actor);
 return {ok:true,key};
}
