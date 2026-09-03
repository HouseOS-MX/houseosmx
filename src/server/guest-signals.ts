import {randomUUID} from "node:crypto";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const SCOPE=`guest-signals:${PROPERTY_ID}`;
export type GuestSignalSource="WHISTLE"|"MANUAL"|"OTHER";
export type GuestSignalKind="REQUEST"|"SPECIAL_REQUEST"|"COMPLAINT"|"LOST_ITEM"|"OTHER";
export type GuestSignalPriority="LOW"|"MEDIUM"|"HIGH"|"CRITICAL";
export type GuestSignalStatus="NEW"|"TRIAGED"|"IGNORED";
export type GuestSignal={
 id:string;
 source:GuestSignalSource;
 externalId?:string;
 kind:GuestSignalKind;
 priority:GuestSignalPriority;
 guestName?:string;
 room?:string;
 reservationId?:string;
 subject?:string;
 detail:string;
 occurredAt?:string;
 receivedAt:string;
 status:GuestSignalStatus;
 triagedAt?:string;
 triagedBy?:string;
};
type GuestSignalStore={schemaVersion:1;signals:GuestSignal[]};
const empty=():GuestSignalStore=>({schemaVersion:1,signals:[]});

async function readStore(){const doc=await getSharedDocument(SCOPE);const value=doc?.state;if(value&&typeof value==="object"&&!Array.isArray(value)&&Array.isArray((value as Partial<GuestSignalStore>).signals))return{store:value as GuestSignalStore,revision:doc?.revision||0};return{store:empty(),revision:doc?.revision||0};}
export async function listGuestSignals(){const {store,revision}=await readStore();return{ok:true,signals:store.signals,revision,whistle:{configured:Boolean((process.env.WHISTLE_WEBHOOK_SECRET||"").trim()),status:(process.env.WHISTLE_WEBHOOK_SECRET||"").trim()?"READY_FOR_WEBHOOK" as const:"NOT_CONNECTED" as const}};}

export async function ingestGuestSignal(input:Omit<GuestSignal,"id"|"receivedAt"|"status">){
 for(let attempt=0;attempt<2;attempt++){
  const {store,revision}=await readStore();
  if(input.externalId){const duplicate=store.signals.find(row=>row.source===input.source&&row.externalId===input.externalId);if(duplicate)return{ok:true as const,duplicate:true,signal:duplicate};}
  const signal:GuestSignal={...input,id:`GS-${randomUUID()}`,receivedAt:new Date().toISOString(),status:"NEW"};
  const next:GuestSignalStore={schemaVersion:1,signals:[signal,...store.signals].slice(0,500)};
  const saved=await saveSharedDocument(SCOPE,next,revision,`SYSTEM · ${input.source} guest signal`);if(saved.ok)return{ok:true as const,duplicate:false,signal};
 }
 throw new Error("Guest signal inbox changed during ingestion.");
}

export async function setGuestSignalStatus(id:string,status:GuestSignalStatus,actor:string){
 for(let attempt=0;attempt<2;attempt++){
  const {store,revision}=await readStore();const current=store.signals.find(row=>row.id===id);if(!current)throw new Error("Guest signal not found.");
  const now=new Date().toISOString();const next:GuestSignalStore={schemaVersion:1,signals:store.signals.map(row=>row.id===id?{...row,status,triagedAt:status==="NEW"?undefined:now,triagedBy:status==="NEW"?undefined:actor}:row)};
  const saved=await saveSharedDocument(SCOPE,next,revision,actor);if(saved.ok)return{ok:true as const,signal:next.signals.find(row=>row.id===id)!};
 }
 throw new Error("Guest signal inbox changed while updating.");
}

const record=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const stringAt=(row:Record<string,unknown>,keys:string[])=>{for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value)}return undefined;};
const nestedRows=(root:Record<string,unknown>)=>[root,record(root.data),record(root.message),record(root.request),record(root.ticket),record(root.guest)].filter((row):row is Record<string,unknown>=>Boolean(row));
const first=(rows:Record<string,unknown>[],keys:string[])=>{for(const row of rows){const value=stringAt(row,keys);if(value)return value;}return undefined;};
const kindFrom=(value:string|undefined):GuestSignalKind=>{const v=(value||"").toLowerCase();if(v.includes("lost"))return"LOST_ITEM";if(v.includes("complaint")||v.includes("issue"))return"COMPLAINT";if(v.includes("special"))return"SPECIAL_REQUEST";if(v.includes("request"))return"REQUEST";return"OTHER";};
const priorityFrom=(value:string|undefined):GuestSignalPriority=>{const v=(value||"").toLowerCase();if(v.includes("critical")||v.includes("emergency"))return"CRITICAL";if(v.includes("high")||v.includes("urgent"))return"HIGH";if(v.includes("low"))return"LOW";return"MEDIUM";};

/** The Whistle adapter intentionally normalizes only operational fields. Raw message payloads are not persisted. */
export function normalizeWhistlePayload(payload:unknown):Omit<GuestSignal,"id"|"receivedAt"|"status">{
 const root=record(payload);if(!root)throw new Error("Whistle webhook payload must be an object.");const rows=nestedRows(root);
 const detail=first(rows,["detail","description","text","body","message","request","content"]);if(!detail)throw new Error("Whistle webhook payload contains no usable request/message detail.");
 const category=first(rows,["type","category","requestType","request_type","messageType","message_type"]),priority=first(rows,["priority","severity","urgency"]);
 return{source:"WHISTLE",externalId:first(rows,["id","messageId","message_id","requestId","request_id","ticketId","ticket_id"]),kind:kindFrom(category),priority:priorityFrom(priority),guestName:first(rows,["guestName","guest_name","guest","name"]),room:first(rows,["room","roomNumber","room_number","unit"]),reservationId:first(rows,["reservationId","reservation_id","confirmationNumber","confirmation_number"]),subject:first(rows,["subject","title"]),detail,occurredAt:first(rows,["createdAt","created_at","timestamp","sentAt","sent_at"])};
}
