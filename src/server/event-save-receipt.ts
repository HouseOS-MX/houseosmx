import {createHash} from 'node:crypto';
import {eventSaveIntentText,eventSaveRequestId} from '@/domain/event-save-intent';
import {eventResultsSnapshot} from '@/domain/event-results-draft';
import type {EventPlan,ToolsState} from '@/domain/tools';
import {humanAttributionOf} from '@/domain/human-attribution';
import {listOperationalEvents,type OperationalEvent} from './binding-store';
import {commitEventSaveDocument,type SharedDocument,type StoredUser} from './house-store';

const PROPERTY='8335835769864192',TYPE='EVENT_SAVE_REQUEST';
class EventSaveReferenceError extends Error{}
export const eventSaveHash=(value:unknown)=>createHash('sha256').update(eventSaveIntentText(value)).digest('hex');
type Kind='RESULTS'|'DEBRIEF';
type Binding={user:StoredUser;propertyId:string;eventId:string;eventDate:string;plan:EventPlan;revision:number;requestId:string;intentHash:string};
const savedValue=(plan:EventPlan,kind:Kind)=>kind==='DEBRIEF'?plan.debrief:eventResultsSnapshot(plan);
export async function readEventSaveReceipt(binding:Binding){
 const {user,propertyId,eventId,eventDate,plan,revision,requestId,intentHash}=binding;
 if(propertyId!==PROPERTY||!eventSaveRequestId(requestId)||!/^[a-f0-9]{64}$/.test(intentHash)||plan.eventId!==eventId)throw new EventSaveReferenceError('Invalid original save reference.');
 const rows=await listOperationalEvents({entityType:TYPE,entityId:requestId,limit:2});
 if(!rows.length)return{status:'ABSENT' as const,requestId};
 const row=rows[0],p=row.payload;
 if(rows.length!==1||row.id!==`event-save:${requestId}`||row.eventType!=='EVENT_SAVE_RECEIPT'||row.propertyId!==PROPERTY||p.actorUserId!==user.id||p.eventId!==eventId||p.eventDate!==eventDate||p.planId!==plan.id||p.intentHash!==intentHash||!['RESULTS','DEBRIEF'].includes(String(p.kind))||!Number.isSafeInteger(p.revision)||Number(p.revision)>revision||!['COMMITTED','REJECTED'].includes(String(p.outcome)))throw new EventSaveReferenceError('Original save reference is unavailable for this account or command.');
 if(p.outcome==='REJECTED')return{status:'REJECTED' as const,requestId,revision:Number(p.revision)};
 if(typeof p.resultHash!=='string'||!/^[a-f0-9]{64}$/.test(p.resultHash))throw Error('Original save receipt is unavailable.');
 return{status:eventSaveHash(savedValue(plan,p.kind as Kind))===p.resultHash?'CONFIRMED' as const:'CHANGED' as const,requestId,revision:Number(p.revision)};
}
/** The request UUID fences a late original and every explicit retry in the same
 * existing Tools CAS + unique audit transaction. No automatic write replay. */
export async function commitEventSave(input:{user:StoredUser;eventId:string;planId:string;kind:Kind;requestId:string;intentHash:string;state:ToolsState;revision:number;rejected?:boolean;preserve?:(before:unknown,submitted:unknown,attributed:unknown)=>unknown}){
 const {user,eventId,planId,kind,requestId,intentHash}=input;
 if(!eventSaveRequestId(requestId)||!/^[a-f0-9]{64}$/.test(intentHash))throw Error('Invalid original save request.');
 const preserve=input.preserve??((before:unknown,_submitted:unknown,attributed:unknown)=>{const original=before as ToolsState,saved=attributed as ToolsState;return{...original,...humanAttributionOf(saved),eventPlans:original.eventPlans.map(plan=>plan.id===planId?saved.eventPlans.find(row=>row.id===planId)!:plan)}});
 return commitEventSaveDocument(input.state,input.revision,user,preserve,attributed=>{
  const plans=(attributed as ToolsState).eventPlans.filter(p=>p.id===planId&&p.eventId===eventId);
  if(plans.length!==1)throw Error('A unique occurrence is required for its save receipt.');
  const events=(attributed as ToolsState).calendarEvents.filter(event=>event.id===eventId);if(events.length!==1)throw Error('A unique occurrence date is required for its receipt.');
  return{id:`event-save:${requestId}`,propertyId:PROPERTY,eventType:'EVENT_SAVE_RECEIPT',entityType:TYPE,entityId:requestId,source:'HOUSE_OS',actor:user.displayName,occurredAt:new Date().toISOString(),payload:{actorUserId:user.id,eventId,eventDate:events[0].date,planId,kind,intentHash,revision:input.revision+(input.rejected?0:1),outcome:input.rejected?'REJECTED':'COMMITTED',...(input.rejected?{}:{resultHash:eventSaveHash(savedValue(plans[0],kind))})}} satisfies OperationalEvent;
 },Boolean(input.rejected));
}
export function eventSaveBinding(user:StoredUser,eventId:string,plan:EventPlan,doc:SharedDocument,requestId:string,input:unknown):Binding{const events=(doc.state as ToolsState).calendarEvents.filter(event=>event.id===eventId);if(events.length!==1)throw Error('A unique occurrence is required.');return{user,propertyId:PROPERTY,eventId,eventDate:events[0].date,plan,revision:doc.revision,requestId,intentHash:eventSaveHash(input)}};
export async function replayEventSave(binding:Binding){
 let receipt:Awaited<ReturnType<typeof readEventSaveReceipt>>;
 try{receipt=await readEventSaveReceipt(binding)}catch(error){if(error instanceof EventSaveReferenceError)return Response.json({ok:false,error:'The original command is unavailable for this account or intent.'},{status:403,headers:{'cache-control':'no-store'}});throw error;}
 if(receipt.status==='ABSENT')return null;
 if(receipt.status==='CONFIRMED')return Response.json({ok:true,plan:binding.plan,revision:binding.revision,receipt},{headers:{'cache-control':'no-store'}});
 return Response.json({ok:false,error:receipt.status==='REJECTED'?'The original command was rejected. Your draft is retained; review before saving again.':'The original save committed, but the occurrence has changed since. Review the latest saved results; the original command was not repeated.',saveState:receipt.status==='REJECTED'?'REJECTED':'COMMITTED_CHANGED',receipt},{status:409,headers:{'cache-control':'no-store'}});
}
