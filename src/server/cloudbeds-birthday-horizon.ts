import {birthdayDateWithinStay,type GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {dobGuestKey,enrichCloudbedsGuestDobs,type DobDiagnostics,type DobEvidence} from "@/server/cloudbeds-dob";
import {supportingRefreshFailed,supportingRequestDiagnostic} from './supporting-refresh-outcome';

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
type Row=Record<string,unknown>;

export type BirthdayHorizonResult={
 guests:GuestSignal[];
 upcomingBirthdays:GuestSignal[];
 diagnostics:DobDiagnostics;
 evidence?:Record<string,DobEvidence>;
 populationComplete?:true;
};

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number")return String(value)}return null};
const num=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value)}return null};
const dateOnly=(value:string|null)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;
const daysBetween=(from:string,to:string)=>Math.round((new Date(`${to}T00:00:00Z`).getTime()-new Date(`${from}T00:00:00Z`).getTime())/86400000);

function rows(payload:unknown):Row[]{
 if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];
 const root=rec(payload);if(!root)return[];
 if(Array.isArray(root.data))return root.data.map(rec).filter(Boolean) as Row[];
 const data=rec(root.data);
 if(data&&Array.isArray(data.reservations))return data.reservations.map(rec).filter(Boolean) as Row[];
 if(Array.isArray(root.reservations))return root.reservations.map(rec).filter(Boolean) as Row[];
 return[];
}

function guestRows(reservation:Row){
 const direct=[reservation.guests,reservation.guestList].find(Array.isArray) as unknown[]|undefined;
 const nested=direct?.map(rec).filter(Boolean) as Row[]|undefined;
 if(nested?.length)return nested;
 const primary=rec(reservation.guest)||rec(reservation.primaryGuest)||rec(reservation.guestDetails);
 return primary?[primary]:[reservation];
}

function normalizedBirthDate(row:Row){
 const value=str(row,["guestBirthDate","birthDate","dateOfBirth","dob"]);
 return dateOnly(value);
}

function normalizeReservation(reservation:Row,date:string,horizonEnd:string):GuestSignal[]{
 const reservationID=str(reservation,["reservationID","reservationId","id"])||"unknown";
 const checkIn=str(reservation,["startDate","checkIn","checkInDate","checkinDate"]);
 const checkOut=str(reservation,["endDate","checkOut","checkOutDate","checkoutDate"]);
 const status=str(reservation,["status","reservationStatus"])||"unknown";
 const balance=num(reservation,["balance","balanceDue","outstandingBalance"]);
 const currency=str(reservation,["currency","currencyCode"]);
 return guestRows(reservation).map(guest=>{
  const first=str(guest,["guestFirstName","firstName"])||"";
  const last=str(guest,["guestLastName","lastName"])||"";
  const guestName=`${first} ${last}`.trim()||str(reservation,["guestName"])||"Guest";
  const birthDate=normalizedBirthDate(guest);
  const birthdayDate=birthdayDateWithinStay(birthDate,checkIn,checkOut,date,horizonEnd);
  return{
   reservationID,
   guestID:str(guest,["guestID","guestId","id"]),
   guestName,
   birthDate,
   checkIn,
   checkOut,
   status,
   birthdayToday:birthdayDate===date,
   birthdayDate,
   birthdayInDays:birthdayDate?daysBetween(date,birthdayDate):null,
   balance,
   currency,
   stayCount:null,
   returning:null,
   lastStayDate:null,
   nationalityCode:null,
   nationalityName:null,
  };
 });
}

const dedupe=(items:GuestSignal[])=>{const merged=new Map<string,GuestSignal>();for(const item of items){const key=dobGuestKey(item),prior=merged.get(key);if(!prior){merged.set(key,item);continue}merged.set(key,{...prior,...item,reservationID:prior.reservationID,checkIn:[prior.checkIn,item.checkIn].filter((value):value is string=>Boolean(value)).sort()[0]??null,checkOut:[prior.checkOut,item.checkOut].filter((value):value is string=>Boolean(value)).sort().at(-1)??null,birthDate:item.birthDate||prior.birthDate});}return[...merged.values()]};

async function request(params:Record<string,string|number|boolean>){
 const diagnostic=supportingRequestDiagnostic('getReservations');
 const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();
 if(!apiKey){diagnostic.configuration();supportingRefreshFailed();throw new Error("CLOUDBEDS_API_KEY is not configured.");}
 const url=new URL(`${API_BASE}/getReservations`);
 for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
 try{
  const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey,"X-PROPERTY-ID":PROPERTY_ID}});
  diagnostic.response(response.status);
  if(!response.ok)throw new Error(`Cloudbeds birthday horizon failed (${response.status}).`);
  const payload=await response.json();diagnostic.parsed(payload);if(!payload||payload.success===false)supportingRefreshFailed();return payload;
 }catch(error){diagnostic.failure(error,controller.signal.aborted);supportingRefreshFailed();throw error;}finally{clearTimeout(timer)}
}

async function requestAll(params:Record<string,string|number|boolean>){
 const found:Row[]=[];
 for(let pageNumber=1;pageNumber<=5;pageNumber++){
  const payload=await request({...params,pageNumber,pageSize:100});
  const batch=rows(payload);found.push(...batch);if(batch.length<100)break;
 }
 return found;
}

export async function getCloudbedsBirthdayHorizon(date:string,horizonEnd:string):Promise<BirthdayHorizonResult>{
 const common={propertyID:PROPERTY_ID,includeGuestsDetails:true,includeGuestRequirements:true,includeAllRooms:true,datesQueryMode:"rooms"};
 const [futureReservations,inHouseReservations]=await Promise.all([
  requestAll({...common,checkInFrom:date,checkInTo:horizonEnd}),
  requestAll({...common,status:"checked_in"}),
 ]);
 const raw=dedupe([...futureReservations,...inHouseReservations].flatMap(reservation=>normalizeReservation(reservation,date,horizonEnd)));
 const enriched=await enrichCloudbedsGuestDobs(raw);
 const guests=enriched.guests.map(guest=>{
  const birthdayDate=birthdayDateWithinStay(guest.birthDate,guest.checkIn,guest.checkOut,date,horizonEnd);
  return{...guest,birthdayDate,birthdayToday:birthdayDate===date,birthdayInDays:birthdayDate?daysBetween(date,birthdayDate):null};
 });
 const upcomingBirthdays=guests.filter(guest=>guest.birthdayDate!==null).sort((a,b)=>(a.birthdayDate||"").localeCompare(b.birthdayDate||"")||a.guestName.localeCompare(b.guestName));
 return{guests,upcomingBirthdays,diagnostics:enriched.diagnostics,evidence:enriched.evidence,populationComplete:true};
}
