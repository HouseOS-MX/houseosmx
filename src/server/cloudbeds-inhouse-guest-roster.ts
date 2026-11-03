import {dobGuestKey,enrichCloudbedsGuestDobs,type DobDiagnostics,type DobEvidence} from "@/server/cloudbeds-dob";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {isCurrentDobGuest,reconcileCurrentDobProfiles} from "@/server/cloudbeds-dob-population";
import {supportingRefreshFailed,supportingRequestDiagnostic,supportingInvalidResponse} from './supporting-refresh-outcome';

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

type Row=Record<string,unknown>;
export type InHouseGuestRosterDiagnostics={
 source:"getGuestsByFilter"|"canonical-fallback";
 rosterRows:number;
 fallbackRows:number;
 mergedRows:number;
 dob:DobDiagnostics;
 identitySource?:"STATUS_FILTER"|"CURRENT_RESERVATION_GUEST_LISTS";
};
export type InHouseGuestRosterResult={guests:GuestSignal[];diagnostics:InHouseGuestRosterDiagnostics;departedGuestKeys?:string[]};
export type InHouseGuestRosterEvidence=InHouseGuestRosterResult&{evidence:Record<string,DobEvidence>;populationComplete:boolean};

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value)}return null};

function listRows(payload:unknown):Row[]{
 if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];
 const root=rec(payload);if(!root)return[];
 for(const key of ["data","guests","items"]){if(Array.isArray(root[key]))return (root[key] as unknown[]).map(rec).filter(Boolean) as Row[]}
 const data=rec(root.data);if(data)for(const key of ["guests","items","data"]){if(Array.isArray(data[key]))return (data[key] as unknown[]).map(rec).filter(Boolean) as Row[]}
 return[];
}

async function request(endpoint:string,params:Record<string,string|number|boolean>){
 const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!apiKey){supportingRequestDiagnostic(endpoint,0).configuration();supportingRefreshFailed();throw new Error("CLOUDBEDS_API_KEY is not configured.");}
 const url=new URL(`${API_BASE}/${endpoint}`);for(const [key,value] of Object.entries(params))url.searchParams.set(key,String(value));
 let lastStatus=0;
 for(let attempt=1;attempt<=3;attempt++){
  const diagnostic=supportingRequestDiagnostic(endpoint,attempt);
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
  try{
   const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey,"X-PROPERTY-ID":PROPERTY_ID}});lastStatus=response.status;
   diagnostic.response(response.status);
   const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{diagnostic.parsingFailure();payload=null}
   diagnostic.parsed(payload);
   if(response.ok){if(!payload||(typeof payload==='object'&&(payload as Row).success===false))supportingRefreshFailed();return payload;}
   if((response.status===429||response.status>=500)&&attempt<3){diagnostic.failure();await new Promise(resolve=>setTimeout(resolve,250*attempt));continue}
   supportingRefreshFailed();throw new Error(`Cloudbeds ${endpoint} failed (${response.status}).`);
  }catch(error){diagnostic.failure(error,controller.signal.aborted);supportingRefreshFailed();throw error;
  }finally{clearTimeout(timer)}
 }
 throw new Error(`Cloudbeds ${endpoint} failed (${lastStatus||"unknown"}).`);
}

async function requestAllGuests(params:Record<string,string|number|boolean>){
 const found:Row[]=[];const seen=new Set<string>();
 for(let pageNumber=1;pageNumber<=5;pageNumber++){
  const batch=listRows(await request("getGuestsByFilter",{...params,pageNumber,pageSize:100}));let added=0;
  found.push(...batch);
  for(const row of batch){const key=str(row,["guestID","guestId","id"])||`${str(row,["reservationID","reservationId"])||"unknown"}:${guestName(row).toLowerCase()}`;if(seen.has(key))continue;seen.add(key);added++}
  if(batch.length<100||added===0)break;
 }
 return found;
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
  status:str(row,["status","guestStatus","reservationStatus"])||"checked_in",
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

function objectRows(value:unknown):Row[]{
 if(Array.isArray(value))return value.map(rec).filter(Boolean) as Row[];
 const row=rec(value);if(!row)return[];
 if(str(row,['guestID','guestId','guestName','guestFirstName']))return[row];
 return Object.values(row).map(rec).filter(Boolean) as Row[];
}

/** Cloudbeds guestList is also an object keyed by guest ID. Never substitute
 * the reservation's primary guest name for an unnamed companion. */
export function reservationGuestSignals(reservation:Row):GuestSignal[]{
 const reservationID=str(reservation,['reservationID','reservationId']);
 if(!reservationID||!isCurrentDobGuest({status:str(reservation,['status','reservationStatus'])??'unknown'}))return[];
 const rows=objectRows(reservation.guestList).length?objectRows(reservation.guestList):objectRows(reservation.guests);
 return rows.map(row=>rowSignal({...row,reservationID,status:str(row,['status','guestStatus'])??'checked_in',startDate:str(row,['startDate','checkIn'])??str(reservation,['startDate','checkIn']),endDate:str(row,['endDate','checkOut'])??str(reservation,['endDate','checkOut'])})).filter(guest=>isCurrentDobGuest(guest)&&guest.guestName!=='Guest');
}

async function currentReservationRoster(statusRows:GuestSignal[]){
 const reservations:Row[]=[];
 for(let pageNumber=1;pageNumber<=10;pageNumber++){
  const payload=await request('getReservations',{propertyID:PROPERTY_ID,status:'checked_in',includeGuestsDetails:true,includeAllRooms:true,pageNumber,pageSize:100});
  const root=rec(payload);if(root?.success===false)throw new Error('Current guest roster source failed.');
  const batch=listRows(payload);reservations.push(...batch);
  if(batch.length<100)break;
  if(pageNumber===10){supportingInvalidResponse('getReservations',payload);throw new Error('Current guest roster pagination did not complete.');}
 }
 const results:GuestSignal[][]=[];const memberships=new Set<string>();let next=0;
 await Promise.all(Array.from({length:Math.min(4,reservations.length)},async()=>{while(next<reservations.length){
  const index=next++,reservation=reservations[index];
  const id=str(reservation,['reservationID','reservationId']);if(!id||!isCurrentDobGuest({status:str(reservation,['status','reservationStatus'])??'unknown'})){results[index]=[];continue;}
  memberships.add(id);
  let listed=reservationGuestSignals(reservation);
  const count=Number(reservation.numberOfGuests??reservation.guestCount??Number(reservation.adults??0)+Number(reservation.children??0));
  const filtered=statusRows.filter(guest=>guest.reservationID===id);
  if(reconcileCurrentDobProfiles([...filtered,...listed]).length<count){
   try{const response=await request('getReservation',{propertyID:PROPERTY_ID,reservationID:id,includeGuestRequirements:false}),payload=rec(response),detail=rec(payload?.data);if(payload?.success!==false&&detail)listed=reservationGuestSignals({...reservation,...detail,reservationID:id});else{supportingInvalidResponse('getReservation',response);supportingRefreshFailed();}}catch{supportingRefreshFailed();}
  }
  results[index]=[...filtered,...listed];
 }}));
 return reconcileCurrentDobProfiles(results.flat()).filter(guest=>memberships.has(guest.reservationID));
}

export async function getCloudbedsInHouseGuestRoster(fallbackGuests:GuestSignal[],date:string,expectedGuests?:number):Promise<InHouseGuestRosterEvidence>{
 const fallback=reconcileCurrentDobProfiles(fallbackGuests);
 let source:InHouseGuestRosterDiagnostics["source"]="canonical-fallback",roster:GuestSignal[]=[];
 try{
  const rows=await requestAllGuests({propertyIDs:PROPERTY_ID,status:"in_house"});if(rows.length){source="getGuestsByFilter";roster=rows.map(rowSignal)}
 }catch{supportingRefreshFailed();}
 if(!roster.length)roster=fallback;
 let identitySource:InHouseGuestRosterDiagnostics['identitySource']='STATUS_FILTER';
 if(expectedGuests!==undefined&&reconcileCurrentDobProfiles(roster).length!==expectedGuests){
  try{const reconciled=await currentReservationRoster(roster);if(reconciled.length){roster=reconciled;identitySource='CURRENT_RESERVATION_GUEST_LISTS';}}catch{supportingRefreshFailed();}
 }
 const observed=mergeWithFallback(roster,fallback);
 roster=reconcileCurrentDobProfiles(observed);
 const activeKeys=new Set(roster.map(dobGuestKey));
 // Carry explicit checkout evidence through population filtering so a partial
 // refresh cannot resurrect a prior confirmed guest who has actually departed.
 const departedGuestKeys=[...new Set([...fallbackGuests,...observed].filter(guest=>["checked_out","checkedout"].includes(guest.status.trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_"))).map(dobGuestKey))].filter(key=>!activeKeys.has(key));
 const fallbackEvidence=Object.fromEntries(roster.map(guest=>[dobGuestKey(guest),guest.birthDate?"DOB_PRESENT":"UNCONFIRMED"] satisfies [string,DobEvidence]));
 const fallbackDiagnostics:DobDiagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:roster.filter(guest=>!guest.birthDate).length,sourceObserved:roster.some(guest=>Boolean(guest.birthDate)),unresolved:roster.filter(guest=>!guest.birthDate).length,complete:roster.every(guest=>Boolean(guest.birthDate))};
 const dob=await enrichCloudbedsGuestDobs(roster).catch(()=>{supportingRefreshFailed();return{guests:roster,diagnostics:fallbackDiagnostics,evidence:fallbackEvidence};});
 const populationComplete=(source==="getGuestsByFilter"||identitySource==='CURRENT_RESERVATION_GUEST_LISTS')&&(expectedGuests===undefined||dob.guests.length===expectedGuests)&&dob.guests.every(guest=>guest.guestName!=='Guest'&&Boolean(guest.guestID));
 return{guests:dob.guests,evidence:dob.evidence,populationComplete,departedGuestKeys,diagnostics:{source,identitySource,rosterRows:roster.length,fallbackRows:fallback.length,mergedRows:dob.guests.length,dob:dob.diagnostics}};
}

export type CurrentRosterGap={reservationID:string;pmsGuests:number;identifiedGuests:number};
type RosterSourceIdentity={path:string;mapKey:string|null;guestID:string|null;sourceId:string|null;guestName:string|null;reservationID:string|null;status:string|null;fields:string[]};

/** Evidence only: retain dictionary keys and source membership without applying
 * the roster parser or exposing DOB, contacts, documents, notes, or credentials. */
export function rosterSourceIdentities(payload:unknown):RosterSourceIdentity[]{
 const output:RosterSourceIdentity[]=[];let visited=0;
 const walk=(value:unknown,path:string,depth:number,mapKey:string|null=null)=>{
  if(depth>8||++visited>10_000)throw new Error('Roster source structure exceeds the audit safety bound.');
  if(Array.isArray(value)){value.forEach((item,index)=>walk(item,`${path}[${index}]`,depth+1));return;}
  const row=rec(value);if(!row)return;
  const name=guestName(row),id=str(row,['guestID','guestId']);
  if(id||name!=='Guest')output.push({path,mapKey,guestID:id,sourceId:str(row,['id']),guestName:name==='Guest'?null:name,reservationID:str(row,['reservationID','reservationId']),status:str(row,['status','guestStatus','reservationStatus']),fields:Object.keys(row).sort()});
  // Traverse only source containers that may carry reservation/guest identities.
  for(const key of ['data','reservations','reservation','guests','items','guestList','guest','primaryGuest','guestDetails','rooms','assigned','unassigned']){
   const child=row[key];if(!child||typeof child!=='object')continue;
   const dictionary=rec(child);
   if(['guestList','guests'].includes(key)&&dictionary&&!str(dictionary,['guestID','guestId','guestName','guestFirstName','firstName'])){
    for(const [entry,item] of Object.entries(dictionary))if(rec(item))walk(item,`${path}.${key}[${entry}]`,depth+1,entry);
   }else walk(child,`${path}.${key}`,depth+1);
  }
 };
 walk(payload,'$',0);return output;
}

/** Uses the same Cloudbeds requests as the current-roster path. GET only; no
 * canonical refresh, DOB enrichment, operational action, or persistence. */
export async function getCloudbedsCurrentRosterAudit(gaps:CurrentRosterGap[]){
 if(gaps.length>5||new Set(gaps.map(gap=>gap.reservationID)).size!==gaps.length||gaps.some(gap=>!gap.reservationID||gap.pmsGuests<=gap.identifiedGuests))throw new Error('Roster audit requires at most five distinct current reservation gaps.');
 const readPages=async(endpoint:'getGuestsByFilter'|'getReservations',params:Record<string,string|number|boolean>,limit:number)=>{
  const found:Row[]=[];const pages:Array<{pageNumber:number;rows:number;rootFields:string[]}>=[];
  for(let pageNumber=1;pageNumber<=limit;pageNumber++){
   const payload=await request(endpoint,{...params,pageNumber,pageSize:100}),root=rec(payload);
   if(root?.success===false)throw new Error(`Cloudbeds ${endpoint} reported source failure.`);
   const batch=listRows(payload);found.push(...batch);pages.push({pageNumber,rows:batch.length,rootFields:Object.keys(root??{}).sort()});
   if(batch.length<100)return{rows:found,pages};
  }
  throw new Error(`Cloudbeds ${endpoint} audit pagination did not complete.`);
 };
 const [filter,reservations]=await Promise.all([
  readPages('getGuestsByFilter',{propertyIDs:PROPERTY_ID,status:'in_house'},5),
  readPages('getReservations',{propertyID:PROPERTY_ID,status:'checked_in',includeGuestsDetails:true,includeAllRooms:true},10),
 ]);
 const audits=await Promise.all(gaps.map(async gap=>{
  const matches=reservations.rows.filter(row=>str(row,['reservationID','reservationId'])===gap.reservationID);
  const filtered=filter.rows.filter(row=>str(row,['reservationID','reservationId'])===gap.reservationID);
  let detail:unknown=null,detailStatus:'READ'|'UNAVAILABLE'='READ';
  try{detail=await request('getReservation',{propertyID:PROPERTY_ID,reservationID:gap.reservationID,includeGuestRequirements:false});if(rec(detail)?.success===false)detailStatus='UNAVAILABLE';}catch{detailStatus='UNAVAILABLE';}
  const detailIdentities=detailStatus==='READ'?rosterSourceIdentities(detail):[],reservationIdentities=rosterSourceIdentities(matches);
  const guestIDs=new Set([...detailIdentities,...reservationIdentities].flatMap(row=>[row.guestID,row.mapKey].filter((id):id is string=>Boolean(id))));
  const relatedMemberships=filter.rows.filter(row=>str(row,['reservationID','reservationId'])!==gap.reservationID&&guestIDs.has(str(row,['guestID','guestId','id'])??''));
  return{...gap,getGuestsByFilter:{status:'READ' as const,identities:rosterSourceIdentities(filtered),sameGuestOtherMemberships:rosterSourceIdentities(relatedMemberships)},getReservations:{status:'READ' as const,identities:reservationIdentities,reservations:matches.map(row=>({status:str(row,['status','reservationStatus']),fields:Object.keys(row).sort(),counts:Object.fromEntries(['numberOfGuests','guestCount','guestsCount','totalGuests','adults','children','adultCount','childrenCount','numberOfAdults','numberOfChildren'].filter(key=>typeof row[key]==='number'||typeof row[key]==='string'&&/^\d+$/.test(String(row[key]))).map(key=>[key,row[key]]))}))},getReservation:{status:detailStatus,identities:detailIdentities,rootFields:Object.keys(rec(detail)??{}).sort()}};
 }));
 return{ok:true,mode:'READ_ONLY',propertyID:PROPERTY_ID,asOf:new Date().toISOString(),pagination:{getGuestsByFilter:filter.pages,getReservations:reservations.pages},reservations:audits,guarantees:{providerWrites:false,houseOsWrites:false,rosterBehaviorChanged:false,dateOfBirthExposed:false,contactDataExposed:false,credentialsExposed:false,rawProviderPayloadExposed:false}};
}
