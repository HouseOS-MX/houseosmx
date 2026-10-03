import {averageGuestSpendDefinition,averageGuestSpendDefinitionError} from '@/domain/event-average-guest-spend';
import {mexicoCityClock,type RecurrenceClock} from '@/domain/activity-recurrence';
import type {CalendarEvent,EventPlan,StandardTemplateDefinition,ToolsState} from '@/domain/tools';

const definitions=(standard:StandardTemplateDefinition)=>JSON.stringify((standard.activityDefinition?.successMeasures||[]).filter(row=>row.metric==='averageGuestSpend').map(row=>[row.id,averageGuestSpendDefinition(row)]));
export function averageGuestSpendStandardDenial(standard:StandardTemplateDefinition,previous?:StandardTemplateDefinition){
 if(previous&&['PUBLISHED','ARCHIVED'].includes(previous.status)&&definitions(standard)!==definitions(previous))return 'Published Average Guest Spend definitions are immutable. Create, review and publish a new Activity Standard version.';
 if(previous&&['PUBLISHED','ARCHIVED'].includes(previous.status)&&previous.activityDefinition?.successMeasures?.some(row=>row.metric==='averageGuestSpend')&&standard.version!==previous.version)return 'Historical Average Guest Spend Standard version identities must remain unchanged.';
 if(previous?.status==='PUBLISHED'&&previous.activityDefinition?.successMeasures?.some(row=>row.metric==='averageGuestSpend')&&['DRAFT','IN_REVIEW'].includes(standard.status))return 'Published Average Guest Spend Standards cannot be reopened in place. Create a new version.';
 for(const measure of standard.activityDefinition?.successMeasures||[]){
  const prior=previous?.activityDefinition?.successMeasures?.find(row=>row.id===measure.id);
  if(prior&&averageGuestSpendDefinition(prior)===averageGuestSpendDefinition(measure)&&!(standard.status==='PUBLISHED'&&previous?.status!=='PUBLISHED'))continue;
  const invalid=averageGuestSpendDefinitionError(measure);if(invalid)return invalid;
 }
 return null;
}

/** An Average Guest Spend planning correction must not rewrite an already started published occurrence. */
export function averageGuestSpendOccurrenceDenial(plan:EventPlan,previous:EventPlan|undefined,state:Pick<ToolsState,'calendarEvents'|'standards'>,clock:RecurrenceClock=mexicoCityClock(),before?:Pick<ToolsState,'calendarEvents'>){
 const event=(state.calendarEvents||[]).find(row=>row.id===plan.eventId);
 const storedEvent=(before?.calendarEvents||[]).find(row=>row.id===plan.eventId)||event;
 const started=(row:CalendarEvent)=>row.date<clock.date||row.date===clock.date&&(!row.start||row.start<=clock.time);
 const current=plan.successMeasures||[],prior=previous?.successMeasures||[];
 const changed=current.filter(measure=>measure.metric==='averageGuestSpend'&&!prior.some(row=>row.id===measure.id&&averageGuestSpendDefinition(row)===averageGuestSpendDefinition(measure)));
 const removed=prior.some(measure=>measure.metric==='averageGuestSpend'&&!current.some(row=>row.id===measure.id&&averageGuestSpendDefinition(row)===averageGuestSpendDefinition(measure)));
 const repinned=prior.some(measure=>measure.metric==='averageGuestSpend')&&(plan.activityStandardId!==previous?.activityStandardId||plan.activityStandardVersion!==previous?.activityStandardVersion||storedEvent?.activityStandardId!==event?.activityStandardId||storedEvent?.activityStandardVersion!==event?.activityStandardVersion);
 if(!changed.length&&!removed&&!repinned)return null;
 if(previous?.status==='PUBLISHED'&&(!storedEvent||started(storedEvent)))return 'Historical or started Average Guest Spend target definitions must remain unchanged.';
 if(event?.type==='ACTIVITY'){
  const standard=(state.standards||[]).find(row=>row.id===plan.activityStandardId&&row.version===plan.activityStandardVersion&&row.status==='PUBLISHED');
  if(!standard||event.activityStandardId!==standard.id||event.activityStandardVersion!==standard.version||current.filter(row=>row.metric==='averageGuestSpend').some(measure=>!standard.activityDefinition?.successMeasures?.some(row=>row.id===measure.id&&averageGuestSpendDefinition(row)===averageGuestSpendDefinition(measure))))return 'Average Guest Spend corrections must pin the occurrence and plan to the same published Activity Standard definition.';
 }
 return null;
}
