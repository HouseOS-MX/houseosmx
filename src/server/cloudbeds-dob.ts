import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {captureSupportingRefresh,retainSupportingFailures,supportingRefreshFailed,supportingRequestDiagnostic,type SupportingFailureSummary} from './supporting-refresh-outcome';

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const CACHE_MS=30*60*1000;
const LOOKUP_CONCURRENCY=4;
const LOOKUP_GAP_MS=120;

type Row=Record<string,unknown>;
type CachedDob={expires:number;birthDate:string|null;sourceObserved:boolean;requestFailed?:boolean;failureDiagnostics?:SupportingFailureSummary};
export type DobEvidence="DOB_PRESENT"|"DOB_ABSENT_CONFIRMED"|"UNCONFIRMED";
export type DobDiagnostics={candidates:number;profileLookups:number;profileSuccesses:number;datesFound:number;lookupFailures:number;sourceObserved:boolean;unresolved?:number;complete?:boolean};
export type DobEnrichmentResult={guests:GuestSignal[];diagnostics:DobDiagnostics;evidence:Record<string,DobEvidence>};

const cache=new Map<string,CachedDob>();
const inFlight=new Map<string,Promise<CachedDob>>();
const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const normalizeKey=(value:string)=>value.toLowerCase().replaceAll("_","").replaceAll("-","");
const birthKeys=new Set(["guestbirthdate","birthdate","dateofbirth","guestdob","dob","birthday","guestbirthday","customerbirthday"]);

function normalizeDate(value:unknown):string|null{
 if(typeof value!=="string")return null;
 const clean=value.trim();
 const iso=clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
 if(!iso)return null;
 const candidate=`${iso[1]}-${iso[2]}-${iso[3]}`;
 const date=new Date(`${candidate}T00:00:00Z`);
 return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===candidate?candidate:null;
}

function directDob(row:Row|null):string|null{
 if(!row)return null;
 for(const [key,value] of Object.entries(row))if(birthKeys.has(normalizeKey(key))){const date=normalizeDate(value);if(date)return date}
 return null;
}

export function extractDobFromPayload(payload:unknown,guestID?:string|null):string|null{
 const target=guestID?.trim()||null;
 const search=(value:unknown,depth:number,preferTarget:boolean):string|null=>{
  if(depth>8||value===null||value===undefined)return null;
  if(Array.isArray(value)){for(const item of value){const found=search(item,depth+1,preferTarget);if(found)return found}return null}
  const row=rec(value);if(!row)return null;
  const rowGuestID=String(row.guestID??row.guestId??row.id??"").trim();
  if(!preferTarget||!target||rowGuestID===target){const direct=directDob(row);if(direct)return direct}
  for(const nested of Object.values(row))if(nested&&typeof nested==="object"){const found=search(nested,depth+1,preferTarget);if(found)return found}
  return null;
 };
 return target?search(payload,0,true):search(payload,0,false);
}

async function request(endpoint:string,params:Record<string,string|number|boolean>){
 const diagnostic=supportingRequestDiagnostic(endpoint);
 const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();
 if(!apiKey){diagnostic.configuration();supportingRefreshFailed();throw new Error("CLOUDBEDS_API_KEY is not configured.");}
 const url=new URL(`${API_BASE}/${endpoint}`);
 for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
 try{
  const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey,"X-PROPERTY-ID":PROPERTY_ID}});
  diagnostic.response(response.status);
  const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{diagnostic.parsingFailure();payload=null}
  diagnostic.parsed(payload);
  if(!response.ok)throw new Error(`Cloudbeds ${endpoint} failed (${response.status}).`);
  if(!payload||(typeof payload==='object'&&(payload as Row).success===false))supportingRefreshFailed();
  return payload;
 }catch(error){diagnostic.failure(error,controller.signal.aborted);supportingRefreshFailed();throw error;}finally{clearTimeout(timer)}
}

async function lookupDob(guest:Pick<GuestSignal,"guestID"|"reservationID">):Promise<CachedDob>{
 // A reservation may contain multiple guests. Without a guest id we cannot safely
 // attribute the first DOB in a reservation payload to a specific person.
 const cacheKey=guest.guestID?`g:${guest.guestID}`:"";
 if(!cacheKey)return{expires:Date.now()+CACHE_MS,birthDate:null,sourceObserved:false};
 const cached=cache.get(cacheKey);if(cached&&cached.expires>Date.now()){retainSupportingFailures(cached.failureDiagnostics,'CACHED');return cached;}
 const pending=inFlight.get(cacheKey);if(pending)return pending.then(value=>{retainSupportingFailures(value.failureDiagnostics,'COALESCED');return value;});
 const work=captureSupportingRefresh(async()=>{let sourceObserved=false,birthDate:string|null=null,requestFailed=false;
  try{const payload=await request("getGuest",{propertyID:PROPERTY_ID,guestID:guest.guestID!,includeGuestRequirements:false});if(!payload||(typeof payload==='object'&&(payload as Row).success===false))requestFailed=true;sourceObserved=true;birthDate=extractDobFromPayload(payload,guest.guestID)}catch{requestFailed=true;supportingRefreshFailed();}
  if(!birthDate&&guest.reservationID){
   try{const payload=await request("getReservation",{propertyID:PROPERTY_ID,reservationID:guest.reservationID,includeGuestRequirements:false});if(!payload||(typeof payload==='object'&&(payload as Row).success===false))requestFailed=true;sourceObserved=true;birthDate=extractDobFromPayload(payload,guest.guestID)}catch{requestFailed=true;supportingRefreshFailed();}
  }
  return{expires:Date.now()+CACHE_MS,birthDate,sourceObserved,requestFailed};
 }).then(({value,failures,truncated})=>{const result:CachedDob={...value,...(failures.length||truncated?{failureDiagnostics:{failures,truncated}}:{})};
  // Cache positive observations and confirmed absence. A failed lookup is not a
  // confirmed negative and must remain retryable.
  if(value.sourceObserved)cache.set(cacheKey,result);
  return result;
 });
 inFlight.set(cacheKey,work);try{const value=await work;retainSupportingFailures(value.failureDiagnostics,'FRESH');return value;}finally{if(inFlight.get(cacheKey)===work)inFlight.delete(cacheKey)}
}

async function mapWithConcurrency<T,R>(items:T[],limit:number,fn:(item:T,index:number)=>Promise<R>):Promise<R[]>{
 const output=new Array<R>(items.length);let next=0;
 const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const index=next++;if(index>=items.length)return;if(index>=limit)await sleep(LOOKUP_GAP_MS);output[index]=await fn(items[index],index)}});
 await Promise.all(workers);return output;
}

// Guest id is stable across extensions and split/multi-room reservations. Fall
// back to reservation + name only where Cloudbeds has supplied no guest id.
export const dobGuestKey=(guest:Pick<GuestSignal,"reservationID"|"guestID"|"guestName">)=>guest.guestID?`g:${guest.guestID}`:`r:${guest.reservationID}:${guest.guestName.trim().toLowerCase()}`;

export async function enrichCloudbedsGuestDobs(guests:GuestSignal[]):Promise<DobEnrichmentResult>{
 const missing=guests.map((guest,index)=>({guest,index})).filter(({guest})=>!guest.birthDate&&(guest.guestID||guest.reservationID));
 let profileLookups=0,profileSuccesses=0,datesFound=0,lookupFailures=0;
 const patches=await mapWithConcurrency(missing,LOOKUP_CONCURRENCY,async({guest,index})=>{
  profileLookups+=1;
  try{const result=await lookupDob(guest);if(result.requestFailed)supportingRefreshFailed();if(result.sourceObserved)profileSuccesses+=1;else lookupFailures+=1;if(result.birthDate)datesFound+=1;return{index,birthDate:result.birthDate,sourceObserved:result.sourceObserved}}catch{supportingRefreshFailed();lookupFailures+=1;return{index,birthDate:null,sourceObserved:false}}
 });
 const enriched=[...guests];
 for(const patch of patches)if(patch.birthDate)enriched[patch.index]={...enriched[patch.index],birthDate:patch.birthDate};
 const patchByIndex=new Map(patches.map(patch=>[patch.index,patch]));
 const evidence:Record<string,DobEvidence>={};
 enriched.forEach((guest,index)=>{const patch=patchByIndex.get(index);evidence[dobGuestKey(guest)]=guest.birthDate?"DOB_PRESENT":patch?.sourceObserved?"DOB_ABSENT_CONFIRMED":"UNCONFIRMED"});
 const unresolved=Object.values(evidence).filter(value=>value==="UNCONFIRMED").length;
 return{guests:enriched,evidence,diagnostics:{candidates:missing.length,profileLookups,profileSuccesses,datesFound,lookupFailures,sourceObserved:profileSuccesses>0||guests.some(guest=>Boolean(guest.birthDate)),unresolved,complete:unresolved===0}};
}
