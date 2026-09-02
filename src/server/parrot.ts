import {getIntegrationSecret} from "@/server/integration-secrets";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {calculateAlcoholEconomics,type AlcoholCostSourceStatus,type AlcoholEconomics} from "@/domain/bar-alcohol";

const API_BASE="https://api.parrot.rest/external";
const SECRET_NAME="houseos_parrot_api_key";
const CACHE_MS=60_000;
const SUPPLY_CACHE_MS=6*60*60_000;
const PAGE_SIZE=100;
const MAX_PAGES_PER_FEED=6;
const MAX_SUPPLY_PAGES=10;

export const APAPACHO_PARROT_STORES=[
  {uuid:"fff7b098-dea1-435b-9e98-0fbe4ca677df",name:"Apapacho Hostal (CDMX)"},
  {uuid:"3bb8bf9f-36b0-4a54-8263-e59c44424013",name:"Apapacho Hostal (Caja adicional)"},
] as const;

type JsonRecord=Record<string,unknown>;
type SupplyCache={source:"parrot-supplies";asOf:string;rows:JsonRecord[];rateLimitRemaining:number|null};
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
  alcohol:AlcoholEconomics;
  coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function str(row:JsonRecord|null,key:string){const value=row?.[key];return typeof value==="string"&&value.trim()?value.trim():null}
function numberValue(row:JsonRecord|null,key:string){const value=row?.[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value);return 0}
function messageFrom(payload:unknown,status:number){const row=record(payload);for(const key of ["error","message","detail","statusCode"]){const value=row?.[key];if(typeof value==="string"&&value.trim())return value.trim().slice(0,300)}return `Parrot request failed (${status}).`}
function dataRows(payload:unknown){const root=record(payload);return Array.isArray(root?.data)?root!.data.map(record).filter(Boolean) as JsonRecord[]:[]}
function nextPage(payload:unknown){const root=record(payload);const pagination=record(root?.pagination);const next=pagination?.next;return typeof next==="number"&&Number.isFinite(next)?next:null}
function localDate(now=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(now)}
function localTime(now=new Date()){return new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(now)}
function localHour(value:string|null){if(!value)return null;const date=new Date(value);if(Number.isNaN(date.getTime()))return null;const hour=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",hour12:false}).format(date);return `${hour.padStart(2,"0")}:00`}
function roundMoney(value:number){return Math.round((value+Number.EPSILON)*100)/100}
function validDate(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)}

async function request(path:string,query:Array<[string,string|number]>=[]){
  const token=await getIntegrationSecret(SECRET_NAME);const url=new URL(`${API_BASE}${path}`);for(const [key,value] of query)url.searchParams.append(key,String(value));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch(url,{method:"GET",cache:"no-store",signal:controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`}});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok)throw new Error(messageFrom(payload,response.status));
    const remainingHeader=response.headers.get("x-rate-limit-remaining");
    const remaining=remainingHeader!==null&&Number.isFinite(Number(remainingHeader))?Number(remainingHeader):null;
    return{payload,rateLimitRemaining:remaining};
  }finally{clearTimeout(timer)}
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

async function pagedSupplies(){
 const rows:JsonRecord[]=[];let page=0,rateLimitRemaining:number|null=null,truncated=false;
 for(let pass=0;pass<MAX_SUPPLY_PAGES;pass++){
  const response=await request("/v1/supplies",[["pageSize",PAGE_SIZE],["page",page]]);rateLimitRemaining=response.rateLimitRemaining;rows.push(...dataRows(response.payload));const next=nextPage(response.payload);
  if(next===null)break;if(pass===MAX_SUPPLY_PAGES-1){truncated=true;break}page=next;
 }
 return{rows,rateLimitRemaining,truncated};
}

function cachedSupplies(value:unknown):SupplyCache|null{const row=record(value);if(row?.source!=="parrot-supplies"||!Array.isArray(row.rows)||typeof row.asOf!=="string")return null;return value as SupplyCache}
async function getParrotSupplyCosts():Promise<{rows:JsonRecord[];status:AlcoholCostSourceStatus;asOf:string|null;message:string;rateLimitRemaining:number|null}>{
 const scope="parrot-supplies",document=await getSharedDocument(scope),cached=cachedSupplies(document?.state);
 if(cached&&Date.now()-new Date(cached.asOf).getTime()<SUPPLY_CACHE_MS)return{rows:cached.rows,status:"CURRENT",asOf:cached.asOf,message:"Parrot supply costs cached within the six-hour cost window.",rateLimitRemaining:cached.rateLimitRemaining};
 try{
  const live=await pagedSupplies(),next:SupplyCache={source:"parrot-supplies",asOf:new Date().toISOString(),rows:live.rows,rateLimitRemaining:live.rateLimitRemaining};
  const saved=await saveSharedDocument(scope,next,document?.revision||0,"SYSTEM · Parrot supply cost sync").catch(()=>null);const stored=saved?.ok?saved.document.state:next;const resolved=cachedSupplies(stored)||next;
  return{rows:resolved.rows,status:live.truncated?"STALE":"CURRENT",asOf:resolved.asOf,message:live.truncated?"Parrot supply catalog reached the configured page cap; cost coverage is partial.":"Parrot supply purchase costs loaded.",rateLimitRemaining:live.rateLimitRemaining};
 }catch(error){
  if(cached)return{rows:cached.rows,status:"STALE",asOf:cached.asOf,message:`Live Parrot supply refresh failed; using cached costs: ${error instanceof Error?error.message:"Unknown error"}`,rateLimitRemaining:cached.rateLimitRemaining};
  return{rows:[],status:"UNAVAILABLE",asOf:null,message:`Parrot supply costs unavailable: ${error instanceof Error?error.message:"Unknown error"}`,rateLimitRemaining:null};
 }
}

export function normalizeParrotSnapshot(input:{date:string;asOf:string;orders:JsonRecord[];items:JsonRecord[];supplies?:JsonRecord[];costSource?:{status:AlcoholCostSourceStatus;asOf:string|null;message:string};rateLimitRemaining:number|null;truncated:boolean}):ParrotTodaySnapshot{
  const finished=input.orders.filter(order=>(str(order,"status")||"").toUpperCase()==="FINISHED");const finishedIds=new Set(finished.map(order=>str(order,"uuid")).filter((value):value is string=>Boolean(value)));
  const activeItems=input.items.filter(item=>(str(item,"itemStatus")||"ACTIVE").toUpperCase()==="ACTIVE"&&finishedIds.has(str(item,"orderUuid")||""));
  const revenue=finished.reduce((sum,order)=>sum+numberValue(order,"total"),0);const grossSales=finished.reduce((sum,order)=>sum+numberValue(order,"totalPrice"),0);const discounts=finished.reduce((sum,order)=>sum+numberValue(order,"totalDiscounts"),0);const customers=finished.reduce((sum,order)=>sum+numberValue(order,"customersCount"),0);const itemsSold=activeItems.reduce((sum,item)=>sum+numberValue(item,"quantity"),0);
  const hourlyMap=new Map<string,ParrotHourlySales>();
  for(const order of finished){const hour=localHour(str(order,"finishedAt")||str(order,"createdAt"));if(!hour)continue;const current=hourlyMap.get(hour)||{hour,revenue:0,orders:0,items:0};current.revenue+=numberValue(order,"total");current.orders+=1;hourlyMap.set(hour,current)}
  for(const item of activeItems){const hour=localHour(str(item,"createdAt"));if(!hour)continue;const current=hourlyMap.get(hour)||{hour,revenue:0,orders:0,items:0};current.items+=numberValue(item,"quantity");hourlyMap.set(hour,current)}
  const itemMap=new Map<string,ParrotTopItem>();for(const item of activeItems){const name=str(item,"itemName")||"Unnamed item";const current=itemMap.get(name)||{name,quantity:0,revenue:0,category:str(item,"categoryName")};current.quantity+=numberValue(item,"quantity");current.revenue+=numberValue(item,"total");itemMap.set(name,current)}
  const alcohol=calculateAlcoholEconomics({items:activeItems,supplies:input.supplies||[],costSource:input.costSource});
  return{ok:true,source:"parrot",date:input.date,asOf:input.asOf,freshness:"LIVE",stores:APAPACHO_PARROT_STORES.map(store=>({...store})),summary:{revenue:roundMoney(revenue),grossSales:roundMoney(grossSales),discounts:roundMoney(discounts),finishedOrders:finished.length,customers:Math.round(customers),itemsSold:Math.round(itemsSold),averageOrder:finished.length?roundMoney(revenue/finished.length):0},hourly:[...hourlyMap.values()].map(row=>({...row,revenue:roundMoney(row.revenue),items:Math.round(row.items)})).sort((a,b)=>a.hour.localeCompare(b.hour)),topItems:[...itemMap.values()].map(row=>({...row,revenue:roundMoney(row.revenue),quantity:Math.round(row.quantity)})).sort((a,b)=>b.quantity-a.quantity||b.revenue-a.revenue).slice(0,8),alcohol,coverage:{ordersFetched:input.orders.length,itemsFetched:input.items.length,truncated:input.truncated,rateLimitRemaining:input.rateLimitRemaining}};
}

export async function getParrotSalesSnapshot(date:string):Promise<ParrotTodaySnapshot>{
  if(!validDate(date))throw new Error("Parrot sales date must be YYYY-MM-DD.");
  const now=new Date(),today=localDate(now);if(date>today)throw new Error("Parrot sales cannot be requested for a future service date.");
  const asOf=now.toISOString();const startTimestamp=`${date}T00:00:00-06:00`;const endTimestamp=date===today?`${date}T${localTime(now)}-06:00`:`${date}T23:59:59-06:00`;
  const [orders,items,supplies]=await Promise.all([paged("/v1/orders",startTimestamp,endTimestamp),paged("/v2/order-items",startTimestamp,endTimestamp),getParrotSupplyCosts()]);const remaining=items.rateLimitRemaining??orders.rateLimitRemaining??supplies.rateLimitRemaining;
  return normalizeParrotSnapshot({date,asOf,orders:orders.rows,items:items.rows,supplies:supplies.rows,costSource:{status:supplies.status,asOf:supplies.asOf,message:supplies.message},rateLimitRemaining:remaining,truncated:orders.truncated||items.truncated});
}

function cachedSnapshot(value:unknown,date:string):ParrotTodaySnapshot|null{const row=record(value);if(row?.source!=="parrot"||row.date!==date||row.ok!==true)return null;return value as ParrotTodaySnapshot}

export async function getParrotTodaySnapshot():Promise<ParrotTodaySnapshot>{
  const date=localDate(),scope=`parrot-today-${date}`,document=await getSharedDocument(scope),cached=cachedSnapshot(document?.state,date);if(cached&&cached.alcohol&&Date.now()-new Date(cached.asOf).getTime()<CACHE_MS)return cached;
  try{
    const snapshot=await getParrotSalesSnapshot(date);const saved=await saveSharedDocument(scope,snapshot,document?.revision||0,"SYSTEM · Parrot sync");if(saved.ok)return snapshot;const concurrent=await getSharedDocument(scope);return cachedSnapshot(concurrent?.state,date)||snapshot;
  }catch(error){if(cached)return{...cached,freshness:"STALE",warning:`Live Parrot refresh failed: ${error instanceof Error?error.message:"Unknown error"}`};throw error}
}

export async function getParrotStores():Promise<{stores:ParrotStore[];rateLimitRemaining:number|null}>{
  const {payload,rateLimitRemaining}=await request("/v1/stores");const rows=dataRows(payload);const stores=rows.map(row=>({uuid:str(row,"uuid")||"",name:str(row,"name")||"Unnamed store",organizationUUID:str(row,"organizationUUID")})).filter(store=>Boolean(store.uuid));return{stores,rateLimitRemaining};
}

export async function getParrotHealth():Promise<ParrotHealth>{const result=await getParrotStores();return{ok:true,stores:result.stores,rateLimitRemaining:result.rateLimitRemaining,checkedAt:new Date().toISOString()}}
