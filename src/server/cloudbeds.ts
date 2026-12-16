import {completedUnitUses} from './map-unit-use';
import {cloudbedsFetch,cloudbedsMalformedResponse} from "@/server/cloudbeds-request";
import {closedGuestCounts,cloudbedsActivity,type CloudbedsActivity} from "@/domain/cloudbeds-activity";
const API_BASE="https://api.cloudbeds.com/api/v1.3";
const V12_API_BASE="https://api.cloudbeds.com/api/v1.2";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROPERTY_NAME="Apapacho Hostal";
const CONFIGURED_BED_CAPACITY=122;

type JsonRecord=Record<string,unknown>;

export type CloudbedsAssignedUnit={roomID:string;roomName:string};
export type CloudbedsStay={
  reservationID:string;
  guestName:string;
  guestCount:number;
  guestCountEstimated:boolean;
  occupiedUnits:number;
  roomID:string|null;
  roomName:string|null;
  assignedRooms:CloudbedsAssignedUnit[];
  status:string;
  sourceStatus?:string;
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

export type CloudbedsHousekeepingUnit={
  roomID:string;
  roomName:string;
  roomTypeID:string|null;
  roomTypeName:string|null;
  roomOccupied:boolean;
  sourceRoomOccupied?:boolean;
  roomCondition:string;
  roomBlocked:boolean;
  blockKnown?:boolean;
  doNotDisturb:boolean;
  refusedService:boolean;
  vacantPickup:boolean;
  occupancyState?:"OCCUPIED"|"VACANT"|"INCOMPLETE";
  occupancyBasis?:"CURRENT_IN_HOUSE"|"CONFIRMED_CHECKOUT"|"HOUSEKEEPING"|"CONTRADICTORY";
  currentGuestName?:string|null;
};

type CloudbedsDashboard={
  roomsOccupied:number;
  percentageOccupied:number;
  arrivals:number;
  departures:number;
  inHouse:number;
};

export type CloudbedsTodaySnapshot={
  unfinishedReleases?:import("./unfinished-releases").UnfinishedReleases|null;
  mapUseHistory?:import('./map-unit-use').MapUseHistory;
  completedMapUses?:Record<string,import('./map-unit-use').UnitUse>;
  lastOccupiedAt?:Record<string,string>;
  turnoverDay?:import("./turnover-observations").TurnoverDay;
  ok:true;
  source:"cloudbeds"|"SYNTHETIC_PREVIEW";
  property:{id:string;name:string};
  date:string;
  asOf:string;
  activity?:CloudbedsActivity;
  counts:{
    arrivals:number;
    departures:number;
    arrivalUnits:number;
    pendingArrivalUnits:number;
    departureUnits:number;
    pendingDepartureUnits:number;
    inHouseReservations:number;
    inHouseGuests:number;
    occupiedUnits:number;
    availableUnits:number;
    bookedUnits:number;
    configuredBedCapacity:number;
    liveRoomUnits:number;
    occupancyPct:number;
    occupancyEstimated:boolean;
    housekeepingAvailable:boolean;
    dirtyUnits:number;
    vacantDirtyUnits:number;
  };
  arrivals:CloudbedsStay[];
  departures:CloudbedsStay[];
  inHouse:CloudbedsStay[];
  rooms:CloudbedsRoom[];
  housekeeping:CloudbedsHousekeepingUnit[];
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function arr(value:unknown):unknown[]{return Array.isArray(value)?value:[]}
function str(r:JsonRecord|null,keys:string[]):string|null{if(!r)return null;for(const k of keys){const v=r[k];if(typeof v==="string"&&v.trim())return v.trim();if(typeof v==="number")return String(v)}return null}
function num(r:JsonRecord|null,keys:string[]):number|null{if(!r)return null;for(const k of keys){const v=r[k];if(typeof v==="number"&&Number.isFinite(v))return v;if(typeof v==="string"&&v.trim()!==""&&Number.isFinite(Number(v)))return Number(v)}return null}
function flag(r:JsonRecord|null,keys:string[]):boolean{if(!r)return false;for(const k of keys){const v=r[k];if(v===true||v===1||v==="1"||v==="true")return true}return false}

function dataArray(payload:unknown):JsonRecord[]{
  if(Array.isArray(payload))return payload.map(record).filter(Boolean) as JsonRecord[];
  const root=record(payload);if(!root)return[];
  if(Array.isArray(root.data))return root.data.map(record).filter(Boolean) as JsonRecord[];
  const data=record(root.data);
  if(data){for(const key of ["reservations","guests","rooms","roomTypes","items","housekeeping"]){if(Array.isArray(data[key]))return arr(data[key]).map(record).filter(Boolean) as JsonRecord[]}}
  for(const key of ["reservations","guests","rooms","roomTypes","items","housekeeping"]){if(Array.isArray(root[key]))return arr(root[key]).map(record).filter(Boolean) as JsonRecord[]}
  return[];
}

function normalizeDashboard(payload:unknown):CloudbedsDashboard|null{
  const root=record(payload);const data=record(root?.data)??root;if(!data)return null;
  const roomsOccupied=num(data,["roomsOccupied"]);const percentageOccupied=num(data,["percentageOccupied"]);
  if(roomsOccupied===null||percentageOccupied===null)return null;
  return{roomsOccupied,percentageOccupied,arrivals:num(data,["arrivals"])??0,departures:num(data,["departures"])??0,inHouse:num(data,["inHouse"])??0};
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

function reservationGuestCount(r:JsonRecord):{count:number;estimated:boolean}{
  const explicit=num(r,["numberOfGuests","guestCount","guestsCount","totalGuests"]);
  if(explicit!==null&&explicit>0)return{count:Math.max(1,Math.round(explicit)),estimated:false};
  const adults=num(r,["adults","adultCount","numberOfAdults"]);const children=num(r,["children","childrenCount","numberOfChildren"]);
  if(adults!==null||children!==null){const total=(adults||0)+(children||0);if(total>0)return{count:Math.max(1,Math.round(total)),estimated:false}}
  const guests=arr(r.guests).map(record).filter(Boolean) as JsonRecord[];
  if(guests.length)return{count:guests.length,estimated:false};
  return{count:1,estimated:true};
}

function reservationUnits(r:JsonRecord):CloudbedsAssignedUnit[]{
  const directID=str(r,["roomID","roomId"]);const directName=str(r,["roomName","dormRoomName"]);
  const rows=[...arr(r.assigned),...arr(r.assignedRooms),...arr(r.rooms)].map(record).filter(Boolean) as JsonRecord[];
  const units:CloudbedsAssignedUnit[]=[];
  for(const row of rows){const roomID=str(row,["roomID","roomId","id"]);if(!roomID)continue;units.push({roomID,roomName:str(row,["roomName","name","dormRoomName","roomTypeName"])||roomID})}
  if(!units.length&&directID)units.push({roomID:directID,roomName:directName||directID});
  const seen=new Set<string>();return units.filter(unit=>{if(seen.has(unit.roomID))return false;seen.add(unit.roomID);return true});
}

function reservationUnitCount(r:JsonRecord):number{
  const assignedUnits=reservationUnits(r);if(assignedUnits.length)return assignedUnits.length;
  const unassigned=arr(r.unassigned).map(record).filter(Boolean) as JsonRecord[];
  if(unassigned.length)return unassigned.length;
  return 0;
}

function normalizeStay(r:JsonRecord):CloudbedsStay{
  const assignedRooms=reservationUnits(r);const room=assignedRooms[0]??null;const guests=reservationGuestCount(r);
  return{reservationID:str(r,["reservationID","reservationId","id"])||"unknown",guestName:guestNameFrom(r),guestCount:guests.count,guestCountEstimated:guests.estimated,occupiedUnits:reservationUnitCount(r),roomID:room?.roomID??null,roomName:room?.roomName??null,assignedRooms,status:str(r,["status","reservationStatus","guestStatus"])||"unknown",checkIn:str(r,["startDate","checkIn","checkInDate","checkinDate"]),checkOut:str(r,["endDate","checkOut","checkOutDate","checkoutDate"]),estimatedArrivalTime:str(r,["estimatedArrivalTime","arrivalTime"])};
}

function flattenRooms(payload:unknown):CloudbedsRoom[]{
  const rows=dataArray(payload);const out:CloudbedsRoom[]=[];
  for(const row of rows){
    const nested=arr(row.rooms).map(record).filter(Boolean) as JsonRecord[];
    if(nested.length){
      const typeID=str(row,["roomTypeID","roomTypeId","id"]);const typeName=str(row,["roomTypeName","roomTypeNameShort","name"]);
      for(const room of nested){const id=str(room,["roomID","roomId","id"]);if(!id)continue;out.push({roomID:id,roomName:str(room,["roomName","name","dormRoomName"])||id,roomTypeID:str(room,["roomTypeID","roomTypeId"])||typeID,roomTypeName:str(room,["roomTypeName","roomTypeNameShort"])||typeName,isVirtual:flag(room,["isVirtual"]),dormRoomName:str(room,["dormRoomName"])})}
    }else{
      const id=str(row,["roomID","roomId","id"]);if(!id)continue;out.push({roomID:id,roomName:str(row,["roomName","name","dormRoomName"])||id,roomTypeID:str(row,["roomTypeID","roomTypeId"]),roomTypeName:str(row,["roomTypeName","roomTypeNameShort"]),isVirtual:flag(row,["isVirtual"]),dormRoomName:str(row,["dormRoomName"])})
    }
  }
  const seen=new Set<string>();return out.filter(x=>{if(seen.has(x.roomID))return false;seen.add(x.roomID);return true});
}

function normalizeHousekeeping(payload:unknown):CloudbedsHousekeepingUnit[]{
  return dataArray(payload).map(row=>({
    roomID:str(row,["roomID","roomId","id"])||"unknown",
    roomName:str(row,["roomName","name"])||"Unknown unit",
    roomTypeID:str(row,["roomTypeID","roomTypeId"]),
    roomTypeName:str(row,["roomTypeName","roomTypeNameShort"]),
    roomOccupied:flag(row,["roomOccupied","occupied"]),
    roomCondition:(str(row,["roomCondition","condition","status"])||"unknown").toLowerCase(),
    roomBlocked:flag(row,["roomBlocked","blocked"]),
    blockKnown:/^(true|false|1|0)$/.test(String(row.roomBlocked??row.blocked??'')),
    doNotDisturb:flag(row,["doNotDisturb"]),
    refusedService:flag(row,["refusedService"]),
    vacantPickup:flag(row,["vacantPickup"]),
  })).filter(x=>x.roomID!=="unknown");
}

function mexicoCityDate(){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}

async function request(endpoint:string,params:Record<string,string|number|boolean|undefined>={},base=API_BASE){
  const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");
  const url=new URL(`${base}/${endpoint}`);for(const [k,v] of Object.entries(params))if(v!==undefined)url.searchParams.set(k,String(v));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await cloudbedsFetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey}});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{throw cloudbedsMalformedResponse(`Cloudbeds ${endpoint} returned malformed JSON.`)}
    if(!response.ok){const r=record(payload);const message=str(r,["message","error","error_description","detail"])||`Cloudbeds ${endpoint} failed (${response.status}).`;throw new Error(message)}
    return payload;
  }finally{clearTimeout(timer)}
}

async function pagedRows(endpoint:string,params:Record<string,string|number|boolean|undefined>){
  const pageSize=100;const rows:JsonRecord[]=[];
  for(let pageNumber=1;pageNumber<=10;pageNumber++){
    const payload=await request(endpoint,{...params,pageNumber,pageSize});const root=record(payload);if(!root||root.success===false||!Array.isArray(root.data)||root.data.some(value=>!record(value)))throw cloudbedsMalformedResponse("Cloudbeds reservation population is incomplete.");const page=dataArray(payload);rows.push(...page);
    if(page.length<pageSize)return rows;
  }
  throw cloudbedsMalformedResponse("Cloudbeds reservation pagination did not complete.");
}

// Guest Care requests one checkout day explicitly. Never expose the raw reservation.
export function validGuestCheckoutDay(day:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(day)&&day<=mexicoCityDate()&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
}
export async function guestCareDepartures(day:string){
 if(!validGuestCheckoutDay(day))throw Error("Choose a valid checkout date through today in Mexico City.");
 const rows=await pagedRows("getReservations",{propertyID:PROPERTY_ID,includeGuestsDetails:false,includeAllRooms:true,datesQueryMode:"rooms",checkOutFrom:day,checkOutTo:day});
 const confirmed=new Map<string,{reservationID:string;guestName:string;checkOut:string;checkIn:string}>();
 const uncertain=new Set<string>();
 for(const row of rows){
  const stay=normalizeStay(row),{guestName,reservationID}=stay,checkIn=stay.checkIn?.slice(0,10);
  const property=str(row,["propertyID","propertyId"]);
  const prior=confirmed.get(reservationID);
  if((property&&property!==PROPERTY_ID)||reservationID==="unknown"||!guestName||guestName==="Guest"||
     !["checked_out","checkedout"].includes(stay.status.trim().toLowerCase().replace(/[ -]/g,"_"))||
     stay.checkOut?.slice(0,10)!==day||!checkIn||!validGuestCheckoutDay(checkIn)||checkIn>day||
     prior&&(prior.guestName!==guestName||prior.checkIn!==checkIn)){
   uncertain.add(reservationID);continue;
  }
  confirmed.set(reservationID,{reservationID,guestName,checkOut:day,checkIn});
 }
 return [...confirmed.values()].filter(stay=>!uncertain.has(stay.reservationID)).sort((a,b)=>a.guestName.localeCompare(b.guestName));
}

/** Use room dates, including stays that have already checked out since midnight. */
export async function readClosedGuestCounts(date:string){
 if(!validGuestCheckoutDay(date)||date>=mexicoCityDate())throw Error('Completed calendar date required.');
 const rows=await pagedRows("getReservations",{propertyID:PROPERTY_ID,includeGuestsDetails:false,includeAllRooms:true,datesQueryMode:"rooms",checkInTo:date,checkOutFrom:date});
 if(rows.some(row=>{const id=str(row,["propertyID","propertyId"]);return id&&id!==PROPERTY_ID}))throw Error("Unexpected property in completed stays.");
 return {date,propertyId:PROPERTY_ID,...closedGuestCounts(date,rows)};
}

export async function readCompletedMapUses(from:string,to:string){
  const rows=await pagedRows("getReservations",{propertyID:PROPERTY_ID,includeGuestsDetails:false,includeAllRooms:true,datesQueryMode:"rooms",checkOutFrom:from,checkOutTo:to});
  return completedUnitUses(rows,from,to);
}

async function pagedRooms(params:Record<string,string|number|boolean|undefined>){
  const pageSize=100;const out:CloudbedsRoom[]=[];const seen=new Set<string>();
  for(let pageNumber=1;pageNumber<=10;pageNumber++){
    const payload=await request("getRooms",{...params,pageNumber,pageSize});const page=flattenRooms(payload);let added=0;
    for(const room of page){if(seen.has(room.roomID))continue;seen.add(room.roomID);out.push(room);added++}
    if(page.length===0||added===0)break;
  }
  return out;
}

function operationalReservation(stay:CloudbedsStay){return !["canceled","cancelled","no_show"].includes(stay.status.toLowerCase())}
function reservationDateOnly(value:string|null){return value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null}
export function isCurrentInHouseStay(stay:CloudbedsStay,date:string){
  const status=stay.status.toLowerCase().replaceAll("-","_").replaceAll(" ","_");
  if(!["checked_in","in_house","inhouse"].includes(status))return false;
  const checkIn=reservationDateOnly(stay.checkIn),checkOut=reservationDateOnly(stay.checkOut);
  if(checkIn&&checkIn>date)return false;
  if(checkOut&&checkOut<date)return false;
  return true;
}
function sumUnits(rows:CloudbedsStay[]){return rows.reduce((sum,x)=>sum+Math.max(1,x.occupiedUnits||1),0)}

export async function getCloudbedsTodaySnapshot():Promise<CloudbedsTodaySnapshot>{
  const date=mexicoCityDate();
  const common={propertyID:PROPERTY_ID,includeGuestsDetails:true,includeAllRooms:true,datesQueryMode:"rooms"};
  const housekeepingPromise=request("getHousekeepingStatus",{propertyID:PROPERTY_ID,pageSize:5000},V12_API_BASE).then(normalizeHousekeeping).catch(()=>null);
  const dashboardPromise=request("getDashboard",{propertyID:PROPERTY_ID,date},V12_API_BASE).then(normalizeDashboard).catch(()=>null);
  const yesterday=new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
  const [arrivalsRows,departuresRows,inHouseRows,rooms,housekeepingResult,dashboard,lateReservations]=await Promise.all([
    pagedRows("getReservations",{...common,checkInFrom:date,checkInTo:date}),
    pagedRows("getReservations",{...common,checkOutFrom:date,checkOutTo:date}),
    pagedRows("getReservations",{...common,status:"checked_in"}),
    pagedRooms({propertyIDs:PROPERTY_ID,includeRoomRelations:1}),
    housekeepingPromise,
    dashboardPromise,
    pagedRows("getReservations",{...common,includeGuestsDetails:false,status:"confirmed",checkInTo:yesterday,checkOutFrom:date}).catch(()=>null),
  ]);
  const arrivals=arrivalsRows.map(normalizeStay).filter(operationalReservation);
  const departures=departuresRows.map(normalizeStay).filter(operationalReservation);
  const inHouse=inHouseRows.map(normalizeStay).filter(stay=>operationalReservation(stay)&&isCurrentInHouseStay(stay,date));
  const physicalRooms=rooms.filter(x=>!x.isVirtual);
  const housekeeping=housekeepingResult??[];
  const housekeepingAvailable=housekeepingResult!==null&&housekeeping.length>0;

  const arrivalUnits=sumUnits(arrivals);
  const pendingArrivalUnits=sumUnits(arrivals.filter(x=>!["checked_in","checked_out"].includes(x.status.toLowerCase())));
  const departureUnits=sumUnits(departures);
  const pendingDepartureUnits=sumUnits(departures.filter(x=>x.status.toLowerCase()==="checked_in"));
  const inHouseGuests=inHouse.reduce((sum,x)=>sum+x.guestCount,0);
  const reservationAssignedUnits=inHouse.reduce((sum,x)=>sum+Math.max(1,x.occupiedUnits||1),0);
  const occupiedUnits=housekeepingAvailable?housekeeping.filter(x=>x.roomOccupied).length:reservationAssignedUnits;
  const availableUnits=physicalRooms.length;
  const fallbackBookedUnits=Math.max(0,Math.min(availableUnits,occupiedUnits+pendingArrivalUnits-pendingDepartureUnits));
  const bookedUnits=dashboard?Math.max(0,Math.min(availableUnits,Math.round(dashboard.roomsOccupied))):fallbackBookedUnits;
  const occupancyEstimated=dashboard===null;
  const occupancyPct=dashboard?Math.round(dashboard.percentageOccupied*100)/100:(availableUnits?Math.round((bookedUnits/availableUnits)*10000)/100:0);
  const dirtyUnits=housekeeping.filter(x=>x.roomCondition==="dirty").length;
  const vacantDirtyUnits=housekeeping.filter(x=>!x.roomOccupied&&x.roomCondition==="dirty").length;

  let completedMapUses:Record<string,import('./map-unit-use').UnitUse>|undefined;
  try{completedMapUses=completedUnitUses([...departuresRows,...arrivalsRows,...inHouseRows],'0001-01-01',date);}catch{/* Unresolved segments cannot support a prior inspection. */}
  return{ok:true,source:"cloudbeds",completedMapUses,property:{id:PROPERTY_ID,name:PROPERTY_NAME},date,asOf:new Date().toISOString(),activity:cloudbedsActivity(date,arrivalsRows,departuresRows,inHouseRows,lateReservations),counts:{arrivals:arrivals.length,departures:departures.length,arrivalUnits,pendingArrivalUnits,departureUnits,pendingDepartureUnits,inHouseReservations:inHouse.length,inHouseGuests,occupiedUnits,availableUnits,bookedUnits,configuredBedCapacity:CONFIGURED_BED_CAPACITY,liveRoomUnits:physicalRooms.length,occupancyPct,occupancyEstimated,housekeepingAvailable,dirtyUnits,vacantDirtyUnits},arrivals,departures,inHouse,rooms:physicalRooms,housekeeping};
}

