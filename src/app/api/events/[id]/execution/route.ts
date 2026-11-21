import {authorizeDataAccess} from '@/server/data-access';
import {isAssignedEventLead} from '@/domain/event-debrief-access';
import {hasPermission} from '@/config/access/permissions';
import {getSharedDocument,saveEventExecutionAction,storageMode} from '@/server/house-store';
import {readEventExecutionAtomic,saveEventExecutionAtomic} from '@/server/event-execution-atomic';
import {currentHumanAttribution,withHumanAttribution} from '@/server/human-attribution-context';
import {providerUnavailableResponse} from '@/server/provider-errors';
import type {EventDepartmentWork,ToolsState} from '@/domain/tools';
export const runtime='nodejs';
const error=(status:number,message:string)=>Response.json({ok:false,error:message},{status,headers:{'cache-control':'no-store'}});

/** Confirm persisted execution without reconciling unrelated Requirements/providers. */
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){try{
 const access=await authorizeDataAccess(['EVENT_EDIT','EVENT_CHECKLIST_EXECUTE']);if('response' in access)return access.response;
 const {id}=await params;if(storageMode()==='supabase')return await readEventExecutionAtomic(id,access);
 const document=await getSharedDocument('tools'),state=document?.state as ToolsState|undefined;
 const events=state?.calendarEvents.filter(event=>event.id===id)||[],plans=state?.eventPlans.filter(plan=>plan.eventId===id)||[];
 if(!document||events.length!==1||plans.length!==1||state!.eventPlans.filter(plan=>plan.id===plans[0].id).length!==1)return error(404,'A unique canonical event and plan are required.');
 const event=events[0],plan=plans[0];
 const planner=hasPermission(access.profile,'EVENT_EDIT')&&(plan.status!=='PUBLISHED'||hasPermission(access.profile,'EVENT_PUBLISH'));
 const assignedLead=hasPermission(access.profile,'EVENT_CHECKLIST_EXECUTE')&&isAssignedEventLead(access.user,event,state!.people);
 if(!planner&&!assignedLead)return error(403,'Execution requires existing Event planning authority or this event\'s explicitly assigned Event Lead with checklist permission. Display owners do not grant access.');
 return Response.json({ok:true,event,plan,revision:document.revision},{headers:{'cache-control':'no-store'}});
}catch(reason){return providerUnavailableResponse(reason);}}

/** Execution only: existing planner authority or an explicitly assigned Event Lead. */
async function patch(request:Request,{params}:{params:Promise<{id:string}>}){try{
 const access=await authorizeDataAccess(['EVENT_EDIT','EVENT_CHECKLIST_EXECUTE']);if('response' in access)return access.response;
 const {id}=await params,body=await request.json().catch(()=>null);
 if(!body||!body.expectedAction||typeof body.actionId!=='string'||!body.patch||typeof body.patch!=='object'||Array.isArray(body.patch)||Object.keys(body).some(key=>!['actionId','expectedAction','patch'].includes(key)))return error(400,'An existing action and its original canonical state are required.');
 const patch=body.patch as Partial<EventDepartmentWork>;
 if(Object.keys(patch).some(key=>!['status','observation','blockedReason'].includes(key))||patch.status!==undefined&&!['OPEN','DONE','BLOCKED'].includes(patch.status)||['observation','blockedReason'].some(key=>patch[key as keyof typeof patch]!==undefined&&typeof patch[key as keyof typeof patch]!=='string'))return error(400,'Only execution status, observation and blocked reason may be updated.');
 if(storageMode()==='supabase')return await saveEventExecutionAtomic(id,{actionId:body.actionId,expectedAction:body.expectedAction,patch},access);
 for(let attempt=0;attempt<3;attempt++){
  // Resolve existing attribution concurrently so its canonical People lookup
  // shares the in-flight Tools read instead of fetching Tools again later.
  const [document]=await Promise.all([getSharedDocument('tools'),currentHumanAttribution()]),state=document?.state as ToolsState|undefined;
  const events=state?.calendarEvents.filter(event=>event.id===id)||[],plans=state?.eventPlans.filter(plan=>plan.eventId===id)||[];
  if(!document||events.length!==1||plans.length!==1)return error(404,'A unique canonical event and plan are required.');
  const event=events[0],plan=plans[0];
  const planner=hasPermission(access.profile,'EVENT_EDIT')&&(plan.status!=='PUBLISHED'||hasPermission(access.profile,'EVENT_PUBLISH'));
  const assignedLead=hasPermission(access.profile,'EVENT_CHECKLIST_EXECUTE')&&isAssignedEventLead(access.user,event,state!.people);
  if(!planner&&!assignedLead)return error(403,'Execution requires existing Event planning authority or this event\'s explicitly assigned Event Lead with checklist permission. Display owners do not grant access.');
  if(event.briefArchive||event.status==='ARCHIVED'||plan.status==='ARCHIVED')return error(409,'Archived event execution is preserved.');
  const actions=plan.departmentWork?.filter(action=>action.id===body.actionId)||[];
  if(actions.length!==1)return error(404,'A unique canonical execution action is required.');
  const action=actions[0];if(JSON.stringify(action)!==JSON.stringify(body.expectedAction))return error(409,'This action changed elsewhere. Refresh and review before saving.');
  const nextAction={...action,...patch,observation:patch.observation?.trim()??action.observation,blockedReason:patch.blockedReason?.trim()??action.blockedReason};
  if(nextAction.status==='BLOCKED'&&!nextAction.blockedReason?.trim())return error(400,'Blocked actions require a reason.');
  if(nextAction.observation!==action.observation){nextAction.observedAt=new Date().toISOString();nextAction.observedBy=access.user.displayName;}
  const result=await saveEventExecutionAction(document,plan.id,action.id,nextAction,access.user.displayName);
  if(!result.ok)continue;
  const persisted=(result.document.state as ToolsState).eventPlans.find(row=>row.id===plan.id);
  if(!persisted)throw new Error('Canonical storage returned no saved execution plan.');
  return Response.json({ok:true,plan:persisted,revision:result.document.revision},{headers:{'cache-control':'no-store'}});
 }
 return error(409,'Tools changed during execution save. Refresh and retry explicitly.');
}catch(reason){return providerUnavailableResponse(reason);}}
export const PATCH=withHumanAttribution(patch);
