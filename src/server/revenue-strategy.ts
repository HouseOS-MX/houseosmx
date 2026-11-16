import type {RevenueSavedInputs} from './revenue-saved-inputs';
import {cloudbedsFetch} from './cloudbeds-request';
import type {CalendarEvent,StandardTemplateDefinition,ToolsState} from "@/domain/tools";
import {evaluateRevenueStrategy,revenueStrategyErrors,type RevenueDormTier,type RevenueInventoryDay,type RevenueManagedEvent,type RevenueReservation,type RevenueSeason,type RevenueStrategyConfig} from "@/domain/revenue-strategy";
import {readSharedDocumentFields} from "@/server/house-store";
import {withApapachoLivePolicy} from '@/config/properties/apapacho-live-policy';
import {liveSourceRefreshAllowed} from './live-source-policy';
import {emitRevenueDiagnostic} from './canonical-refresh-diagnostics';

const API_BASE="https://api.cloudbeds.com/api/v1.3";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const DAY_MS=86_400_000;
type Row=Record<string,unknown>;

type CatalogUnit={roomID:string;roomName:string;roomTypeID:string|null;roomTypeName:string|null;tier:RevenueDormTier|null;isVirtual:boolean};
type ForwardReservation=RevenueReservation&{knownCategory:boolean};

export type RevenueStrategyReadModel={
  ok:true;
  status:"LIVE"|"PARTIAL"|"NO_POLICY"|"UNAVAILABLE";
  asOf:string;
  date:string;
  propertyId:string;
  policy:null|{standardId:string;standardVersion:number;standardTitle:string;config:RevenueStrategyConfig};
  source:{cloudbeds:string;calendar:string;mutationBoundary:string};
  coverage:{totalCapacity:number;tierCapacity:Record<RevenueDormTier,number>;daysScanned:number;reservations:number;unknownCategoryReservations:number};
  inventory:RevenueInventoryDay[];
  upgradeOpportunities:ReturnType<typeof evaluateRevenueStrategy>["upgradeOpportunities"];
  eventCheckpoints:ReturnType<typeof evaluateRevenueStrategy>["eventCheckpoints"];
  warnings:string[];
  freshness?:{state:'CURRENT'|'LAST_CONFIRMED';confirmedAt:string;ageMs:number};
};

const rec=(value:unknown):Row|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const arr=(value:unknown)=>Array.isArray(value)?value:[];
const str=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim();if(typeof value==="number"&&Number.isFinite(value))return String(value)}return null};
const num=(row:Row|null,keys:string[])=>{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value)}return null};
const flag=(row:Row|null,keys:string[])=>{if(!row)return false;for(const key of keys){const value=row[key];if(value===true||value===1||value==="1"||value==="true")return true}return false};
const localDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const plusDays=(date:string,days:number)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*DAY_MS).toISOString().slice(0,10);
const activeReservation=(status:string)=>!["canceled","cancelled","no_show","checked_out"].includes(status.toLowerCase());

function tierFromText(...values:Array<string|null|undefined>):RevenueDormTier|null{
  for(const value of values){if(!value)continue;const match=value.match(/\b(12|8|6)\s*(?:[- ]?bed(?:s)?|cama(?:s)?|dorm(?:itory)?)\b/i)||value.match(/\bdorm(?:itory)?\s*(12|8|6)\b/i);if(match){const tier=Number(match[1]) as RevenueDormTier;if([12,8,6].includes(tier))return tier;}}
  return null;
}

function dataRows(payload:unknown):Row[]{
  if(Array.isArray(payload))return payload.map(rec).filter(Boolean) as Row[];
  const root=rec(payload);if(!root)return[];
  if(Array.isArray(root.data))return root.data.map(rec).filter(Boolean) as Row[];
  const data=rec(root.data);if(data){for(const key of ["reservations","rooms","roomTypes","items","results"]){if(Array.isArray(data[key]))return arr(data[key]).map(rec).filter(Boolean) as Row[]}}
  for(const key of ["reservations","rooms","roomTypes","items","results"]){if(Array.isArray(root[key]))return arr(root[key]).map(rec).filter(Boolean) as Row[]}
  return[];
}

async function request(endpoint:string,params:Record<string,string|number|boolean|undefined>={}){
  const apiKey=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!apiKey)throw new Error("CLOUDBEDS_API_KEY is not configured.");
  const url=new URL(`${API_BASE}/${endpoint}`);url.searchParams.set("propertyID",PROPERTY_ID);for(const [key,value] of Object.entries(params))if(value!==undefined)url.searchParams.set(key,String(value));
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{const response=await cloudbedsFetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json","x-api-key":apiKey}});const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}if(!response.ok){const row=rec(payload);throw new Error(str(row,["message","error","detail"])||`Cloudbeds ${endpoint} failed (${response.status}).`)}return payload;}finally{clearTimeout(timer)}
}

async function paged(endpoint:string,params:Record<string,string|number|boolean|undefined>){const out:Row[]=[];for(let pageNumber=1;pageNumber<=20;pageNumber++){const page=dataRows(await request(endpoint,{...params,pageNumber,pageSize:100}));out.push(...page);if(page.length<100)break;}return out;}

async function catalog(){
  const rows=await paged("getRooms",{propertyIDs:PROPERTY_ID,includeRoomRelations:1});const out:CatalogUnit[]=[];
  for(const row of rows){const nested=arr(row.rooms).map(rec).filter(Boolean) as Row[];const parentTypeID=str(row,["roomTypeID","roomTypeId","id"]),parentTypeName=str(row,["roomTypeName","roomTypeNameShort","name"]);if(nested.length){for(const unit of nested){const roomID=str(unit,["roomID","roomId","id"]);if(!roomID)continue;const roomName=str(unit,["roomName","name","dormRoomName"])||roomID,roomTypeID=str(unit,["roomTypeID","roomTypeId"])||parentTypeID,roomTypeName=str(unit,["roomTypeName","roomTypeNameShort"])||parentTypeName;out.push({roomID,roomName,roomTypeID,roomTypeName,tier:tierFromText(roomTypeName,str(unit,["dormRoomName"]),roomName),isVirtual:flag(unit,["isVirtual"])})}}else{const roomID=str(row,["roomID","roomId","id"]);if(!roomID)continue;const roomName=str(row,["roomName","name","dormRoomName"])||roomID,roomTypeID=str(row,["roomTypeID","roomTypeId"]),roomTypeName=str(row,["roomTypeName","roomTypeNameShort"]);out.push({roomID,roomName,roomTypeID,roomTypeName,tier:tierFromText(roomTypeName,str(row,["dormRoomName"]),roomName),isVirtual:flag(row,["isVirtual"])})}}
  const seen=new Set<string>();return out.filter(unit=>!unit.isVirtual&&!seen.has(unit.roomID)&&Boolean(seen.add(unit.roomID)));
}

function reservationName(row:Row){const direct=str(row,["guestName","name","fullName"]);if(direct)return direct;const guest=rec(row.guest)||rec(row.primaryGuest)||rec(row.guestDetails),first=str(guest,["firstName","guestFirstName"])||str(row,["firstName","guestFirstName"])||"",last=str(guest,["lastName","guestLastName"])||str(row,["lastName","guestLastName"])||"";return `${first} ${last}`.trim()||"Guest";}

function normalizeReservation(row:Row,roomById:Map<string,CatalogUnit>,tierByType:Map<string,RevenueDormTier|null>):ForwardReservation|null{
  const reservationID=str(row,["reservationID","reservationId","id"]);if(!reservationID)return null;const status=str(row,["status","reservationStatus","guestStatus"])||"unknown";if(!activeReservation(status))return null;
  const checkIn=(str(row,["startDate","checkIn","checkInDate","checkinDate"])||"").slice(0,10),checkOut=(str(row,["endDate","checkOut","checkOutDate","checkoutDate"])||"").slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(checkIn)||!/^\d{4}-\d{2}-\d{2}$/.test(checkOut)||checkOut<=checkIn)return null;
  const assigned=[...arr(row.assigned),...arr(row.assignedRooms),...arr(row.rooms)].map(rec).filter(Boolean) as Row[],unassigned=arr(row.unassigned).map(rec).filter(Boolean) as Row[];
  const tiers:RevenueDormTier[]=[];let knownUnits=0,totalUnits=0;
  const pushKnown=(tier:RevenueDormTier|null,count=1)=>{knownUnits+=count;totalUnits+=count;if(tier)for(let i=0;i<count;i++)tiers.push(tier);};
  for(const unit of assigned){const roomID=str(unit,["roomID","roomId","id"]),catalogUnit=roomID?roomById.get(roomID):undefined,roomTypeID=str(unit,["roomTypeID","roomTypeId"]),label=str(unit,["roomTypeName","roomTypeNameShort","dormRoomName","roomName","name"]);if(catalogUnit)pushKnown(catalogUnit.tier);else if(roomTypeID&&tierByType.has(roomTypeID))pushKnown(tierByType.get(roomTypeID)??null);else{const tier=tierFromText(label);if(tier)pushKnown(tier);else totalUnits+=1;}}
  for(const unit of unassigned){const count=Math.max(1,Math.round(num(unit,["quantity","roomCount","rooms","units","count"])||1)),roomTypeID=str(unit,["roomTypeID","roomTypeId","id"]),label=str(unit,["roomTypeName","roomTypeNameShort","name","dormRoomName"]);if(roomTypeID&&tierByType.has(roomTypeID))pushKnown(tierByType.get(roomTypeID)??null,count);else{const tier=tierFromText(label);if(tier)pushKnown(tier,count);else totalUnits+=count;}}
  if(totalUnits===0){const directRoomID=str(row,["roomID","roomId"]),catalogUnit=directRoomID?roomById.get(directRoomID):undefined,directTypeID=str(row,["roomTypeID","roomTypeId"]),label=str(row,["roomTypeName","roomTypeNameShort","dormRoomName","roomName"]);if(catalogUnit)pushKnown(catalogUnit.tier);else if(directTypeID&&tierByType.has(directTypeID))pushKnown(tierByType.get(directTypeID)??null);else{const tier=tierFromText(label);if(tier)pushKnown(tier);else totalUnits=1;}}
  const explicitGuests=Math.max(1,Math.round(num(row,["numberOfGuests","guestCount","guestsCount","totalGuests"])||totalUnits||1));if(totalUnits<explicitGuests&&assigned.length===0&&unassigned.length===0)totalUnits=explicitGuests;
  const unique=[...new Set(tiers)],tier=knownUnits===totalUnits&&unique.length===1&&tiers.length===totalUnits?unique[0]:null;
  return{reservationID,guestName:reservationName(row),checkIn,checkOut,units:Math.max(1,totalUnits),tier,exactAssignment:knownUnits===Math.max(1,totalUnits),knownCategory:knownUnits===Math.max(1,totalUnits)};
}

async function forwardReservations(from:string,to:string,catalogRows:CatalogUnit[]){
  const roomById=new Map(catalogRows.map(unit=>[unit.roomID,unit])),tierByType=new Map<string,RevenueDormTier|null>();for(const unit of catalogRows)if(unit.roomTypeID&&!tierByType.has(unit.roomTypeID))tierByType.set(unit.roomTypeID,unit.tier);
  const common={includeGuestsDetails:true,includeAllRooms:true,datesQueryMode:"rooms"};const [current,future]=await Promise.all([paged("getReservations",{...common,status:"checked_in"}),paged("getReservations",{...common,checkInFrom:from,checkInTo:to})]);
  const map=new Map<string,ForwardReservation>();for(const row of [...current,...future]){const normalized=normalizeReservation(row,roomById,tierByType);if(!normalized)continue;const existing=map.get(normalized.reservationID);if(!existing||(!existing.knownCategory&&normalized.knownCategory))map.set(normalized.reservationID,normalized);}return[...map.values()];
}

function publishedRevenueStandard(tools:Partial<ToolsState>){return (tools.standards||[]).filter(standard=>standard.status==="PUBLISHED"&&standard.revenueStrategy?.enabled).sort((a,b)=>b.version-a.version)[0]||null;}
function managedEvents(tools:Partial<ToolsState>):RevenueManagedEvent[]{return (tools.calendarEvents||[]).filter((event:CalendarEvent)=>event.status==="PUBLISHED"&&(event.type==="EVENT"||event.type==="SPECIAL_DATE")&&event.revenueManaged).map(event=>({id:event.id,title:event.title,date:event.date,endDate:event.endDate,season:event.revenueSeason as RevenueSeason|undefined}));}

function inventoryDays(from:string,to:string,catalogRows:CatalogUnit[],reservations:ForwardReservation[]){
  const totalCapacity=catalogRows.length,tierCapacity={12:catalogRows.filter(unit=>unit.tier===12).length,8:catalogRows.filter(unit=>unit.tier===8).length,6:catalogRows.filter(unit=>unit.tier===6).length} satisfies Record<RevenueDormTier,number>,days:RevenueInventoryDay[]=[];let cursor=Date.parse(`${from}T00:00:00Z`),end=Date.parse(`${to}T00:00:00Z`);
  while(cursor<=end){const date=new Date(cursor).toISOString().slice(0,10),active=reservations.filter(reservation=>reservation.checkIn<=date&&date<reservation.checkOut),bookedUnits=active.reduce((sum,reservation)=>sum+reservation.units,0),tierBooked={12:0,8:0,6:0} satisfies Record<RevenueDormTier,number>;for(const reservation of active)if(reservation.tier)tierBooked[reservation.tier]+=reservation.units;const tiers={12:{capacity:tierCapacity[12],booked:tierBooked[12],available:Math.max(0,tierCapacity[12]-tierBooked[12])},8:{capacity:tierCapacity[8],booked:tierBooked[8],available:Math.max(0,tierCapacity[8]-tierBooked[8])},6:{capacity:tierCapacity[6],booked:tierBooked[6],available:Math.max(0,tierCapacity[6]-tierBooked[6])}};days.push({date,occupancyPct:totalCapacity?Math.round(Math.min(100,bookedUnits/totalCapacity*100)*100)/100:0,bookedUnits,totalCapacity,exactAssignment:active.every(reservation=>reservation.knownCategory),tiers});cursor+=DAY_MS;}
  return{days,tierCapacity};
}

export async function getRevenueStrategyReadModel(saved?:RevenueSavedInputs&{ageMs:number;freshness:'CURRENT'|'LAST_CONFIRMED'}):Promise<RevenueStrategyReadModel>{
  const source=saved??await(await import('./revenue-saved-inputs')).getSavedRevenueInputs();
  const toolsDoc=await readSharedDocumentFields('tools',['standards','calendarEvents']),tools=withApapachoLivePolicy(toolsDoc?.state);
  if(revenueDefinitionKey(tools)!==source.revenueDefinitionKey){emitRevenueDiagnostic(PROPERTY_ID,'READER_REJECTED',{reason:'PUBLISHED_DEFINITION_CHANGED',sourceDate:source.date,asOf:source.asOf});throw new Error('Published Revenue definitions changed. The shared refresh must confirm the new recommendations.');}
  return{...source.revenue,...(source.sourceConfirmations.forwardDemand?{freshness:{state:source.freshness,confirmedAt:source.asOf,ageMs:source.ageMs}}:{}),warnings:[...source.revenue.warnings,...(source.freshness==='LAST_CONFIRMED'?['LAST CONFIRMED · scheduled source refresh pending; original timestamp retained.']:[])]};
}
export const revenueDefinitionKey=(tools:Partial<ToolsState>)=>JSON.stringify([publishedRevenueStandard(tools),managedEvents(tools)]);
export async function collectRevenueStrategyReadModel():Promise<RevenueStrategyReadModel&{definitionKey:string}>{
  if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID))throw new Error('Revenue collection requires the shared refresh.');
  const asOf=new Date().toISOString(),date=localDate(),toolsDoc=await readSharedDocumentFields('tools',['standards','calendarEvents']),tools=withApapachoLivePolicy(toolsDoc?.state),standard=publishedRevenueStandard(tools);
  const source={cloudbeds:"Cloudbeds reservations + physical room catalog",calendar:"Published revenue-managed House Calendar events + Special Dates",mutationBoundary:"READ ONLY · recommendations never mutate reservations, inventory or rates"};
  if(!standard?.revenueStrategy)return{ok:true,status:"NO_POLICY",asOf,date,propertyId:PROPERTY_ID,policy:null,source,coverage:{totalCapacity:0,tierCapacity:{12:0,8:0,6:0},daysScanned:0,reservations:0,unknownCategoryReservations:0},inventory:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:["No published Revenue Standard is available. House OS will not invent upgrade thresholds or event release policy."],definitionKey:revenueDefinitionKey(tools)};
  const errors=revenueStrategyErrors(standard.revenueStrategy);if(errors.length)return{ok:true,status:"UNAVAILABLE",asOf,date,propertyId:PROPERTY_ID,policy:{standardId:standard.id,standardVersion:standard.version,standardTitle:standard.title,config:standard.revenueStrategy},source,coverage:{totalCapacity:0,tierCapacity:{12:0,8:0,6:0},daysScanned:0,reservations:0,unknownCategoryReservations:0},inventory:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:errors,definitionKey:revenueDefinitionKey(tools)};
  try{
    const catalogRows=await catalog(),validationDays=standard.revenueStrategy.upgrade.lookaheadDays+31,validationEnd=plusDays(date,validationDays),reservations=await forwardReservations(date,validationEnd,catalogRows),inventory=inventoryDays(date,validationEnd,catalogRows,reservations),visibleInventory=inventory.days.slice(0,standard.revenueStrategy.upgrade.lookaheadDays+1),evaluation=evaluateRevenueStrategy({asOfDate:date,policy:standard.revenueStrategy,inventory:inventory.days,reservations,events:managedEvents(tools)}),unknownCategoryReservations=reservations.filter(reservation=>!reservation.knownCategory).length,warnings:string[]=[];
    if(!catalogRows.length)warnings.push("Cloudbeds returned no physical room catalog; upgrade detection is unavailable.");for(const tier of standard.revenueStrategy.upgrade.hierarchy)if(inventory.tierCapacity[tier]===0)warnings.push(`${tier}-bed dorm capacity could not be verified from Cloudbeds room-type labels.`);if(unknownCategoryReservations)warnings.push(`${unknownCategoryReservations} reservation${unknownCategoryReservations===1?"":"s"} could not be assigned to an exact Cloudbeds inventory category; affected dates are suppressed from upgrade recommendations.`);if(evaluation.eventCheckpoints.length)warnings.push("Event release targets are policy checkpoints only until a verified Cloudbeds released-allotment feed is connected. Current rates are also not asserted.");
    const status=warnings.some(warning=>/could not|no physical/i.test(warning))?"PARTIAL":"LIVE";
    return{ok:true,status,asOf,date,propertyId:PROPERTY_ID,policy:{standardId:standard.id,standardVersion:standard.version,standardTitle:standard.title,config:standard.revenueStrategy},source,coverage:{totalCapacity:catalogRows.length,tierCapacity:inventory.tierCapacity,daysScanned:visibleInventory.length,reservations:reservations.length,unknownCategoryReservations},inventory:visibleInventory,upgradeOpportunities:evaluation.upgradeOpportunities,eventCheckpoints:evaluation.eventCheckpoints,warnings,definitionKey:revenueDefinitionKey(tools)};
  }catch(error){return{ok:true,status:"UNAVAILABLE",asOf,date,propertyId:PROPERTY_ID,policy:{standardId:standard.id,standardVersion:standard.version,standardTitle:standard.title,config:standard.revenueStrategy},source,coverage:{totalCapacity:0,tierCapacity:{12:0,8:0,6:0},daysScanned:0,reservations:0,unknownCategoryReservations:0},inventory:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:[error instanceof Error?error.message:"Revenue strategy source data is unavailable."],definitionKey:revenueDefinitionKey(tools)};}
}

export function revenueStandardSeed():StandardTemplateDefinition{return{id:"std-revenue-inventory-apapacho",title:"Apapacho revenue inventory strategy",area:"Revenue",version:1,status:"PUBLISHED",owner:"Management",intent:"Keep lower-price dorm inventory sellable farther in advance while protecting compression and applying explicit event release checkpoints.",criteria:["Upgrade only when total occupancy is below the published threshold","Scan only within the published look-ahead window","Move guests only toward a smaller/better dorm tier","Destination inventory must exist for the entire stay","Never create a split stay","Event release targets follow the published cumulative curve","No automatic Cloudbeds reservation or rate mutation in recommendation mode"],evidence:"Cloudbeds forward reservations + exact physical inventory mapping + House Calendar event dates",verifier:"Management",frequency:"Continuous scan / review daily",failureResponse:"Do not execute the recommendation when source truth is incomplete; review inventory manually and update the Standard if the strategy changes.",changeNote:"Initial Apapacho policy: <60% occupancy, 60-day scan, 12→8→6 upgrades; event release 30/10/15/15/30.",revenueStrategy:{kind:"REVENUE_INVENTORY",enabled:true,executionMode:"RECOMMEND",upgrade:{enabled:true,lookaheadDays:60,maxOccupancyPct:60,hierarchy:[12,8,6],executionMode:"RECOMMEND",requireWholeStayAvailability:true,upgradesOnly:true,avoidSplitStay:true},eventRelease:{enabled:true,releaseBasis:"TOTAL_INVENTORY",pricingMode:"RECOMMEND_PERCENT_CHANGE",steps:[{daysBefore:120,releasePct:.30,priceIncreasePct:0,pricingNote:"Base seasonal rate"},{daysBefore:90,releasePct:.10,priceIncreasePct:.15,pricingNote:"Increase price 15%"},{daysBefore:60,releasePct:.15,priceIncreasePct:.15,pricingNote:"Increase according to demand 15%"},{daysBefore:30,releasePct:.15,priceIncreasePct:.10,pricingNote:"Higher event rate 10%"},{daysBefore:14,releasePct:.30,priceIncreasePct:.15,pricingNote:"Highest rates, adjusted to demand 15%"}]}}};}
