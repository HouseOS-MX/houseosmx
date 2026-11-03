import {getCanonicalData} from './canonical-data';
const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

export async function getCloudbedsTravelPartySummary():Promise<TravelPartySummary>{
 return(await getCanonicalData({domain:'travel-party-current',source:'CLOUDBEDS_PMS',propertyId:PROPERTY_ID,liveSource:'CLOUDBEDS',ttlMs:300_000,staleIfErrorMs:900_000,loader:refreshCloudbedsTravelPartySummary})).data;
}
export async function getBirthdayPartyContexts(guests:BirthdayGuestRef[]):Promise<Record<string,BirthdayPartyContext>>{
 if(!guests.length)return{};
 const result=await getCanonicalData({domain:'birthday-party-current',source:'CLOUDBEDS_PMS',propertyId:PROPERTY_ID,liveSource:'CLOUDBEDS',ttlMs:300_000,staleIfErrorMs:900_000,loader:()=>refreshBirthdayPartyContexts(guests)});
 const keys=new Set(guests.map(g=>`${g.reservationID}:${g.guestID||g.guestName}`));
 return Object.fromEntries(Object.entries(result.data).filter(([key])=>keys.has(key)));
}
type Row=Record<string,unknown>;

export type TravelPartyBucket={reservations:number;guests:number};
export type TravelPartySummary={
 basis:"CLOUDBEDS_RESERVATION_PARTY_SIZE";
 totalReservations:number;
 knownReservations:number;
 unknownReservations:number;
 knownGuests:number;
 coveragePct:number;
 solo:TravelPartyBucket;
 pair:TravelPartyBucket;
 group:TravelPartyBucket;
 formalGroupReservations:number;
};
export type BirthdayCompanion={guestID:string|null;guestName:string;contactAvailable:boolean};
export type BirthdayPartyContext={
 reservationID:string;
 partySize:number|null;
 travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";
 companionCount:number|null;
 companions:BirthdayCompanion[];
 formalGroupBooking:boolean;
 source:"CLOUDBEDS_RESERVATION";
};
export type BirthdayGuestRef={reservationID:string;guestID:string|null;guestName:string};

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const rows=(value:unknown):Row[]=>{if(Array.isArray(value))return value.map(rec).filter(Boolean) as Row[];const root=rec(value);if(!root)return[];if(Array.isArray(root.data))return root.data.map(rec).filter(Boolean) as Row[];const data=rec(root.data);if(data&&Array.isArray(data.reservations))return data.reservations.map(rec).filter(Boolean) as Row[];if(Array.isArray(root.reservations))return root.reservations.map(rec).filter(Boolean) as Row[];return[];};
const objectRows=(value:unknown):Row[]=>{
 if(Array.isArray(value))return value.map(rec).filter(Boolean) as Row[];
 const row=rec(value);if(!row)return[];
 if(str(row,["guestID","guestId","id"])||str(row,["guestFirstName","firstName","guestName"]))return[row];
 return Object.values(row).map(rec).filter(Boolean) as Row[];
};
const str=(row:Row,keys:string[])=>{for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value);}return null;};
const directNumber=(row:Row,keys:string[])=>{for(const key of keys){const value=row[key];if(typeof value==="number"&&Number.isFinite(value)&&value>=0)return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value))&&Number(value)>=0)return Number(value);}return null;};
const normalizeName=(value:string)=>value.trim().replace(/\s+/g," ").toLowerCase();

function countValue(value:unknown):number|null{
 if(typeof value==="number"&&Number.isFinite(value)&&value>=0)return value;
 if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value))&&Number(value)>=0)return Number(value);
 if(Array.isArray(value)){
  let total=0,observed=false;
  for(const item of value){const count=countValue(item);if(count!==null){total+=count;observed=true;}}
  return observed?total:null;
 }
 const row=rec(value);if(!row)return null;
 const total=directNumber(row,["count","quantity","number","value","total"]);if(total!==null)return total;
 const adults=countValue(row.adults),children=countValue(row.children);
 if(adults!==null||children!==null)return(adults||0)+(children||0);
 return null;
}

function accommodationRows(reservation:Row){return[...objectRows(reservation.rooms),...objectRows(reservation.assigned),...objectRows(reservation.unassigned)];}
function roomPartySize(reservation:Row){
 const roomRows=accommodationRows(reservation);
 if(!roomRows.length)return null;
 let total=0,observed=false;
 for(const room of roomRows){
  const direct=directNumber(room,["guestCount","guestsCount","numberOfGuests","totalGuests","occupancy"]);
  if(direct!==null){total+=direct;observed=true;continue;}
  const adults=countValue(room.adults),children=countValue(room.children);
  if(adults!==null||children!==null){total+=(adults||0)+(children||0);observed=true;}
 }
 return observed&&total>0?Math.round(total):null;
}

function guestRows(reservation:Row){
 const list=objectRows(reservation.guestList);if(list.length)return list;
 const nested=objectRows(reservation.guests);if(nested.length)return nested;
 const primary=rec(reservation.guest)||rec(reservation.primaryGuest)||rec(reservation.guestDetails);
 if(primary)return[primary];
 const rootName=str(reservation,["guestName"]),rootEmail=str(reservation,["guestEmail"]);
 return rootName||rootEmail?[reservation]:[];
}

export function reservationPartySize(reservation:Row):number|null{
 const direct=directNumber(reservation,["numberOfGuests","guestCount","guestsCount","totalGuests","numberGuests","occupancy"]);
 if(direct!==null&&direct>0)return Math.round(direct);
 const adults=countValue(reservation.adults),children=countValue(reservation.children);
 if(adults!==null||children!==null){const total=(adults||0)+(children||0);if(total>0)return Math.round(total);}
 const roomTotal=roomPartySize(reservation);if(roomTotal)return roomTotal;
 const listedGuests=guestRows(reservation).length;if(listedGuests>0)return listedGuests;
 return null;
}

function isFormalGroup(reservation:Row){return Boolean(str(reservation,["groupCode","groupID","groupId","allotmentBlockCode","allotmentBlockID","allotmentBlockId"])||objectRows(reservation.groupInventory).length);}
function partyLabel(size:number|null):BirthdayPartyContext["travelParty"]{return size===1?"SOLO":size===2?"PAIR":size!==null&&size>=3?"GROUP":"UNKNOWN";}
function guestIdentity(row:Row){
 const first=str(row,["guestFirstName","firstName"])||"",last=str(row,["guestLastName","lastName"])||"";
 return{guestID:str(row,["guestID","guestId","id"]),guestName:`${first} ${last}`.trim()||str(row,["guestName","name"])||"Guest"};
}
function contactAvailable(row:Row){return Boolean(str(row,["guestEmail","email","emailAddress"])||str(row,["guestPhone","phone","phoneNumber","cellPhone","mobilePhone"]));}
function reservationRoot(payload:unknown){
 const root=rec(payload);if(!root)return null;
 const data=rec(root.data)||root;
 return rec(data.reservation)||data;
}

async function requestAll(){
 const key=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!key)throw new Error("CLOUDBEDS_API_KEY is not configured.");
 const found:Row[]=[];
 for(let pageNumber=1;pageNumber<=5;pageNumber++){
  const url=new URL(`${API_BASE}/getReservations`);url.searchParams.set("propertyID",PROPERTY_ID);url.searchParams.set("status","checked_in");url.searchParams.set("includeGuestsDetails","true");url.searchParams.set("includeAllRooms","true");url.searchParams.set("pageNumber",String(pageNumber));url.searchParams.set("pageSize","100");
  const response=await fetch(url,{cache:"no-store",headers:{accept:"application/json","x-api-key":key,"X-PROPERTY-ID":PROPERTY_ID}});if(!response.ok)throw new Error(`Cloudbeds travel party failed (${response.status}).`);
  const batch=rows(await response.json());found.push(...batch);if(batch.length<100)break;
 }
 return found;
}

async function requestReservation(reservationID:string){
 const key=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!key)throw new Error("CLOUDBEDS_API_KEY is not configured.");
 const url=new URL(`${API_BASE}/getReservation`);url.searchParams.set("propertyID",PROPERTY_ID);url.searchParams.set("reservationID",reservationID);url.searchParams.set("includeGuestRequirements","true");
 const response=await fetch(url,{cache:"no-store",headers:{accept:"application/json","x-api-key":key,"X-PROPERTY-ID":PROPERTY_ID}});if(!response.ok)throw new Error(`Cloudbeds reservation party failed (${response.status}).`);
 return response.json() as Promise<unknown>;
}

async function refreshCloudbedsTravelPartySummary():Promise<TravelPartySummary>{
 const reservations=await requestAll();const seen=new Set<string>();const unique=reservations.filter(row=>{const id=str(row,["reservationID","reservationId","id"])||JSON.stringify(row).slice(0,120);if(seen.has(id))return false;seen.add(id);return true;});
 const solo:TravelPartyBucket={reservations:0,guests:0},pair:TravelPartyBucket={reservations:0,guests:0},group:TravelPartyBucket={reservations:0,guests:0};let unknownReservations=0,knownGuests=0,formalGroupReservations=0;
 for(const reservation of unique){if(isFormalGroup(reservation))formalGroupReservations++;const size=reservationPartySize(reservation);if(!size){unknownReservations++;continue;}knownGuests+=size;const bucket=size===1?solo:size===2?pair:group;bucket.reservations++;bucket.guests+=size;}
 const knownReservations=unique.length-unknownReservations;
 return{basis:"CLOUDBEDS_RESERVATION_PARTY_SIZE",totalReservations:unique.length,knownReservations,unknownReservations,knownGuests,coveragePct:unique.length?Math.round(knownReservations/unique.length*1000)/10:100,solo,pair,group,formalGroupReservations};
}

async function refreshBirthdayPartyContexts(guests:BirthdayGuestRef[]):Promise<Record<string,BirthdayPartyContext>>{
 const targets=guests.slice(0,20);const reservationIDs=[...new Set(targets.map(guest=>guest.reservationID).filter(Boolean))];
 const results=await Promise.allSettled(reservationIDs.map(async reservationID=>({reservationID,payload:await requestReservation(reservationID)})));
 const reservations=new Map<string,Row>();
 for(const result of results){if(result.status!=="fulfilled")continue;const reservation=reservationRoot(result.value.payload);if(reservation)reservations.set(result.value.reservationID,reservation);}
 const contexts:Record<string,BirthdayPartyContext>={};
 for(const target of targets){
  const reservation=reservations.get(target.reservationID);if(!reservation)continue;
  const rows=guestRows(reservation);const identities=rows.map(row=>({...guestIdentity(row),contactAvailable:contactAvailable(row)}));
  let targetIndex=identities.findIndex(item=>target.guestID?item.guestID===target.guestID:false);
  if(targetIndex<0)targetIndex=identities.findIndex(item=>normalizeName(item.guestName)===normalizeName(target.guestName));
  const size=reservationPartySize(reservation)??(identities.length||null);
  const companions=targetIndex>=0?identities.filter((_,index)=>index!==targetIndex):identities.filter(item=>normalizeName(item.guestName)!==normalizeName(target.guestName));
  const companionCount=size!==null?Math.max(0,size-1):companions.length||null;
  contexts[`${target.reservationID}:${target.guestID||target.guestName}`]={reservationID:target.reservationID,partySize:size,travelParty:partyLabel(size),companionCount,companions,formalGroupBooking:isFormalGroup(reservation),source:"CLOUDBEDS_RESERVATION"};
 }
 return contexts;
}
