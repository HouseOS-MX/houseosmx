import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {sessionUser,getSharedDocument,readSharedDocumentFields,type StoredUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {getEventCommand} from "@/server/event-command";
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {canEditEventDebrief,isAssignedEventLead} from '@/domain/event-debrief-access';
import {saveEventDebrief} from '@/server/event-debrief-save';
import {saveEventResults} from '@/server/event-results-save';
import {providerUnavailableResponse} from '@/server/provider-errors';
import type {CalendarEvent,RosterPerson,ToolsState} from '@/domain/tools';
import {readEventSaveReceipt} from '@/server/event-save-receipt';
import {eventSaveRequestId} from '@/domain/event-save-intent';
import {readEventBrief,eventBriefCore,readEventBriefContext,readEventBriefHistory,EventBriefReadUnavailable} from '@/server/event-brief-read';
export const runtime="nodejs";export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function access():Promise<{response:Response}|{user:StoredUser;profile:AccessProfile}>{
 const user=await actor();if(!user)return{response:Response.json({error:'Authentication required.'},{status:401})} as const;
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{response:Response.json({error:'Property access required.'},{status:403})} as const;
 return{user,profile} as const;
}
function canReadEvent(user:StoredUser,profile:AccessProfile,event:CalendarEvent,people:RosterPerson[]){
 return (['EVENTS_VIEW','EVENT_EDIT','EVENT_PUBLISH','EVENT_PERFORMANCE_VIEW'] as const).some(p=>hasPermission(profile,p))||isAssignedEventLead(user,event,people);
}

async function saveConfirmation(user:StoredUser,profile:AccessProfile,id:string,query:URLSearchParams){
 const unavailable=()=>Response.json({ok:false,error:'Saved occurrence could not be confirmed.'},{status:503,headers:{'cache-control':'no-store'}});
 const document=await readSharedDocumentFields('tools',['calendarEvents','eventPlans','people']);
 const state=document?.state as Partial<ToolsState>|undefined;
 if(!document||!Number.isSafeInteger(document.revision)||document.revision<1||!Array.isArray(state?.calendarEvents)||!Array.isArray(state.eventPlans)||(state.people!=null&&!Array.isArray(state.people)))return unavailable();
 const events=state.calendarEvents.filter(row=>row.id===id);
 if(!events.length)return Response.json({error:'Event not found.'},{status:404});
 if(events.length!==1)return unavailable();
 const [event]=events;
 if(!canReadEvent(user,profile,event,state.people??[]))return Response.json({error:'Event access required.'},{status:403});
 const plans=state.eventPlans.filter(row=>row.eventId===id);
 if(plans.length!==1||!plans[0].id||state.eventPlans.some(row=>row.id===plans[0].id&&row.eventId!==id))return unavailable();
 const [plan]=plans;
 const requestId=query.get('saveRequestId'),intentHash=query.get('saveIntent');
 let receipt;
 if(requestId!==null||intentHash!==null){
  if(!eventSaveRequestId(requestId)||!intentHash||!/^[0-9a-f]{64}$/.test(intentHash))return Response.json({error:'Invalid confirmation reference.'},{status:400});
  try{receipt=await readEventSaveReceipt({user,propertyId:PROPERTY_ID,eventId:id,eventDate:event.date,plan,revision:document.revision,requestId,intentHash});}
  catch{return unavailable();}
 }
 return Response.json({ok:true,revision:document.revision,event:{id:event.id,date:event.date,status:event.status,briefArchive:Boolean(event.briefArchive)},plan,receipt},{headers:{'cache-control':'no-store'}});
}

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{
 const auth=await access();if('response' in auth)return auth.response;
 const {id}=await params;
 const query=request?.url?new URL(request.url).searchParams:null;
 if(query?.get('view')==='save-confirmation')return await saveConfirmation(auth.user,auth.profile,id,query);
 if(query&&['brief','brief-context','history'].includes(query.get('view')??'')){
  const view=query.get('view'),allowed=view==='brief'?['view']:view==='brief-context'?['view','contextVersion']:['view','date','planId','minimumRevision'];
  const bad=()=>Response.json({ok:false,error:'Invalid brief read reference.'},{status:400,headers:{'cache-control':'no-store'}});
  if([...query.keys()].some(key=>!allowed.includes(key)||query.getAll(key).length!==1)||allowed.some(key=>!query.has(key)))return bad();
  if(view==='brief-context'&&!/^[a-f0-9]{64}$/.test(query.get('contextVersion')??''))return bad();
  const minimum=Number(query.get('minimumRevision'));
  if(view==='history'&&(!/^\d{4}-\d{2}-\d{2}$/.test(query.get('date')??'')||!/^\d+$/.test(query.get('minimumRevision')??'')||!Number.isSafeInteger(minimum)||minimum<1))return bad();
  const source=await readEventBrief(id);if(!source)return Response.json({error:'Event not found.'},{status:404,headers:{'cache-control':'no-store'}});
  if(!canReadEvent(auth.user,auth.profile,source.event,source.people))return Response.json({error:'Event access required.'},{status:403,headers:{'cache-control':'no-store'}});
  const core=eventBriefCore(source,auth.user,auth.profile,PROPERTY_ID);
  if(view==='brief')return Response.json(core,{headers:{'cache-control':'no-store'}});
  if(view==='brief-context'){
   if(query.get('contextVersion')!==core.contextVersion)return Response.json({ok:false,error:'The saved brief context changed. Reload its current saved context.'},{status:409,headers:{'cache-control':'no-store'}});
   return Response.json(await readEventBriefContext(source,core),{headers:{'cache-control':'no-store'}});
  }
  if(query.get('date')!==source.event.date||query.get('planId')!==(source.plan?.id??'')||source.revision<minimum)return Response.json({ok:false,error:'The selected saved occurrence changed. Reload before reading its history.'},{status:409,headers:{'cache-control':'no-store'}});
  return Response.json(await readEventBriefHistory(source),{headers:{'cache-control':'no-store'}});
 }
 const tools=(await getSharedDocument('tools'))?.state as Partial<ToolsState>|undefined;
 const event=tools?.calendarEvents?.find(row=>row.id===id);
 if(!event)return Response.json({error:'Event not found.'},{status:404});
 if(!canReadEvent(auth.user,auth.profile,event,tools?.people||[]))return Response.json({error:'Event access required.'},{status:403});
 const source=await getEventCommand(id);if(!source)return Response.json({error:'Event not found.'},{status:404});
 const {people,...command}=source;
 if(!canReadEvent(auth.user,auth.profile,command.event,people))return Response.json({error:'Event access required.'},{status:403});
 return Response.json({ok:true,...command,canExecuteAssignedActions:hasPermission(auth.profile,'EVENT_CHECKLIST_EXECUTE')&&isAssignedEventLead(auth.user,command.event,people),canEditDebrief:Boolean(command.plan&&canEditEventDebrief(auth.profile,auth.user,command.event,command.plan,people,PROPERTY_ID)),debriefPeople:people.map(({id,name,primaryFunction,active})=>({id,name,primaryFunction,active,functions:[],phone:''}))},{headers:{'cache-control':'no-store'}});
}catch(error){if(error instanceof EventBriefReadUnavailable)return Response.json({ok:false,error:'Canonical dated brief is unavailable. No complete or empty result is inferred.'},{status:503,headers:{'cache-control':'no-store'}});return providerUnavailableResponse(error);}}
async function patchHandler(request:Request,{params}:{params:Promise<{id:string}>}){try{
 const auth=await access();if('response' in auth)return auth.response;
 const {id}=await params;let body:unknown;try{body=await request.json()}catch{return Response.json({error:'Invalid debrief request.'},{status:400})}
 if(body&&typeof body==='object'&&!Array.isArray(body)&&'results' in body)return await saveEventResults(id,body,auth.user,auth.profile);
 return await saveEventDebrief(id,body,auth.user,auth.profile,PROPERTY_ID);
}catch(error){return providerUnavailableResponse(error);}}

export const PATCH=withHumanAttribution(patchHandler);
