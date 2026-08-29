const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROPERTY_NAME="Apapacho Hostal";
const CONFIGURED_BED_CAPACITY=122;

type JsonRecord=Record<string,unknown>;

export type CloudbedsStay={
  reservationID:string;
  guestName:string;
  roomID:string|null;
  roomName:string|null;
  status:string;
  checkIn:string|null;
  checkOut:string|null;
  estimatedArrivalTime:string|null;
};

export type CloudbedsRoom={
  roomID:string;
  roomName:string;
  roomTypeID:string|null;
  roomTypeName:string|null;
  isVirtual:boolean;
  dormRoomName:string|null;
};

export type CloudbedsTodaySnapshot={
  ok:true;
  source:"cloudbeds";
  property:{id:string;name:string};
  date:string;
  asOf:string;
  counts:{arrivals:number;departures:number;inHouseGuests:number;configuredBedCapacity:number;liveRoomUnits:number;occupancyPct:number};
  arrivals:CloudbedsStay[];
  departures:CloudbedsStay[];
  inHouse:CloudbedsStay[];
  rooms:CloudbedsRoom[];
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function arr(value:unknown):unknown[]{return Array.isArray(value)?value:[]}
function str(r:JsonRecord|null,keys:string[]):string|null{if(!r)return null;for(const k of keys){const v=r[k];if(typeof v==="string"&&v.trim())return v.trim();if(typeof v==="number")return String(v)}return null}
function bool(r:JsonRecord|null,key:string){return r?.[key]===true||r?.[key]===1||r?.[key]==="1"}

function dataArray(payload:unknown):JsonRecord[]{
  if(Array.isArray(payload))return payload.map(record).filter(Boolean) as JsonRecord[];
  const root=record(payload);if(!root)return[];
  if(Array.isArray(root.data))return root.data.map(record).filter(Boolean) as JsonRecord[];
  const data=record(root.data);
  if(data){for(const key of ["reservations","guests","rooms","roomTypes","items"]){if(Array.isArray(data[key]))return arr(data[key]).map(record).filter(Boolean) as JsonRecord[]}}
  for(const key of ["reservations","guests","rooms","roomTypes","items"]){if(Array.isArray(root[key]))return arr(root[key]).map(record).filter(Boolean) as JsonRecord[]}
  return[];
}

function guestNameFrom(r:JsonRecord):string{
  const direct=str(r,["guestName","name","fullName"]);if(direct)return direct;
  const primary=record(r.guest)||record(r.primaryGuest)||record(r.guestDetails);
  const first=str(primary,["firstName","guestFirstName"])||str(r,["firstName","guestFirstName"])||"";
  const last=str(primary,["lastName","guestLastName"])||str(r,["lastName","guestLastName"])||"";
  const combined=`${first} ${last}`.trim();if(combined)return combined;
  const guests=arr(r.guests).map(record).filter(Boolean) as JsonRecord[];
  if(guests[0]){const gf=str(guests[0],["firstName","guestFirstName"])||"";const gl=str(guests[0],["lastName","guestLastName"])||"";return `${gf} ${gl}`.trim()||"Guest"}
  return "Guest";
}

function roomFromReservation(r:JsonRecord):{roomID:string|null;roomName:string|null}{
  const directID=str(r,["roomID","roomId"]),directName=str(r,["roomName","dormRoomName"]);if(directID||directName)return{roomID:directID,roomName:directName};
  const rooms=[...arr(r.rooms),...arr(r.assigned),...arr(r.assignedRooms)].map(record).filter(Boolean) as JsonRecord[];
  const first=rooms[0]||null;return{roomID:str(first,["roomID","roomId","id"]),roomName:str(first,["roomName","name","dormRoomName"])};
}

function normalizeStay(r:JsonRecord):CloudbedsStay{
  const room=roomFromReservation(r);
  return{reservationID:str(r,["reservationID","reservationId","id"])||"unknown",guestName:guestNameFrom(r),roomID:room.roomID,roomName:room.roomName,status:str(r,["status","reservationStatus","guestStatus"])||"unknown",checkIn:str(r,["startDate","checkIn","checkInDate","checkinDate"]),checkOut:str(r,["endDate","checkOut","checkOutDate","checkoutDate"]),estimatedArrivalTime:str(r,["estimatedArrivalTime","arrivalTime"])};
}

function flattenRooms(payload:unknown):CloudbedsRoom[]{
  const rows=dataArray(payload);const out:CloudbedsRoom[]=[];
  for(const row of rows){
    const nested=arr(row.rooms).map(record).filter(Boolean) as JsonRecord[];
    if(nested.length){
      const typeID=str(row,["roomTypeID","roomTypeId","id"]);const typeName=str(row,["roomTypeName","roomTypeNameShort","name"]);
      for(const room of nested){const id=str(room,["roomID","roomId","id"]);if(!id)continue;out.push({roomID:id,roomName:str(room,["roomName","name","dormRoomName"])||id,roomTypeID:str(room,["roomTypeID","roomTypeId"])||typeID,roomTypeName:str(room,["roomTypeName","roomTypeNameShort"])||typeName,isVirtual:bool(room,"isVirtual"),dormRoomName:str(room,["dormRoomName"])})}
    }else{
      const id=str(row,["roomID","roomId","id"]);if(!id)continue;out.push({roomID:id,roomName:str(row,["roomName","name","dormRoomName"])||id,roomTypeID:str(row,["roomTypeID","roomTypeId"]),roomTypeName:str(row,["roomTypeName","roomTypeNameShort"]),isVirtual:bool(row,"isVirtual"),dormRoomName:str(row,["dormRoomName"])})
    }
  }
  const seen=new Set<string>();return out.filter(x=>{if(seen.has(x.roomID))return false;seen.add(x.roomID);return true});
}

function mexicoCityDate(){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}

async function request(endpoint:string,params:Record<string,string|number|boolean|undefined>={}){
  const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");
  const url=new URL(`${API_BASE}/${endpoint}`);for(const [k,v] of Object.entries(params))if(v!==undefined)url.searchParams.set(k,String(v));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey}});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok){const r=record(payload);const message=str(r,["message","error","error_description","detail"])||`Cloudbeds ${endpoint} failed (${response.status}).`;throw new Error(message)}
    return payload;
  }finally{clearTimeout(timer)}
}

async function pagedRows(endpoint:string,params:Record<string,string|number|boolean|undefined>){
  const pageSize=100;const rows:JsonRecord[]=[];
  for(let pageNumber=1;pageNumber<=10;pageNumber++){
    const payload=await request(endpoint,{...params,pageNumber,pageSize});const page=dataArray(payload);rows.push(...page);
    if(page.length<pageSize)break;
  }
  return rows;
}

export async function getCloudbedsTodaySnapshot():Promise<CloudbedsTodaySnapshot>{
  const date=mexicoCityDate();
  const common={propertyID:PROPERTY_ID,includeGuestsDetails:true,includeAllRooms:true,datesQueryMode:"rooms"};
  const [arrivalsRows,departuresRows,inHousePayload,roomRows]=await Promise.all([
    pagedRows("getReservations",{...common,checkInFrom:date,checkInTo:date}),
    pagedRows("getReservations",{...common,checkOutFrom:date,checkOutTo:date}),
    request("getGuestsByFilter",{propertyIDs:PROPERTY_ID,status:"in_house"}),
    pagedRows("getRooms",{propertyIDs:PROPERTY_ID,includeRoomRelations:1}),
  ]);
  const arrivals=arrivalsRows.map(normalizeStay);
  const departures=departuresRows.map(normalizeStay);
  const inHouse=dataArray(inHousePayload).map(normalizeStay);
  const rooms=flattenRooms(roomRows).filter(x=>!x.isVirtual);
  const occupancyPct=Math.min(100,Math.round((inHouse.length/CONFIGURED_BED_CAPACITY)*100));
  return{ok:true,source:"cloudbeds",property:{id:PROPERTY_ID,name:PROPERTY_NAME},date,asOf:new Date().toISOString(),counts:{arrivals:arrivals.length,departures:departures.length,inHouseGuests:inHouse.length,configuredBedCapacity:CONFIGURED_BED_CAPACITY,liveRoomUnits:rooms.length,occupancyPct},arrivals,departures,inHouse,rooms};
}
