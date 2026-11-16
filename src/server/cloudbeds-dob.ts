import {cloudbedsOperationalRequest,cloudbedsObservationTime,hasCloudbedsObservation} from './cloudbeds-operational-request';
import {cloudbedsEnrichmentAllowed,cloudbedsBudgetActive} from './cloudbeds-request';
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {captureSupportingRefresh,retainSupportingFailures,supportingRefreshFailed,type SupportingFailureSummary} from './supporting-refresh-outcome';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const CACHE_MS=30*60*1000;
const LOOKUP_CONCURRENCY=4;
const LOOKUP_GAP_MS=120;

type Row=Record<string,unknown>;
type CachedDob={expires:number;birthDate:string|null;sourceObserved:boolean;observedAt?:string;attemptedAt?:string;lookupCompletedAt?:string;unprocessed?:boolean;requestFailed?:boolean;failureDiagnostics?:SupportingFailureSummary};
export type DobEvidence="DOB_PRESENT"|"DOB_ABSENT_CONFIRMED"|"UNCONFIRMED";
export type DobDiagnostics={candidates:number;profileLookups:number;profileSuccesses:number;datesFound:number;lookupFailures:number;sourceObserved:boolean;unresolved?:number;complete?:boolean};
export type DobEnrichmentResult={guests:GuestSignal[];diagnostics:DobDiagnostics;evidence:Record<string,DobEvidence>;observedAt?:Record<string,string>;attemptedAt?:Record<string,string>;lookupCompletedAt?:Record<string,string>};
export type DobEnrichmentOptions={date?:string;directObservedAt?:string;revalidateCurrent?:boolean;prior?:{guests:GuestSignal[];evidence?:Record<string,DobEvidence>;observedAt?:Record<string,string>;attemptedAt?:Record<string,string>;lookupCompletedAt?:Record<string,string>}};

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

// Absence is evidence only when an identity-matched row explicitly clears a
// DOB field. An omitted or malformed field does not confirm absence.
function explicitDob(payload:unknown,guestID:string|null):{birthDate:string|null}|null{
 const found:Array<{birthDate:string|null}>=[];
 const visit=(value:unknown,depth:number)=>{
  if(depth>8||!value||typeof value!=='object')return;
  if(Array.isArray(value)){value.forEach(item=>visit(item,depth+1));return;}
  const row=value as Row;
  if(guestID&&String(row.guestID??row.guestId??row.id??'').trim()===guestID){
   for(const [key,value] of Object.entries(row))if(birthKeys.has(normalizeKey(key))){
    const date=normalizeDate(value);
    if(date)found.push({birthDate:date});
    else if(value===null||typeof value==='string'&&value.trim()==='')found.push({birthDate:null});
   }
  }
  Object.values(row).forEach(item=>visit(item,depth+1));
 };
 visit(payload,0);
 // Contradictory copies without source ordering remain unconfirmed.
 return found.length&&found.every(item=>item.birthDate===found[0].birthDate)?found[0]:null;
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

const request=(endpoint:string,params:Record<string,string|number|boolean>)=>cloudbedsOperationalRequest(endpoint,params,true);

async function lookupDob(guest:Pick<GuestSignal,"guestID"|"reservationID">,priority:'CURRENT'|'SECONDARY'|'BIRTHDAY_HORIZON',retained?:CachedDob,revalidate=false,pace=false):Promise<CachedDob>{
 // A reservation may contain multiple guests. Without a guest id we cannot safely
 // attribute the first DOB in a reservation payload to a specific person.
 const cacheKey=guest.guestID?JSON.stringify([PROPERTY_ID,guest.guestID,guest.reservationID]):"";
 if(!cacheKey)return{expires:Date.now()+CACHE_MS,birthDate:null,sourceObserved:false};
 const profileParams={propertyID:PROPERTY_ID,guestID:guest.guestID!,includeGuestRequirements:false};
 // This run's explicit observation (including a withdrawal) outranks older DOB
 // cache entries. Reuse is never permission to resurrect a withdrawn value.
 const local=cache.get(cacheKey),cached=local&&local.expires>Date.now()?local:retained;
 if(!revalidate&&cached&&cached.expires>Date.now()&&!hasCloudbedsObservation('getGuest',profileParams)){retainSupportingFailures(cached.failureDiagnostics,'CACHED');return cached;}
 const pending=inFlight.get(cacheKey);if(pending)return pending.then(value=>{retainSupportingFailures(value.failureDiagnostics,'COALESCED');return value;});
 if(!hasCloudbedsObservation('getGuest',profileParams)&&!cloudbedsEnrichmentAllowed(priority))return{expires:0,birthDate:null,sourceObserved:false,unprocessed:true};
 // In the shared budget, pace only the first genuinely new admitted read.
 // Cached/in-flight observations keep their original clocks and need no wait.
 const admit=async(endpoint:string,params:Record<string,string|boolean>)=>{
  if(hasCloudbedsObservation(endpoint,params))return true;
  if(!cloudbedsEnrichmentAllowed(priority))return false;
  if(pace){pace=false;await sleep(LOOKUP_GAP_MS);}
  return hasCloudbedsObservation(endpoint,params)||cloudbedsEnrichmentAllowed(priority);
 };
 const work=captureSupportingRefresh(async()=>{let sourceObserved=false,birthDate:string|null=null,requestFailed=false,observedAt:string|undefined,attemptedAt:string|undefined,lookupCompletedAt:string|undefined,unprocessed=false;
  try{if(!await admit("getGuest",profileParams))return{expires:0,birthDate:null,sourceObserved:false,unprocessed:true};const payload=await request("getGuest",profileParams);attemptedAt=cloudbedsObservationTime(payload)??new Date().toISOString();const observation=explicitDob(payload,guest.guestID);sourceObserved=observation!==null;if(observation){observedAt=cloudbedsObservationTime(payload)??new Date().toISOString();birthDate=observation.birthDate}}catch{requestFailed=true;supportingRefreshFailed();}
  // A profile's explicit removal is authoritative; an older reservation must
  // not resurrect it. Only missing/unconfirmed profile fields need fallback.
  if(!sourceObserved&&guest.reservationID){
   const params={propertyID:PROPERTY_ID,reservationID:guest.reservationID,includeGuestRequirements:false};
   if(!revalidate&&!requestFailed&&cached&&!cached.requestFailed&&!cached.birthDate&&cached.expires>Date.now()&&(cached.sourceObserved||cached.lookupCompletedAt)&&!hasCloudbedsObservation('getReservation',params)){sourceObserved=cached.sourceObserved;observedAt=cached.observedAt;lookupCompletedAt=cached.lookupCompletedAt;retainSupportingFailures(cached.failureDiagnostics,'CACHED');}
   else if(!await admit('getReservation',params))unprocessed=true;
   else try{const payload=await request("getReservation",params);lookupCompletedAt=cloudbedsObservationTime(payload)??new Date().toISOString();const observation=explicitDob(payload,guest.guestID);sourceObserved=observation!==null;if(observation){observedAt=cloudbedsObservationTime(payload)??new Date().toISOString();birthDate=observation.birthDate}}catch{requestFailed=true;supportingRefreshFailed();}
  }
  return{expires:Date.parse(observedAt??lookupCompletedAt??'')+CACHE_MS,birthDate,sourceObserved:sourceObserved&&!unprocessed,requestFailed,observedAt,attemptedAt,lookupCompletedAt,unprocessed};
 }).then(({value,failures,truncated})=>{const result:CachedDob={...value,...(failures.length||truncated?{failureDiagnostics:{failures,truncated}}:{})};
  // Keep the existing observation TTL. A successful lookup that omitted DOB
  // may avoid redundant enrichment, but remains UNCONFIRMED, with no DOB clock.
  // A failed lookup is never a confirmed negative; preserve failure provenance.
  if(!value.unprocessed&&(value.sourceObserved&&Boolean(value.birthDate)||!value.requestFailed&&(value.sourceObserved||value.lookupCompletedAt)))cache.set(cacheKey,result);
  return result;
 });
 inFlight.set(cacheKey,work);try{const value=await work;retainSupportingFailures(value.failureDiagnostics);return value;}finally{if(inFlight.get(cacheKey)===work)inFlight.delete(cacheKey)}
}

async function mapWithConcurrency<T,R>(items:T[],limit:number,fn:(item:T,index:number)=>Promise<R>):Promise<R[]>{
 const output=new Array<R>(items.length);let next=0;
 const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const index=next++;if(index>=items.length)return;if(index>=limit&&!cloudbedsBudgetActive())await sleep(LOOKUP_GAP_MS);output[index]=await fn(items[index],index)}});
 await Promise.all(workers);return output;
}

// Guest id is stable across extensions and split/multi-room reservations. Fall
// back to reservation + name only where Cloudbeds has supplied no guest id.
export const dobGuestKey=(guest:Pick<GuestSignal,"reservationID"|"guestID"|"guestName">)=>guest.guestID?`g:${guest.guestID}`:`r:${guest.reservationID}:${guest.guestName.trim().toLowerCase()}`;

export async function enrichCloudbedsGuestDobs(guests:GuestSignal[],options:DobEnrichmentOptions={}):Promise<DobEnrichmentResult>{
 const previous=new Map(options.prior?.guests.map(g=>[dobGuestKey(g),g])??[]),times:Record<string,string>={},attemptedAt:Record<string,string>={},lookupCompletedAt:Record<string,string>={};
 const current=(g:GuestSignal)=>!options.date||['checked_in','in_house','inhouse'].includes(g.status.toLowerCase().replaceAll(' ','_'))||Boolean(g.checkIn&&g.checkIn.slice(0,10)<=options.date);
 const revalidate=(g:GuestSignal)=>options.revalidateCurrent===true&&current(g);
 const retained=new Map<number,CachedDob>();
 guests.forEach((g,index)=>{const key=dobGuestKey(g),at=options.prior?.observedAt?.[key],evidence=options.prior?.evidence?.[key],old=previous.get(key);
  if(revalidate(g))return;
  if(!g.birthDate&&old&&old.reservationID===g.reservationID&&at&&Date.parse(at)<=Date.now()&&Date.now()-Date.parse(at)<CACHE_MS&&(evidence==='DOB_PRESENT'||evidence==='DOB_ABSENT_CONFIRMED'))retained.set(index,{expires:Date.parse(at)+CACHE_MS,birthDate:evidence==='DOB_PRESENT'?old.birthDate:null,sourceObserved:true,observedAt:at});
  const completed=options.prior?.lookupCompletedAt?.[key];
  if(!g.birthDate&&!retained.has(index)&&old?.reservationID===g.reservationID&&evidence==='UNCONFIRMED'&&completed&&Date.parse(completed)<=Date.now()&&Date.now()-Date.parse(completed)<CACHE_MS)retained.set(index,{expires:Date.parse(completed)+CACHE_MS,birthDate:null,sourceObserved:false,lookupCompletedAt:completed});
 });
 const freshProfile=(g:GuestSignal)=>hasCloudbedsObservation('getGuest',{propertyID:PROPERTY_ID,guestID:g.guestID??undefined,includeGuestRequirements:false});
 const candidates=guests.map((guest,index)=>({guest,index})).filter(({guest,index})=>(revalidate(guest)||!guest.birthDate&&!retained.has(index)||freshProfile(guest))&&(guest.guestID||guest.reservationID));
 const lastObserved=(g:GuestSignal)=>options.prior?.attemptedAt?.[dobGuestKey(g)]??options.prior?.observedAt?.[dobGuestKey(g)]??'';
 // Attempt progress is separate from confirmed evidence. Omitted DOB fields
 // must not starve later guests or manufacture a renewed confirmation clock.
 const primary=candidates.filter(x=>current(x.guest)),secondary=candidates.filter(x=>!current(x.guest)).sort((a,b)=>lastObserved(a.guest).localeCompare(lastObserved(b.guest))||dobGuestKey(a.guest).localeCompare(dobGuestKey(b.guest)));
 const missing=[...primary,...secondary];
 let profileLookups=0,profileSuccesses=0,datesFound=0,lookupFailures=0;
 guests.forEach(g=>{if(g.birthDate&&!revalidate(g))times[dobGuestKey(g)]=options.directObservedAt??new Date().toISOString();});
 const enrich=async({guest,index}:(typeof missing)[number],lookupIndex:number)=>{
  profileLookups+=1;
  const old=retained.get(index);
  try{const result=await lookupDob(guest,current(guest)?'CURRENT':options.revalidateCurrent?'BIRTHDAY_HORIZON':'SECONDARY',old,revalidate(guest),cloudbedsBudgetActive()&&lookupIndex>=LOOKUP_CONCURRENCY);if(result.unprocessed)profileLookups-=1;if(result.requestFailed)supportingRefreshFailed();if(result.sourceObserved)profileSuccesses+=1;else if(!result.unprocessed)lookupFailures+=1;if(result.birthDate)datesFound+=1;
   if(result.lookupCompletedAt&&!result.requestFailed)lookupCompletedAt[dobGuestKey(guest)]=result.lookupCompletedAt;
   if(result.attemptedAt)attemptedAt[dobGuestKey(guest)]=result.attemptedAt;
   const applicable=result.sourceObserved&&Boolean(result.observedAt)&&(!guest.birthDate||!options.directObservedAt||result.observedAt!>=options.directObservedAt);
   if(applicable&&!result.requestFailed)times[dobGuestKey(guest)]=result.observedAt!;
   return{index,birthDate:result.birthDate,sourceObserved:applicable&&!result.requestFailed,apply:applicable};
  }catch{supportingRefreshFailed();lookupFailures+=1;return{index,birthDate:null,sourceObserved:false,apply:false}}
 };
 // In this one producer queue, finish current fallbacks before evaluating
 // future admission. Idle workers must not decline the whole horizon against
 // transient pending current requests that are about to settle.
 const patches=cloudbedsBudgetActive()
  ? [...await mapWithConcurrency(primary,LOOKUP_CONCURRENCY,enrich),...await mapWithConcurrency(secondary,LOOKUP_CONCURRENCY,(item,index)=>enrich(item,primary.length+index))]
  : await mapWithConcurrency(missing,LOOKUP_CONCURRENCY,enrich);
 for(const [index,value] of retained)if(!freshProfile(guests[index])){patches.push({index,birthDate:value.birthDate,sourceObserved:value.sourceObserved,apply:value.sourceObserved});if(value.observedAt&&value.sourceObserved)times[dobGuestKey(guests[index])]=value.observedAt;if(value.lookupCompletedAt)lookupCompletedAt[dobGuestKey(guests[index])]=value.lookupCompletedAt;}
 const enriched=[...guests];
 for(const patch of patches)if(patch.sourceObserved||patch.apply&&patch.birthDate)enriched[patch.index]={...enriched[patch.index],birthDate:patch.birthDate};
 const patchByIndex=new Map(patches.map(patch=>[patch.index,patch]));
 const evidence:Record<string,DobEvidence>={};
 enriched.forEach((guest,index)=>{const patch=patchByIndex.get(index);evidence[dobGuestKey(guest)]=revalidate(guest)&&!patch?.sourceObserved?"UNCONFIRMED":guest.birthDate?"DOB_PRESENT":patch?.sourceObserved?"DOB_ABSENT_CONFIRMED":"UNCONFIRMED"});
 const unresolved=Object.values(evidence).filter(value=>value==="UNCONFIRMED").length;
 return{guests:enriched,evidence,observedAt:times,attemptedAt,lookupCompletedAt,diagnostics:{candidates:candidates.length,profileLookups,profileSuccesses,datesFound,lookupFailures,sourceObserved:profileSuccesses>0||guests.some(guest=>Boolean(guest.birthDate)),unresolved,complete:unresolved===0}};
}
