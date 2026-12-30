import {currentOwnerLabel} from '@/domain/current-event-owner';
import {checklistForActivity} from '@/domain/activity-publication';
import {guestAccessError} from '@/domain/brief-guest-access';
import {partyBrief,partyPromise,partyTitle} from '@/domain/emergency-party';
import {eventEnded,validDay} from '@/domain/event-board';
import {eventLocalBounds,mexicoCityMinute} from '@/domain/event-day-sheet';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import type {HumanActorAttribution} from '@/domain/human-attribution';
import type {CalendarEvent,EventPlan,ToolsState} from '@/domain/tools';
import {BoardError} from './calendar-moves';

export type CalendarChange={
 action:'cancel'|'party'|'standard';id?:string;date:string;reason:string;
 lead?:string;start?:string;end?:string;location?:string;standardId?:string;confirmed:boolean;
};

const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function changeCalendar(state:ToolsState,input:CalendarChange,actor:HumanActorAttribution,at:Date,freshId:string){
 const now=mexicoCityMinute(at);
 if(!['cancel','party','standard'].includes(input.action)||!validDay(input.date)||input.confirmed!==true||
    typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>400||
    (input.id===undefined?input.action!=='party':typeof input.id!=='string'||!input.id))
  throw new BoardError('Confirm this date and give the reason for the change.',400);
 const rows=state.calendarEvents.filter(e=>e.id===input.id),source=rows[0];
 if(input.id){
  const plans=state.eventPlans.filter(p=>p.eventId===input.id);
  if(rows.length!==1||source.date!==input.date||source.status!=='PUBLISHED'||source.briefArchive||source.recurrenceArchived||
    !['ACTIVITY','EVENT'].includes(source.type)||eventEnded(source,now)||plans.length>1||plans[0]?.closeoutCompletedAt||
    plans[0]?.status==='ARCHIVED'||plans[0]?.performance?.recordedAt||plans[0]?.debrief)
   throw new BoardError('Choose an open, published event without a recorded outcome. Past dates and results stay in history.');
 }
 let replacement:CalendarEvent|undefined,plan:EventPlan|undefined;
 if(input.action!=='cancel'){
  const people=state.people.filter(p=>p.id===input.lead),lead=people[0];
  if(people.length!==1||!lead.authUserId||explicitPersonForAuthUser(state.people,lead.authUserId)?.id!==lead.id)
   throw new BoardError('Select an active Event Lead with a linked staff login.',400);
  const base={id:freshId,date:input.date,guestFacing:true,status:'PUBLISHED',type:'ACTIVITY',eventLeadPersonId:lead.id,
   ...(source?{replacesId:source.id}:{}),humanAttribution:{created:actor}} as const;
  if(input.action==='party'){
   if(typeof input.start!=='string'||typeof input.end!=='string'||typeof input.location!=='string'||!input.location.trim()||input.location.length>120)
    throw new BoardError('Confirm the party time and location.',400);
   replacement={...base,type:'EVENT',title:partyTitle,start:input.start,end:input.end,location:input.location.trim(),owner:'Event Lead',promise:partyPromise};
  }else{
   const standards=state.standards.filter(s=>s.id===input.standardId&&s.status==='PUBLISHED'&&s.area==='Activities');
   const standard=standards[0],def=standard?.activityDefinition;
   const sourceStandard=source&&state.standards.find(s=>s.id===source.activityStandardId);
   if(source?.recurrenceSeriesId&&def&&sourceStandard?.activityDefinition?.activityKey===def.activityKey)
    throw new BoardError('Choose a different activity. Use Move events to reschedule the same weekly activity.');
   if(standards.length!==1||!def)throw new BoardError('Choose a published Activity Standard.');
   replacement={...base,title:def.title,start:def.start,end:def.end,location:def.location,owner:currentOwnerLabel(def.owner,state.people),expectedAttendance:def.expectedAttendance,
    promise:def.guestPromise,activityStandardId:standard.id,activityStandardVersion:standard.version};
  }
  const {start,end,date,title,location}=replacement;
  if(!time.test(start)||!time.test(end)||start===end||date+'T'+start<=now||!location?.trim()||!title?.trim())
   throw new BoardError('Choose a future start and a different end time. The venue must be confirmed.',400);
  const span=eventLocalBounds(replacement)!;
  if(end<start)replacement.endDate=span.end.slice(0,10);
  const key=(value:string)=>value?.trim().toLowerCase();
  if(state.calendarEvents.some(e=>{
   if(e.id===freshId)return true;
   if(e.id===input.id||e.status!=='PUBLISHED'||!['EVENT','ACTIVITY'].includes(e.type)||e.briefArchive||e.recurrenceArchived)return false;
   if(e.date===date&&key(e.title)===key(title))return true;
   const other=eventLocalBounds(e);
   return key(e.location)===key(location)&&!!other&&other.start<span.end&&span.start<other.end;
  })||state.eventPlans.some(p=>p.eventId===freshId||p.id==='plan-'+freshId))
   throw new BoardError('A duplicate or overlapping booking exists. Review the date and venue.');
  try{plan=input.action==='party'?partyBrief(replacement):checklistForActivity(replacement,state.standards);}
  catch(error){throw new BoardError(error instanceof Error?error.message:'Check the published Activity Standard.');}
  const issue=guestAccessError(plan,true);
  if(issue)throw new BoardError(issue);
  plan={...plan,humanAttribution:{created:actor}};
 }
 const cancellation={at:at.toISOString(),by:actor.actorName,reason:input.reason.trim(),...(replacement?{replacementId:replacement.id}:{})};
 const events=state.calendarEvents.map((e):CalendarEvent=>e!==source?e:{...e,status:'ARCHIVED',cancellation,
  ...(e.recurrenceSeriesId?{recurrenceOverride:true,recurrenceDate:e.recurrenceDate||e.date}:{}),humanAttribution:{...e.humanAttribution,updated:actor}});
 if(replacement)events.push(replacement);
 return {source,replacement,state:{...state,calendarEvents:events,eventPlans:plan?[...state.eventPlans,plan]:state.eventPlans}};
}
