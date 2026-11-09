import {hasPermission} from '@/config/access/permissions';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';
import {applyScheduleChanges,scheduleWriteKeys} from '@/domain/schedule-write';
import {cleanScheduleWeek,scheduleWeekSnapshot,propertyToday} from '@/domain/schedule-week-reset';
import {monday,weekStartForDate} from '@/domain/schedule-roster';
import {schedulePropertyId,templateEqual} from '@/domain/schedule-templates';
import {authorizeDataAccess} from './data-access';
import {getSharedDocument,saveSharedDocument} from './house-store';
import {prepareScopedToolsWrite,projectToolsState,scheduleReadPermissions,toolsActorScope} from './scoped-tools-access';
import {sharedToolsDenial} from './shared-tools-authorization';
import {appendAuditLedger} from './audit-ledger';
import {sharedDocumentResponse} from './shared-document-response';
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
export async function saveSchedule(input:unknown,includeCanonical=false){
 const body=record(input);if(!body||!['EDIT','NEW','CLEAR'].includes(String(body.mode))||Object.keys(body).some(k=>!['mode','changes','week','expectedWeek'].includes(k)))return fail(400,'Invalid Schedule command.');
 for(let attempt=0;attempt<3;attempt++){
  const access=await authorizeDataAccess(scheduleReadPermissions);if('response' in access)return access.response;
  const {user,profile}=access,doc=await getSharedDocument('tools');if(!record(doc?.state))return fail(503,'Canonical Schedule is unavailable. Nothing was saved.');
  const state=doc!.state as ToolsState,projection=projectToolsState(state,profile,user) as ToolsState;
  // The existing storage CAS returns its durably saved document. Send that
  // authorized truth once; never echo the client's proposed state as readback.
  const confirmed=(document:NonNullable<typeof doc>,auditWarning?:string)=>includeCanonical
   ?sharedDocumentResponse('tools',{ok:true,revision:document.revision,...(auditWarning?{auditWarning}:{}),canonical:{...document,state:projectToolsState(document.state,profile,user)}})
   :Response.json({ok:true,revision:document.revision,...(auditWarning?{auditWarning}:{})},{headers:{'cache-control':'no-store'}});
  let next:ToolsState;
  try{
   if(body.mode==='EDIT'){
    const scope=toolsActorScope(state,profile,user);
    for(const change of Array.isArray(body.changes)?body.changes:[]){const c=record(change);if(c?.key!=='scheduleAssignments')continue;const prior=state.scheduleAssignments.find(r=>r.id===c.id),proposed=record(c.next);if(prior&&!scope.schedule(prior as unknown as Record<string,unknown>)||proposed&&!scope.schedule(proposed))return fail(403,'Schedule write is outside the authorized department/property scope.');}
    const requested=applyScheduleChanges(projection,body.changes),delta=Object.fromEntries(scheduleWriteKeys.filter(key=>!templateEqual(projection[key],requested[key])).map(key=>[key,requested[key]]));
    const merged=prepareScopedToolsWrite(state,hasPermission(profile,'TOOLS')?{...state,...delta}:delta,profile,user);if(merged.denial)return fail(403,merged.denial);next=merged.state as unknown as ToolsState;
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
  if(body.mode==='EDIT'&&removed.length>1)return fail(400,'Bulk removal requires Clear This Week and its explicit draft-week confirmation. Nothing was saved.');
  const scope=toolsActorScope(state,profile,user);
  for(const row of [...changedRows,...removed]){
   const prior=state.scheduleAssignments.find(p=>p.id===row.id);
   if(!scope.schedule(row as unknown as Record<string,unknown>)||prior&&!scope.schedule(prior as unknown as Record<string,unknown>))return fail(403,'Schedule write is outside the authorized department/property scope.');
   if([row,prior].some(value=>value&&(weekStartForDate(value.date)<monday()||value.date<propertyToday()||value.status==='ARCHIVED')))return fail(403,'Historical assignments are protected. Nothing was saved.');
  }
  for(const row of changedRows){
   const prior=state.scheduleAssignments.find(p=>p.id===row.id),person=state.people.find(p=>p.id===row.personId);
   if(!person?.active||row.person!==person.name)return fail(400,'Select an active canonical eligible Person.');
   if(Object.keys(row).some(k=>!['id','date','function','position','person','personId','start','end','endDate','location','activityId','notes','status','templateWeekId','templateSlotId','templateSeat','humanAttribution'].includes(k)))return fail(400,'Invalid Schedule assignment fields.');
   if(row.activityId&&!templateEqual(row,prior)){const event=state.calendarEvents.find(e=>e.id===row.activityId&&e.type==='ACTIVITY'&&e.status!=='ARCHIVED'&&!e.briefArchive&&e.date===row.date);if(!event||row.function!=='Activities'||row.position!==event.title||!prior&&(row.start!==event.start||row.end!==event.end))return fail(400,'Activity assignment requires the exact dated canonical Calendar context and times.');}
  }
  const denial=sharedToolsDenial(state,next,profile,user,schedulePropertyId,body.mode==='CLEAR'?body.week as string:undefined);if(denial)return fail(403,denial);
  if(templateEqual(state,next))return confirmed(doc!);
  const saved=await saveSharedDocument('tools',next,doc!.revision,user.displayName,preserveSchedule);if(!saved.ok)continue;
  let auditWarning:string|undefined;try{await appendAuditLedger({actor:user.displayName,action:'UPDATE_SCHEDULE',scope:'tools',target:typeof body.week==='string'?body.week:'assignments',changedKeys:scheduleWriteKeys.filter(key=>!templateEqual(state[key],next[key])),source:'HOUSE_OS',beforeRevision:doc!.revision,afterRevision:saved.document.revision});}catch{auditWarning='Schedule saved; audit history is temporarily unavailable.';}
  return confirmed(saved.document,auditWarning);
 }
 return fail(409,'Schedule changed while saving. Refresh and retry explicitly; nothing was overwritten.');
}
