import Link from 'next/link';
import type {CalendarEvent,EventPlan} from '@/domain/tools';

const label=(status:string)=>status.toLowerCase().replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());

/** Calendar publication is independent of a persisted operating plan. No policy or writes here. */
export function EventPlanReadiness({event,plans,confirmed=true,compact=false,canOpenBuilder=false}:{
 event:CalendarEvent;plans:readonly EventPlan[];confirmed?:boolean;compact?:boolean;canOpenBuilder?:boolean;
}){
 if(event.type!=='EVENT'&&event.type!=='ACTIVITY')return null;
 const matches=plans.filter(plan=>plan.eventId===event.id);
 const unique=confirmed&&matches.length<=1;
 const plan=unique?matches[0]:undefined;
 const status=!unique?'Unconfirmed':plan?label(plan.status):'Missing';
 const warning=unique&&event.status==='PUBLISHED'&&plan?.status!=='PUBLISHED';
 return <div className={`event-plan-readiness${compact?' compact':''}`} aria-label={`Calendar and execution plan status for ${event.title}`}>
  <div className="event-plan-statuses"><span>Calendar {event.type==='ACTIVITY'?'Activity':'Event'}: <b>{label(event.status)}</b></span><span>Execution plan: <b>{status}</b></span></div>
  {warning&&(compact?<span className="event-plan-warning">Event scheduled — no published operating plan</span>:<div className="callout" role="note"><strong>Event scheduled — no published operating plan</strong><p>No execution checklist is available for this Event until its EventPlan has been saved, reviewed and published.</p><p>Informational Events can remain on the calendar without an operating plan.</p></div>)}
  {!unique&&!compact&&<p className="policy">Execution plan status is unconfirmed. Refresh shared state or ask an authorized planner to review the existing Event linkage.</p>}
  {!compact&&canOpenBuilder&&<Link className="btn" href={`/tools/events?event=${encodeURIComponent(event.id)}`}>Open existing Event in Builder</Link>}
 </div>;
}

