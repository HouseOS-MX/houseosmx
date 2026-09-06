import {randomUUID} from "node:crypto";
import type {OperationalEvent} from "@/server/binding-store";

/** Server-only commit contract. No generic client endpoint exposes this API. */
export type SharedWrite={scope:string;expectedRevision:number}&({state:unknown;assertOnly?:false}|{assertOnly:true;state?:never});
export type CommitEvent=Omit<OperationalEvent,"id"|"occurredAt">&{id?:string;occurredAt?:string};
export type PreparedEvent=OperationalEvent;

export function prepareSharedCommit(writes:readonly SharedWrite[],updatedBy:string,events:readonly CommitEvent[]=[]){
 if(!updatedBy.trim()||writes.length<1||writes.length>32)throw new Error("A writer and 1–32 shared document writes are required.");
 const scopes=new Set<string>();
 for(const write of writes){
  if(!write.scope.trim()||write.scope.length>500||/[\u0000-\u001f]/.test(write.scope)||scopes.has(write.scope))throw new Error("Shared document scopes must be valid and unique within a transaction.");
  scopes.add(write.scope);
  if(!Number.isSafeInteger(write.expectedRevision)||write.expectedRevision<0||(!write.assertOnly&&(write.state===undefined||write.state===null)))throw new Error("A state and non-negative safe expected revision are required.");
  // Reject non-serializable values before touching either backend.
  JSON.stringify(write.state);
 }
 if(!writes.some(write=>!write.assertOnly))throw new Error("At least one mutation is required.");
 if(events.length>500)throw new Error("Too many events in a shared transaction.");
 const at=new Date().toISOString();
 const prepared:PreparedEvent[]=events.map(event=>{
  for(const value of [event.propertyId,event.eventType,event.source,event.entityType,event.entityId,event.actor])if(typeof value!=="string"||!value.trim())throw new Error("A durable event requires property, type, source, entity and actor.");
  const id=event.id||randomUUID(),occurredAt=event.occurredAt||at;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!Number.isFinite(Date.parse(occurredAt)))throw new Error("A valid durable event identity and timestamp are required.");
  if(!event.payload||typeof event.payload!=="object"||Array.isArray(event.payload))throw new Error("A durable event payload must be an object.");
  JSON.stringify(event.payload);
  return{...event,id,occurredAt};
 });
 if(new Set(prepared.map(event=>event.id)).size!==prepared.length)throw new Error("Duplicate durable event identity.");
 return prepared;
}
