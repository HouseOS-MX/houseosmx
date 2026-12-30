import type {MarketingItem,ToolsState} from '@/domain/tools';
import {appliedActivityPlan} from '@/domain/activity-recurrence';

export function applyStandard(s:ToolsState,eventId:string,standardId:string,id:(prefix:string)=>string):ToolsState{
  const event=s.calendarEvents.find(e=>e.id===eventId),standard=s.standards.find(row=>row.id===standardId),definition=standard?.activityDefinition;
  if(!event||event.type!=="ACTIVITY"||!standard||standard.status!=="PUBLISHED"||!definition)return s;
  const existing=s.eventPlans.find(plan=>plan.eventId===eventId);
  const plan=appliedActivityPlan(s,event,standard,existing);
  const generated:MarketingItem[]=[{id:id("MK"),eventId,title:`${definition.title} · brief`,owner:"Marketing",due:"T-7",channel:"Campaign",deliverable:"Brief + creative direction",stage:"BRIEF",promiseStatus:definition.guestPromise?"PENDING":"NONE",operationalPromise:definition.guestPromise,status:"DRAFT"},{id:id("MK"),eventId,title:`${definition.title} · reminder`,owner:"Marketing",due:"T-1",channel:"Stories / WhatsApp",deliverable:"Reminder + logistics",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"},{id:id("MK"),eventId,title:`${definition.title} · content capture`,owner:"Event lead",due:"Event",channel:"Content library",deliverable:"Atmosphere + guest interaction + vertical video",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"}];
  const marketing=s.marketingItems.some(item=>item.eventId===eventId)?s.marketingItems:[...s.marketingItems,...generated];
  return{...s,calendarEvents:s.calendarEvents.map(row=>row.id===eventId?{...row,title:definition.title,start:definition.start,end:definition.end,location:definition.location,owner:definition.owner,expectedAttendance:definition.expectedAttendance,promise:definition.guestPromise,guestFacing:true,status:"PUBLISHED",activityStandardId:standard.id,activityStandardVersion:standard.version}:row),eventPlans:existing?s.eventPlans.map(row=>row.id===existing.id?plan:row):[...s.eventPlans,plan],marketingItems:marketing};
}
