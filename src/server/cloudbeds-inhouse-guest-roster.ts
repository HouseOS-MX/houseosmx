import {getCloudbedsReservationRoster,reservationGuestRows,hasExplicitGuestMembership} from './cloudbeds-reservation-roster';
import {cloudbedsOperationalRequest} from './cloudbeds-operational-request';
import {dobGuestKey,enrichCloudbedsGuestDobs,type DobDiagnostics,type DobEvidence,type DobEnrichmentOptions} from "@/server/cloudbeds-dob";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {isCurrentDobGuest,reconcileCurrentDobProfiles} from "@/server/cloudbeds-dob-population";
import {cloudbedsBudgetActive} from './cloudbeds-request';
import {confirmBirthdayMembership} from './cloudbeds-birthday-membership';
import {terminalBirthdayStay} from '@/domain/booked-birthdays';
import {supportingRefreshFailed,supportingRequestDiagnostic,supportingInvalidResponse} from './supporting-refresh-outcome';

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

type Row=Record<string,unknown>;
export type InHouseGuestRosterDiagnostics={
 source:"getReservations"|"canonical-fallback";
 rosterRows:number;
 fallbackRows:number;
 mergedRows:number;
 dob:DobDiagnostics;
 identitySource?:"STATUS_FILTER"|"CURRENT_RESERVATION_GUEST_LISTS";
};
export type InHouseGuestRosterResult={guests:GuestSignal[];diagnostics:InHouseGuestRosterDiagnostics;departedGuestKeys?:string[];verifiedMembershipGuestKeys?:string[];birthdayMembershipObservedAt?:Record<string,string>;unresolvedBirthdayMembership?:string[];excludedMembershipGuestKeys?:string[];reservationObservedAt?:string};
export type InHouseGuestRosterEvidence=InHouseGuestRosterResult&{evidence:Record<string,DobEvidence>;populationComplete:boolean;observedAt?:Record<string,string>;attemptedAt?:Record<string,string>;lookupCompletedAt?:Record<string,string>};

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value)}return null};

function listRows(payload:unknown):Row[]{
 if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];
 const root=rec(payload);if(!root)return[];
 for(const key of ["data","guests","items"]){if(Array.isArray(root[key]))return (root[key] as unknown[]).map(rec).filter(Boolean) as Row[]}
 const data=rec(root.data);if(data)for(const key of ["guests","items","data"]){if(Array.isArray(data[key]))return (data[key] as unknown[]).map(rec).filter(Boolean) as Row[]}
 return[];
}

const request=(endpoint:string,params:Record<string,string|number|boolean>)=>cloudbedsOperationalRequest(endpoint,params,true,true);

// v1.3 documents no pageNumber/pageSize for getGuestsByFilter.
// Use its documented full-list response; do not infer completeness from a page size.
function guestFilterRows(payload:unknown){
 const root=rec(payload);
 const rows=listRows(payload);
 const total=Number(root?.total??root?.totalCount),more=root?.hasMore===true||root?.nextPage!=null;
 if(more||Number.isFinite(total)&&total>rows.length){supportingInvalidResponse('getGuestsByFilter',payload);supportingRefreshFailed();throw new Error('Guest filter response is incomplete; no undocumented pagination request was made.');}
 return rows;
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

/** Retain the existing named-companion projection for callers and audit tests. */
export function reservationGuestSignals(reservation:Row):GuestSignal[]{
 return reservationGuestRows(reservation).map(rowSignal).filter(guest=>isCurrentDobGuest(guest)&&guest.guestName!=='Guest');
}

export async function getCloudbedsInHouseGuestRoster(fallbackGuests:GuestSignal[],date:string,expectedGuests?:number,options:DobEnrichmentOptions={}):Promise<InHouseGuestRosterEvidence>{
 const fallback=reconcileCurrentDobProfiles(fallbackGuests);
 let source:InHouseGuestRosterDiagnostics["source"]="canonical-fallback",roster:GuestSignal[]=fallback;
 let membershipComplete=false,accepted=false,observed:GuestSignal[]=[],directObservedAt:string|undefined;
 let verifiedMembershipGuestKeys:string[]=[];
 try{
  const collected=await getCloudbedsReservationRoster();
  directObservedAt=collected.observedAt;
  observed=collected.rows.map(rowSignal);membershipComplete=collected.membershipComplete;
  verifiedMembershipGuestKeys=collected.rows.filter(hasExplicitGuestMembership).map(rowSignal).filter(isCurrentDobGuest).map(g=>JSON.stringify([g.reservationID,dobGuestKey(g)]));
  roster=reconcileCurrentDobProfiles(mergeWithFallback(observed,fallback)).filter(guest=>guest.guestName!=='Guest');
  source="getReservations";accepted=true;
 }catch{supportingRefreshFailed();}
 const identitySource:InHouseGuestRosterDiagnostics['identitySource']='CURRENT_RESERVATION_GUEST_LISTS';
 const activeKeys=new Set(roster.map(dobGuestKey));
 // Carry explicit checkout evidence through population filtering so a partial
 // refresh cannot resurrect a prior confirmed guest who has actually departed.
 // This continuity exclusion also covers explicit NOT_CHECKED_IN evidence; it
 // removes an inferred active membership without fabricating a departure date.
 const departedGuestKeys=[...new Set([...fallbackGuests,...observed].filter(guest=>["checked_out","checkedout","not_checked_in"].includes(guest.status.trim().toLowerCase().replaceAll("-","_").replaceAll(" ","_"))).map(dobGuestKey))].filter(key=>!activeKeys.has(key));
 const fallbackEvidence=Object.fromEntries(roster.map(guest=>[dobGuestKey(guest),guest.birthDate?"DOB_PRESENT":"UNCONFIRMED"] satisfies [string,DobEvidence]));
 const fallbackDiagnostics:DobDiagnostics={candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:roster.filter(guest=>!guest.birthDate).length,sourceObserved:roster.some(guest=>Boolean(guest.birthDate)),unresolved:roster.filter(guest=>!guest.birthDate).length,complete:roster.every(guest=>Boolean(guest.birthDate))};
 const dob=accepted?await enrichCloudbedsGuestDobs(roster,{...options,date,directObservedAt}).catch(()=>{supportingRefreshFailed();return{guests:roster,diagnostics:fallbackDiagnostics,evidence:fallbackEvidence};}):{guests:roster,diagnostics:fallbackDiagnostics,evidence:fallbackEvidence};
 const membership=accepted&&options.revalidateCurrent&&cloudbedsBudgetActive()?await confirmBirthdayMembership(dob.guests,date,dob.evidence,verifiedMembershipGuestKeys):null;
 const guests=membership?membership.guests.filter(isCurrentDobGuest):dob.guests;
 if(membership){verifiedMembershipGuestKeys=membership.verified;departedGuestKeys.push(...membership.guests.filter(g=>!isCurrentDobGuest(g)).map(dobGuestKey));}
 const populationComplete=accepted&&membershipComplete&&expectedGuests!==undefined&&guests.length===expectedGuests&&guests.every(guest=>guest.guestName!=='Guest'&&Boolean(guest.guestID));
 return{guests,evidence:dob.evidence,populationComplete,reservationObservedAt:[directObservedAt,...Object.values(membership?.observedAt??{})].filter((v):v is string=>Boolean(v)).sort()[0],excludedMembershipGuestKeys:[...observed,...(membership?.guests??[])].filter(g=>terminalBirthdayStay(g.status)).map(g=>JSON.stringify([g.reservationID,dobGuestKey(g)])),observedAt:'observedAt' in dob?dob.observedAt:undefined,attemptedAt:'attemptedAt' in dob?dob.attemptedAt:undefined,lookupCompletedAt:'lookupCompletedAt' in dob?dob.lookupCompletedAt:undefined,departedGuestKeys,verifiedMembershipGuestKeys,...(membership?{birthdayMembershipObservedAt:membership.observedAt,unresolvedBirthdayMembership:membership.unresolved}:{}),diagnostics:{source,identitySource,rosterRows:roster.length,fallbackRows:fallback.length,mergedRows:guests.length,dob:dob.diagnostics}};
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
   const payload=await request(endpoint,endpoint==='getGuestsByFilter'?params:{...params,pageNumber,pageSize:100}),root=rec(payload);
   if(root?.success===false)throw new Error(`Cloudbeds ${endpoint} reported source failure.`);
   const batch=endpoint==='getGuestsByFilter'?guestFilterRows(payload):listRows(payload);found.push(...batch);pages.push({pageNumber,rows:batch.length,rootFields:Object.keys(root??{}).sort()});
   if(endpoint==='getGuestsByFilter'||batch.length<100)return{rows:found,pages};
  }
  throw new Error(`Cloudbeds ${endpoint} audit pagination did not complete.`);
 };
 const [filter,reservations]=await Promise.all([
  Promise.all(gaps.map(gap=>readPages('getGuestsByFilter',{propertyIDs:PROPERTY_ID,status:'in_house',reservationID:gap.reservationID},1))).then(parts=>({rows:parts.flatMap(part=>part.rows),pages:parts.flatMap(part=>part.pages)})),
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
