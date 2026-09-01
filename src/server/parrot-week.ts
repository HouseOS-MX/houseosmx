import {getIntegrationSecret} from "@/server/integration-secrets";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {APAPACHO_PARROT_STORES} from "@/server/parrot";
import {operatingWeek} from "@/domain/operating-week";

const API_BASE="https://api.parrot.rest/external";
const SECRET_NAME="houseos_parrot_api_key";
const CACHE_MS=5*60_000;
const PAGE_SIZE=100;
const MAX_PAGES_PER_FEED=8;
const TZ="America/Mexico_City";

type JsonRecord=Record<string,unknown>;
export type ParrotWeekDay={date:string;day:string;status:"COMPLETE"|"LIVE"|"FUTURE";revenue:number;grossSales:number;discounts:number;orders:number;itemsSold:number;averageOrder:number};
export type ParrotWeekSnapshot={
  ok:true;source:"parrot";asOf:string;freshness:"LIVE"|"STALE";warning?:string;
  week:{weekNumber:number;weekYear:number;monday:string;sunday:string;label:string};
  summary:{revenue:number;grossSales:number;discounts:number;orders:number;itemsSold:number;averageOrder:number;bestDay:string|null;bestDayRevenue:number;samePointLastWeekRevenue:number;vsSamePointLastWeekPct:number|null;lastFullWeekRevenue:number};
  days:ParrotWeekDay[];
  comparison:{monday:string;sunday:string;through:string;label:string};
  coverage:{ordersFetched:number;itemsFetched:number;previousWeekOrdersFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function str(row:JsonRecord|null,key:string){const value=row?.[key];return typeof value==="string"&&value.trim()?value.trim():null}
function num(row:JsonRecord|null,key:string){const value=row?.[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value);return 0}
function dataRows(payload:unknown){const root=record(payload);return Array.isArray(root?.data)?root!.data.map(record).filter(Boolean) as JsonRecord[]:[]}
function nextPage(payload:unknown){const root=record(payload),pagination=record(root?.pagination),next=pagination?.next;if(typeof next==="number"&&Number.isFinite(next))return next;if(typeof next==="string"&&next.trim()&&Number.isFinite(Number(next)))return Number(next);return null}
function round(value:number){return Math.round((value+Number.EPSILON)*100)/100}
function shiftDate(date:string,days:number){const [y,m,d]=date.split("-").map(Number);return new Date(Date.UTC(y,m-1,d+days,12)).toISOString().slice(0,10)}
function mexicoParts(value:Date){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(value);const get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)?.value||"00";return{date:`${get("year")}-${get("month")}-${get("day")}`,time:`${get("hour")}:${get("minute")}:${get("second")}`}}
function mexicoDateOf(value:string|null){if(!value)return null;const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return null;return mexicoParts(parsed).date}
function mexicoTimeOf(value:string|null){if(!value)return null;const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return null;return mexicoParts(parsed).time}
function weekday(date:string){return new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short"}).format(new Date(`${date}T12:00:00Z`)).toUpperCase()}
function cacheCandidate(value:unknown,monday:string):ParrotWeekSnapshot|null{const row=record(value),week=record(row?.week);return row?.ok===true&&row?.source==="parrot"&&week?.monday===monday?value as ParrotWeekSnapshot:null}

async function request(path:string,query:Array<[string,string|number]>) {
  const token=await getIntegrationSecret(SECRET_NAME);const url=new URL(`${API_BASE}${path}`);for(const [key,value] of query)url.searchParams.append(key,String(value));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
  try{
    const response=await fetch(url,{method:"GET",cache:"no-store",signal:controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`}});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok)throw new Error(`Parrot request failed (${response.status}).`);
    const remainingHeader=response.headers.get("x-rate-limit-remaining"),remaining=remainingHeader!==null&&Number.isFinite(Number(remainingHeader))?Number(remainingHeader):null;
    return{payload,rateLimitRemaining:remaining};
  }finally{clearTimeout(timer)}
}

async function paged(path:string,startTimestamp:string,endTimestamp:string){
  const rows:JsonRecord[]=[];let page=0,rateLimitRemaining:number|null=null,truncated=false;
  for(let pass=0;pass<MAX_PAGES_PER_FEED;pass++){
    const query:Array<[string,string|number]>=[["startTimestamp",startTimestamp],["endTimestamp",endTimestamp],["pageSize",PAGE_SIZE],["page",page],["sort","createdAt"]];
    for(const store of APAPACHO_PARROT_STORES)query.push(["storeUUID",store.uuid]);
    const response=await request(path,query);rateLimitRemaining=response.rateLimitRemaining;rows.push(...dataRows(response.payload));const next=nextPage(response.payload);
    if(next===null)break;if(pass===MAX_PAGES_PER_FEED-1){truncated=true;break}page=next;
  }
  return{rows,rateLimitRemaining,truncated};
}

function summarizeDay(date:string,orders:JsonRecord[],items:JsonRecord[],status:ParrotWeekDay["status"]):ParrotWeekDay{
  const finished=orders.filter(order=>(str(order,"status")||"").toUpperCase()==="FINISHED"&&mexicoDateOf(str(order,"finishedAt")||str(order,"createdAt"))===date);
  const ids=new Set(finished.map(order=>str(order,"uuid")).filter((value):value is string=>Boolean(value)));
  const activeItems=items.filter(item=>(str(item,"itemStatus")||"ACTIVE").toUpperCase()==="ACTIVE"&&ids.has(str(item,"orderUuid")||""));
  const revenue=finished.reduce((sum,row)=>sum+num(row,"total"),0),gross=finished.reduce((sum,row)=>sum+num(row,"totalPrice"),0),discounts=finished.reduce((sum,row)=>sum+num(row,"totalDiscounts"),0),itemsSold=activeItems.reduce((sum,row)=>sum+num(row,"quantity"),0);
  return{date,day:weekday(date),status,revenue:round(revenue),grossSales:round(gross),discounts:round(discounts),orders:finished.length,itemsSold:Math.round(itemsSold),averageOrder:finished.length?round(revenue/finished.length):0};
}

function orderRevenue(rows:JsonRecord[]){return round(rows.filter(row=>(str(row,"status")||"").toUpperCase()==="FINISHED").reduce((sum,row)=>sum+num(row,"total"),0))}

export async function getParrotWeekSnapshot():Promise<ParrotWeekSnapshot>{
  const now=new Date(),local=mexicoParts(now),week=operatingWeek(local.date),scope=`parrot-week-${week.monday}`,document=await getSharedDocument(scope),cached=cacheCandidate(document?.state,week.monday);
  if(cached&&Date.now()-new Date(cached.asOf).getTime()<CACHE_MS)return cached;
  try{
    const previousMonday=shiftDate(week.monday,-7),previousSunday=shiftDate(week.sunday,-7),comparisonThrough=shiftDate(local.date,-7);
    const [currentOrders,currentItems,previousOrders]=await Promise.all([
      paged("/v1/orders",`${week.monday}T00:00:00-06:00`,`${local.date}T${local.time}-06:00`),
      paged("/v2/order-items",`${week.monday}T00:00:00-06:00`,`${local.date}T${local.time}-06:00`),
      paged("/v1/orders",`${previousMonday}T00:00:00-06:00`,`${previousSunday}T23:59:59-06:00`),
    ]);
    const days=Array.from({length:7},(_,index)=>{const date=shiftDate(week.monday,index),status:ParrotWeekDay["status"]=date<local.date?"COMPLETE":date===local.date?"LIVE":"FUTURE";return summarizeDay(date,currentOrders.rows,currentItems.rows,status)});
    const liveDays=days.filter(day=>day.status!=="FUTURE"),revenue=round(liveDays.reduce((sum,day)=>sum+day.revenue,0)),grossSales=round(liveDays.reduce((sum,day)=>sum+day.grossSales,0)),discounts=round(liveDays.reduce((sum,day)=>sum+day.discounts,0)),orders=liveDays.reduce((sum,day)=>sum+day.orders,0),itemsSold=liveDays.reduce((sum,day)=>sum+day.itemsSold,0);
    const best=[...liveDays].sort((a,b)=>b.revenue-a.revenue)[0]||null;
    const previousFinished=previousOrders.rows.filter(row=>(str(row,"status")||"").toUpperCase()==="FINISHED");
    const samePointRows=previousFinished.filter(row=>{const stamp=str(row,"finishedAt")||str(row,"createdAt"),date=mexicoDateOf(stamp),time=mexicoTimeOf(stamp);if(!date||!time)return false;return date<comparisonThrough||(date===comparisonThrough&&time<=local.time)});
    const samePointLastWeekRevenue=orderRevenue(samePointRows),lastFullWeekRevenue=orderRevenue(previousFinished),vsSamePointLastWeekPct=samePointLastWeekRevenue>0?round((revenue-samePointLastWeekRevenue)/samePointLastWeekRevenue*100):null;
    const snapshot:ParrotWeekSnapshot={ok:true,source:"parrot",asOf:now.toISOString(),freshness:"LIVE",week,summary:{revenue,grossSales,discounts,orders,itemsSold,averageOrder:orders?round(revenue/orders):0,bestDay:best?.date||null,bestDayRevenue:best?.revenue||0,samePointLastWeekRevenue,vsSamePointLastWeekPct,lastFullWeekRevenue},days,comparison:{monday:previousMonday,sunday:previousSunday,through:comparisonThrough,label:`Same point last week · ${previousMonday} → ${comparisonThrough} ${local.time.slice(0,5)}`},coverage:{ordersFetched:currentOrders.rows.length,itemsFetched:currentItems.rows.length,previousWeekOrdersFetched:previousOrders.rows.length,truncated:currentOrders.truncated||currentItems.truncated||previousOrders.truncated,rateLimitRemaining:currentItems.rateLimitRemaining??currentOrders.rateLimitRemaining??previousOrders.rateLimitRemaining}};
    const saved=await saveSharedDocument(scope,snapshot,document?.revision||0,"SYSTEM · Parrot weekly sync");if(saved.ok)return snapshot;const concurrent=await getSharedDocument(scope);return cacheCandidate(concurrent?.state,week.monday)||snapshot;
  }catch(error){if(cached)return{...cached,freshness:"STALE",warning:`Parrot weekly refresh failed: ${error instanceof Error?error.message:"Unknown error"}`};throw error}
}
