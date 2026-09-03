const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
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

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const rows=(value:unknown):Row[]=>{if(Array.isArray(value))return value.map(rec).filter(Boolean) as Row[];const root=rec(value);if(!root)return[];if(Array.isArray(root.data))return root.data.map(rec).filter(Boolean) as Row[];const data=rec(root.data);if(data&&Array.isArray(data.reservations))return data.reservations.map(rec).filter(Boolean) as Row[];if(Array.isArray(root.reservations))return root.reservations.map(rec).filter(Boolean) as Row[];return[];};
const str=(row:Row,keys:string[])=>{for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value);}return null;};
const directNumber=(row:Row,keys:string[])=>{for(const key of keys){const value=row[key];if(typeof value==="number"&&Number.isFinite(value)&&value>=0)return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value))&&Number(value)>=0)return Number(value);}return null;};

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

function roomPartySize(reservation:Row){
 const roomRows=Array.isArray(reservation.rooms)?reservation.rooms.map(rec).filter(Boolean) as Row[]:[];
 if(!roomRows.length)return null;
 let total=0,observed=false;
 for(const room of roomRows){
  const direct=directNumber(room,["guestCount","guestsCount","numberOfGuests","totalGuests"]);
  if(direct!==null){total+=direct;observed=true;continue;}
  const adults=countValue(room.adults),children=countValue(room.children);
  if(adults!==null||children!==null){total+=(adults||0)+(children||0);observed=true;}
 }
 return observed&&total>0?Math.round(total):null;
}

export function reservationPartySize(reservation:Row):number|null{
 const direct=directNumber(reservation,["numberOfGuests","guestCount","guestsCount","totalGuests","numberGuests","occupancy"]);
 if(direct!==null&&direct>0)return Math.round(direct);
 const adults=countValue(reservation.adults),children=countValue(reservation.children);
 if(adults!==null||children!==null){const total=(adults||0)+(children||0);if(total>0)return Math.round(total);}
 const roomTotal=roomPartySize(reservation);if(roomTotal)return roomTotal;
 if(Array.isArray(reservation.guests)&&reservation.guests.length>0)return reservation.guests.length;
 return null;
}

function isFormalGroup(reservation:Row){return Boolean(str(reservation,["groupCode","groupID","groupId","allotmentBlockCode","allotmentBlockID","allotmentBlockId"]));}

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

export async function getCloudbedsTravelPartySummary():Promise<TravelPartySummary>{
 const reservations=await requestAll();const seen=new Set<string>();const unique=reservations.filter(row=>{const id=str(row,["reservationID","reservationId","id"])||JSON.stringify(row).slice(0,120);if(seen.has(id))return false;seen.add(id);return true;});
 const solo:TravelPartyBucket={reservations:0,guests:0},pair:TravelPartyBucket={reservations:0,guests:0},group:TravelPartyBucket={reservations:0,guests:0};let unknownReservations=0,knownGuests=0,formalGroupReservations=0;
 for(const reservation of unique){if(isFormalGroup(reservation))formalGroupReservations++;const size=reservationPartySize(reservation);if(!size){unknownReservations++;continue;}knownGuests+=size;const bucket=size===1?solo:size===2?pair:group;bucket.reservations++;bucket.guests+=size;}
 const knownReservations=unique.length-unknownReservations;
 return{basis:"CLOUDBEDS_RESERVATION_PARTY_SIZE",totalReservations:unique.length,knownReservations,unknownReservations,knownGuests,coveragePct:unique.length?Math.round(knownReservations/unique.length*1000)/10:100,solo,pair,group,formalGroupReservations};
}
