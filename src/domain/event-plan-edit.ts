import type {EventPlan,ToolsState,MarketingItem} from "@/domain/tools";

const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==="object"&&!Array.isArray(value);
/** Apply only the user's changed fields. Reject competing edits to the same fact. */
function mergeEdit(current:unknown,proposed:unknown,baseline:unknown):unknown{
 if(equal(proposed,baseline))return current;
 if(equal(current,baseline)||equal(current,proposed))return proposed;
 if(object(current)&&object(proposed)&&object(baseline)){
  const next={...current};for(const key of new Set([...Object.keys(proposed),...Object.keys(baseline)]))next[key]=mergeEdit(current[key],proposed[key],baseline[key]);return next;
 }
 throw new Error("This event field changed on another device. Your input is retained; reload and review before saving.");
}
export function saveEventPlanEdit(state:ToolsState,proposed:EventPlan,baseline:EventPlan|undefined,publish=false):ToolsState{
 const existing=state.eventPlans.find(row=>row.id===proposed.id);
 const plan=mergeEdit(existing,proposed,baseline) as EventPlan;
 if(!plan.eventId||!state.calendarEvents.some(row=>row.id===plan.eventId))throw new Error("Select an existing calendar event before saving its plan.");
 const next={...plan,status:publish?"PUBLISHED" as const:plan.status};
 const eventPlans=existing?state.eventPlans.map(row=>row.id===next.id?next:row):[...state.eventPlans,next];
 if(!publish)return{...state,eventPlans};
 const event=state.calendarEvents.find(row=>row.id===plan.eventId)!;
 const generated:MarketingItem[]=state.marketingItems.some(row=>row.eventId===event.id)?[]:[
  {id:`MK-${event.id}-brief`,eventId:event.id,title:`${event.title} · brief`,owner:"Marketing",due:"T-7",channel:"Campaign",deliverable:"Brief + creative direction",stage:"BRIEF",promiseStatus:event.promise?"PENDING":"NONE",operationalPromise:event.promise,status:"DRAFT"},
  {id:`MK-${event.id}-reminder`,eventId:event.id,title:`${event.title} · reminder`,owner:"Marketing",due:"T-1",channel:"Stories / WhatsApp",deliverable:"Reminder + logistics",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"},
  {id:`MK-${event.id}-capture`,eventId:event.id,title:`${event.title} · content capture`,owner:"Event lead",due:"Event",channel:"Content library",deliverable:"Atmosphere + guest interaction",stage:"BRIEF",promiseStatus:"NONE",status:"DRAFT"},
 ];
 return{...state,eventPlans,calendarEvents:state.calendarEvents.map(row=>row.id===event.id?{...row,status:"PUBLISHED"}:row),marketingItems:[...state.marketingItems,...generated]};
}
