import {evaluateCapacitySignals,type CapacityReservationDemand,type CapacityRoomType,type CapacitySignal} from "@/domain/capacity-exception";
import {liveSourceRefreshAllowed,retainedLiveValue} from './live-source-policy';
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {releaseSharedRefreshLease,tryAcquireSharedRefreshLease,waitForSharedSnapshot} from "@/server/shared-refresh-lease";

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROPERTY_NAME="Apapacho Hostal";
const HORIZON_DAYS=365;
const FRESH_MS=60_000;
const SNAPSHOT_SCOPE="cloudbeds-capacity-snapshot-v1";
const DAY_MS=86_400_000;
type Row=Record<string,unknown>;
type CatalogUnit={roomID:string;roomName:string;roomTypeID:string|null;roomTypeName:string|null;isVirtual:boolean;};

export type CloudbedsCapacitySnapshot={
 ok:true;
 source:"cloudbeds";
 freshness:"LIVE"|"STALE";
 status:"LIVE"|"PARTIAL"|"STALE";
 property:{id:string;name:string};
 date:string;
 horizonEnd:string;
 asOf:string;
 coverage:{physicalCapacity:number;physicalUnitsWithExactCategory:number;unknownPhysicalCategoryUnits:number;reservations:number;exactUnitCountReservations:number;unknownUnitCountReservations:number;unknownReservationCategoryUnits:number;daysScanned:number;};
 signals:CapacitySignal[];
 counts:{confirmedOverbookings:number;capacityRisks:number;confirmedDates:number;riskDates:number;};
 sourceRule:string;
 mutationBoundary:string;
 warning?:string;
};

type StoredCapacitySnapshot={version:1;snapshot:CloudbedsCapacitySnapshot};
const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const arr=(value:unknown)=>Array.isArray(value)?value:[];
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value)}return null};
const num=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value)}return null};
const flag=(row:Row|null,keys:string[])=>{if(!row)return false;for(const key of keys){const value=row[key];if(value===true||value===1||value==="1"||value==="true")return true}return false};
const localDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const plusDays=(date:string,days:number)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*DAY_MS).toISOString().slice(0,10);
const dateOnly=(value:string|null)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;
const activeStatus=(status:string)=>!["canceled","cancelled","no_show","checked_out"].includes(status.toLowerCase().replaceAll("-","_").replaceAll(" ","_"));

function dataRows(payload:unknown):Row[]{
 if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];
 const root=rec(payload);if(!root)return[];if(Array.isArray(root.data))return root.data.map(rec).filter(Boolean) as Row[];
 const data=rec(root.data);if(data){for(const key of ["reservations","rooms","roomTypes","items","results"]){if(Array.isArray(data[key]))return arr(data[key]).map(rec).filter(Boolean) as Row[]}}
 for(const key of ["reservations","rooms","roomTypes","items","results"]){if(Array.isArray(root[key]))return arr(root[key]).map(rec).filter(Boolean) as Row[]}
 return[];
}

async function request(endpoint:string,params:Record<string,string|number|boolean|undefined>={}){
 const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");
 const url=new URL(`${API_BASE}/${endpoint}`);url.searchParams.set("propertyID",PROPERTY_ID);for(const [key,value] of Object.entries(params))if(value!==undefined)url.searchParams.set(key,String(value));
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15_000);
 try{const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey}});const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}if(!response.ok){const row=rec(payload);throw new Error(str(row,["message","error","error_description","detail"])||`Cloudbeds ${endpoint} failed (${response.status}).`)}return payload;}finally{clearTimeout(timer)}
}
async function paged(endpoint:string,params:Record<string,string|number|boolean|undefined>){const out:Row[]=[];for(let pageNumber=1;pageNumber<=20;pageNumber++){const page=dataRows(await request(endpoint,{...params,pageNumber,pageSize:100}));out.push(...page);if(page.length<100)break;}return out;}

function flattenCatalog(rows:Row[]):CatalogUnit[]{
 const out:CatalogUnit[]=[];
 for(const row of rows){
  const nested=arr(row.rooms).map(rec).filter(Boolean) as Row[],parentTypeID=str(row,["roomTypeID","roomTypeId","id"]),parentTypeName=str(row,["roomTypeName","roomTypeNameShort","name"]);
  if(nested.length){for(const room of nested){const roomID=str(room,["roomID","roomId","id"]);if(!roomID)continue;out.push({roomID,roomName:str(room,["roomName","name","dormRoomName"])||roomID,roomTypeID:str(room,["roomTypeID","roomTypeId"])||parentTypeID,roomTypeName:str(room,["roomTypeName","roomTypeNameShort"])||parentTypeName,isVirtual:flag(room,["isVirtual"])})}}
  else{const roomID=str(row,["roomID","roomId","id"]);if(!roomID)continue;out.push({roomID,roomName:str(row,["roomName","name","dormRoomName"])||roomID,roomTypeID:str(row,["roomTypeID","roomTypeId"]),roomTypeName:str(row,["roomTypeName","roomTypeNameShort"]),isVirtual:flag(row,["isVirtual"])})}
 }
 const seen=new Set<string>();return out.filter(unit=>!unit.isVirtual&&!seen.has(unit.roomID)&&Boolean(seen.add(unit.roomID)));
}
async function catalog(){return flattenCatalog(await paged("getRooms",{propertyIDs:PROPERTY_ID,includeRoomRelations:1}));}

function guestName(row:Row){const direct=str(row,["guestName","name","fullName"]);if(direct)return direct;const guest=rec(row.guest)||rec(row.primaryGuest)||rec(row.guestDetails),first=str(guest,["firstName","guestFirstName"])||str(row,["firstName","guestFirstName"])||"",last=str(guest,["lastName","guestLastName"])||str(row,["lastName","guestLastName"])||"";return `${first} ${last}`.trim()||"Guest";}
function guestCount(row:Row){const explicit=num(row,["numberOfGuests","guestCount","guestsCount","totalGuests"]);if(explicit!==null&&explicit>0)return Math.max(1,Math.round(explicit));const adults=num(row,["adults","adultCount","numberOfAdults"]),children=num(row,["children","childrenCount","numberOfChildren"]);if(adults!==null||children!==null)return Math.max(1,Math.round((adults||0)+(children||0)));const guests=arr(row.guests);return Math.max(1,guests.length||1);}
function groupPush(groups:Map<string,{roomTypeID:string;roomTypeName:string;units:number}>,roomTypeID:string,roomTypeName:string,units:number){const current=groups.get(roomTypeID);groups.set(roomTypeID,{roomTypeID,roomTypeName:current?.roomTypeName||roomTypeName,units:(current?.units||0)+units});}

function normalizeReservation(row:Row,roomById:Map<string,CatalogUnit>,roomTypeNames:Map<string,string>):CapacityReservationDemand|null{
 const reservationID=str(row,["reservationID","reservationId","id"]),status=str(row,["status","reservationStatus","guestStatus"])||"unknown";if(!reservationID||!activeStatus(status))return null;
 const checkIn=dateOnly(str(row,["startDate","checkIn","checkInDate","checkinDate"])),checkOut=dateOnly(str(row,["endDate","checkOut","checkOutDate","checkoutDate"]));if(!checkIn||!checkOut||checkOut<=checkIn)return null;
 const groups=new Map<string,{roomTypeID:string;roomTypeName:string;units:number}>();let observedUnits=0,unknownObservedUnits=0;
 const assignedRows=[...arr(row.assigned),...arr(row.assignedRooms),...arr(row.rooms)].map(rec).filter(Boolean) as Row[];const seenRooms=new Set<string>(),looseAssigned:Row[]=[];
 for(const assigned of assignedRows){const roomID=str(assigned,["roomID","roomId"]);if(roomID){if(seenRooms.has(roomID))continue;seenRooms.add(roomID);observedUnits++;const unit=roomById.get(roomID);if(unit?.roomTypeID)groupPush(groups,unit.roomTypeID,unit.roomTypeName||roomTypeNames.get(unit.roomTypeID)||unit.roomTypeID,1);else unknownObservedUnits++;}else looseAssigned.push(assigned)}
 for(const assigned of looseAssigned){const typeID=str(assigned,["roomTypeID","roomTypeId","id"]);observedUnits++;if(typeID&&roomTypeNames.has(typeID))groupPush(groups,typeID,str(assigned,["roomTypeName","roomTypeNameShort","name"])||roomTypeNames.get(typeID)||typeID,1);else unknownObservedUnits++;}
 const unassigned=arr(row.unassigned).map(rec).filter(Boolean) as Row[];
 for(const item of unassigned){const count=Math.max(1,Math.round(num(item,["quantity","roomCount","rooms","units","count"])||1)),typeID=str(item,["roomTypeID","roomTypeId","id"]);observedUnits+=count;if(typeID&&roomTypeNames.has(typeID))groupPush(groups,typeID,str(item,["roomTypeName","roomTypeNameShort","name","dormRoomName"])||roomTypeNames.get(typeID)||typeID,count);else unknownObservedUnits+=count;}
 const explicitUnitCount=num(row,["numberOfRooms","roomCount","roomsCount","occupiedUnits","units"]);let unitCountExact=observedUnits>0,minUnits=observedUnits,maxUnits=observedUnits;
 if(!observedUnits){
  const directRoomID=str(row,["roomID","roomId"]),directTypeID=str(row,["roomTypeID","roomTypeId"]),explicit=explicitUnitCount!==null&&explicitUnitCount>0?Math.max(1,Math.round(explicitUnitCount)):null;
  if(explicit){minUnits=explicit;maxUnits=explicit;unitCountExact=true;if(directTypeID&&roomTypeNames.has(directTypeID))groupPush(groups,directTypeID,roomTypeNames.get(directTypeID)||directTypeID,explicit);else if(directRoomID&&roomById.get(directRoomID)?.roomTypeID){const unit=roomById.get(directRoomID)!;groupPush(groups,unit.roomTypeID!,unit.roomTypeName||unit.roomTypeID!,explicit)}else unknownObservedUnits=explicit;}
  else{minUnits=1;maxUnits=guestCount(row);unitCountExact=false;if(directRoomID&&roomById.get(directRoomID)?.roomTypeID){const unit=roomById.get(directRoomID)!;groupPush(groups,unit.roomTypeID!,unit.roomTypeName||unit.roomTypeID!,1)}else if(directTypeID&&roomTypeNames.has(directTypeID))groupPush(groups,directTypeID,roomTypeNames.get(directTypeID)||directTypeID,1);else unknownObservedUnits=1;}
 }else if(explicitUnitCount!==null&&explicitUnitCount>observedUnits){
  // Cloudbeds explicitly says more units exist than were represented in the assignment rows.
  const explicit=Math.max(observedUnits,Math.round(explicitUnitCount));minUnits=explicit;maxUnits=explicit;unitCountExact=true;unknownObservedUnits+=explicit-observedUnits;
 }
 const knownMin=[...groups.values()].reduce((sum,group)=>sum+group.units,0),unknownCategoryUnits=Math.max(unknownObservedUnits,minUnits-knownMin),unknownCategoryMaxUnits=Math.max(unknownCategoryUnits,maxUnits-knownMin);
 return{reservationID,guestName:guestName(row),checkIn,checkOut,units:Math.max(1,minUnits),maxUnits:Math.max(1,maxUnits),unitCountExact,roomTypes:[...groups.values()].sort((a,b)=>a.roomTypeName.localeCompare(b.roomTypeName)),unknownCategoryUnits,unknownCategoryMaxUnits};
}

async function reservations(from:string,to:string,catalogRows:CatalogUnit[]){
 const roomById=new Map(catalogRows.map(unit=>[unit.roomID,unit])),roomTypeNames=new Map<string,string>();for(const unit of catalogRows)if(unit.roomTypeID&&!roomTypeNames.has(unit.roomTypeID))roomTypeNames.set(unit.roomTypeID,unit.roomTypeName||unit.roomTypeID);
 const common={includeGuestsDetails:true,includeAllRooms:true,datesQueryMode:"rooms"};const [current,future]=await Promise.all([paged("getReservations",{...common,status:"checked_in"}),paged("getReservations",{...common,checkInFrom:from,checkInTo:to})]);
 const byReservation=new Map<string,CapacityReservationDemand>();
 for(const row of [...current,...future]){const normalized=normalizeReservation(row,roomById,roomTypeNames);if(!normalized||normalized.checkOut<=from||normalized.checkIn>to)continue;const existing=byReservation.get(normalized.reservationID);if(!existing){byReservation.set(normalized.reservationID,normalized);continue}const quality=(value:CapacityReservationDemand)=>(value.unitCountExact?1000:0)+(value.units===value.maxUnits?100:0)-value.unknownCategoryMaxUnits;if(quality(normalized)>quality(existing))byReservation.set(normalized.reservationID,normalized);}
 return[...byReservation.values()];
}

function roomTypeCapacity(catalogRows:CatalogUnit[]){const byId=new Map<string,CapacityRoomType>();let unknownPhysicalCategoryUnits=0;for(const unit of catalogRows){if(!unit.roomTypeID){unknownPhysicalCategoryUnits++;continue}const current=byId.get(unit.roomTypeID);byId.set(unit.roomTypeID,{roomTypeID:unit.roomTypeID,roomTypeName:current?.roomTypeName||unit.roomTypeName||unit.roomTypeID,capacity:(current?.capacity||0)+1});}return{roomTypes:[...byId.values()].sort((a,b)=>a.roomTypeName.localeCompare(b.roomTypeName)),unknownPhysicalCategoryUnits};}

function asStored(value:unknown):StoredCapacitySnapshot|null{if(!value||typeof value!=="object"||Array.isArray(value))return null;const row=value as Partial<StoredCapacitySnapshot>;return row.version===1&&row.snapshot?.ok===true&&row.snapshot.source==="cloudbeds"?row as StoredCapacitySnapshot:null;}
function cachedSnapshot(value:unknown){return asStored(value)?.snapshot||null;}
function stale(snapshot:CloudbedsCapacitySnapshot,warning:string):CloudbedsCapacitySnapshot{return{...snapshot,freshness:"STALE",status:"STALE",warning};}

async function readLiveCapacity():Promise<CloudbedsCapacitySnapshot>{
 const date=localDate(),horizonEnd=plusDays(date,HORIZON_DAYS),catalogRows=await catalog();if(!catalogRows.length)throw new Error("Cloudbeds returned no physical room catalog; capacity cannot be verified.");
 const demand=await reservations(date,horizonEnd,catalogRows),types=roomTypeCapacity(catalogRows),evaluation=evaluateCapacitySignals({from:date,to:horizonEnd,physicalCapacity:catalogRows.length,unknownPhysicalCategoryUnits:types.unknownPhysicalCategoryUnits,roomTypes:types.roomTypes,reservations:demand});
 const unknownUnitCountReservations=demand.filter(row=>!row.unitCountExact).length,unknownReservationCategoryUnits=demand.reduce((sum,row)=>sum+row.unknownCategoryUnits,0),partial=types.unknownPhysicalCategoryUnits>0||unknownUnitCountReservations>0||demand.some(row=>row.unknownCategoryMaxUnits>0);
 return{ok:true,source:"cloudbeds",freshness:"LIVE",status:partial?"PARTIAL":"LIVE",property:{id:PROPERTY_ID,name:PROPERTY_NAME},date,horizonEnd,asOf:new Date().toISOString(),coverage:{physicalCapacity:catalogRows.length,physicalUnitsWithExactCategory:catalogRows.length-types.unknownPhysicalCategoryUnits,unknownPhysicalCategoryUnits:types.unknownPhysicalCategoryUnits,reservations:demand.length,exactUnitCountReservations:demand.length-unknownUnitCountReservations,unknownUnitCountReservations,unknownReservationCategoryUnits,daysScanned:evaluation.datesScanned},signals:evaluation.signals,counts:{confirmedOverbookings:evaluation.signals.filter(row=>row.state==="CONFIRMED_OVERBOOKING").length,capacityRisks:evaluation.signals.filter(row=>row.state==="CAPACITY_RISK").length,confirmedDates:evaluation.confirmedDates,riskDates:evaluation.riskDates},sourceRule:"Confirmed overbooking uses minimum provable Cloudbeds accommodation-unit demand versus the physical Cloudbeds room catalog. Uncertainty is downgraded to capacity risk.",mutationBoundary:"READ ONLY · House OS never cancels, moves, refunds, charges or changes Cloudbeds inventory from this control."};
}

export async function getCloudbedsCapacitySnapshot(options:{force?:boolean}={}):Promise<CloudbedsCapacitySnapshot>{
 if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID)){
  const cached=cachedSnapshot((await getSharedDocument(SNAPSHOT_SCOPE))?.state);
  if(cached?.property.id!==PROPERTY_ID)throw new Error('Saved capacity property is unavailable.');
  return retainedLiveValue(cached,'Cloudbeds capacity');
 }
 const document=await getSharedDocument(SNAPSHOT_SCOPE),cached=cachedSnapshot(document?.state);if(process.env.HOUSEOS_E2E==="1"&&cached?.sourceRule==="E2E isolated canonical capacity fixture")return cached;if(!options.force&&cached&&Date.now()-Date.parse(cached.asOf)<FRESH_MS)return cached;
 const lease=await tryAcquireSharedRefreshLease("cloudbeds-capacity",45_000);
 if(!lease.acquired){const refreshed=await waitForSharedSnapshot(SNAPSHOT_SCOPE,cachedSnapshot,3_000);if(refreshed&&(!cached||Date.parse(refreshed.asOf)>=Date.parse(cached.asOf)))return refreshed;if(cached)return stale(cached,"Another House OS process is refreshing Cloudbeds capacity; showing the last verified snapshot until the refresh completes.");}
 try{
  const snapshot=await readLiveCapacity();const current=await getSharedDocument(SNAPSHOT_SCOPE),saved=await saveSharedDocument(SNAPSHOT_SCOPE,{version:1,snapshot},current?.revision||0,"SYSTEM · Cloudbeds capacity control");if(saved.ok)return snapshot;const concurrent=cachedSnapshot((await getSharedDocument(SNAPSHOT_SCOPE))?.state);return concurrent||snapshot;
 }catch(error){if(cached)return stale(cached,error instanceof Error?error.message:"Cloudbeds capacity refresh failed; showing the last verified snapshot.");throw error}
 finally{await releaseSharedRefreshLease(lease)}
}

export const capacitySnapshotScope=()=>SNAPSHOT_SCOPE;
export const capacityHorizonDays=()=>HORIZON_DAYS;
