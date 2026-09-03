import {summarizeGuestNationalities,type GuestNationality,type GuestNationalitySummary,type GuestSignal} from "@/server/cloudbeds-guest-intelligence";

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROFILE_CACHE_MS=15*60*1000;
const LOOKUP_CONCURRENCY=6;

type Row=Record<string,unknown>;
type CandidateGuest={guestID:string|null;reservationID:string|null;nationalityCode:string|null;nationalityName:string|null};
type CachedNationality={expires:number;value:GuestNationality|null};

export type CloudbedsNationalityDiagnostics={
  source:"getGuestsByFilter"|"canonical-fallback";
  candidates:number;
  directNationalities:number;
  profileLookups:number;
  lookupFailures:number;
};

export type CloudbedsNationalityResult={
  nationalities:GuestNationalitySummary;
  diagnostics:CloudbedsNationalityDiagnostics;
};

const profileCache=new Map<string,CachedNationality>();
const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number")return String(value)}return null};
const dateOnly=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;

function displayNationality(value:string|null):GuestNationality|null{
  const raw=value?.trim();if(!raw)return null;
  const code=/^[A-Za-z]{2}$/.test(raw)?raw.toUpperCase():null;
  if(!code)return{code:null,name:raw};
  let name=code;
  try{name=new Intl.DisplayNames(["en"],{type:"region"}).of(code)||code}catch{}
  return{code,name};
}

export function extractNationalityFromPayload(payload:unknown):GuestNationality|null{
  const keys=new Set(["guestNationality","nationality","nationalityCode"]);
  const visit=(value:unknown,depth:number):string|null=>{
    if(depth>5||value===null||value===undefined)return null;
    if(Array.isArray(value)){for(const item of value){const found=visit(item,depth+1);if(found)return found}return null}
    const row=rec(value);if(!row)return null;
    for(const key of keys){const candidate=row[key];if(typeof candidate==="string"&&candidate.trim())return candidate.trim()}
    for(const nested of Object.values(row)){if(nested&&typeof nested==="object"){const found=visit(nested,depth+1);if(found)return found}}
    return null;
  };
  return displayNationality(visit(payload,0));
}

function listRows(payload:unknown):Row[]{
  if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];
  const root=rec(payload);if(!root)return[];
  for(const key of ["data","guests","items"]){if(Array.isArray(root[key]))return (root[key] as unknown[]).map(rec).filter(Boolean) as Row[]}
  const data=rec(root.data);
  if(data){for(const key of ["guests","items","data"]){if(Array.isArray(data[key]))return (data[key] as unknown[]).map(rec).filter(Boolean) as Row[]}}
  return[];
}

async function request(endpoint:string,params:Record<string,string|number|boolean>){
  const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();
  if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");
  const url=new URL(`${API_BASE}/${endpoint}`);
  for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),10_000);
  try{
    const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey,"X-PROPERTY-ID":PROPERTY_ID}});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok)throw new Error(`Cloudbeds ${endpoint} failed (${response.status}).`);
    return payload;
  }finally{clearTimeout(timer)}
}

function candidateFromRow(row:Row):CandidateGuest{
  const nationality=displayNationality(str(row,["guestNationality","nationality","nationalityCode"]));
  return{guestID:str(row,["guestID","guestId","id"]),reservationID:str(row,["reservationID","reservationId"]),nationalityCode:nationality?.code||null,nationalityName:nationality?.name||null};
}

function currentFallbackGuests(guests:GuestSignal[],date:string):CandidateGuest[]{
  return guests.filter(guest=>{
    const status=guest.status.trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_");
    if(!["checked_in","in_house","inhouse"].includes(status))return false;
    const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut);
    if(checkIn&&checkIn>date)return false;
    if(checkOut&&checkOut<date)return false;
    return true;
  }).map(guest=>({guestID:guest.guestID,reservationID:guest.reservationID,nationalityCode:guest.nationalityCode,nationalityName:guest.nationalityName}));
}

function dedupeCandidates(guests:CandidateGuest[]):CandidateGuest[]{
  const seen=new Set<string>();
  return guests.filter((guest,index)=>{
    const key=guest.guestID?`g:${guest.guestID}`:guest.reservationID?`r:${guest.reservationID}:${index}`:`i:${index}`;
    if(seen.has(key))return false;seen.add(key);return true;
  });
}

async function fetchProfileNationality(guest:CandidateGuest,allowReservationFallback:boolean):Promise<GuestNationality|null>{
  const cacheKey=guest.guestID?`g:${guest.guestID}`:allowReservationFallback&&guest.reservationID?`r:${guest.reservationID}`:null;
  if(!cacheKey)return null;
  const cached=profileCache.get(cacheKey);if(cached&&cached.expires>Date.now())return cached.value;
  let value:GuestNationality|null=null;
  if(guest.guestID){
    try{value=extractNationalityFromPayload(await request("getGuest",{propertyID:PROPERTY_ID,guestID:guest.guestID,includeGuestRequirements:false}))}catch{
      if(allowReservationFallback&&guest.reservationID)value=extractNationalityFromPayload(await request("getGuest",{propertyID:PROPERTY_ID,reservationID:guest.reservationID,includeGuestRequirements:false}));
      else throw new Error("Guest profile lookup failed.");
    }
  }else if(allowReservationFallback&&guest.reservationID){
    value=extractNationalityFromPayload(await request("getGuest",{propertyID:PROPERTY_ID,reservationID:guest.reservationID,includeGuestRequirements:false}));
  }
  profileCache.set(cacheKey,{expires:Date.now()+PROFILE_CACHE_MS,value});
  return value;
}

async function mapWithConcurrency<T,R>(items:T[],limit:number,fn:(item:T,index:number)=>Promise<R>):Promise<R[]>{
  const output=new Array<R>(items.length);let next=0;
  const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const index=next++;if(index>=items.length)return;output[index]=await fn(items[index],index)}});
  await Promise.all(workers);return output;
}

export async function getCloudbedsInHouseNationalitySummary(fallbackGuests:GuestSignal[]=[],date:string):Promise<CloudbedsNationalityResult>{
  let source:CloudbedsNationalityDiagnostics["source"]="canonical-fallback";
  let candidates:CandidateGuest[]=[];
  try{
    const payload=await request("getGuestsByFilter",{propertyIDs:PROPERTY_ID,status:"in_house"});
    const rows=listRows(payload);
    if(rows.length){source="getGuestsByFilter";candidates=rows.map(candidateFromRow)}
  }catch{}
  if(!candidates.length)candidates=currentFallbackGuests(fallbackGuests,date);
  candidates=dedupeCandidates(candidates);
  const reservationCounts=new Map<string,number>();
  for(const guest of candidates)if(guest.reservationID)reservationCounts.set(guest.reservationID,(reservationCounts.get(guest.reservationID)||0)+1);
  const directNationalities=candidates.filter(guest=>guest.nationalityName).length;
  let profileLookups=0,lookupFailures=0;
  const enriched=await mapWithConcurrency(candidates,LOOKUP_CONCURRENCY,async guest=>{
    if(guest.nationalityName)return guest;
    const allowReservationFallback=Boolean(guest.reservationID&&reservationCounts.get(guest.reservationID)===1);
    if(!guest.guestID&&!allowReservationFallback)return guest;
    profileLookups+=1;
    try{
      const nationality=await fetchProfileNationality(guest,allowReservationFallback);
      return nationality?{...guest,nationalityCode:nationality.code,nationalityName:nationality.name}:guest;
    }catch{lookupFailures+=1;return guest}
  });
  return{nationalities:summarizeGuestNationalities(enriched),diagnostics:{source,candidates:candidates.length,directNationalities,profileLookups,lookupFailures}};
}
