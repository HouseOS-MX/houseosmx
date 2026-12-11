import {oneShiftChange,type ShiftMutation} from '@/domain/schedule-assignment-readback';
import {onlyShiftEffect} from './schedule-assignment-effect';
import {hasPermission} from '@/config/access/permissions';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';
import {applyScheduleChanges,scheduleWriteKeys} from '@/domain/schedule-write';
import {cleanScheduleWeek,scheduleWeekSnapshot,propertyToday} from '@/domain/schedule-week-reset';
import {scheduleCoverageForWeek,schedulePropertyId,templateEqual} from '@/domain/schedule-templates';
import {authorizeDataAccess} from './data-access';
import {staffPatchInstalled} from './staff-save-patch';
import {beginStaffSchedule,getSharedDocument,saveSharedDocument} from './house-store';
import {prepareScopedToolsWrite,projectToolsState,scheduleReadPermissions,toolsActorScope} from './scoped-tools-access';
import {sharedToolsDenial} from './shared-tools-authorization';
import {appendAuditLedger} from './audit-ledger';
import {developmentScheduleAmendments} from './schedule-development-amendments';
import {operatingScheduleCutover} from '@/config/operations/schedule-responsibilities';
import {monday,scheduleDuration,validateScheduleWeek,weekStartForDate} from '@/domain/schedule-roster';
import {randomUUID} from 'node:crypto';
import {applyRecurringStaffing,recurringStaffingDefinition} from '@/domain/schedule-recurring-staffing';
import {publishScheduleWeek} from '@/domain/schedule-commands';
import {matchesOpenCoverage} from '@/domain/schedule-open-coverage';
const fail=(status:number,error:string)=>Response.json({ok:false,error},{status,headers:{'cache-control':'no-store'}});
const record=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
function preserveSchedule(before:unknown,submitted:unknown,attributed:unknown){
 const old=before as ToolsState,next=submitted as ToolsState,stamped=attributed as ToolsState,out={...old};
 for(const key of scheduleWriteKeys){if(templateEqual(old[key],next[key]))continue;
  if(key==='scheduleAssignments'){out.scheduleAssignments=next.scheduleAssignments.map(row=>{const prior=old.scheduleAssignments.find(p=>p.id===row.id);return templateEqual(prior,row)?prior!:stamped.scheduleAssignments.find(p=>p.id===row.id)!;});}
  else if(key==='schedulePublications'){out.schedulePublications=Object.fromEntries(Object.entries(next.schedulePublications??{}).map(([week,row])=>[week,templateEqual(old.schedulePublications?.[week],row)?old.schedulePublications![week]:stamped.schedulePublications![week]]));}
  else Object.assign(out,{[key]:next[key]});
 }
 return out;
}
/** Canonical Schedule merge and existing guards run before attribution; unrelated history stays byte-for-byte intact. */
export async function saveSchedule(input:unknown){
 const body=record(input);if(!body||!['EDIT','NEW','CLEAR','APPLY_RECURRING','PUBLISH'].includes(String(body.mode))||Object.keys(body).some(k=>!(body.mode==='APPLY_RECURRING'?['mode','week','responsibilityId','expectedDefinition','expectedWeek']:body.mode==='PUBLISH'?['mode','week','expectedWeek','openCoverage']:['mode','changes','week','expectedWeek']).includes(k)))return fail(400,'Invalid Schedule command.');
 for(let attempt=0;attempt<3;attempt++){
  const access=await authorizeDataAccess(scheduleReadPermissions);if('response' in access)return access.response;
  const {user,profile}=access,session=attempt===0&&staffPatchInstalled()?await beginStaffSchedule():null;
  const doc=session?.document??await getSharedDocument('tools');if(!record(doc?.state))return fail(503,'Canonical Schedule is unavailable. Nothing was saved.');
  const state=doc!.state as ToolsState,projection=projectToolsState(state,profile,user) as ToolsState;
  let next:ToolsState;
  try{
   if(body.mode==='EDIT'){
    const scope=toolsActorScope(state,profile,user);
    for(const change of Array.isArray(body.changes)?body.changes:[]){const c=record(change);if(c?.key!=='scheduleAssignments')continue;const prior=state.scheduleAssignments.find(r=>r.id===c.id),proposed=record(c.next);if(prior&&!scope.schedule(prior as unknown as Record<string,unknown>)||proposed&&!scope.schedule(proposed))return fail(403,'Schedule write is outside the authorized department/property scope.');}
    const requested=applyScheduleChanges(projection,body.changes),delta=Object.fromEntries(scheduleWriteKeys.filter(key=>!templateEqual(projection[key],requested[key])).map(key=>[key,requested[key]]));
    const merged=prepareScopedToolsWrite(state,hasPermission(profile,'TOOLS')?{...state,...delta}:delta,profile,user);if(merged.denial)return fail(403,merged.denial);next=merged.state as unknown as ToolsState;
   }else if(body.mode==='PUBLISH'){
    if(typeof body.week!=='string'||weekStartForDate(body.week)!==body.week||body.week<monday()||!record(body.expectedWeek))return fail(400,'Review a current or future whole week before publishing.');
    if(!toolsActorScope(state,profile,user).propertySchedule||!hasPermission(profile,'SCHEDULE_PUBLISH'))return fail(403,'Existing property Schedule and SCHEDULE_PUBLISH authority required.');
    if(!templateEqual(scheduleWeekSnapshot(state,body.week),body.expectedWeek))return fail(409,'This week changed after review. Reopen the publication confirmation; nothing was saved.');
    if(state.schedulePublications?.[body.week]?.status==='PUBLISHED')return fail(409,'This week is already shared. Reopen its saved publication.');
    if(!state.scheduleAssignments.some(row=>weekStartForDate(row.date)===body.week))return fail(400,'There are no assignments to publish.');
    const validation=validateScheduleWeek(state.scheduleAssignments,state.people,body.week,scheduleCoverageForWeek(state,body.week));
    if(body.openCoverage!==undefined&&!matchesOpenCoverage(body.openCoverage,validation.issues))return fail(409,'Required Open coverage changed. Review the week again; nothing was saved.');
    next=publishScheduleWeek(state,body.week,'PUBLISHED',user.displayName,body.openCoverage as import('@/domain/schedule-open-coverage').ScheduleOpenCoverage|undefined);
   }else if(body.mode==='APPLY_RECURRING'){
    if(typeof body.week!=='string'||typeof body.responsibilityId!=='string'||!record(body.expectedDefinition)||body.expectedWeek===undefined)return fail(400,'Review one selected week and its saved repeating assignment.');
    if(!toolsActorScope(state,profile,user).propertySchedule||!hasPermission(profile,'SHIFT_EDIT')||!hasPermission(profile,'SHIFT_CREATE')||!hasPermission(profile,'SHIFT_ASSIGN'))return fail(403,'Existing property Schedule, SHIFT_EDIT, SHIFT_CREATE and SHIFT_ASSIGN authority required.');
    if(!templateEqual(recurringStaffingDefinition(state,body.week,body.responsibilityId),body.expectedDefinition)||!templateEqual(scheduleWeekSnapshot(state,body.week),body.expectedWeek))return fail(409,'This week or repeating assignment changed after preview. Review again; nothing was saved.');
    next=applyRecurringStaffing(state,body.week,body.responsibilityId,()=> 'SCH-'+randomUUID());
   }else {
    if(typeof body.week!=='string'||body.expectedWeek===undefined)return fail(400,'The selected week and confirmation snapshot are required.');
    const scope=toolsActorScope(state,profile,user);if(!scope.propertySchedule)return fail(403,'Property Schedule authority is required for weekly planning controls.');
    if(!hasPermission(profile,'SHIFT_EDIT')||!hasPermission(profile,'SHIFT_CREATE')||body.mode==='CLEAR'&&!hasPermission(profile,'SHIFT_DELETE'))return fail(403,'Existing SHIFT_EDIT / SHIFT_CREATE / SHIFT_DELETE authority is required.');
    if(!templateEqual(scheduleWeekSnapshot(state,body.week),body.expectedWeek))return fail(409,'This week changed after the preview. Reopen the confirmation; nothing was cleared.');
    next=cleanScheduleWeek(state,body.week,body.mode as 'NEW'|'CLEAR');
   }
  }catch(error){const message=error instanceof Error?error.message:'Schedule was not saved.';return fail(/changed while/.test(message)?409:400,message);}
  // Provenance is server-owned, including when a client normalizer omitted it.
  for(const row of next.scheduleAssignments){const prior=state.scheduleAssignments.find(p=>p.id===row.id);if(row.humanAttribution&&!templateEqual(row.humanAttribution,prior?.humanAttribution))return fail(400,'Schedule human attribution is server-owned. Nothing was saved.');}
  next={...next,scheduleAssignments:next.scheduleAssignments.map(row=>{const prior=state.scheduleAssignments.find(p=>p.id===row.id),canonical={...row,...(prior?.humanAttribution?{humanAttribution:prior.humanAttribution}:{})} as ScheduleAssignment;return templateEqual(prior,canonical)?prior!:canonical;})};
  const changedRows=next.scheduleAssignments.filter(row=>!templateEqual(row,state.scheduleAssignments.find(p=>p.id===row.id))),removed=state.scheduleAssignments.filter(row=>!next.scheduleAssignments.some(p=>p.id===row.id));
  const today=propertyToday(),past=(date:string)=>date<today;
  const historicalDailyHours=(next.scheduleTemplateWeeks??[]).flatMap(week=>{const before=state.scheduleTemplateWeeks?.find(prior=>prior.id===week.id)?.overrides??{},after=record(week.overrides);if(!after)return [];return [...new Set([...Object.keys(before),...Object.keys(after)])].filter(key=>past(key.slice(-10))&&!templateEqual(before[key],after[key])).map(key=>({weekId:week.id,key,before:before[key]??null,after:after[key]??null}));});
  if(body.mode==='EDIT'&&removed.length>1)return fail(400,'Bulk removal requires Clear This Week and its explicit draft-week confirmation. Nothing was saved.');
  const scope=toolsActorScope(state,profile,user);
  for(const row of [...changedRows,...removed]){
   const prior=state.scheduleAssignments.find(p=>p.id===row.id);
   if(!scope.schedule(row as unknown as Record<string,unknown>)||prior&&!scope.schedule(prior as unknown as Record<string,unknown>))return fail(403,'Schedule write is outside the authorized department/property scope.');
   if([row,prior].some(value=>value&&(value.status==='ARCHIVED'||value.date<operatingScheduleCutover))||removed.includes(row)&&past(row.date))return fail(403,'Historical assignments are protected. Nothing was saved.');
  }
  for(const row of changedRows){
   const prior=state.scheduleAssignments.find(p=>p.id===row.id),person=state.people.find(p=>p.id===row.personId);
   if(!person?.active||row.person!==person.name)return fail(400,'Select an active canonical eligible Person.');
   if(Object.keys(row).some(k=>!['id','date','function','position','person','personId','start','end','endDate','location','activityId','notes','status','templateWeekId','templateSlotId','templateSeat','humanAttribution'].includes(k)))return fail(400,'Invalid Schedule assignment fields.');
   // Staff hours are planned coverage, not a change to the linked Calendar occurrence.
   // Preserve exact dated identity and valid source times; normal Schedule integrity,
   // permission, publication and CAS guards still validate the independent interval.
   if(row.activityId&&!templateEqual(row,prior)){const event=state.calendarEvents.find(e=>e.id===row.activityId&&e.type==='ACTIVITY'&&e.status!=='ARCHIVED'&&!e.briefArchive&&e.date===row.date);if(!event||row.function!=='Activities'||row.position!==event.title||!prior&&scheduleDuration(event)===null)return fail(400,'Activity assignment requires the exact dated canonical Calendar context with valid times.');}
  }
  // After record conflict/scope checks, past planned amendments and a new
  // current-week Management position require canonical DEVELOPMENT authority.
  const currentManagementAdditions=(next.scheduleResponsibilityDefinitions??[]).filter(row=>row.slot?.department==='Management'&&!row.oneDay&&row.active&&row.effectiveFrom===monday()&&!(state.scheduleResponsibilityDefinitions??[]).some(prior=>prior.responsibilityId===row.responsibilityId));
  const needsHistoricalException=currentManagementAdditions.length>0||historicalDailyHours.length>0||changedRows.some(row=>[row,state.scheduleAssignments.find(prior=>prior.id===row.id)].some(value=>value&&past(value.date)));
  const developmentAmendments=['EDIT','APPLY_RECURRING'].includes(String(body.mode))&&needsHistoricalException&&await developmentScheduleAmendments();
  if(needsHistoricalException&&!developmentAmendments)return fail(403,'Historical assignments and daily hours are protected. Nothing was saved.');
  const denial=sharedToolsDenial(state,next,profile,user,schedulePropertyId,body.mode==='CLEAR'?body.week as string:undefined,developmentAmendments,body.mode==='PUBLISH'?{week:body.week as string,openCoverage:next.schedulePublications?.[body.week as string]?.openCoverage}:undefined);if(denial)return fail(403,denial);
  if(templateEqual(state,next))return Response.json({ok:true,revision:doc!.revision},{headers:{'cache-control':'no-store'}});
  const single=oneShiftChange(body);let onePhysicalEffect=false;
  const preserve=(before:unknown,submitted:unknown,attributed:unknown)=>{const out=preserveSchedule(before,submitted,attributed);onePhysicalEffect=!!single&&onlyShiftEffect(before,out,single);return out;};
  const saved=session?await session.save(next,user.displayName,preserve):await saveSharedDocument('tools',next,doc!.revision,user.displayName,preserve,true,true);if(!saved?.ok)continue;
  const shiftMutation:ShiftMutation|undefined=single&&onePhysicalEffect&&saved.document.revision===doc!.revision+1?{version:1,id:single.assignment.id,fromRevision:doc!.revision,revision:saved.document.revision,completeOneShift:true,...(single.hours?{hours:single.hours}:{})}:undefined;
  const historicalAssignments=changedRows.filter(row=>row.date<propertyToday()||state.scheduleAssignments.some(prior=>prior.id===row.id&&prior.date<propertyToday())).map(row=>({before:state.scheduleAssignments.find(prior=>prior.id===row.id)??null,after:saved.document.state&&(saved.document.state as ToolsState).scheduleAssignments.find(value=>value.id===row.id)}));
  let auditWarning:string|undefined;try{await appendAuditLedger({actor:user.displayName,action:'UPDATE_SCHEDULE',scope:'tools',target:typeof body.week==='string'?body.week:'assignments',changedKeys:scheduleWriteKeys.filter(key=>!templateEqual(state[key],next[key])),source:'HOUSE_OS',beforeRevision:doc!.revision,afterRevision:saved.document.revision,...(historicalAssignments.length||historicalDailyHours.length||currentManagementAdditions.length||body.mode==='APPLY_RECURRING'?{details:{meaning:'PLANNED_STAFFING_ONLY',historicalAssignments,historicalDailyHours,...(currentManagementAdditions.length?{plannedResponsibilityAdditions:currentManagementAdditions.map(after=>({before:null,after}))}:{}),...(body.mode==='APPLY_RECURRING'?{recurringStaffing:{week:body.week,responsibilityId:body.responsibilityId,definitionRevision:record(body.expectedDefinition)?.revision,personId:record(body.expectedDefinition)?.recurringPersonId}}:{})}}:{})});}catch{auditWarning='Schedule saved; audit history is temporarily unavailable.';}
  return Response.json({ok:true,revision:saved.document.revision,auditWarning,...(shiftMutation?{shiftMutation}:{})},{headers:{'cache-control':'no-store'}});
 }
 return fail(409,'Schedule changed while saving. Refresh and retry explicitly; nothing was overwritten.');
}
