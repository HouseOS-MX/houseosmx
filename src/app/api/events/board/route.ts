import {after} from 'next/server';
import {syncEventReadinessThreeSIfActivated} from '@/server/event-readiness-three-s';
import {randomUUID} from 'node:crypto';
import {authorizeDataAccess} from '@/server/data-access';
import {currentHumanAttribution,withHumanAttribution} from '@/server/human-attribution-context';
import {readScheduleActivityDocument,commitEventBoard,getSharedDocumentsRaw,getSharedDocumentRaw,readSharedDocumentFields} from '@/server/house-store';
import {changeCalendar} from '@/server/calendar-change';
import {BoardError,calendarMoves,moveChecks} from '@/server/calendar-moves';
import {hasPermission} from '@/config/access/permissions';
import {isAssignedEventLead} from '@/domain/event-debrief-access';
import {programmingScope,programmingCheckKeys} from '@/domain/frontdesk-programming';
import {changeEventCheck,hasPendingExtraChecks} from '@/domain/event-extra-checks';
import {timedProgramming,visibleProgramming} from '@/domain/preflight-timing';
import {readEventRoleSchedule} from '@/domain/event-role-projection';
import {briefingLimit,briefingTeam,currentBrief,briefingKey,eventEnded,openingBlockers,validDay,type BriefRecord,type Move} from '@/domain/event-board';
import {mexicoCityMinute} from '@/domain/event-day-sheet';
import {approvedEventActions,eventExecutionReadiness} from '@/domain/event-action-readiness';
import type {ToolsState} from '@/domain/tools';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const propertyId='8335835769864192';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const fail=(error:string,status:number)=>reply({ok:false,error},status);
async function handle(request:Request,write=false){
 try{
  const access=await authorizeDataAccess(['EVENTS_VIEW','EVENT_EDIT','EVENT_CHECKLIST_EXECUTE']);
  if('response' in access)return access.response;
  if((process.env.CLOUDBEDS_PROPERTY_ID||propertyId)!==propertyId)return fail('Property unavailable.',403);
  const {user,profile}=access;
  const planner=hasPermission(profile,'EVENT_EDIT')&&hasPermission(profile,'EVENT_PUBLISH');
  const body=write?await request.json().catch(()=>null):Object.fromEntries(new URL(request.url).searchParams);
  if(!body||typeof body!=='object'||Array.isArray(body))return fail('Invalid event operation.',400);
  const actor=write?await currentHumanAttribution():null;
  if(write&&(!actor||actor.actorUserId!==user.id))return fail('Sign in to record an event change.',403);
  const tools=write?await readScheduleActivityDocument():await readSharedDocumentFields('tools',['calendarEvents','eventPlans','people','scheduleAssignments','schedulePublications']);
  const state=tools?.state as ToolsState;
  if(!tools||!Array.isArray(state?.calendarEvents)||!Array.isArray(state.eventPlans))return fail('Calendar unavailable.',503);
  const now=new Date(),at=now.toISOString(),local=mexicoCityMinute(now);
  const audit=(eventType:string,entityId:string,payload:Record<string,unknown>)=>({
   id:randomUUID(),occurredAt:at,propertyId,eventType,entityId,entityType:'EVENT',source:'HOUSE_OS',sourceRef:'event-board:'+entityId,
   actor:actor!.actorName,payload:{...payload,...actor}
  } as const);
  if(write&&body.kind==='change'){
   if(!planner||!hasPermission(profile,'TOOLS_CALENDAR')||body.action!=='cancel'&&!hasPermission(profile,'EVENT_CREATE'))
    return fail('Calendar edit and publish access is required. Replacements also require event creation access.',403);
   if(body.revision!==tools.revision)return fail('Schedule changed. Reload and review this date.',409);
   const change=changeCalendar(state,body,actor!,now,(body.action==='party'?'EVT-':'ACT-')+randomUUID());
   const {source,replacement}=change;
   const result=await commitEventBoard([{scope:'tools',expectedRevision:tools.revision,state:change.state}],
    audit('EVENT_CALENDAR_CHANGED',source?.id??replacement!.id,{date:body.date,action:body.action,reason:body.reason.trim(),
      originalId:source?.id,replacementId:replacement?.id,eventLeadPersonId:replacement?.eventLeadPersonId,
      beforeRevision:tools.revision,afterRevision:tools.revision+1}));
   if(!result.ok)return fail('Schedule changed. Reload and review this date before retrying.',409);
   after(async()=>{try{await syncEventReadinessThreeSIfActivated()}catch(error){console.error('Calendar readiness refresh failed',error)}});
   return reply({ok:true,revision:tools.revision+1,replacementId:replacement?.id});
  }
  if(write&&body.kind==='move'){
   if(!planner||!hasPermission(profile,'TOOLS_CALENDAR'))return fail('Calendar edit and publish permission required.',403);
   if(body.revision!==tools.revision)return fail('Schedule changed. Reload the calendar before moving events.',409);
   const moves:Move[]=body.moves;
   const next=calendarMoves(state,moves,actor!,local);
   const dates=Array.from(new Set(moves.flatMap(m=>[m.from,m.to]))),docs=await getSharedDocumentsRaw(dates.map(programmingScope));
   const writes=[{scope:'tools',expectedRevision:tools.revision,state:next},...moveChecks(moves,docs,state)];
   const result=await commitEventBoard(writes,audit('EVENT_CALENDAR_MOVED',moves[0].id,{moves:moves.map(({id,from,to})=>({id,from,to}))}));
   if(!result.ok)return fail('A schedule or check changed. Reload and review before retrying.',409);
   after(async()=>{try{await syncEventReadinessThreeSIfActivated()}catch(error){console.error('Calendar readiness refresh failed',error)}});
   const saved=await readScheduleActivityDocument(),confirmed=saved?.state as ToolsState;
   if(!saved||saved.revision<=tools.revision||moves.some(m=>confirmed.calendarEvents.find(e=>e.id===m.id)?.date!==m.to))
    return fail('Calendar save accepted. Refresh to confirm the new dates before retrying.',503);
   return reply({ok:true,revision:saved.revision});
  }
  const matches=state.calendarEvents.filter(e=>e.id===body.id),event=matches[0];
  if(matches.length!==1||!validDay(event.date)||!['ACTIVITY','EVENT'].includes(event.type))return fail('Event unavailable.',404);
  const lead=hasPermission(profile,'EVENT_CHECKLIST_EXECUTE')&&isAssignedEventLead(user,event,state.people||[]);
  if(!planner&&!lead&&!hasPermission(profile,'EVENTS_VIEW'))return fail('Event access required.',403);
  if(event.status==='ARCHIVED'&&event.cancellation)return reply({ok:false,moved:true,error:'This date was cancelled. Open its saved history to find any replacement.'},409);
  if(body.date!==event.date)return reply({ok:false,moved:true,error:'Event date changed. Refresh Event Command.'},409);
  const scope=programmingScope(event.date),doc=await getSharedDocumentRaw(scope);
  const prior=(doc?.state||{}) as Record<string,unknown>,records=(prior[briefingKey]||{}) as Record<string,BriefRecord>;
  const record=Object.hasOwn(records,event.id)?currentBrief(records[event.id]):{};
  const field=(k:string)=>event.id+':'+k;
  const checks=Object.fromEntries(programmingCheckKeys.map(k=>[k,prior[field(k)]===true]));
  const plans=state.eventPlans.filter(p=>p.eventId===event.id),plan=plans[0];
  const canWrite=(planner||lead)&&event.status==='PUBLISHED'&&!event.briefArchive&&!event.recurrenceArchived&&plans.length===1&&plan.status!=='ARCHIVED'&&!eventEnded(event,local);
  const house=await readSharedDocumentFields('house',['eventPreflight']);
  const readiness=(house?.state as {eventPreflight?:Record<string,string>})?.eventPreflight?.[event.id];
  const hold=!house?'House readiness unavailable':readiness&&!['READY','UNKNOWN'].includes(readiness)?readiness:undefined;
  if(!write)return reply({ok:true,eventId:event.id,date:event.date,revision:doc?.revision??0,checks,record,canWrite,canAccessFiles:planner||(lead&&event.status==='PUBLISHED'&&!event.briefArchive&&!event.recurrenceArchived&&plans.length===1&&plan.status==='PUBLISHED'),hold,schedule:readEventRoleSchedule(event,plan,state)});
  if(!canWrite)return fail('Only the authorized lead or planner can update a published, open event.',403);
  if(body.revision!==(doc?.revision??0))return fail('Checks changed. Refresh and review the latest status.',409);
  const next={...record},values={...prior};
  const stamp={at,by:actor!.actorName,note:typeof body.note==='string'?body.note.trim().slice(0,400):''};
  let extraAudit;
  if(body.kind==='extra'){
   const change=changeEventCheck(record,body,stamp,randomUUID);
   if('error' in change)return fail(change.error,change.status);
   next.extraChecks=change.checks;
   extraAudit=change.audit;
   // An amended checklist needs a fresh decision. A No-Go remains in force.
   if(body.op!=='tick'||!body.done){
    if(next.decision?.value==='GO')delete next.decision;
    values[field('readiness')]=false;
   }
  }else if(body.kind==='team'||body.kind==='instructions'){
   const team=briefingTeam(body.team);
   if(!team||body.kind==='team'&&typeof body.done!=='boolean')return fail('Choose a valid team and action.',400);
   if(body.note!==undefined&&(typeof body.note!=='string'||body.note.length>briefingLimit))return fail('Check the length of the briefing note.',400);
   const receipt=record.teams?.[team];
   const briefed=team==='Front Desk'?checks.brief:!!receipt;
   // Instructions can be prepared in advance. Saving them never confirms a
   // briefing or changes the shared Front Desk check.
   if(body.kind==='instructions'){
    if(typeof body.note!=='string')return fail('Provide the briefing instructions.',400);
    if(briefed)return fail('Reopen the team briefing before changing the instructions.',409);
    next.instructions={...record.instructions};
    if(body.note?.trim())next.instructions[team]={...stamp,note:body.note.trim()};
    else delete next.instructions[team];
   }else{
    if(briefed&&body.done)return fail('This team is already briefed. Reopen to make changes.',409);
    next.teams={...record.teams};
    if(body.done){
     next.teams[team]={...stamp,note:(body.note??record.instructions?.[team]?.note??'').trim()};
     if(record.instructions?.[team]){next.instructions={...record.instructions};delete next.instructions[team];}
    }else{
     if(receipt?.note)next.instructions={...record.instructions,[team]:receipt};
     delete next.teams[team];
    }
    if(team==='Front Desk')values[field('brief')]=body.done;
    if(!body.done&&next.decision?.value==='GO'){delete next.decision;values[field('readiness')]=false;}
   }
  }else if(body.kind==='check'&&programmingCheckKeys.includes(body.key)&&!['brief','readiness'].includes(body.key)&&typeof body.done==='boolean'){
   values[field(body.key)]=body.done;
   if(!body.done&&next.decision?.value==='GO'){delete next.decision;values[field('readiness')]=false;}
  }else if(body.kind==='decision'&&['GO','NO GO'].includes(body.value)){
   if(body.value==='GO'){
    if(local.slice(0,10)!==event.date)return fail('Confirm Go on the event day.',409);
    if(hasPendingExtraChecks(record))return fail('Complete the event-specific checks before Go.',409);
    const ready=eventExecutionReadiness(approvedEventActions({standards:state.standards||[]},plan),plan.departmentWork||[]);
    if(hold||ready.missing.length||ready.incompleteReasons.length||ready.unassigned.length||openingBlockers(event,plan).length||
       programmingCheckKeys.some(k=>k!=='readiness'&&!checks[k]))return fail('Resolve opening checks, assignments and blockers before Go.',409);
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(event.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(event.end))return fail('Confirm event times before Go.',409);
   }else if(!stamp.note)return fail('Add the reason for No-Go.',400);
   next.decision={...stamp,value:body.value};values[field('readiness')]=body.value==='GO';
  }else return fail('Invalid brief update.',400);
  const timed=timedProgramming(scope,prior,doc?.updatedAt,visibleProgramming(values),state.calendarEvents,now);
  const result=await commitEventBoard([{scope:'tools',expectedRevision:tools.revision,assertOnly:true},
   ...(body.kind==='decision'&&body.value==='GO'&&house?[{scope:'house',expectedRevision:house.revision,assertOnly:true}]:[]),
   {scope,expectedRevision:doc?.revision??0,state:{...timed,[briefingKey]:{...records,[event.id]:next}}}],
   audit('EVENT_BRIEF_RECORDED',event.id,{kind:body.kind,team:body.kind==='team'||body.kind==='instructions'?briefingTeam(body.team):undefined,decision:next.decision?.value,date:event.date,check:body.kind==='check'?body.key:undefined,done:extraAudit?extraAudit.done:body.done===true,extraCheck:extraAudit}));
  if(!result.ok)return fail('Event changed during save. Refresh and review.',409);
  return reply({ok:true,revision:(doc?.revision??0)+1});
 }catch(error){return error instanceof BoardError?fail(error.message,error.status):fail('Event state unconfirmed. Refresh before retrying.',503);}
}
export const GET=(request:Request)=>handle(request);
export const PATCH=withHumanAttribution((request:Request)=>handle(request,true));
