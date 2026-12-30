import type {CalendarEvent,RosterPerson} from './tools';
import {mexicoCityClock} from './activity-clock';

const nameKey=(name:string)=>name.trim().toLowerCase().replace(/\s+/g,' ');
export const pendingOwner='Needs owner';
/** A legacy label cannot prove a new assignment. Preserve roles, third parties
 * and ambiguous names shared by active staff. Never guess a replacement. */
export function currentOwnerLabel(owner:string,people:readonly RosterPerson[]=[]){
 if(!owner?.trim()||!Array.isArray(people))return owner;
 const key=nameKey(owner);
 if(['management','front desk','bar','operations','cleaning','activities','event lead','maintenance','security','night','needs owner'].includes(key))return owner;
 const matches=people.filter(p=>p?.name&&nameKey(p.name)===key);
 return matches.length&&matches.every(p=>p.active===false)?pendingOwner:owner;
}

export function releaseRetiredEventOwners(events:CalendarEvent[],people:RosterPerson[],person:RosterPerson,clock=mexicoCityClock()){
 const remaining=people.map(p=>p.id===person.id?{...p,active:false}:p);
 return events.map(event=>{
  if(!['EVENT','ACTIVITY'].includes(event.type)||event.status==='ARCHIVED'||event.briefArchive||event.recurrenceArchived||
   event.date<clock.date||(event.date===clock.date&&(!/^\d\d:\d\d$/.test(event.start)||event.start<=clock.time)))return event;
  const linked=event.eventLeadPersonId===person.id;
  const matches=!!event.owner&&!!person.name&&nameKey(person.name)===nameKey(event.owner);
  const owner=matches?currentOwnerLabel(event.owner,remaining):event.owner;
  if(!linked&&owner===event.owner)return event;
  const copy={...event,owner:linked&&matches?pendingOwner:owner};
  if(linked)delete copy.eventLeadPersonId;
  return copy;
 });
}
