import type {AccessProfile} from '@/config/access/permissions';
import {canEditEventDebrief} from '@/domain/event-debrief-access';
import {preserveEventCloseoutCompletion} from '@/domain/event-closeout';
import type {EventDebrief,ToolsState} from '@/domain/tools';
import {appendAuditLedger} from '@/server/audit-ledger';
import {getSharedDocument,saveSharedDocument,type StoredUser} from '@/server/house-store';

const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const textFields=['worked','improve','surprised','nextChange','improvementOwner','standardRevision'] as const;
export function validDebrief(value:unknown):value is EventDebrief{
 const row=record(value);if(!row)return false;
 return textFields.every(key=>typeof row[key]==='string')&&
  (row.improvementOwnerId===undefined||typeof row.improvementOwnerId==='string')&&
  (row.standardRevisionNeeded===undefined||typeof row.standardRevisionNeeded==='boolean')&&
  Object.keys(row).every(key=>[...textFields,'improvementOwnerId','standardRevisionNeeded','humanAttribution'].includes(key));
}
const response=(status:number,error:string)=>Response.json({ok:false,error},{status,headers:{'cache-control':'no-store'}});

/** Patches the debrief on the same canonical Tools Event Plan. Re-read assignment
 * and compare the plan on every CAS retry; unrelated Tools writes are preserved. */
export async function saveEventDebrief(eventId:string,input:unknown,user:StoredUser,profile:AccessProfile,propertyId:string){
 const body=record(input);
 if(!body||!validDebrief(body.debrief)||!record(body.expectedPlan)||Object.keys(body).some(key=>!['debrief','expectedPlan'].includes(key)))return response(400,'A debrief and its original Event Plan are required. Nothing was saved.');
 for(let attempt=0;attempt<3;attempt++){
  const doc=await getSharedDocument('tools'),state=record(doc?.state) as Partial<ToolsState>|null;
  const events=(state?.calendarEvents||[]).filter(event=>event.id===eventId),plans=(state?.eventPlans||[]).filter(plan=>plan.eventId===eventId);
  if(events.length!==1||plans.length!==1||state!.eventPlans!.filter(plan=>plan.id===plans[0].id).length!==1)return response(404,'A unique canonical event and Event Plan are required. Nothing was saved.');
  const event=events[0],plan=plans[0],people=state?.people||[];
  if(!canEditEventDebrief(profile,user,event,plan,people,propertyId))return response(403,'Only the assigned Event Lead or an authorized Event editor may save this debrief.');
  if(JSON.stringify(plan)!==JSON.stringify(body.expectedPlan))return response(409,'This event changed while you were editing. Reload and review before saving; nothing was overwritten.');
  const {humanAttribution:_,...debrief}=body.debrief; // server-owned, never accepted from the client
  if(debrief.improvementOwnerId){
   const owners=people.filter(person=>person.id===debrief.improvementOwnerId);
   if(owners.length!==1||(!owners[0].active&&plan.debrief?.improvementOwnerId!==owners[0].id))return response(400,'Select an available improvement owner. Nothing was saved.');
   debrief.improvementOwner=owners[0].name;
  }
  const savedPlan=preserveEventCloseoutCompletion(event,{...plan,debrief});
  if(JSON.stringify(savedPlan)===JSON.stringify(plan))return Response.json({ok:true,plan,revision:doc!.revision},{headers:{'cache-control':'no-store'}});
  const result=await saveSharedDocument('tools',{...state,eventPlans:state!.eventPlans!.map(row=>row.id===plan.id?savedPlan:row)},doc!.revision,user.displayName);
  if(!result.ok)continue;
  let auditWarning:string|undefined;
  try{await appendAuditLedger({actor:user.displayName,action:'UPDATE_EVENT_DEBRIEF',scope:'tools',target:plan.id,changedKeys:['eventPlans'],source:'HOUSE_OS',beforeRevision:doc!.revision,afterRevision:result.document.revision,note:`Debrief saved for occurrence ${eventId}.`});}catch{auditWarning='Debrief saved; audit history is temporarily unavailable.';}
  const persisted=(result.document.state as ToolsState).eventPlans.find(row=>row.id===plan.id);
  if(!persisted)throw new Error('Canonical storage returned no saved Event Plan.');
  return Response.json({ok:true,plan:persisted,revision:result.document.revision,auditWarning},{headers:{'cache-control':'no-store'}});
 }
 return response(409,'Shared state changed while saving. Retry after refreshing; nothing was overwritten.');
}
