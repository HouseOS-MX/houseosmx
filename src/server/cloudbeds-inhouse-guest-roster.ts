import {dobGuestKey,enrichCloudbedsGuestDobs,type DobDiagnostics,type DobEvidence} from "@/server/cloudbeds-dob";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

type Row=Record<string,unknown>;
export type InHouseGuestRosterDiagnostics={
 source:"getGuestsByFilter"|"canonical-fallback";
 rosterRows:number;
 fallbackRows:number;
 mergedRows:number;
 dob:DobDiagnostics;
};
export type InHouseGuestRosterResult={guests:GuestSignal[];diagnostics:InHouseGuestRosterDiagnostics};
export type InHouseGuestRosterEvidence=InHouseGuestRosterResult&{evidence:Record<string,DobEvidence>;populationComplete:boolean};

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value)}return null};
const dateOnly=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;

function listRows(payload:unknown):Row[]{
 if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];
 const root=rec(payload);if(!root)return[];
 for(const key of ["data","guests","items"]){if(Array.isArray(root[key]))return (root[key] as unknown[]).map(rec).filter(Boolean) as Row[]}
 const data=rec(root.data);if(data)for(const key of ["guests","items","data"]){if(Array.isArray(data[key]))return (data[key] as unknown[]).map(rec).filter(Boolean) as Row[]}
 return[];
}

async function request(endpoint:string,params:Record<string,string|number|boolean>){
 const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");
 const url=new URL(`${API_BASE}/${endpoint}`);for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
 let lastStatus=0;
 for(let attempt=1;attempt<=3;attempt++){
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
  try{
   const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey,"X-PROPERTY-ID":PROPERTY_ID}});lastStatus=response.status;
   const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
   if(response.ok)return payload;
   if((response.status===429||response.status>=500)&&attempt<3){await new Promise(resolve=>setTimeout(resolve,250*attempt));continue}
   throw new Error(`Cloudbeds ${endpoint} failed (${response.status}).`);
  }finally{clearTimeout(timer)}
 }
 throw new Error(`Cloudbeds ${endpoint} failed (${lastStatus||"unknown"}).`);
}

async function requestAllGuests(params:Record<string,string|number|boolean>){
 const found:Row[]=[];const seen=new Set<string>();
 for(let pageNumber=1;pageNumber<=5;pageNumber++){
  const batch=listRows(await request("getGuestsByFilter",{...params,pageNumber,pageSize:100}));let added=0;
  for(const row of batch){const key=str(row,["guestID","guestId","id"])||`${str(row,["reservationID","reservationId"])||"unknown"}:${guestName(row).toLowerCase()}`;if(seen.has(key))continue;seen.add(key);found.push(row);added++}
  if(batch.length<100||added===0)break;
 }
 return found;
}

function currentFallbackGuests(guests:GuestSignal[],date:string){
 return guests.filter(guest=>{
  const status=guest.status.trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_");
  if(!["checked_in","in_house","inhouse"].includes(status))return false;
  const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut);
  if(checkIn&&checkIn>date)return false;if(checkOut&&checkOut<=date)return false;return true;
 });
}

function guestName(row:Row){
 const first=str(row,["guestFirstName","firstName","first_name"]),last=str(row,["guestLastName","lastName","last_name"]);
 return [first,last].filter(Boolean).join(" ").trim()||str(row,["guestName","name","fullName"])||"Guest";
}

function rowSignal(row:Row):GuestSignal{
 return{
  reservationID:str(row,["reservationID","reservationId"])||"unknown",
  guestID:str(row,["guestID","guestId","id"]),
  guestName:guestName(row),
  birthDate:str(row,["guestBirthDate","birthDate","dateOfBirth","dob"]),
  checkIn:str(row,["startDate","checkIn","checkInDate","checkinDate","guestCheckIn"]),
  checkOut:str(row,["endDate","checkOut","checkOutDate","checkoutDate","guestCheckOut"]),
  status:"checked_in",
  birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null,
 };
}

function mergeWithFallback(roster:GuestSignal[],fallback:GuestSignal[]){
 const byGuest=new Map(fallback.filter(g=>g.guestID).map(g=>[g.guestID as string,g]));
 const byReservationName=new Map(fallback.map(g=>[`${g.reservationID}:${g.guestName.trim().toLowerCase()}`,g]));
 return roster.map(row=>{
  const base=(row.guestID?byGuest.get(row.guestID):undefined)||byReservationName.get(`${row.reservationID}:${row.guestName.trim().toLowerCase()}`);
  if(!base)return row;
  return{...base,...row,reservationID:row.reservationID!=="unknown"?row.reservationID:base.reservationID,guestID:row.guestID||base.guestID,guestName:row.guestName!=="Guest"?row.guestName:base.guestName,birthDate:row.birthDate||base.birthDate,checkIn:row.checkIn||base.checkIn,checkOut:row.checkOut||base.checkOut,nationalityCode:base.nationalityCode,nationalityName:base.nationalityName};
 });
}

function dedupe(guests:GuestSignal[]){const seen=new Set<string>();return guests.filter((guest,index)=>{const key=guest.guestID?`g:${guest.guestID}`:`r:${guest.reservationID}:${guest.guestName.toLowerCase()}:${index}`;if(seen.has(key))return false;seen.add(key);return true});}

export async function getCloudbedsInHouseGuestRoster(fallbackGuests:GuestSignal[],date:string,expectedGuests?:number):Promise<InHouseGuestRosterEvidence>{
 const fallback=currentFallbackGuests(fallbackGuests,date);
 let source:InHouseGuestRosterDiagnostics["source"]="canonical-fallback",roster:GuestSignal[]=[];
 try{
  const rows=await requestAllGuests({propertyIDs:PROPERTY_ID,status:"in_house"});if(rows.length){source="getGuestsByFilter";roster=rows.map(rowSignal)}
 }catch{}
 if(!roster.length)roster=fallback;
 roster=dedupe(mergeWithFallback(roster,fallback));
 const fallbackEvidence=Object.fromEntries(roster.map(guest=>[dobGuestKey(guest),guest.birthDate?"DOB_PRESENT":"UNCONFIRMED"] satisfies [string,DobEvidence]));
 const fallbackDiagnostics:DobDiagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:roster.filter(guest=>!guest.birthDate).length,sourceObserved:roster.some(guest=>Boolean(guest.birthDate)),unresolved:roster.filter(guest=>!guest.birthDate).length,complete:roster.every(guest=>Boolean(guest.birthDate))};
 const dob=await enrichCloudbedsGuestDobs(roster).catch(()=>({guests:roster,diagnostics:fallbackDiagnostics,evidence:fallbackEvidence}));
 const populationComplete=source==="getGuestsByFilter"&&(expectedGuests===undefined||dob.guests.length===expectedGuests);
 return{guests:dob.guests,evidence:dob.evidence,populationComplete,diagnostics:{source,rosterRows:roster.length,fallbackRows:fallback.length,mergedRows:dob.guests.length,dob:dob.diagnostics}};
}
