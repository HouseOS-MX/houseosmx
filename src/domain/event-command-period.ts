import type {CalendarEvent} from './tools';
import {operatingDateFor} from './operating-day';
import {requirementTimestamp} from './requirement-timestamp';

export type EventCommandPeriod='CURRENT'|'PAST'|'ALL';
export const eventCommandPeriodLabels:Record<EventCommandPeriod,string>={CURRENT:'Current / Upcoming',PAST:'Past',ALL:'All'};
type EventWindow=Pick<CalendarEvent,'date'|'endDate'|'start'|'end'>;

/** Read-only interval projection; never amend a saved occurrence's dates. */
function eventWindow(event:EventWindow){
 try{
  const start=Date.parse(requirementTimestamp(`${event.date}T${event.start}`));
  let endDate=event.endDate||event.date;
  if(endDate===event.date&&event.end<event.start)endDate=new Date(Date.parse(event.date+'T12:00:00Z')+86_400_000).toISOString().slice(0,10);
  const end=Date.parse(requirementTimestamp(`${endDate}T${event.end}`));
  return end>=start?{start,end}:null;
 }catch{return null;}
}

/** Today's operating programme stays current; older occurrences stay only while underway. */
export function eventCommandIsCurrent(event:EventWindow,at=new Date()){
 if(event.date>=operatingDateFor(at))return true;
 const window=eventWindow(event);
 return Boolean(window&&window.start<=at.getTime()&&window.end>at.getTime());
}

export function filterEventCommandPeriod<T extends EventWindow>(events:readonly T[],period:EventCommandPeriod,at=new Date()):T[]{
 return events.filter(event=>period==='ALL'||eventCommandIsCurrent(event,at)===(period==='CURRENT'));
}

/** One local deadline, not polling or a provider refresh. Recheck on focus as well. */
export function nextEventCommandBoundary(events:readonly EventWindow[],at=new Date()){
 const tomorrow=new Date(Date.parse(operatingDateFor(at)+'T12:00:00Z')+86_400_000).toISOString().slice(0,10);
 let next=Date.parse(requirementTimestamp(`${tomorrow}T07:00`));
 for(const event of events){
  if(event.date>=operatingDateFor(at))continue;
  const window=eventWindow(event);
  if(window&&window.start<=at.getTime()&&window.end>at.getTime())next=Math.min(next,window.end);
 }
 return next;
}
