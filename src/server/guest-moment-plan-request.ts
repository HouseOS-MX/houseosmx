import {createHash} from 'node:crypto';
import {appendOperationalEventOnce} from './binding-store';
import type {GuestMomentDecision,GuestMomentRecord} from '@/domain/guest-moments';
const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
export const planUuid=(value:string)=>{const h=createHash('sha256').update(value).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-8${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;};
export const planVersion=(d:GuestMomentDecision)=>d.requestId?`${d.decidedAt}:${d.requestId}`:d.decidedAt;
export const planFingerprint=(input:unknown)=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
/** A stable, attributed intent contains only a digest, never guest notes or credentials. */
export async function claimPlanRequest(key:string,requestId:string,actorId:string,actor:string,fingerprint:string){
 const id=planUuid(JSON.stringify([propertyId,key,actorId,requestId]));
 const event=await appendOperationalEventOnce({id,propertyId,eventType:'GUEST_MOMENT_PLAN_REQUESTED',source:'HOUSE_OS',sourceRef:key,entityType:'GUEST_MOMENT_PLAN_REQUEST',entityId:id,actor,correlationId:requestId,payload:{fingerprint,actorId,requestId}});
 if(event.payload.fingerprint!==fingerprint||event.payload.actorId!==actorId)throw Error('This save request belongs to different plan content. Review and submit a new request.');
 return event.occurredAt;
}
export async function recordPlanReceipt(record:GuestMomentRecord,actor:string){
 const d=record.decision!;
 const event={propertyId,eventType:'GUEST_MOMENT_PLAN_RECORDED',source:'HOUSE_OS',sourceRef:record.key,entityType:'RESERVATION',entityId:record.reservationID,requirementId:record.preparationRequirementId,actor,correlationId:record.executionRequirementId||record.preparationRequirementId||record.key,payload:{estimatedSpendMxn:d.estimatedSpendMxn,approvalId:d.approvalId||null,executionRequirementId:record.executionRequirementId||null,workCount:d.work.length,celebrationForKey:record.celebrationForKey||null,celebrationDate:record.celebrationDate||null}};
 if(d.requestId)return appendOperationalEventOnce({...event,id:planUuid(JSON.stringify([propertyId,record.key,d.requestActorId,d.requestId,'receipt'])),entityType:'GUEST_MOMENT_PLAN_RECEIPT',entityId:planUuid(JSON.stringify([propertyId,record.key,d.requestActorId,d.requestId,'receipt']))});
 const {appendOperationalEvent}=await import('./binding-store');return appendOperationalEvent(event);
}
