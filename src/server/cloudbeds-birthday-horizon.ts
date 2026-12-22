import {cloudbedsOperationalRequest,cloudbedsObservationTime} from './cloudbeds-operational-request';
import {birthdayDateWithinStay,type GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {dobGuestKey,enrichCloudbedsGuestDobs,type DobDiagnostics,type DobEvidence,type DobEnrichmentOptions} from "@/server/cloudbeds-dob";
import {supportingRefreshFailed,supportingRequestDiagnostic} from './supporting-refresh-outcome';
import {terminalBirthdayStay} from '@/domain/booked-birthdays';

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
type Row=Record<string,unknown>;

export type BirthdayHorizonResult={
 guests:GuestSignal[];
 upcomingBirthdays:GuestSignal[];
 diagnostics:DobDiagnostics;
 evidence?:Record<string,DobEvidence>;
 observedAt?:Record<string,string>;
 attemptedAt?:Record<string,string>;lookupCompletedAt?:Record<string,string>;

 populationComplete?:boolean;
 reservationObservedAt?:string;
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
 for(const container of [reservation.guests,reservation.guestList]){const dictionary=rec(container);if(dictionary)return str(dictionary,['guestID','guestId'])?[dictionary]:Object.entries(dictionary).flatMap(([key,value])=>rec(value)?[{guestID:key,...value as Row}]:[]);}
 const primary=rec(reservation.guest)||rec(reservation.primaryGuest)||rec(reservation.guestDetails);
 return primary?[primary]:[reservation];
}

function normalizedBirthDate(row:Row){
 const value=str(row,["guestBirthDate","birthDate","dateOfBirth","dob"]);
 return dateOnly(value);
}

function normalizeReservation(reservation:Row,date:string,horizonEnd:string):GuestSignal[]{
 if(['propertyID','propertyId'].some(key=>str(reservation,[key])&&str(reservation,[key])!==PROPERTY_ID))return[];
 const reservationID=str(reservation,["reservationID","reservationId","id"])||"unknown";
 const checkIn=str(reservation,["startDate","checkIn","checkInDate","checkinDate"]);
 const checkOut=str(reservation,["endDate","checkOut","checkOutDate","checkoutDate"]);
 const status=str(reservation,["status","reservationStatus"])||"unknown";
 const booked=['checked_in','in_house','inhouse','confirmed','not_confirmed','not_checked_in'].includes(status.trim().toLowerCase().replace(/[ -]/g,'_'));
 const balance=num(reservation,["balance","balanceDue","outstandingBalance"]);
 const currency=str(reservation,["currency","currencyCode"]);
 return guestRows(reservation).map(guest=>{
  const first=str(guest,["guestFirstName","firstName"])||"";
  const last=str(guest,["guestLastName","lastName"])||"";
  const guestName=`${first} ${last}`.trim()||str(guest,['guestName','name'])||str(reservation,["guestName"])||"Guest";
  const birthDate=normalizedBirthDate(guest);
  const birthdayDate=birthdayDateWithinStay(birthDate,checkIn,checkOut,date,horizonEnd);
  return{
   reservationID,
   guestID:str(guest,["guestID","guestId","id"]),
   guestName,
   birthDate,
   checkIn,
   checkOut,
   status:terminalBirthdayStay(status)?status:booked?str(guest,['status','guestStatus'])||status:'unknown',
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

const dedupe=(items:GuestSignal[])=>{const merged=new Map<string,GuestSignal>();for(const item of items){const key=JSON.stringify([item.reservationID,dobGuestKey(item)]),prior=merged.get(key);if(!prior){merged.set(key,item);continue}const negative=[prior,item].find(g=>terminalBirthdayStay(g.status));merged.set(key,{...prior,...item,...(negative?{status:negative.status}:{}),birthDate:item.birthDate||prior.birthDate});}return[...merged.values()]};

const request=(params:Record<string,string|number|boolean>)=>cloudbedsOperationalRequest('getReservations',params,true);

async function requestAll(params:Record<string,string|number|boolean>){
 const found:Row[]=[];let observedAt=new Date().toISOString(),complete=false;
 for(let pageNumber=1;pageNumber<=5;pageNumber++){
  const payload=await request({...params,pageNumber,pageSize:100});
  const at=cloudbedsObservationTime(payload);if(at&&at<observedAt)observedAt=at;
  const batch=rows(payload);found.push(...batch);if(batch.length<100){complete=true;break;}
 }
 return{rows:found,observedAt,complete};
}

export async function getCloudbedsBirthdayHorizon(date:string,horizonEnd:string,options:DobEnrichmentOptions&{directOnly?:boolean}={}):Promise<BirthdayHorizonResult>{
 const common={propertyID:PROPERTY_ID,includeGuestsDetails:true,includeGuestRequirements:true,includeAllRooms:true,datesQueryMode:"rooms"};
 // A reservation can still span today after the scheduled arrival day has
 // passed. Neither upcoming arrivals nor checked-in stays covers that gap.
 const yesterday=new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 const [futureReservations,inHouseReservations]=await Promise.all([
  requestAll({...common,checkInFrom:date,checkInTo:horizonEnd}),
  requestAll({...common,status:"checked_in"}),
 ]);
 const earlier=await requestAll({...common,checkInTo:yesterday,checkOutFrom:date}).catch(()=>{
   supportingRefreshFailed();
   return {rows:[],complete:false,observedAt:new Date().toISOString()};
 });
 const overlapping=earlier.rows.flatMap(r=>normalizeReservation(r,date,horizonEnd)).filter(g=>
  g.checkIn&&g.checkIn.slice(0,10)<date&&g.checkOut&&g.checkOut.slice(0,10)>=date);
 const primary=[...futureReservations.rows,...inHouseReservations.rows].flatMap(r=>normalizeReservation(r,date,horizonEnd));
 const raw=dedupe([...primary,...overlapping.filter(g=>!['checked_in','in_house','inhouse'].includes(g.status.toLowerCase().replace(/[ -]/g,'_')))]);
 const directObservedAt=[futureReservations.observedAt,inHouseReservations.observedAt,earlier.observedAt].sort()[0];
 // The current checkpoint reuses the already-read reservation population and
 // direct DOBs. Missing fields stay unconfirmed; no new profile work starts.
 const directEvidence=Object.fromEntries(raw.map(g=>[dobGuestKey(g),g.birthDate?'DOB_PRESENT':'UNCONFIRMED'])) as Record<string,DobEvidence>;
 const enriched=options.directOnly?{guests:raw,evidence:directEvidence,observedAt:Object.fromEntries(raw.filter(g=>g.birthDate).map(g=>[dobGuestKey(g),directObservedAt])),attemptedAt:{},lookupCompletedAt:{},diagnostics:{candidates:raw.length,profileLookups:0,profileSuccesses:0,datesFound:raw.filter(g=>g.birthDate).length,lookupFailures:0,sourceObserved:raw.some(g=>Boolean(g.birthDate)),unresolved:raw.filter(g=>!g.birthDate).length,complete:raw.every(g=>Boolean(g.birthDate))}}:await enrichCloudbedsGuestDobs(raw,{...options,date,directObservedAt});
 const guests=enriched.guests.map(guest=>{
  const birthdayDate=birthdayDateWithinStay(guest.birthDate,guest.checkIn,guest.checkOut,date,horizonEnd);
  return{...guest,birthdayDate,birthdayToday:birthdayDate===date,birthdayInDays:birthdayDate?daysBetween(date,birthdayDate):null};
 });
 const upcomingBirthdays=guests.filter(guest=>guest.birthdayDate!==null).sort((a,b)=>(a.birthdayDate||"").localeCompare(b.birthdayDate||"")||a.guestName.localeCompare(b.guestName));
 return{guests,upcomingBirthdays,diagnostics:enriched.diagnostics,evidence:enriched.evidence,observedAt:enriched.observedAt,attemptedAt:enriched.attemptedAt,lookupCompletedAt:enriched.lookupCompletedAt,populationComplete:futureReservations.complete&&inHouseReservations.complete&&earlier.complete,reservationObservedAt:directObservedAt};
}
