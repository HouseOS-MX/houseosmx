import type {GuestNationality,GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {getCloudbedsInHouseGuestRoster} from "@/server/cloudbeds-inhouse-guest-roster";
import {extractCountryForGuest,extractCountryFromPayload,extractNationalityForGuest,extractNationalityFromPayload} from "@/server/cloudbeds-nationalities";

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const LOOKUP_CONCURRENCY=4;
const LOOKUP_GAP_MS=140;

type OriginGuest=GuestSignal&{origin:GuestNationality|null};
export type CloudbedsNationalityDetailResult={
 guests:OriginGuest[];
 source:"getGuestsByFilter"|"canonical-fallback";
 rosterRows:number;
 profileLookups:number;
 reservationLookups:number;
 lookupFailures:number;
};

const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

async function request(endpoint:string,params:Record<string,string|number|boolean>){
 const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();
 if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");
 const url=new URL(`${API_BASE}/${endpoint}`);
 for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
 let lastStatus=0;
 for(let attempt=1;attempt<=3;attempt++){
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
  try{
   const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey,"X-PROPERTY-ID":PROPERTY_ID}});
   lastStatus=response.status;
   const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
   if(response.ok)return payload;
   if((response.status===429||response.status>=500)&&attempt<3){await sleep(250*attempt);continue}
   throw new Error(`Cloudbeds ${endpoint} failed (${response.status}).`);
  }finally{clearTimeout(timer)}
 }
 throw new Error(`Cloudbeds ${endpoint} failed (${lastStatus||"unknown"}).`);
}

async function mapWithConcurrency<T,R>(items:T[],limit:number,fn:(item:T,index:number)=>Promise<R>):Promise<R[]>{
 const output=new Array<R>(items.length);let next=0;
 const workers=Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const index=next++;if(index>=items.length)return;if(index>=limit)await sleep(LOOKUP_GAP_MS);output[index]=await fn(items[index],index)}});
 await Promise.all(workers);return output;
}

export async function getCloudbedsInHouseNationalityDetails(fallbackGuests:GuestSignal[],date:string):Promise<CloudbedsNationalityDetailResult>{
 const roster=await getCloudbedsInHouseGuestRoster(fallbackGuests,date);
 const reservationCounts=new Map<string,number>();
 for(const guest of roster.guests)if(guest.reservationID)reservationCounts.set(guest.reservationID,(reservationCounts.get(guest.reservationID)||0)+1);
 let profileLookups=0,reservationLookups=0,lookupFailures=0;
 const guests=await mapWithConcurrency(roster.guests,LOOKUP_CONCURRENCY,async guest=>{
  const direct=guest.nationalityName?{code:guest.nationalityCode,name:guest.nationalityName}:null;
  if(direct)return{...guest,origin:direct};
  let origin:GuestNationality|null=null;
  try{
   if(guest.guestID){
    profileLookups+=1;
    const profile=await request("getGuest",{propertyID:PROPERTY_ID,guestID:guest.guestID,includeGuestRequirements:false});
    origin=extractCountryForGuest(profile,guest.guestID)||extractCountryFromPayload(profile)||extractNationalityForGuest(profile,guest.guestID)||extractNationalityFromPayload(profile);
   }
   if(!origin&&guest.reservationID&&guest.reservationID!=="unknown"){
    reservationLookups+=1;
    const reservation=await request("getReservation",{propertyID:PROPERTY_ID,reservationID:guest.reservationID,includeGuestRequirements:false});
    origin=guest.guestID?(extractCountryForGuest(reservation,guest.guestID)||extractNationalityForGuest(reservation,guest.guestID)):null;
    const allowAnyReservationGuest=(reservationCounts.get(guest.reservationID)||0)===1;
    if(!origin&&allowAnyReservationGuest)origin=extractCountryFromPayload(reservation)||extractNationalityFromPayload(reservation);
   }
  }catch{lookupFailures+=1}
  return{...guest,origin};
 });
 return{guests,source:roster.diagnostics.source,rosterRows:roster.guests.length,profileLookups,reservationLookups,lookupFailures};
}
