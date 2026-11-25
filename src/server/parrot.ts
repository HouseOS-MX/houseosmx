import {getIntegrationSecret} from "@/server/integration-secrets";
import {liveSourceRefreshAllowed,retainedLiveValue} from './live-source-policy';
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {releaseSharedRefreshLease,tryAcquireSharedRefreshLease,waitForSharedSnapshot} from "@/server/shared-refresh-lease";
import {isClosedParrotSnapshot} from "@/server/parrot-date-coverage";
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';

const API_BASE="https://api.parrot.rest/external";
const SECRET_NAME="houseos_parrot_api_key";
const SALES_CACHE_MS=30_000;
const HISTORICAL_CACHE_MS=24*60*60_000;
const INVENTORY_CACHE_MS=5*60_000;
const REFRESH_LEASE_MS=30_000;
const PAGE_SIZE=100;
const MAX_PAGES_PER_FEED=6;

export const APAPACHO_PARROT_STORES=[
  {uuid:"fff7b098-dea1-435b-9e98-0fbe4ca677df",name:"Apapacho Hostal (CDMX)"},
  {uuid:"3bb8bf9f-36b0-4a54-8263-e59c44424013",name:"Apapacho Hostal (Caja adicional)"},
] as const;
export const APAPACHO_PARROT_SUPPLY_CENTER={uuid:"f026b685-220e-46b3-8b1e-73d7f3370dbd",name:"Centro de almacenamiento Apapacho Hostal (CDMX)"} as const;

type JsonRecord=Record<string,unknown>;
export type ParrotStore={uuid:string;name:string;organizationUUID:string|null};
export type ParrotHealth={ok:true;stores:ParrotStore[];rateLimitRemaining:number|null;checkedAt:string};
export type ParrotHourlySales={hour:string;revenue:number;orders:number;items:number};
export type ParrotTopItem={name:string;quantity:number;revenue:number;category:string|null};
export type ParrotTodaySnapshot={
  ok:true;
  source:"parrot";
  date:string;
  asOf:string;
  freshness:"LIVE"|"STALE";
  warning?:string;
  stores:Array<{uuid:string;name:string}>;
  summary:{revenue:number;grossSales:number;discounts:number;finishedOrders:number;customers:number;itemsSold:number;averageOrder:number};
  hourly:ParrotHourlySales[];
  topItems:ParrotTopItem[];
  coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};
export type ParrotInventoryStatus="NEGATIVE"|"OUT"|"BELOW_MIN"|"BELOW_IDEAL"|"THRESHOLDS_NOT_SET"|"OK";
export type ParrotInventoryItem={
  uuid:string;supplyId:string|null;sku:string|null;name:string;category:string|null;supplier:string|null;supplierUuid?:string|null;
  price:number|null;priceWithTaxes:number|null;currentCountPresentation:number;currentCountRecipe:number;stockConfirmed?:boolean;
  presentationName:string|null;presentationUnit:string|null;recipeUnit:string|null;presentationToRecipeMultiplier:number|null;
  minCount:number|null;idealCount:number|null;lastCount:number|null;lastCountDate:string|null;lastPurchaseAt:string|null;updatedAt:string|null;
  status:ParrotInventoryStatus;recordedValue:number;
};
export type ParrotInventorySnapshot={
  ok:true;source:"parrot";asOf:string;freshness:"LIVE"|"STALE";warning?:string;
  supplyCenter:{uuid:string;name:string};
  trust:{status:"BASELINE_REQUIRED"|"WATCH"|"CONTROLLED";message:string};
  summary:{supplies:number;negativeStock:number;zeroStock:number;positiveStock:number;counted:number;neverCounted:number;minConfigured:number;idealConfigured:number;priceConfigured:number;positiveInventoryValue:number;categories:number;suppliers:number;lastPhysicalCountAt:string|null};
  items:ParrotInventoryItem[];
  coverage:{suppliesFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function str(row:JsonRecord|null,key:string){const value=row?.[key];return typeof value==="string"&&value.trim()?value.trim():null}
function nullableNumber(row:JsonRecord|null,key:string){const value=row?.[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value);return null}
function numberValue(row:JsonRecord|null,key:string){return nullableNumber(row,key)??0}
function messageFrom(payload:unknown,status:number){const row=record(payload);for(const key of ["error","message","detail","statusCode"]){const value=row?.[key];if(typeof value==="string"&&value.trim())return value.trim().slice(0,300)}return `Parrot request failed (${status}).`}
function dataRows(payload:unknown){const root=record(payload);return Array.isArray(root?.data)?root!.data.map(record).filter(Boolean) as JsonRecord[]:[]}
function nextPage(payload:unknown){const root=record(payload);const pagination=record(root?.pagination);const next=pagination?.next;if(typeof next==="number"&&Number.isFinite(next))return next;if(typeof next==="string"&&next.trim()&&Number.isFinite(Number(next)))return Number(next);return null}
function localDate(now=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(now)}
function localTime(now=new Date()){return new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(now)}
function previousDate(date:string){const [year,month,day]=date.split("-").map(Number);return new Date(Date.UTC(year,month-1,day-1,12)).toISOString().slice(0,10)}
function localHour(value:string|null){if(!value)return null;const date=new Date(value);if(Number.isNaN(date.getTime()))return null;const hour=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",hour12:false}).format(date);return `${hour.padStart(2,"0")}:00`}
function roundMoney(value:number){return Math.round((value+Number.EPSILON)*100)/100}

type ReadBounds={signal:AbortSignal;maxBytes:number};
async function boundedText(response:Response,bounds:ReadBounds){
  if(Number(response.headers.get('content-length'))>bounds.maxBytes){await response.body?.cancel();throw new ParrotSupplyEventsReadError('Parrot movement response exceeds the byte limit; results are unconfirmed.');}
  const reader=response.body?.getReader();if(!reader)throw new Error('Parrot movement response body is unavailable.');
  const chunks:Uint8Array[]=[];let length=0;
  const abort=()=>{void reader.cancel().catch(()=>undefined);};bounds.signal.addEventListener('abort',abort,{once:true});
  try{for(;;){bounds.signal.throwIfAborted();const next=await reader.read();if(next.done)break;length+=next.value.byteLength;if(length>bounds.maxBytes)throw new ParrotSupplyEventsReadError('Parrot movement response exceeds the byte limit; results are unconfirmed.');chunks.push(next.value);}}
  catch(error){await reader.cancel().catch(()=>undefined);throw error;}finally{bounds.signal.removeEventListener('abort',abort);reader.releaseLock();}
  bounds.signal.throwIfAborted();
  const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return new TextDecoder().decode(bytes);
}
async function request(path:string,query:Array<[string,string|number]>=[],bounds?:ReadBounds){
  const token=await(bounds?getIntegrationSecret(SECRET_NAME,{signal:bounds.signal}):getIntegrationSecret(SECRET_NAME));const url=new URL(`${API_BASE}${path}`);for(const [key,value] of query)url.searchParams.append(key,String(value));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch(url,{method:"GET",cache:"no-store",signal:bounds?AbortSignal.any([controller.signal,bounds.signal]):controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`},...(bounds?{redirect:'error' as const}:{})});
    if(bounds&&!response.ok){await response.body?.cancel();throw new ParrotSupplyEventsReadError(`Parrot movement read failed (${response.status}).`,response.status);}
    const text=bounds?await boundedText(response,bounds):await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{if(bounds)throw new Error('Parrot movement response is not valid JSON.');payload=null}
    if(!response.ok)throw new Error(messageFrom(payload,response.status));
    const remainingHeader=response.headers.get("x-rate-limit-remaining");
    const remaining=remainingHeader!==null&&Number.isFinite(Number(remainingHeader))?Number(remainingHeader):null;
    return{payload,rateLimitRemaining:remaining};
  }catch(error){if(bounds&&controller.signal.aborted)throw new ParrotSupplyEventsReadError('Parrot movement read reached its time limit; results are unconfirmed.',504);throw error;}finally{clearTimeout(timer)}
}

async function paged(path:string,startTimestamp:string,endTimestamp:string){
  const rows:JsonRecord[]=[];let page=0;let rateLimitRemaining:number|null=null;let truncated=false;
  for(let pass=0;pass<MAX_PAGES_PER_FEED;pass++){
    const query:Array<[string,string|number]>=[["startTimestamp",startTimestamp],["endTimestamp",endTimestamp],["pageSize",PAGE_SIZE],["page",page],["sort","createdAt"]];
    for(const store of APAPACHO_PARROT_STORES)query.push(["storeUUID",store.uuid]);
    const response=await request(path,query);rateLimitRemaining=response.rateLimitRemaining;rows.push(...dataRows(response.payload));const next=nextPage(response.payload);
    if(next===null)break;if(pass===MAX_PAGES_PER_FEED-1){truncated=true;break}page=next;
  }
  return{rows,rateLimitRemaining,truncated};
}

async function pagedCollection(path:string,requireComplete=false){
  const rows:JsonRecord[]=[];let page=0;let rateLimitRemaining:number|null=null;let truncated=false;
  for(let pass=0;pass<MAX_PAGES_PER_FEED;pass++){
    const response=await request(path,[["pageSize",PAGE_SIZE],["page",page]]),payload=record(response.payload),pagination=record(payload?.pagination);const next=nextPage(response.payload);
    if(requireComplete&&(!Array.isArray(payload?.data)||(payload?.pagination!=null&&!pagination)||(pagination?.next!=null&&(next===null||!Number.isSafeInteger(next)||next<0))))throw new Error("Parrot inventory response is incomplete; no new stock confirmation was saved.");
    rateLimitRemaining=response.rateLimitRemaining;rows.push(...dataRows(response.payload));
    if(next===null)break;if(pass===MAX_PAGES_PER_FEED-1){truncated=true;break}page=next;
  }
  return{rows,rateLimitRemaining,truncated};
}

export function normalizeParrotSnapshot(input:{date:string;asOf:string;orders:JsonRecord[];items:JsonRecord[];rateLimitRemaining:number|null;truncated:boolean}):ParrotTodaySnapshot{
  const finished=input.orders.filter(order=>(str(order,"status")||"").toUpperCase()==="FINISHED");const finishedIds=new Set(finished.map(order=>str(order,"uuid")).filter((value):value is string=>Boolean(value)));
  const activeItems=input.items.filter(item=>(str(item,"itemStatus")||"ACTIVE").toUpperCase()==="ACTIVE"&&finishedIds.has(str(item,"orderUuid")||""));
  const revenue=finished.reduce((sum,order)=>sum+numberValue(order,"total"),0);const grossSales=finished.reduce((sum,order)=>sum+numberValue(order,"totalPrice"),0);const discounts=finished.reduce((sum,order)=>sum+numberValue(order,"totalDiscounts"),0);const customers=finished.reduce((sum,order)=>sum+numberValue(order,"customersCount"),0);const itemsSold=activeItems.reduce((sum,item)=>sum+numberValue(item,"quantity"),0);
  const hourlyMap=new Map<string,ParrotHourlySales>();
  for(const order of finished){const hour=localHour(str(order,"finishedAt")||str(order,"createdAt"));if(!hour)continue;const current=hourlyMap.get(hour)||{hour,revenue:0,orders:0,items:0};current.revenue+=numberValue(order,"total");current.orders+=1;hourlyMap.set(hour,current)}
  for(const item of activeItems){const hour=localHour(str(item,"createdAt"));if(!hour)continue;const current=hourlyMap.get(hour)||{hour,revenue:0,orders:0,items:0};current.items+=numberValue(item,"quantity");hourlyMap.set(hour,current)}
  const itemMap=new Map<string,ParrotTopItem>();for(const item of activeItems){const name=str(item,"itemName")||"Unnamed item";const current=itemMap.get(name)||{name,quantity:0,revenue:0,category:str(item,"categoryName")};current.quantity+=numberValue(item,"quantity");current.revenue+=numberValue(item,"total");itemMap.set(name,current)}
  return{ok:true,source:"parrot",date:input.date,asOf:input.asOf,freshness:"LIVE",stores:APAPACHO_PARROT_STORES.map(store=>({...store})),summary:{revenue:roundMoney(revenue),grossSales:roundMoney(grossSales),discounts:roundMoney(discounts),finishedOrders:finished.length,customers:Math.round(customers),itemsSold:Math.round(itemsSold),averageOrder:finished.length?roundMoney(revenue/finished.length):0},hourly:[...hourlyMap.values()].map(row=>({...row,revenue:roundMoney(row.revenue),items:Math.round(row.items)})).sort((a,b)=>a.hour.localeCompare(b.hour)),topItems:[...itemMap.values()].map(row=>({...row,revenue:roundMoney(row.revenue),quantity:Math.round(row.quantity)})).sort((a,b)=>b.quantity-a.quantity||b.revenue-a.revenue).slice(0,8),coverage:{ordersFetched:input.orders.length,itemsFetched:input.items.length,truncated:input.truncated,rateLimitRemaining:input.rateLimitRemaining}};
}

function inventoryStatus(current:number,min:number|null,ideal:number|null):ParrotInventoryStatus{
  if(current<0)return"NEGATIVE";if(current===0)return"OUT";if(min!==null&&current<min)return"BELOW_MIN";if(ideal!==null&&current<ideal)return"BELOW_IDEAL";if(min===null&&ideal===null)return"THRESHOLDS_NOT_SET";return"OK";
}

export function normalizeParrotInventory(input:{asOf:string;rows:JsonRecord[];rateLimitRemaining:number|null;truncated:boolean}):ParrotInventorySnapshot{
  const sourceRows=input.rows.filter(row=>str(row,"supplyCenterUuid")===APAPACHO_PARROT_SUPPLY_CENTER.uuid);
  const items:ParrotInventoryItem[]=sourceRows.map(row=>{
    const currentCountPresentation=numberValue(row,"currentCountPresentation"),currentCountRecipe=numberValue(row,"currentCountRecipe"),price=nullableNumber(row,"price"),minCount=nullableNumber(row,"minCount"),idealCount=nullableNumber(row,"idealCount");
    return{uuid:str(row,"uuid")||"",supplyId:str(row,"supplyId"),sku:str(row,"sku"),name:str(row,"name")||"Unnamed supply",category:str(row,"supplyCategory"),supplier:str(row,"supplierName"),supplierUuid:str(row,"supplierUuid"),price,priceWithTaxes:nullableNumber(row,"priceWithTaxes"),currentCountPresentation,currentCountRecipe,stockConfirmed:nullableNumber(row,"currentCountPresentation")!==null,presentationName:str(row,"presentationName"),presentationUnit:str(row,"presentationUnit"),recipeUnit:str(row,"recipeUnit"),presentationToRecipeMultiplier:nullableNumber(row,"presentationToRecipeMultiplier"),minCount,idealCount,lastCount:nullableNumber(row,"lastCount"),lastCountDate:str(row,"lastCountDate"),lastPurchaseAt:str(row,"lastPurchaseAt"),updatedAt:str(row,"updatedAt"),status:inventoryStatus(currentCountPresentation,minCount,idealCount),recordedValue:roundMoney(Math.max(0,currentCountPresentation)*(price??0))};
  });
  const severity:Record<ParrotInventoryStatus,number>={NEGATIVE:0,OUT:1,BELOW_MIN:2,BELOW_IDEAL:3,THRESHOLDS_NOT_SET:4,OK:5};items.sort((a,b)=>severity[a.status]-severity[b.status]||(a.category||"").localeCompare(b.category||"")||a.name.localeCompare(b.name));
  const negativeStock=items.filter(item=>item.currentCountPresentation<0).length,zeroStock=items.filter(item=>item.currentCountPresentation===0).length,positiveStock=items.filter(item=>item.currentCountPresentation>0).length,counted=items.filter(item=>Boolean(item.lastCountDate)).length,minConfigured=items.filter(item=>item.minCount!==null).length,idealConfigured=items.filter(item=>item.idealCount!==null).length,priceConfigured=items.filter(item=>item.price!==null).length;
  const countDates=items.map(item=>item.lastCountDate).filter((value):value is string=>Boolean(value)).sort();
  const trustStatus:ParrotInventorySnapshot["trust"]["status"]=counted<items.length||negativeStock>0?"BASELINE_REQUIRED":minConfigured<items.length||idealConfigured<items.length?"WATCH":"CONTROLLED";
  const trustMessage=trustStatus==="BASELINE_REQUIRED"?`${items.length-counted} supplies have no physical count date and ${negativeStock} have negative Parrot stock. Complete a physical baseline count before treating COGS or availability as controlled.`:trustStatus==="WATCH"?"Physical stock is baselined, but minimum / ideal thresholds are incomplete.":"Physical counts and stock thresholds are configured.";
  return{ok:true,source:"parrot",asOf:input.asOf,freshness:"LIVE",supplyCenter:{...APAPACHO_PARROT_SUPPLY_CENTER},trust:{status:trustStatus,message:trustMessage},summary:{supplies:items.length,negativeStock,zeroStock,positiveStock,counted,neverCounted:items.length-counted,minConfigured,idealConfigured,priceConfigured,positiveInventoryValue:roundMoney(items.reduce((sum,item)=>sum+item.recordedValue,0)),categories:new Set(items.map(item=>item.category).filter(Boolean)).size,suppliers:new Set(items.map(item=>item.supplier).filter(Boolean)).size,lastPhysicalCountAt:countDates.at(-1)||null},items,coverage:{suppliesFetched:input.rows.length,truncated:input.truncated,rateLimitRemaining:input.rateLimitRemaining}};
}

function cachedSnapshot(value:unknown,date:string):ParrotTodaySnapshot|null{const row=record(value);if(row?.source!=="parrot"||row.date!==date||row.ok!==true)return null;return value as ParrotTodaySnapshot}
function cachedInventory(value:unknown):ParrotInventorySnapshot|null{const row=record(value);const center=record(row?.supplyCenter);if(row?.source!=="parrot"||row.ok!==true||center?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid)return null;return value as ParrotInventorySnapshot}

async function getParrotDateSnapshot(date:string,endTime:string):Promise<ParrotTodaySnapshot>{
  const now=new Date(),today=localDate(now),historical=date<today,scope=`parrot-sales-${date}`,document=await getSharedDocument(scope),cached=cachedSnapshot(document?.state,date),cacheEligible=!historical||Boolean(cached&&isClosedParrotSnapshot(date,cached.asOf,now)),ttl=historical?HISTORICAL_CACHE_MS:SALES_CACHE_MS;
  if(!historical)return(await import('./parrot-today-fast')).getFastParrotTodaySnapshot();
  if(cached&&cacheEligible&&Date.now()-new Date(cached.asOf).getTime()<ttl)return cached;
  const lease=await tryAcquireSharedRefreshLease(scope,REFRESH_LEASE_MS);
  if(!lease.acquired){
    if(cached&&cacheEligible)return{...cached,freshness:"STALE",warning:"Parrot sales refresh is already in progress. Showing the last successful House OS snapshot."};
    const concurrent=await waitForSharedSnapshot(scope,value=>{const next=cachedSnapshot(value,date);return next&&(!historical||isClosedParrotSnapshot(date,next.asOf,now))?next:null});if(concurrent)return concurrent;
    throw new Error("Parrot sales initial sync is already in progress. Try again in a moment.");
  }
  try{
    const asOf=new Date().toISOString(),startTimestamp=`${date}T00:00:00-06:00`,endTimestamp=`${date}T${endTime}-06:00`;const orders=await paged("/v1/orders",startTimestamp,endTimestamp);const items=await paged("/v2/order-items",startTimestamp,endTimestamp);const remaining=items.rateLimitRemaining??orders.rateLimitRemaining;const snapshot=normalizeParrotSnapshot({date,asOf,orders:orders.rows,items:items.rows,rateLimitRemaining:remaining,truncated:orders.truncated||items.truncated});
    const latest=await getSharedDocument(scope),saved=await saveSharedDocument(scope,snapshot,latest?.revision||0,"SYSTEM · Parrot sync");if(saved.ok)return snapshot;const concurrent=cachedSnapshot((await getSharedDocument(scope))?.state,date);return concurrent&&(!historical||isClosedParrotSnapshot(date,concurrent.asOf,now))?concurrent:snapshot;
  }catch(error){if(cached&&cacheEligible)return{...cached,freshness:"STALE",warning:`Parrot refresh failed: ${error instanceof Error?error.message:"Unknown error"}`};throw error}
  finally{await releaseSharedRefreshLease(lease)}
}

export async function getParrotSalesSnapshot(date:string):Promise<ParrotTodaySnapshot>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error("Parrot sales date must be YYYY-MM-DD.");
  const now=new Date(),today=localDate(now);if(date>today)throw new Error("Parrot sales cannot be requested for a future service date.");
  return getParrotDateSnapshot(date,date===today?localTime(now):"23:59:59");
}

export async function getParrotTodaySnapshot():Promise<ParrotTodaySnapshot>{
  const now=new Date(),date=localDate(now);return getParrotDateSnapshot(date,localTime(now));
}

export async function getParrotYesterdaySnapshot():Promise<ParrotTodaySnapshot>{
  const date=previousDate(localDate(new Date()));return getParrotDateSnapshot(date,"23:59:59");
}

export async function getParrotInventorySnapshot(options:{onDemand?:boolean;savedOnly?:boolean;refresh?:boolean}={}):Promise<ParrotInventorySnapshot>{
  if(options.savedOnly||(!options.onDemand&&!liveSourceRefreshAllowed('PARROT')))return retainedLiveValue(cachedInventory((await getSharedDocument('parrot-inventory-apapacho'))?.state),'Parrot inventory');
  // Only the claimed scheduled producer bypasses its prior interval's cache.
  // Ordinary/on-demand readers retain their existing cache and permissions.
  const refresh=options.refresh===true&&liveSourceRefreshAllowed('PARROT');
  const scope="parrot-inventory-apapacho",document=await getSharedDocument(scope),cached=cachedInventory(document?.state);if(!refresh&&cached&&Date.now()-new Date(cached.asOf).getTime()<INVENTORY_CACHE_MS)return cached;
  const lease=await tryAcquireSharedRefreshLease(scope,REFRESH_LEASE_MS);
  if(!lease.acquired){
    if(cached)return{...cached,freshness:"STALE",warning:"Parrot inventory refresh is already in progress. Showing the last successful House OS snapshot."};
    if(!refresh){const concurrent=await waitForSharedSnapshot(scope,cachedInventory);if(concurrent)return concurrent;}
    throw new Error("Parrot inventory initial sync is already in progress. Try again in a moment.");
  }
  try{
    const asOf=new Date().toISOString(),supplies=await pagedCollection("/v1/supplies",refresh);
    if(refresh&&supplies.truncated)throw new Error("Parrot inventory page limit was reached; no complete stock confirmation was saved.");
    const snapshot=normalizeParrotInventory({asOf,rows:supplies.rows,rateLimitRemaining:supplies.rateLimitRemaining,truncated:supplies.truncated});
    const latest=await getSharedDocument(scope),saved=await saveSharedDocument(scope,snapshot,latest?.revision||0,"SYSTEM · Parrot inventory sync");if(saved.ok)return snapshot;const concurrent=await getSharedDocument(scope),retained=cachedInventory(concurrent?.state);
    if(refresh){if(retained)return{...retained,freshness:"STALE",warning:"Parrot inventory save was not confirmed. Showing the original saved stock."};throw new Error("Parrot inventory save was not confirmed.");}
    return retained||snapshot;
  }catch(error){if(cached)return{...cached,freshness:"STALE",warning:`Parrot inventory refresh failed: ${error instanceof Error?error.message:"Unknown error"}`};throw error}
  finally{await releaseSharedRefreshLease(lease)}
}

export async function getParrotStores():Promise<{stores:ParrotStore[];rateLimitRemaining:number|null}>{
  const {payload,rateLimitRemaining}=await request("/v1/stores");const rows=dataRows(payload);const stores=rows.map(row=>({uuid:str(row,"uuid")||"",name:str(row,"name")||"Unnamed store",organizationUUID:str(row,"organizationUUID")})).filter(store=>Boolean(store.uuid));return{stores,rateLimitRemaining};
}

export class ParrotSupplyEventsReadError extends Error{
  constructor(message:string,public status=502){super(message);}
}
export type ParrotSupplyEventEvidence={
  eventId:string;eventType:string;createdAtRaw:string|null;
  supplyCenterUuid:string;originSupplyCenterUuid:string|null;destinationSupplyCenterUuid:string|null;
  lines:Array<{supplyId:string;amountRaw:number|null;presentationUnitRaw:string|null;presentationUnitAmountRaw:number|null}>;
};
/** Explicit operator investigation only. No caller on screen-open, no saved state,
 * refresh lease, stock fetch, receipt inference or provider write. Values retain
 * provider field names: amount/presentationUnitAmount are not a proven conversion,
 * and createdAt is neither a certified posting time nor a delivery timestamp. */
export async function readParrotSupplyEvents(profile:AccessProfile,propertyId:string,input:{startTimestamp:string;endTimestamp:string;supplyIds:string[]}){
  if(propertyId!=='8335835769864192'||!hasPropertyAccess(profile,propertyId)||!hasPermission(profile,'BAR_STOCK_VIEW'))throw new ParrotSupplyEventsReadError('Bar stock read access is required for Apapacho.',403);
  const timestamp=(value:string)=>{
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return NaN;
    const day=Date.parse(value.slice(0,10)+'T00:00:00Z');
    return Number.isFinite(day)&&new Date(day).toISOString().slice(0,10)===value.slice(0,10)?Date.parse(value):NaN;
  };
  const start=timestamp(input.startTimestamp),end=timestamp(input.endTimestamp);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>48*3600000||end>Date.now())throw new ParrotSupplyEventsReadError('Choose an explicit-offset past interval of at most 48 hours.',400);
  if(!Array.isArray(input.supplyIds)||input.supplyIds.length<1||input.supplyIds.length>20||new Set(input.supplyIds).size!==input.supplyIds.length||input.supplyIds.some(id=>typeof id!=='string'||!/^IN-[A-Za-z0-9_-]{1,76}$/.test(id)))throw new ParrotSupplyEventsReadError('Choose 1–20 distinct canonical supply IDs.',400);
  const target=new Set(input.supplyIds),eventTypes=['PURCHASE','PURCHASE_XML','TRANSFER','LOST'] as const;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000),events:ParrotSupplyEventEvidence[]=[];
  const seen=new Map<string,string>();let pagesRead=0,providerRowsRead=0,duplicatesSkipped=0,rateLimitRemaining:number|null=null;
  let page=0,pageTraversalComplete=false,qualification='PAGE_LIMIT';
  try{
    for(let pass=0;pass<2;pass++){
      controller.signal.throwIfAborted();
      const query:Array<[string,string|number]>=[['startTimestamp',input.startTimestamp],['endTimestamp',input.endTimestamp],['pageSize',50],['page',page],...eventTypes.map(type=>['eventTypes',type] as [string,string])];
      const response=await request('/v1/supply-events',query,{signal:controller.signal,maxBytes:131072});pagesRead++;
      const root=record(response.payload),pagination=record(root?.pagination);
      if(!root||!Array.isArray(root.data)||root.data.length>50||!pagination||!Object.prototype.hasOwnProperty.call(pagination,'next'))throw new ParrotSupplyEventsReadError('Parrot movement pagination or population is unconfirmed.');
      providerRowsRead+=root.data.length;rateLimitRemaining=response.rateLimitRemaining;
      for(const value of root.data){
        const row=record(value),eventId=str(row,'eventUuid'),eventType=str(row,'eventType'),center=str(row,'supplyCenterUuid');
        if(!row||!eventId||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(eventId)||!eventType||!center||!eventTypes.includes(eventType as typeof eventTypes[number]))throw new ParrotSupplyEventsReadError('Parrot returned an unsupported or unidentified movement.');
        const detail=record(row[eventType==='PURCHASE'?'purchaseData':eventType==='PURCHASE_XML'?'xmlPurchaseData':eventType==='TRANSFER'?'transferData':'lostData']);
        const uuid=(key:string)=>{const value=str(detail,key);return value&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)?value:null;};
        const origin=uuid('originSupplyCenterUuid'),destination=uuid('destinationSupplyCenterUuid');
        if(center!==APAPACHO_PARROT_SUPPLY_CENTER.uuid&&origin!==APAPACHO_PARROT_SUPPLY_CENTER.uuid&&destination!==APAPACHO_PARROT_SUPPLY_CENTER.uuid)continue;
        if(!detail||!Array.isArray(detail.supplies)||detail.supplies.length>200)throw new ParrotSupplyEventsReadError('Parrot movement lines are unconfirmed.');
        const lines:ParrotSupplyEventEvidence['lines']=[];
        for(const value of detail.supplies){const supply=record(value),id=str(supply,'supplyId');if(!id)throw new ParrotSupplyEventsReadError('Parrot movement supply identity is unconfirmed.');const unit=str(supply,'presentationUnit');if(target.has(id))lines.push({supplyId:id,amountRaw:nullableNumber(supply,'amount'),presentationUnitRaw:unit&&/^[A-Z][A-Z_]{0,31}$/.test(unit)?unit:null,presentationUnitAmountRaw:nullableNumber(supply,'presentationUnitAmount')});}
        const rawTime=str(row,'createdAt'),createdAtRaw=rawTime&&/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})?$/.test(rawTime)?rawTime:null;
        if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(center))throw new ParrotSupplyEventsReadError('Parrot movement warehouse identity is unconfirmed.');
        const evidence:ParrotSupplyEventEvidence={eventId,eventType,createdAtRaw,supplyCenterUuid:center,originSupplyCenterUuid:origin,destinationSupplyCenterUuid:destination,lines};
        const signature=JSON.stringify(evidence),previous=seen.get(eventId);
        if(previous){if(previous!==signature)throw new ParrotSupplyEventsReadError('Parrot movement identity changed across pages.');duplicatesSkipped++;continue;}
        seen.set(eventId,signature);if(lines.length)events.push(evidence);
      }
      const next=pagination.next;
      if(next===null){pageTraversalComplete=true;qualification='REQUESTED_EVENT_TYPES_ONLY';break;}
      if(typeof next!=='number'||!Number.isSafeInteger(next)||next<=page)throw new ParrotSupplyEventsReadError('Parrot movement pagination is unconfirmed.');
      if(rateLimitRemaining===0){qualification='RATE_LIMIT';break;}
      page=next;
    }
  }catch(error){
    if(controller.signal.aborted)throw new ParrotSupplyEventsReadError('Parrot movement read reached its time limit; results are unconfirmed.',504);
    if(error instanceof ParrotSupplyEventsReadError)throw error;
    throw new ParrotSupplyEventsReadError('Parrot movement read failed; results are unconfirmed.');
  }finally{clearTimeout(timer);}
  return{source:'parrot' as const,observedAt:new Date().toISOString(),propertyId,supplyCenterUuid:APAPACHO_PARROT_SUPPLY_CENTER.uuid,window:{startTimestamp:input.startTimestamp,endTimestamp:input.endTimestamp},supplyIds:[...input.supplyIds],eventTypes:[...eventTypes],events,coverage:{pagesRead,providerRowsRead,duplicatesSkipped,pageTraversalComplete,qualification,rateLimitRemaining,reconciliationComplete:false as const},limitations:['Provider createdAt retained verbatim; timezone and effective stock-posting semantics not established.','No House OS order, delivery or invoice match is inferred.','Only requested purchase, XML purchase, transfer and waste events; sales use, counts, adjustments and reversals are not certified complete.','Raw amount and presentationUnitAmount require provider unit semantics before conversion; missing values remain unknown.']};
}

export async function getParrotHealth():Promise<ParrotHealth>{const result=await getParrotStores();return{ok:true,stores:result.stores,rateLimitRemaining:result.rateLimitRemaining,checkedAt:new Date().toISOString()}}
