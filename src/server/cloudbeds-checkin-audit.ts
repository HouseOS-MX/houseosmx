import {cloudbedsStaffDirectory, STAFF_NAME_UNAVAILABLE} from "./cloudbeds-checkin-names";
import {createHash,timingSafeEqual} from "node:crypto";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const API_V13="https://api.cloudbeds.com/api/v1.3";
const API_V12="https://api.cloudbeds.com/api/v1.2";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const SCOPE="cloudbeds-checkin-audit-v1";
const SETUP_CACHE_MS=10*60*1000;
const USER_CACHE_MS=30*60*1000;

type Row=Record<string,unknown>;
export type CloudbedsCheckInAuditEvent={
 reservationID:string;
 propertyID:string|null;
 checkedInAt:string;
 actorType:string|null;
 actorID:string|null;
 receivedAt:string;
};
type AuditState={events:Record<string,CloudbedsCheckInAuditEvent>};
export type CloudbedsCheckInActor={
 reservationID:string;
 checkedInAt:string|null;
 actorType:string|null;
 actorID:string|null;
 actorName:string|null;
 attribution:"CAPTURED_USER"|"CAPTURED_SYSTEM"|"HISTORY_NOT_CAPTURED";
};
export type CloudbedsCheckInTracking={status:"ACTIVE"|"SETUP_FAILED"|"UNAVAILABLE";detail:string};

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value)}return null};
const normalizeState=(value:unknown):AuditState=>{const row=rec(value),raw=rec(row?.events);const events:Record<string,CloudbedsCheckInAuditEvent>={};if(raw)for(const [key,value] of Object.entries(raw)){const item=rec(value),reservationID=str(item,["reservationID"]),checkedInAt=str(item,["checkedInAt"]),receivedAt=str(item,["receivedAt"]);if(!reservationID||!checkedInAt||!receivedAt)continue;events[key]={reservationID,propertyID:str(item,["propertyID"]),checkedInAt,actorType:str(item,["actorType"]),actorID:str(item,["actorID"]),receivedAt};}return{events};};
const isoFromWebhookTimestamp=(value:unknown)=>{if(typeof value==="number"&&Number.isFinite(value)){const date=new Date(value*1000);if(!Number.isNaN(date.getTime()))return date.toISOString();}if(typeof value==="string"&&value.trim()){const numeric=Number(value);if(Number.isFinite(numeric)){const date=new Date(numeric*1000);if(!Number.isNaN(date.getTime()))return date.toISOString();}const date=new Date(value);if(!Number.isNaN(date.getTime()))return date.toISOString();}return new Date().toISOString();};

export async function recordCloudbedsCheckedInEvent(payload:unknown){
 const row=rec(payload);if(!row)return false;
 const event=str(row,["event"]),status=str(row,["status"])?.toLowerCase();
 if(event!=="reservation/status_changed"||status!=="checked_in")return false;
 const reservationID=str(row,["reservationID","reservationId"]);if(!reservationID)return false;
 const actor=rec(row.actor),next:CloudbedsCheckInAuditEvent={reservationID,propertyID:str(row,["propertyID","propertyId","propertyID_str","propertyId_str"]),checkedInAt:isoFromWebhookTimestamp(row.timestamp),actorType:str(actor,["type"]),actorID:str(actor,["id"]),receivedAt:new Date().toISOString()};
 for(let attempt=0;attempt<4;attempt++){
  const current=await getSharedDocument(SCOPE),state=normalizeState(current?.state),existing=state.events[reservationID];
  if(existing&&existing.checkedInAt>=next.checkedInAt)return true;
  const result=await saveSharedDocument(SCOPE,{events:{...state.events,[reservationID]:next}},current?.revision??0,"Cloudbeds webhook");
  if(result.ok)return true;
 }
 throw new Error("Could not persist Cloudbeds check-in audit event.");
}

export function cloudbedsCheckinWebhookToken(){
 const key=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!key)return null;
 return createHash("sha256").update(`houseos:cloudbeds:status:${PROPERTY_ID}:${key}`).digest("hex");
}
export function verifyCloudbedsCheckinWebhookToken(candidate:string|null){
 const expected=cloudbedsCheckinWebhookToken();if(!expected||!candidate)return false;
 const a=Buffer.from(expected),b=Buffer.from(candidate);return a.length===b.length&&timingSafeEqual(a,b);
}
function publicBaseUrl(){
 const configured=(process.env.HOUSEOS_PUBLIC_URL||"").trim();if(configured)return configured.replace(/\/$/,"");
 const production=(process.env.VERCEL_PROJECT_PRODUCTION_URL||"").trim();if(production)return `${production.startsWith("http")?"":"https://"}${production}`.replace(/\/$/,"");
 return "https://houseosmx.vercel.app";
}
export function cloudbedsCheckinWebhookUrl(){const token=cloudbedsCheckinWebhookToken();return token?`${publicBaseUrl()}/api/integrations/cloudbeds/checkin-audit/webhook?token=${encodeURIComponent(token)}`:null;}

async function parseJson(response:Response){const text=await response.text();if(!text)return null;try{return JSON.parse(text) as unknown}catch{return null}}
async function webhookRequest(base:string,endpoint:string,init?:RequestInit){
 const key=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!key)throw new Error("CLOUDBEDS_API_KEY is not configured.");
 const response=await fetch(`${base}/${endpoint}`,{...init,cache:"no-store",headers:{accept:"application/json","x-api-key":key,...(init?.headers||{})}});
 const payload=await parseJson(response);if(!response.ok){const error=new Error(`Cloudbeds ${endpoint} failed (${response.status}).`);Object.assign(error,{status:response.status});throw error;}return payload;
}
async function webhookRequestWithFallback(endpoint:string,init?:RequestInit){try{return await webhookRequest(API_V13,endpoint,init)}catch(error){if((error as {status?:number}).status!==404)throw error;return webhookRequest(API_V12,endpoint,init)}}
function dataRows(payload:unknown){const root=rec(payload);const data=root?.data;if(Array.isArray(data))return data.map(rec).filter(Boolean) as Row[];const nested=rec(data);for(const key of ["webhooks","users","results"]){const value=nested?.[key];if(Array.isArray(value))return value.map(rec).filter(Boolean) as Row[];}return[];}

// Read-only status for country-context detail. This never posts a subscription.
export async function readCloudbedsCheckInTracking(signal?:AbortSignal):Promise<{status:"ACTIVE"|"UNAVAILABLE"}>{
 const endpointUrl=cloudbedsCheckinWebhookUrl();if(!endpointUrl)return{status:"UNAVAILABLE"};
 try{
  const existing=await webhookRequestWithFallback(`getWebhooks?propertyID=${encodeURIComponent(PROPERTY_ID)}`,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(12_000)]):AbortSignal.timeout(12_000)});
  const found=dataRows(existing).some(row=>{const event=rec(row.event),subscriptionData=rec(row.subscriptionData);return str(event,["entity","object"])==="reservation"&&str(event,["action"])==="status_changed"&&str(subscriptionData,["url","endpointUrl","endpointURL"])===endpointUrl});
  return{status:found?"ACTIVE":"UNAVAILABLE"};
 }catch{return{status:"UNAVAILABLE"}}
}

let setupCache:{expires:number;value:CloudbedsCheckInTracking}|null=null;
export async function ensureCloudbedsCheckInTracking():Promise<CloudbedsCheckInTracking>{
 if(setupCache&&setupCache.expires>Date.now())return setupCache.value;
 const endpointUrl=cloudbedsCheckinWebhookUrl();if(!endpointUrl){const value={status:"UNAVAILABLE" as const,detail:"Cloudbeds API key is unavailable."};setupCache={expires:Date.now()+SETUP_CACHE_MS,value};return value;}
 try{
  const existing=await webhookRequestWithFallback(`getWebhooks?propertyID=${encodeURIComponent(PROPERTY_ID)}`);
  const found=dataRows(existing).some(row=>{const event=rec(row.event),subscriptionData=rec(row.subscriptionData);return str(event,["entity","object"])==="reservation"&&str(event,["action"])==="status_changed"&&str(subscriptionData,["url","endpointUrl","endpointURL"])===endpointUrl;});
  if(!found){const form=new URLSearchParams({propertyID:PROPERTY_ID,object:"reservation",action:"status_changed",endpointUrl});await webhookRequestWithFallback("postWebhook",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:form.toString()});}
  const value={status:"ACTIVE" as const,detail:found?"Cloudbeds check-in attribution webhook already active.":"Cloudbeds check-in attribution webhook enabled."};setupCache={expires:Date.now()+SETUP_CACHE_MS,value};return value;
 }catch(error){const value={status:"SETUP_FAILED" as const,detail:error instanceof Error?error.message:"Cloudbeds webhook setup failed."};setupCache={expires:Date.now()+60_000,value};return value;}
}

type UserDirectory=Map<string,string>;
let userCache:{expires:number;value:UserDirectory}|null=null;
async function getCloudbedsUserDirectory(signal?:AbortSignal):Promise<UserDirectory>{
 if(userCache&&userCache.expires>Date.now())return userCache.value;
 const timeout=AbortSignal.timeout(3500);
 const payload=await webhookRequest(API_V13,`getUsers?property_ids=${encodeURIComponent(PROPERTY_ID)}`,{signal:signal?AbortSignal.any([signal,timeout]):timeout});
 const names=cloudbedsStaffDirectory(payload,PROPERTY_ID);
 // An unavailable or malformed response must be retriable on the next read.
 if(names.size)userCache={expires:Date.now()+USER_CACHE_MS,value:names};
 return names;
}

export async function getCloudbedsCheckInActors(reservationIDs:string[],options?:{signal?:AbortSignal}):Promise<Record<string,CloudbedsCheckInActor>>{
 const state=normalizeState((await getSharedDocument(SCOPE))?.state);
 const unique=[...new Set(reservationIDs.filter(Boolean))];
 const eventFor=(id:string)=>{
  const event=state.events[id];
  return event?.reservationID===id&&event.propertyID===PROPERTY_ID?event:undefined;
 };
 const needsNames=unique.some(id=>{
  const event=eventFor(id);
  return event?.actorType==="user"&&event.actorID;
 });
 // An unavailable directory should leave the original audit time and the
 // distinction between a staff check-in, automation and missing history intact.
 const directory=needsNames?await getCloudbedsUserDirectory(options?.signal).catch(()=>null):null;
 const result:Record<string,CloudbedsCheckInActor>={};
 for(const reservationID of unique){
  const event=eventFor(reservationID);
  if(!event){
   result[reservationID]={reservationID,checkedInAt:null,actorType:null,actorID:null,actorName:null,attribution:"HISTORY_NOT_CAPTURED"};
   continue;
  }
  const user=event.actorType==="user";
  // Retain provider IDs only in the server-side audit document.
  result[reservationID]={
   reservationID,checkedInAt:event.checkedInAt,actorType:event.actorType,actorID:null,
   actorName:user?(event.actorID&&directory?.get(event.actorID)||STAFF_NAME_UNAVAILABLE):"Cloudbeds system",
   attribution:user?"CAPTURED_USER":"CAPTURED_SYSTEM",
  };
 }
 return result;
}
