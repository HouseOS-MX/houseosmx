import {getIntegrationSecret} from "@/server/integration-secrets";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {retainedLiveValue} from './live-source-policy';

const API_BASE="https://api.parrot.rest/external";
const SECRET_NAME="houseos_parrot_api_key";
const CACHE_MS=60_000;
const PAGE_SIZE=100;
const MAX_PAGES=6;
const STORES=[
  {uuid:"fff7b098-dea1-435b-9e98-0fbe4ca677df",name:"Apapacho Hostal (CDMX)"},
  {uuid:"3bb8bf9f-36b0-4a54-8263-e59c44424013",name:"Apapacho Hostal (Caja adicional)"},
] as const;

type JsonRecord=Record<string,unknown>;
export type ParrotDrinkGameHourly={hour:string;drinks:number};
export type ParrotDrinkGameSnapshot={
  ok:true;
  source:"parrot";
  classification:"DRINK_CATEGORY_FILTER";
  date:string;
  asOf:string;
  freshness:"LIVE"|"STALE";
  warning?:string;
  summary:{drinks:number;excludedItems:number;drinkOrders:number};
  hourly:ParrotDrinkGameHourly[];
  coverage:{ordersFetched:number;itemsFetched:number;drinkItemsFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};

const drinkCategoryTerms=[
  "apapacho classics and specials","apapacho classics","classics and specials",
  "cerveza","cervezas","beer","beers",
  "cocktail","cocktails","coctel","cocteles","cóctel","cócteles",
  "shot","shots","tequila","mezcal","gin","ginebra","vodka","rum","ron",
  "whisky","whiskey","vino","wine","licor","liqueur","liquor","spirits","destilados",
];
const excludedCategoryTerms=["food","comida","snack","merch","merchandise","retail","tienda"];
const fallbackDrinkNameTerms=["margarita","mezcalita","paloma","carajillo","mojito","daiquiri","negroni","spritz","martini","gin tonic","gin & tonic","corona","victoria","xx lager","indio","cuvana"];
const excludedNameTerms=["agua","water","refresco","soda","coca","sprite","coffee","cafe","café","tea","té","juice","jugo","burger","hamburger","pizza","taco","nacho","shirt","t-shirt"];

const normalize=(value:string|null|undefined)=>value?.trim().toLocaleLowerCase("es-MX")||"";
export function isParrotDrinkItem(input:{category:string|null;name:string|null}){
  const category=normalize(input.category),name=normalize(input.name);
  if(excludedCategoryTerms.some(term=>category.includes(term)))return false;
  if(excludedNameTerms.some(term=>name.includes(term)))return false;
  if(drinkCategoryTerms.some(term=>category.includes(term)))return true;
  return fallbackDrinkNameTerms.some(term=>name.includes(term));
}

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function str(row:JsonRecord|null,key:string){const value=row?.[key];return typeof value==="string"&&value.trim()?value.trim():null}
function num(row:JsonRecord|null,key:string){const value=row?.[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value);return 0}
function rows(payload:unknown){const root=record(payload);return Array.isArray(root?.data)?root!.data.map(record).filter(Boolean) as JsonRecord[]:[]}
function nextPage(payload:unknown){const root=record(payload),pagination=record(root?.pagination),next=pagination?.next;if(typeof next==="number"&&Number.isFinite(next))return next;if(typeof next==="string"&&next.trim()&&Number.isFinite(Number(next)))return Number(next);return null}
function errorMessage(payload:unknown,status:number){const root=record(payload);for(const key of ["error","message","detail"]){const value=root?.[key];if(typeof value==="string"&&value.trim())return value.trim().slice(0,300)}return `Parrot request failed (${status}).`}
function localDate(now=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(now)}
function localTime(now=new Date()){return new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(now)}
function previousDate(date:string){const [year,month,day]=date.split("-").map(Number);return new Date(Date.UTC(year,month-1,day-1,12)).toISOString().slice(0,10)}
function localHour(value:string|null){if(!value)return null;const date=new Date(value);if(Number.isNaN(date.getTime()))return null;const hour=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",hour12:false}).format(date);return `${hour.padStart(2,"0")}:00`}

async function request(path:string,query:Array<[string,string|number]>) {
  const token=await getIntegrationSecret(SECRET_NAME);const url=new URL(`${API_BASE}${path}`);for(const [key,value] of query)url.searchParams.append(key,String(value));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
  try{
    const response=await fetch(url,{method:"GET",cache:"no-store",signal:controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`}});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok)throw new Error(errorMessage(payload,response.status));
    const raw=response.headers.get("x-rate-limit-remaining");const rateLimitRemaining=raw!==null&&Number.isFinite(Number(raw))?Number(raw):null;
    return{payload,rateLimitRemaining};
  }finally{clearTimeout(timer)}
}

async function paged(path:string,startTimestamp:string,endTimestamp:string){
  const all:JsonRecord[]=[];let page=0;let rateLimitRemaining:number|null=null;let truncated=false;
  for(let pass=0;pass<MAX_PAGES;pass++){
    const query:Array<[string,string|number]>=[["startTimestamp",startTimestamp],["endTimestamp",endTimestamp],["pageSize",PAGE_SIZE],["page",page],["sort","createdAt"]];
    for(const store of STORES)query.push(["storeUUID",store.uuid]);
    const response=await request(path,query);rateLimitRemaining=response.rateLimitRemaining;all.push(...rows(response.payload));const next=nextPage(response.payload);
    if(next===null)break;if(pass===MAX_PAGES-1){truncated=true;break}page=next;
  }
  return{rows:all,rateLimitRemaining,truncated};
}

export function normalizeParrotDrinkGame(input:{date:string;asOf:string;orders:JsonRecord[];items:JsonRecord[];rateLimitRemaining:number|null;truncated:boolean}):ParrotDrinkGameSnapshot{
  const finished=input.orders.filter(order=>(str(order,"status")||"").toUpperCase()==="FINISHED");
  const finishedIds=new Set(finished.map(order=>str(order,"uuid")).filter((value):value is string=>Boolean(value)));
  const active=input.items.filter(item=>(str(item,"itemStatus")||"ACTIVE").toUpperCase()==="ACTIVE"&&finishedIds.has(str(item,"orderUuid")||""));
  const drinkItems=active.filter(item=>isParrotDrinkItem({category:str(item,"categoryName"),name:str(item,"itemName")}));
  const drinkOrders=new Set(drinkItems.map(item=>str(item,"orderUuid")).filter((value):value is string=>Boolean(value))).size;
  const hourly=new Map<string,number>();
  for(const item of drinkItems){const hour=localHour(str(item,"createdAt"));if(!hour)continue;hourly.set(hour,(hourly.get(hour)||0)+num(item,"quantity"))}
  const drinks=Math.round(drinkItems.reduce((sum,item)=>sum+num(item,"quantity"),0));
  const totalActiveQuantity=Math.round(active.reduce((sum,item)=>sum+num(item,"quantity"),0));
  return{ok:true,source:"parrot",classification:"DRINK_CATEGORY_FILTER",date:input.date,asOf:input.asOf,freshness:"LIVE",summary:{drinks,excludedItems:Math.max(0,totalActiveQuantity-drinks),drinkOrders},hourly:[...hourly.entries()].map(([hour,count])=>({hour,drinks:Math.round(count)})).sort((a,b)=>a.hour.localeCompare(b.hour)),coverage:{ordersFetched:input.orders.length,itemsFetched:input.items.length,drinkItemsFetched:drinkItems.length,truncated:input.truncated,rateLimitRemaining:input.rateLimitRemaining}};
}

function cached(value:unknown,date:string):ParrotDrinkGameSnapshot|null{const row=record(value);if(row?.source!=="parrot"||row?.classification!=="DRINK_CATEGORY_FILTER"||row?.date!==date||row?.ok!==true)return null;return value as ParrotDrinkGameSnapshot}
async function snapshot(date:string,endTime:string,prefix:string){
  const scope=`${prefix}-${date}`,document=await getSharedDocument(scope),existing=cached(document?.state,date);if(existing&&Date.now()-new Date(existing.asOf).getTime()<CACHE_MS)return existing;
  const asOf=new Date().toISOString();
  try{
    const startTimestamp=`${date}T00:00:00-06:00`,endTimestamp=`${date}T${endTime}-06:00`;
    const orders=await paged("/v1/orders",startTimestamp,endTimestamp);const items=await paged("/v2/order-items",startTimestamp,endTimestamp);
    const result=normalizeParrotDrinkGame({date,asOf,orders:orders.rows,items:items.rows,rateLimitRemaining:items.rateLimitRemaining??orders.rateLimitRemaining,truncated:orders.truncated||items.truncated});
    const saved=await saveSharedDocument(scope,result,document?.revision||0,"SYSTEM · Parrot drink game sync");if(saved.ok)return result;
    const concurrent=await getSharedDocument(scope);return cached(concurrent?.state,date)||result;
  }catch(error){if(existing)return{...existing,freshness:"STALE" as const,warning:`Parrot drink refresh failed: ${error instanceof Error?error.message:"Unknown error"}`};throw error}
}

export async function getParrotDrinkGameTodaySnapshot(){
 const date=localDate(),document=await getSharedDocument(`parrot-report-items-${date}`),state=record(document?.state);
 const projection=cached(state?.liveDrinkGame,date);
 if(!projection||projection.asOf!==state?.asOf)throw new Error('Coordinated Parrot drink-category source is unavailable. Current state is unknown.');
 return retainedLiveValue(projection,'Parrot drink-category source');
}
export async function getParrotDrinkGameYesterdaySnapshot(){const date=previousDate(localDate(new Date()));return snapshot(date,"23:59:59","parrot-drink-game-yesterday")}
