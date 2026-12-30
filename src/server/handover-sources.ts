import {marketingArchived,marketingComplete,marketingNeedsDecision,marketingOwnerId} from '@/domain/marketing-work';
import {createHash} from 'node:crypto';
import {destination} from './handover-destination';
import {retiredDeskCase} from '@/domain/automatic-desk-alerts';
import {cloudbedsRequirementSourceRef} from '@/domain/cloudbeds-work';
import {shiftDay,validDay} from '@/domain/event-board';
import {frontDeskGuestFollowUp} from '@/domain/front-desk-guest-follow-up';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import {passiveProfileMonitor} from '@/domain/handover-profile-monitor';
import {routineHousekeepingHandoverReminder,sourceOnlyHandoverReminder} from '@/domain/handover-source-reminders';
import type {WorkItem,WorkRead} from '@/domain/handover-work';
import {currentInspectionQueue} from '@/domain/inspection-day-summary';
import {repairStage} from '@/domain/maintenance-queue';
import {nextMaintenanceStep} from '@/domain/maintenance-steps';
import {operatingDateFor} from '@/domain/operating-day';
import {activeRequirement,type Requirement} from '@/domain/requirement';
import {applyRequirementLifecycle,requirementTransferPending} from '@/domain/requirement-lifecycle';
import {requirementDeadline} from '@/domain/requirement-timestamp';
import type {MaintenanceTicket,ToolsState} from '@/domain/tools';
import {trainingPhase} from '@/domain/training-summary';
import {bedAwaitsInspection,trainingContextForQueue} from '@/domain/turnover-training';
import type {GuestCase,RuntimeState} from '@/domain/types';
import {getRetainedControlQueue} from './control-engine';
import {getCurrentRequirementPopulation} from './current-requirement-demand';
import {barChecklistWork,barOrderWork} from './handover-bar-sources';
import {activeReturns,withReturn} from './guest-returns';
import {handoverGuestHistory} from './handover-guest-reminders';
import {pastHandoverReminders} from './handover-past-reminders';
import {currentDemandHouseFields,currentDemandToolsFields,readCurrentHouseFields,readToolsFields,type CurrentDemandDocuments} from './operational-read-projections';

type Population=Awaited<ReturnType<typeof getCurrentRequirementPopulation>>;
const key=(kind:string,id:string)=>kind+':'+encodeURIComponent(id);
const guestKey=(id:string)=>'guest:'+createHash('sha256').update(id).digest('hex');
const requester=(row:{humanAttribution?:Record<string,{actorPersonId?:string}>})=>row.humanAttribution?.created?.actorPersonId??null;
const label=(s:string)=>s.trim().replace(/\s+/g,' ').slice(0,200);
function deadline(value?:string,anchor?:string){
 const text=value?.trim();
 if(!text)return null;
 try{
  const time=requirementDeadline(text,anchor??'');
  return time&&/^\d{4}-\d{2}-\d{2}$/.test(text)?text:time??null;
 }catch{return null;}
}

function maintenanceWork(tickets:MaintenanceTicket[]){
 const items:WorkItem[]=[];
 for(const ticket of tickets){
  if(ticket.status==='CLOSED'||ticket.ownerClosure)continue;
  const step=nextMaintenanceStep(ticket.workSteps);
  const title=label(ticket.title);
  const item:WorkItem={
   id:key('maintenance',ticket.id),source:'Maintenance',sourceRef:ticket.id,department:'Maintenance',
   title,outcome:ticket.requiredOutcome?.trim()||undefined,ownerId:ticket.assignedPersonId??null,requesterId:requester(ticket),
   due:ticket.assignmentDue?.trim()?deadline(ticket.assignmentDue,ticket.assignedAt):deadline(ticket.due,ticket.reportedAt),
   createdAt:deadline(ticket.reportedAt),href:'/tools/maintenance#repair-'+encodeURIComponent(ticket.id),
   permission:'MAINTENANCE_VIEW',status:repairStage(ticket),
   priority:ticket.severity==='URGENT'?'HIGH':ticket.severity==='PREVENTIVE'?'LOW':ticket.severity,
   blocked:step?.status==='BLOCKED'?'Repair step blocked':null,
  };
  items.push(item);
  // Only the first incomplete step can be performed. Name a separate
  // contributor without changing the owner of the repair.
  if(step&&step.personId!==item.ownerId&&['OPEN','ASSIGNED','DIAGNOSING'].includes(ticket.status)){
   const id=item.id+':'+key('step',step.id);
   items.push({...item,id,sourceRef:id,ownerId:step.personId,leadId:item.ownerId,
    title:label(title+' · '+step.action),status:step.status});
  }
 }
 return items;
}

function guestWork(cases:GuestCase[],population?:Population){
 const items:WorkItem[]=[];
 const context={operatingDate:population?.context.operatingDate??null,source:population?.context.noShowSource};
 for(const row of cases){
  if(retiredDeskCase(row)||!frontDeskGuestFollowUp(row,context)||guestCareQueueTreatment(row,[],context).treatment!=='ACTIVE')continue;
  // Never send guest names, room numbers, freeform details, or raw case
  // identifiers as the shared work title. The case page checks access again.
  const complaint=['Complaint','Guest complaint'].includes(row.category);
  items.push({id:guestKey(row.id),source:'Guest Care',sensitive:true,sourceRef:row.id,
   title:complaint?'Follow up on a guest complaint':'Follow up on a guest case',
   ownerId:null,requesterId:requester(row),department:'Front Desk',status:row.status,
   due:deadline(row.followUpDue,row.time),createdAt:deadline(row.time),
   priority:row.severity==='critical'?'CRITICAL':row.severity==='high'?'HIGH':row.severity==='low'?'LOW':'NORMAL',
   href:'/operations/guest-care?case='+encodeURIComponent(row.id),permission:'GUEST_CASE_VIEW'});
 }
 return items;
}

function shiftWork(house:RuntimeState){
 const items:WorkItem[]=[];
 for(const task of house.tasks){
  // Requirement-backed checklists are represented by their governing work.
  if(task.status==='VERIFIED'||task.requirementId||task.source==='REQUIREMENT'||task.source==='SEED')continue;
  const desk=task.function==='Front Desk'&&task.scheduledDate===house.operatingDate;
  const prior=/^Overdue · (\d{4}-\d{2}-\d{2}) · (.+)$/.exec(task.dueAt);
  const due=prior&&prior[1]===task.scheduledDate?deadline(prior[2],prior[1]):deadline(task.dueAt,task.scheduledDate);
  const privateTask=task.source==='GUEST'||task.source==='RECOVERY';
  items.push({id:key('task',task.id),source:'Shift',sourceRef:task.id,status:task.status,
   department:task.function||task.role,title:privateTask?'Guest recovery task':label(task.title),sensitive:privateTask,
   ownerId:task.assignedPersonId??null,shiftOwnerId:task.assignedPersonId??null,requesterId:requester(task),
   createdAt:null,due,
   outcome:privateTask?'Check the recovery instructions with the shift lead.':label(task.desiredOutcome||(
    desk?'Finish the Front Desk checklist item and submit it for verification.':'Confirm the original shift task with the department lead.')),
   href:desk?'/app'+destination('shift',house.operatingDate,task.id):null,permission:desk?'FRONT_DESK_VIEW':'OPERATIONS_VIEW'});
 }
 return items;
}

function marketingWork(tools:ToolsState){
 const items:WorkItem[]=[];
 const events=new Map(tools.calendarEvents.map(event=>[event.id,event]));
 for(const row of tools.marketingItems){
  const event=row.eventId?events.get(row.eventId):null;
  if(marketingArchived(row,event)||marketingComplete(row))continue;
  const rejected=row.promiseStatus==='REJECTED';
  const approve=marketingNeedsDecision(row)&&!rejected;
  // These are the three dated promises produced by ToolsRuntime.
  const day=event&&validDay(event.date)?event.date:null;
  const offset=row.due==='T-7'?-7:row.due==='T-1'?-1:row.due==='Event'?0:null;
  const due=day&&offset!==null?shiftDay(day,offset):deadline(row.due);
  const lead=event?.eventLeadPersonId??null;
  items.push({id:key('marketing',row.id),sourceRef:row.id,source:'Marketing',title:(approve?'Review promise · ':'')+label(row.title),
   department:approve?'Management':'Marketing',ownerId:approve?null:marketingOwnerId(row,event),leadId:lead,
   outcome:approve?'Review the guest promise before publication.':label(row.deliverable||row.title),
   occurrenceDate:day??undefined,briefingTeam:approve?'Management':row.owner,
   requesterId:requester(row),status:approve?'Promise pending':rejected?'Promise rejected':row.stage,
   blocked:rejected?'Operations rejected the promise. Review it before publication.':undefined,
   createdAt:null,due,href:'/tools/marketing?task='+encodeURIComponent(row.id),permission:'TOOLS_MARKETING'});
 }
 return items;
}

function trainingWork(tools:ToolsState){
 const programs=new Map(tools.trainingPrograms.map(p=>[p.id,p]));
 const people=new Set(tools.people.filter(p=>p.active).map(p=>p.id));
 const items:WorkItem[]=[];
 for(const row of tools.trainingProgress){
  if(trainingPhase(row.status)!=='open'||!people.has(row.personId))continue;
  const program=programs.get(row.programId);
  if(!program||program.status!=='PUBLISHED')continue;
  const lesson=program.modules.find(m=>m.id===row.moduleId);
  if(!lesson)throw Error('Missing lesson');
  items.push({id:key('training',row.id),source:'Training',sourceRef:row.id,department:'Training',sensitive:true,
   title:label(program.title+' · '+lesson.title),ownerId:row.personId,requesterId:requester(row),status:row.status,
   outcome:label(lesson.outcome||'Finish the assigned lesson and update your progress in My Training.'),
   createdAt:null,due:deadline(row.dueDate),href:'/tools/training'+destination('lesson',row.personId,row.programId,row.moduleId,row.id),
   permission:'TRAINING_ASSIGNED_VIEW'});
 }
 return items;
}

/** Use the exact release and inspection evidence already read by the
 * Requirement population. A rejected inspection is Cleaning rework. */
function inspectionWork(population:Population){
 const {context,queue}=population;
 const now=new Date();
 const physical=context.source?.currentTurnovers;
 if(!queue||!population.sourceEstablished||!physical||!currentInspectionQueue(queue,operatingDateFor(now),now.getTime()))
  throw Error('Inspection source unavailable');
 const items:WorkItem[]=[];
 const training=trainingContextForQueue(queue);
 const assigned=new Set(population.current.filter(row=>row.source==='CLOUDBEDS'&&row.assignedPersonId).map(row=>row.sourceRef));
 for(const bed of queue.turnover){
  const ref=cloudbedsRequirementSourceRef(bed);
  const saved=physical[ref];
  if(!saved||saved.verifiedReady||bed.entryHold||bed.confirmedCheckIn||bed.roomOccupied||bed.workReleased===false)continue;
  const rework=saved.workStatus==='REJECTED';
  // Training may allow early inspection. A named or started clean still
  // belongs to Cleaning until submitted. Keep routine, unassigned open
  // turnovers on the native route unless they already await inspection.
  const cleaning=bed.kind==='TURNOVER'&&bed.ownerFunction==='Cleaning'&&(rework||saved.workStatus==='IN_PROGRESS'
   ||saved.workStatus==='OPEN'&&assigned.has(ref));
  const inspect=!cleaning&&bedAwaitsInspection(bed,{status:saved.workStatus,evidence:[]},training,now,saved.blocked,true);
  if(!cleaning&&!inspect)continue;
  const location=bed.houseRoomNumber?'Room '+bed.houseRoomNumber+(bed.bedNumber?' · Bed '+bed.bedNumber:''):'Released room';
  items.push({id:key('turnover',ref),sourceRef:ref,source:inspect?'Inspection':'Cleaning',
   title:(inspect?'Inspect ':rework?'Reclean ':'Clean ')+location,department:inspect?'Front Desk':'Cleaning',ownerId:null,
   outcome:inspect?'Complete the inspection checks. Verify readiness or send defects back to Cleaning.':
    'Clean and reset the unit, then submit it for independent Front Desk inspection.',
   due:deadline(bed.dueAt,queue.date),createdAt:deadline(bed.sourceObservedAt),status:inspect?'Awaiting inspection':rework?'Rejected':saved.workStatus,
   priority:rework||bed.priority==='SAME_DAY_ARRIVAL'?'HIGH':'NORMAL',blocked:saved.blocked?'Physical hold in place':null,
   href:inspect?'/app'+destination('inspection',queue.date,ref):'/operations/housekeeping'+destination('cleaning',queue.date,ref),
   permission:inspect?'FRONT_DESK_VIEW':'HOUSEKEEPING_VIEW'});
 }
 return items;
}

/** Same read-only retention filters as /api/handover. Never invoke the
 * reconciler here: opening someone's list must not materialize new tasks. */
async function retained(population:Population,documents:CurrentDemandDocuments,issues:string[]){
 const {controls,context}=population;
 const current=population.current.filter(row=>row.propertyId===HANDOVER_PROPERTY)
  .map(row=>applyRequirementLifecycle(row,controls[row.id]));
 const [queue,history]=await Promise.all([
  getRetainedControlQueue({population,documents}),
  handoverGuestHistory(current,context),
 ]);
 const items=new Map(queue.items.map(item=>[item.requirementId,item]));
 const linked=new Set(current.flatMap(row=>row.relatedRequirementIds??[]));
 const rows=current.filter(row=>{
  const item=items.get(row.id);
  if(!activeRequirement(row)||!item||history.historicalIds.has(row.id))return false;
  const acknowledged=item.escalation?.acknowledged;
  return linked.has(row.id)||!passiveProfileMonitor(row,context,acknowledged)
   &&!sourceOnlyHandoverReminder(row,context,acknowledged)
   &&!routineHousekeepingHandoverReminder(row,context,acknowledged);
 });
 const uncertain=new Set(population.uncertain.map(row=>row.requirement.id));
 if(history.unconfirmedIds.size)issues.push('Guest history could not be fully confirmed.');
 if(rows.some(row=>uncertain.has(row.id)||row.policy.deadlineIssue||row.policy.creationIssue))
  issues.push('Some Requirement dates or current obligations need review.');
 const untouched=rows.filter(row=>items.get(row.id)?.escalation?.acknowledged===false&&!history.unconfirmedIds.has(row.id));
 const reminders=await pastHandoverReminders(untouched,population,issues).catch(()=>{
  issues.push('Reminder history unavailable. Pending work remains current.');
  return new Map<string,string>();
 });
 return {rows,reminders};
}

function requirementWork(row:Requirement,population:Population):WorkItem{
 const control=population.controls[row.id],transfer=control?.transfer;
 const handoff=row.policy.guestOperationalHandoff;
 const guest=Boolean(row.sourceRef.startsWith('EX-GUEST-')||handoff||row.guestCaseId||row.subjectType==='GUEST_CASE'||row.source==='GUEST');
 const sensitive=guest||row.source==='CLOUDBEDS'||row.subjectType==='RESERVATION';
 const title=handoff?'Guest case operational handoff':guest?'Guest Care follow-up':
  sensitive?row.policy.standardTitle||'Review room readiness':label(row.policy.standardTitle||row.requiredOutcome||row.observation);
 return {id:key('requirement',row.id),sourceRef:row.sourceRef,requirementId:row.id,
  source:guest?'Guest Care':'Requirement',title,sensitive,outcome:sensitive?undefined:row.requiredOutcome,ownerId:row.assignedPersonId??null,
  nextId:requirementTransferPending(transfer)?transfer!.nextPersonId:null,
  requesterId:transfer?.humanAttribution?.transferredBy?.actorPersonId??null,
  department:row.ownerFunction,priority:row.priority,status:row.status,
  due:row.policy.deadlineIssue?null:row.deadline??null,createdAt:row.createdAt,
  blocked:row.status==='BLOCKED'||row.currentDemand?.physicalExecutionBlocked?'Blocked at source':
   row.status==='WAITING_DEPENDENCY'?'Waiting for a dependency':null,
  href:handoff?'/operations/staff-overview/handoff/'+encodeURIComponent(row.id):'/operations/requirements/'+encodeURIComponent(row.id),
  permission:handoff?'STAFF_OVERVIEW_VIEW':'OPERATIONS_VIEW'};
}

/** Match a Requirement only to the same typed operation. A guest handoff
 * and guest recovery, or two standards on one event, are separate obligations. */
function matchId(row:Requirement){
 switch(row.source){
  case 'MAINTENANCE':return key('maintenance',row.maintenanceId||row.sourceRef);
  case 'CLOUDBEDS':return key('turnover',row.sourceRef);
  case 'TASK':return key('task',row.sourceRef);
  case 'GUEST':return !row.policy.guestOperationalHandoff&&row.subjectType==='GUEST_CASE'?guestKey(row.guestCaseId||row.sourceRef):null;
  case 'EVENT':return row.sourceRef.startsWith('event:')?row.sourceRef:null;
  default:return null;
 }
}

function combine(native:WorkItem[],{rows,reminders}:Awaited<ReturnType<typeof retained>>,population:Population,tools:ToolsState|undefined){
 const items=new Map(native.map(item=>[item.id,item]));
 const closed=new Set(tools?.maintenanceTickets?.filter(ticket=>ticket.status==='CLOSED'||ticket.ownerClosure).map(ticket=>ticket.id));
 for(const row of rows){
  const requirement=requirementWork(row,population);
  const control=population.controls[row.id];
  const id=matchId(row),item=id?items.get(id):undefined;
  if(!item||item.requirementId){
   // A repair may have been closed after the previous synchronization. A
   // separate governed checklist or an explicit transfer must stay visible.
   if(row.source==='MAINTENANCE'&&closed.has(row.maintenanceId||row.sourceRef)&&!row.policy.checklistId&&!control)continue;
   const pastReminder=reminders.get(row.id);
   items.set(requirement.id,pastReminder?{...requirement,pastReminder}:requirement);
   continue;
  }
  const ticket=item.source==='Maintenance';
  // A roster guess is never proof of a named repair assignment. An explicit
  // transfer controls the Requirement, not the original repair ticket.
  const shifted=item.source==='Event'&&!!item.suggestedId;
  const override=shifted&&(control?.deadlineOverride||control?.transfer||requirement.ownerId);
  const ownerId=ticket?item.ownerId:control?.transfer||override?requirement.ownerId:item.ownerId??requirement.ownerId;
  items.set(item.id,{...item,requirementId:row.id,nextId:requirement.nextId,
   ...(override?{suggestedId:null,gap:ownerId?null:'Confirm cover'}:{}),
   ownerId,outcome:item.outcome||requirement.outcome,leadId:ticket&&control?.transfer?requirement.ownerId:item.leadId,
   requesterId:item.requesterId??requirement.requesterId,
   createdAt:item.createdAt??requirement.createdAt,
   due:ticket?item.due:control?.deadlineOverride?requirement.due:item.due??requirement.due,
   priority:row.priority==='CRITICAL'?'CRITICAL':item.priority??requirement.priority,
   blocked:item.blocked??requirement.blocked,
   href:item.href??requirement.href,permission:item.href?item.permission:requirement.permission});
 }
 return Array.from(items.values());
}

/** Share snapshots with the existing retained queue. Failures are local to
 * each source, and incomplete coverage is reported alongside all saved work. */
export async function readHandoverSources(events:WorkItem[]):Promise<WorkRead>{
 const issues:string[]=[];
 async function read<T>(label:string,load:()=>Promise<T>|T){
  try{return await load();}
  catch{issues.push(label+' unavailable.');return undefined;}
 }
 const documents:CurrentDemandDocuments={
  house:readCurrentHouseFields(currentDemandHouseFields),
  tools:readToolsFields([...currentDemandToolsFields,'calendarEvents','marketingItems','trainingPrograms','trainingProgress']),
 };
 const demand=read('Current Requirements',()=>getCurrentRequirementPopulation({documents}));
 const requirements=demand.then(population=>population?read('Requirement coverage',()=>retained(population,documents,issues)):undefined);
 const [houseDoc,toolsDoc,bar,orders,population,rows]=await Promise.all([
  read('Shift records',()=>documents.house),read('Tools',()=>documents.tools),
  read('Bar checklists',barChecklistWork),read('Bar orders',barOrderWork),demand,requirements,
 ]);
 const house=houseDoc?.state as RuntimeState|undefined,tools=toolsDoc?.state as ToolsState|undefined;
 function project<T>(name:string,source:T|undefined,reader:(state:T)=>WorkItem[]){
  return read(name,()=>{
   if(!source)throw Error('Missing source');
   return reader(source);
  });
 }
 const [maintenance,guests,shifts,marketing,training,inspections]=await Promise.all([
  project('Maintenance',tools,t=>maintenanceWork(t.maintenanceTickets)),
  project('Guest follow-ups',house,h=>guestWork(h.guestCases,population)),
  project('Shift tasks',house,shiftWork),
  project('Marketing',tools,marketingWork),
  project('Training',tools,trainingWork),
  project('Inspections and Cleaning',population,inspectionWork),
 ]);
 const native=[events,maintenance,guests,shifts,marketing,training,inspections,bar,orders].flatMap(group=>group??[]);
 const items=population&&rows?await read('Linked Requirements',()=>combine(native,rows,population,maintenance?tools:undefined)):undefined;
 const work=items??Array.from(new Map(native.map(item=>[item.id,item])).values());
 if(guests?.length&&house){
  const now=new Date();
  const returns=await read('Guest return reminders',()=>activeReturns(house.guestCases,now));
  if(returns?.sourceIssue)issues.push('Guest returns need a manual check. Arrival data unavailable.');
  if(returns?.watches.size)for(const [i,item] of work.entries()){
   if(item.source!=='Guest Care'||!item.sourceRef||item.id!==guestKey(item.sourceRef))continue;
   const watch=returns.watches.get(item.sourceRef);
   if(watch)work[i]=withReturn(item,watch,now);
  }
 }
 return {items:work,issues};
}
