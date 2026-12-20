import {hasPermission,type AccessProfile,type Permission} from '@/config/access/permissions';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {weekStartForDate,scheduleFunctions} from '@/domain/schedule-roster';
import {schedulePropertyId} from '@/domain/schedule-templates';
import type {RosterPerson,ToolsState} from '@/domain/tools';

type Row=Record<string,unknown>;
type Actor={id:string;userCode?:string;displayName?:string};
const object=(value:unknown):Row=>value&&typeof value==='object'&&!Array.isArray(value)?value as Row:{};
const rows=(value:unknown):Row[]=>Array.isArray(value)?value.map(object):[];
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const any=(profile:AccessProfile,permissions:readonly Permission[])=>permissions.some(p=>hasPermission(profile,p));
export const scheduleReadPermissions=['TOOLS_SCHEDULE','SCHEDULE_OWN_VIEW','SCHEDULE_DEPARTMENT_VIEW','SCHEDULE_PROPERTY_VIEW'] as const;
export const trainingReadPermissions=['TRAINING_ASSIGNED_VIEW','TRAINING_COMPLETE','TRAINING_OWN_COMPETENCY_VIEW','TRAINING_TEAM_COMPETENCY_VIEW','TRAINING_ASSIGN','TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY','TRAINING_CREATE','TRAINING_EDIT'] as const;
export const maintenanceReadPermissions=['MAINTENANCE_VIEW','MAINTENANCE_CREATE','MAINTENANCE_ASSIGN','MAINTENANCE_VERIFY','MAINTENANCE_HISTORY_VIEW'] as const;
export const eventReadPermissions=['EVENTS_VIEW','EVENT_CREATE','EVENT_EDIT','EVENT_PUBLISH','EVENT_PERFORMANCE_VIEW'] as const;
export const canReadScopedTools=(profile:AccessProfile)=>hasPermission(profile,'TOOLS')||any(profile,[...scheduleReadPermissions,...trainingReadPermissions,...maintenanceReadPermissions,...eventReadPermissions]);

/** Source fields consumed by projectToolsState; authorization/filtering still runs
 * afterwards. Full Tools authority retains the complete canonical read. */
export function scopedToolsReadFields(profile:AccessProfile):string[]|null{
 if(hasPermission(profile,'TOOLS'))return null;
 const fields=new Set<string>(['people']);
 if(any(profile,scheduleReadPermissions))for(const field of ['scheduleAssignments','scheduleStatus','schedulePublications','scheduleTemplateWeeks','scheduleResponsibilityDefinitions'])fields.add(field);
 if(any(profile,trainingReadPermissions))for(const field of ['trainingProgress','trainingPrograms'])fields.add(field);
 if(any(profile,maintenanceReadPermissions))fields.add('maintenanceTickets');
 if(any(profile,eventReadPermissions)){
  fields.add('calendarEvents');fields.add('eventPlans');
  if(any(profile,['EVENT_CREATE','EVENT_EDIT','EVENT_PUBLISH'])){fields.add('standards');fields.add('checklists');}
 }
 return [...fields];
}

/** Assignment scope is resolved from immutable Auth/Person IDs, never names or roles. */
export function toolsActorScope(value:unknown,profile:AccessProfile,actor:Actor){
 const state=object(value),people=rows(state.people) as unknown as RosterPerson[];
 const person=explicitPersonForAuthUser(people,actor.id,actor.userCode);
 const departments=new Set(person?[person.primaryFunction,...(person.functions||[])].filter(fn=>scheduleFunctions.includes(fn)):[]);
 const propertySchedule=any(profile,['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW']);
 const departmentSchedule=hasPermission(profile,'SCHEDULE_DEPARTMENT_VIEW');
 const schedule=(row:Row)=>propertySchedule||Boolean(person&&(departmentSchedule?departments.has(row.function as RosterPerson['primaryFunction']):hasPermission(profile,'SCHEDULE_OWN_VIEW')&&row.personId===person.id));
 const trainingTeam=any(profile,['TRAINING_TEAM_COMPETENCY_VIEW','TRAINING_ASSIGN','TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY']);
 const training=(row:Row)=>trainingTeam||Boolean(person&&row.personId===person.id&&any(profile,['TRAINING_ASSIGNED_VIEW','TRAINING_OWN_COMPETENCY_VIEW','TRAINING_COMPLETE']));
 const maintenanceTeam=any(profile,['MAINTENANCE_ASSIGN','MAINTENANCE_VERIFY','MAINTENANCE_HISTORY_VIEW']);
 const maintenanceWrite=(row:Row)=>maintenanceTeam||Boolean(person&&hasPermission(profile,'MAINTENANCE_VIEW')&&row.assignedPersonId===person.id)||Boolean(hasPermission(profile,'MAINTENANCE_CREATE')&&object(object(row.humanAttribution).created).actorUserId===actor.id);
 const maintenance=(row:Row)=>maintenanceWrite(row)||Boolean(person&&hasPermission(profile,'MAINTENANCE_VIEW')&&rows(object(row.workSteps).steps).some(step=>step.personId===person.id));
 return {person,departments,schedule,propertySchedule,departmentSchedule,training,trainingTeam,maintenance,maintenanceWrite,maintenanceTeam};
}

/** A projection of the one canonical Tools document; it is never a new store. */
export function projectToolsState(value:unknown,profile:AccessProfile,actor:Actor){
 if(hasPermission(profile,'TOOLS'))return value;
 const state=object(value),scope=toolsActorScope(value,profile,actor),out:Row={},personIds=new Set<string>();
 if(scope.person)personIds.add(scope.person.id);
 if(any(profile,scheduleReadPermissions)){
  const assignments=rows(state.scheduleAssignments).filter(scope.schedule);
  out.scheduleAssignments=assignments;out.scheduleStatus=state.scheduleStatus;
  const weeks=new Set(assignments.map(row=>weekStartForDate(String(row.date))));
  out.schedulePublications=Object.fromEntries(Object.entries(object(state.schedulePublications)).filter(([week])=>scope.propertySchedule||scope.departmentSchedule||weeks.has(week)));
  for(const row of assignments)if(typeof row.personId==='string')personIds.add(row.personId);
  if(scope.propertySchedule||scope.departmentSchedule){
   for(const person of rows(state.people))if(person.active&&(scope.propertySchedule||scope.departments.has(person.primaryFunction as RosterPerson['primaryFunction'])||(Array.isArray(person.functions)&&person.functions.some(fn=>scope.departments.has(fn)))))personIds.add(String(person.id));
   out.scheduleTemplateWeeks=rows(state.scheduleTemplateWeeks).filter(week=>week.propertyId===schedulePropertyId).map(week=>{
    const slots=rows(week.slots).filter(slot=>scope.propertySchedule||scope.departments.has(slot.department as RosterPerson['primaryFunction']));
    return {...week,slots,overrides:Object.fromEntries(Object.entries(object(week.overrides)).filter(([key])=>slots.some(slot=>key.startsWith(`${slot.id}:`))))};
   });
   out.scheduleResponsibilityDefinitions=rows(state.scheduleResponsibilityDefinitions).filter(row=>row.propertyId===schedulePropertyId&&(scope.propertySchedule||scope.departments.has(object(row.slot).department as RosterPerson['primaryFunction'])));
  }
 }
 if(any(profile,trainingReadPermissions)){
  const progress=rows(state.trainingProgress).filter(scope.training);
  const programIds=new Set(progress.map(row=>row.programId));
  out.trainingProgress=progress;
  out.trainingPrograms=rows(state.trainingPrograms).filter(program=>scope.trainingTeam||any(profile,['TRAINING_CREATE','TRAINING_EDIT'])||programIds.has(program.id)).map(program=>scope.trainingTeam||any(profile,['TRAINING_CREATE','TRAINING_EDIT'])?program:{...program,modules:rows(program.modules).filter(module=>progress.some(row=>row.programId===program.id&&row.moduleId===module.id)).map(({standardGap,...lesson})=>lesson)});
  for(const row of progress)personIds.add(String(row.personId));
  if(hasPermission(profile,'TRAINING_ASSIGN'))for(const person of rows(state.people))if(person.active)personIds.add(String(person.id));
 }
 if(any(profile,maintenanceReadPermissions)){
  out.maintenanceTickets=rows(state.maintenanceTickets).filter(scope.maintenance);
  if(hasPermission(profile,'MAINTENANCE_ASSIGN'))for(const person of rows(state.people))if(person.active)personIds.add(String(person.id));
 }
 if(any(profile,eventReadPermissions)){
  out.calendarEvents=rows(state.calendarEvents).filter(event=>['EVENT','ACTIVITY'].includes(String(event.type)));
  const eventIds=new Set(rows(out.calendarEvents).map(event=>event.id));
  out.eventPlans=rows(state.eventPlans).filter(plan=>eventIds.has(plan.eventId));
  if(any(profile,['EVENT_CREATE','EVENT_EDIT','EVENT_PUBLISH'])){
   out.standards=rows(state.standards).filter(standard=>standard.area==='Activities'&&standard.status==='PUBLISHED');
   const checklistIds=new Set(rows(out.standards).map(standard=>object(standard.execution).checklistId));
   out.checklists=rows(state.checklists).filter(checklist=>checklistIds.has(checklist.id));
  }
 }
 if(personIds.size)out.people=rows(state.people).filter(person=>personIds.has(String(person.id))).map(({id,name,primaryFunction,functions,active,staffType})=>({id,name,primaryFunction,functions,active,staffType,phone:'',...(id===scope.person?.id?{authUserId:actor.id}:{})}));
 return out;
}

/** Merge partial projected snapshots into canonical records, retaining hidden truth. */
export function prepareScopedToolsWrite(value:unknown,submitted:unknown,profile:AccessProfile,actor:Actor):{state:Row;denial:string|null}{
 const old=object(value),input=object(submitted),scope=toolsActorScope(value,profile,actor),full=hasPermission(profile,'TOOLS');
 const projection=object(projectToolsState(value,profile,actor));
 const next:Row=full?{...input}:{...old};
 if(!full)for(const [key,collection] of Object.entries(input)){
  if(!(key in projection))return {state:old,denial:`Tools collection ${key} is outside this profile's scoped access.`};
  if(equal(collection,projection[key]))continue;
  if(key==='people')return {state:old,denial:'Scoped module context cannot edit People or login bindings.'};
  if(Array.isArray(collection)){
   const visible=rows(projection[key]),incoming=rows(collection),ids=incoming.map(row=>row.id);
   if(ids.some(id=>typeof id!=='string'||!id)||new Set(ids).size!==ids.length)return {state:old,denial:`Invalid or duplicate IDs in ${key}.`};
   if(incoming.some(row=>rows(old[key]).some(prior=>prior.id===row.id)&&!visible.some(prior=>prior.id===row.id)))return {state:old,denial:`A ${key} record is outside this profile's scope.`};
   // Department snapshots retain other departments' immutable slot history.
   if(key==='scheduleTemplateWeeks'&&!scope.propertySchedule){
    for(const row of incoming){
     const prior=rows(old[key]).find(prior=>prior.id===row.id),shown=visible.find(shown=>shown.id===row.id);
     if(!prior||!shown||!equal({...row,slots:undefined,overrides:undefined},{...shown,slots:undefined,overrides:undefined})||!equal(row.slots,shown.slots))return {state:old,denial:'Department access cannot rewrite property template definitions or publication history.'};
     if(Object.keys(object(row.overrides)).some(key=>!rows(shown.slots).some(slot=>key.startsWith(`${slot.id}:`))))return {state:old,denial:'Template override belongs to another department.'};
     row.slots=prior.slots;
     row.overrides={...Object.fromEntries(Object.entries(object(prior.overrides)).filter(([key])=>!rows(shown.slots).some(slot=>key.startsWith(`${slot.id}:`)))),...object(row.overrides)};
    }
    if(visible.some(shown=>!incoming.some(row=>row.id===shown.id)))return {state:old,denial:'Department access cannot delete a property template week.'};
   }
   const merged=rows(old[key]).flatMap(prior=>{const row=incoming.find(row=>row.id===prior.id);return row?[row]:visible.some(row=>row.id===prior.id)?[]:[prior];});
   merged.push(...incoming.filter(row=>!rows(old[key]).some(prior=>prior.id===row.id)));next[key]=merged;
  }else if(key==='schedulePublications')next[key]={...object(old[key]),...object(collection)};
  else next[key]=collection;
 }
 if(!full){
  for(const row of rows(next.calendarEvents)){
   const prior=rows(old.calendarEvents).find(prior=>prior.id===row.id);
   if(!equal(prior,row)&&!['EVENT','ACTIVITY'].includes(String(row.type)))return {state:old,denial:'Narrow Event authority cannot create or edit other Calendar object types.'};
  }
  for(const row of rows(next.scheduleResponsibilityDefinitions)){
   const prior=rows(old.scheduleResponsibilityDefinitions).find(prior=>prior.id===row.id);
   if(!equal(prior,row)&&(row.propertyId!==schedulePropertyId||!scope.propertySchedule&&!scope.departments.has(object(row.slot).department as RosterPerson['primaryFunction'])))return {state:old,denial:'Schedule responsibility is outside the authorized department/property.'};
  }
 }
 for(const key of ['scheduleAssignments','trainingProgress','maintenanceTickets'] as const){
  if(equal(old[key],next[key]))continue;
  for(const row of rows(next[key])){
   const prior=rows(old[key]).find(prior=>prior.id===row.id);
   if(equal(prior,row))continue;
   if(key==='scheduleAssignments'&&(!scope.schedule(row)||prior&&!scope.schedule(prior)))return {state:old,denial:'Schedule write is outside the authorized Person/department/property scope.'};
   if(key==='maintenanceTickets'&&!full&&prior&&!scope.maintenanceWrite(prior))return {state:old,denial:'This Maintenance ticket is assigned to another Person. Use the assigned repair-step action for step work.'};
   if(key==='maintenanceTickets'&&!full&&!prior&&['assignedPersonId','assignedPersonName','requiredOutcome','assignmentDue','assignedAt'].some(key=>row[key]!==undefined)&&!hasPermission(profile,'MAINTENANCE_ASSIGN'))return {state:old,denial:'Maintenance intake cannot establish a named work assignment without MAINTENANCE_ASSIGN.'};
   if(key==='trainingProgress'){
    if(!scope.training(row)||prior&&!scope.training(prior))return {state:old,denial:'Training progress belongs to another Person.'};
    if(!prior&&!hasPermission(profile,'TRAINING_ASSIGN'))return {state:old,denial:'Training must be explicitly assigned before completion.'};
    if(!prior&&!rows(old.people).some(person=>person.id===row.personId&&person.active))return {state:old,denial:'A new training assignment requires an active canonical Person in this property.'};
    if(prior&&['personId','programId','moduleId'].some(key=>!equal(prior[key],row[key])))return {state:old,denial:'Training assignment identity cannot be changed.'};
    if(prior&&!equal(prior.verifiedBy,row.verifiedBy)&&!any(profile,['TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY']))return {state:old,denial:'A trainee cannot forge or change verification.'};
    const program=rows(old.trainingPrograms).find(program=>program.id===row.programId);
    if(!prior&&program?.seriesId&&program.status!=='PUBLISHED')return {state:old,denial:'Publish the training program before assigning it.'};
    if(!program||!rows(program.modules).some(module=>module.id===row.moduleId))return {state:old,denial:'Training module is not canonical.'};
    if(!['NOT_STARTED','IN_PROGRESS','COMPLETED','OBSERVED','CERTIFIED'].includes(String(row.status)))return {state:old,denial:'Invalid training progress status.'};
    if(row.status==='OBSERVED'&&!hasPermission(profile,'TRAINING_COMPETENCY_VERIFY'))return {state:old,denial:'Competency observation requires TRAINING_COMPETENCY_VERIFY.'};
    if(row.status==='CERTIFIED'&&!hasPermission(profile,'TRAINING_CERTIFY'))return {state:old,denial:'Certification requires TRAINING_CERTIFY.'};
    if(prior&&['OBSERVED','CERTIFIED'].includes(String(prior.status))&&!any(profile,['TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY']))return {state:old,denial:'Verified competency cannot be rewritten by a trainee.'};
    if(!prior&&row.status!=='NOT_STARTED'&&!any(profile,['TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY']))return {state:old,denial:'A new training assignment must start NOT_STARTED.'};
    if(prior&&!hasPermission(profile,'TRAINING_COMPLETE')&&!any(profile,['TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY']))return {state:old,denial:'Training completion permission required.'};
    if(prior&&row.personId!==scope.person?.id&&!any(profile,['TRAINING_COMPETENCY_VERIFY','TRAINING_CERTIFY']))return {state:old,denial:'TRAINING_COMPLETE applies only to the authenticated Person\'s assigned training.'};
    if(row.status==='COMPLETED'&&prior?.status!=='COMPLETED')row.completedAt=new Date().toISOString();
    if(['OBSERVED','CERTIFIED'].includes(String(row.status))&&actor.displayName)row.verifiedBy=actor.displayName;
   }
  }
  if(key==='trainingProgress'&&rows(old[key]).some(prior=>!rows(next[key]).some(row=>row.id===prior.id)))return {state:old,denial:'Training assignment/progress history cannot be removed.'};
  if(key==='scheduleAssignments'&&rows(old[key]).some(prior=>!rows(next[key]).some(row=>row.id===prior.id)&&!scope.schedule(prior)))return {state:old,denial:'Cannot remove another scope\'s shift.'};
 }
 return {state:next,denial:null};
}
