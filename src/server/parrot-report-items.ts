import {serviceProductParts} from './bar-service-products';
import {getIntegrationSecret} from "@/server/integration-secrets";
import {normalizeParrotDrinkGame} from './parrot-drink-game';
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {APAPACHO_PARROT_STORES,normalizeParrotSnapshot,type ParrotTodaySnapshot} from "@/server/parrot";
import {LIVE_REFRESH_MS,liveSourceRefreshAllowed,retainedLiveValue} from './live-source-policy';
import {releaseSharedRefreshLease,tryAcquireSharedRefreshLease,waitForSharedSnapshot} from "@/server/shared-refresh-lease";
import {beerNamesFromInventoryState,hourlyBeerOther,type BarHourlyDrinkMix} from "@/domain/bar-drink-mix";
import {isClosedParrotSnapshot} from "@/server/parrot-date-coverage";
import type {BarSourceState} from "@/domain/bar-source-state";
import {getArchivedParrotDays} from "@/server/parrot-history-read";
import {volume} from '@/domain/counter-watch';
import {finishedOrdersByCreation,overnightSales} from './bar-overnight-sales';
import {parrotLiveScope,parrotLiveIdentity} from './parrot-live-population';

const API_BASE="https://api.parrot.rest/external";
const SECRET_NAME="houseos_parrot_api_key";
const PAGE_SIZE=100;
const MAX_PAGES=20;
const TODAY_TTL_MS=LIVE_REFRESH_MS;
const HISTORICAL_TTL_MS=24*60*60_000;
const REFRESH_LEASE_MS=90_000;
const RATE_LIMIT_DEFAULT_MS=10_500;
const RATE_LIMIT_MAX_MS=20_000;
const RATE_LIMIT_RETRIES=1;
const REPORT_SCHEMA_VERSION=5;

type JsonRecord=Record<string,unknown>;
export type ParrotSoldItem={name:string;category:string|null;quantity:number;revenue:number};
export type ParrotSoldItemsReport={
  /** Same-population live order projection, committed atomically with item detail. */
  liveSales?:ParrotTodaySnapshot;
  ok:true;
  schemaVersion:5;
  source:"parrot";
  date:string;
  asOf:string;
  freshness:"LIVE"|"STALE";
  sourceState:BarSourceState;
  warning?:string;
  financial:{netSales:number;grossSales:number;discounts:number;finishedOrders:number;itemsSold:number;averageOrder:number};
  summary:{distinctItems:number;quantity:number;lineRevenue:number};
  items:ParrotSoldItem[];
  hourlyMix:BarHourlyDrinkMix[];
  coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null;itemsComplete:boolean;hourlyComplete:boolean;source:"ARCHIVE"|"PROVIDER"};
};

const record=(value:unknown):JsonRecord|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null;
const text=(row:JsonRecord|null,key:string)=>{const value=row?.[key];return typeof value==="string"&&value.trim()?value.trim():null};
const numberValue=(row:JsonRecord|null,key:string)=>{const value=row?.[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value);return 0};
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const dataRows=(payload:unknown)=>{const root=record(payload);return Array.isArray(root?.data)?root!.data.map(record).filter(Boolean) as JsonRecord[]:[]};
const nextPage=(payload:unknown)=>{const root=record(payload),pagination=record(root?.pagination),next=pagination?.next;if(typeof next==="number"&&Number.isFinite(next))return next;if(typeof next==="string"&&next.trim()&&Number.isFinite(Number(next)))return Number(next);return null};
const mexicoDate=(now=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
const mexicoTime=(now=new Date())=>new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(now);
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

export function parrotRetryDelayMs(retryAfter:string|null,message:string|null){
  const headerSeconds=retryAfter&&Number.isFinite(Number(retryAfter))?Number(retryAfter):null;
  const messageSeconds=message?.match(/wait(?:\s+for)?(?:\s+at\s+least)?\s+(\d+(?:\.\d+)?)\s*seconds?/i)?.[1];
  const seconds=headerSeconds??(messageSeconds&&Number.isFinite(Number(messageSeconds))?Number(messageSeconds):null);
  if(seconds===null)return RATE_LIMIT_DEFAULT_MS;
  return Math.max(1_000,Math.ceil(seconds*1000)+500);
}

function cached(value:unknown,date:string):ParrotSoldItemsReport|null{
  const row=record(value);
  const financial=record(row?.financial);
  return row?.ok===true&&row.schemaVersion===REPORT_SCHEMA_VERSION&&row.source==="parrot"&&row.date===date&&Array.isArray(row.items)&&Array.isArray(row.hourlyMix)&&financial&&["netSales","grossSales","discounts","finishedOrders","itemsSold","averageOrder"].every(key=>typeof financial[key]==="number"&&Number.isFinite(financial[key] as number))?value as ParrotSoldItemsReport:null;
}

async function requestPage(path:string,startTimestamp:string,endTimestamp:string,page:number,deadline:number){
  const token=await getIntegrationSecret(SECRET_NAME);
  const url=new URL(`${API_BASE}${path}`);
  for(const [key,value] of [["startTimestamp",startTimestamp],["endTimestamp",endTimestamp],["pageSize",String(PAGE_SIZE)],["page",String(page)],["sort","createdAt"]] as const)url.searchParams.append(key,value);
  for(const store of APAPACHO_PARROT_STORES)url.searchParams.append("storeUUID",store.uuid);

  for(let attempt=0;attempt<=RATE_LIMIT_RETRIES;attempt++){
    const remaining=deadline-Date.now();if(remaining<=0)throw new Error("Parrot report time budget exhausted; coverage is unavailable.");
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.min(12000,remaining));
    try{
      const response=await fetch(url,{method:"GET",cache:"no-store",signal:controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`}});
      const raw=await response.text();let payload:unknown=null;try{payload=raw?JSON.parse(raw):null}catch{payload=null}
      const row=record(payload),message=text(row,"message")||text(row,"error")||`Parrot request failed (${response.status}).`;
      if(response.status===429&&attempt<RATE_LIMIT_RETRIES){
        const delay=parrotRetryDelayMs(response.headers.get("retry-after"),message);
        if(delay>RATE_LIMIT_MAX_MS||delay>=deadline-Date.now())throw new Error("Parrot rate-limit cooldown exceeds the bounded report budget. Retry later.");
        await sleep(delay);
        continue;
      }
      if(!response.ok)throw new Error(message);
      const header=response.headers.get("x-rate-limit-remaining");
      return{payload,rateLimitRemaining:header!==null&&Number.isFinite(Number(header))?Number(header):null};
    }finally{clearTimeout(timer)}
  }
  throw new Error("Parrot sold-item request exhausted its rate-limit retry.");
}

async function paged(path:string,startTimestamp:string,endTimestamp:string,deadline:number){
  const rows:JsonRecord[]=[],seenPages=new Set<number>(),seenIds=new Set<string>();let page=0,rateLimitRemaining:number|null=null,truncated=false;
  for(let pass=0;pass<MAX_PAGES;pass++){
    if(Date.now()>=deadline){truncated=true;break}
    if(seenPages.has(page))throw new Error("Parrot pagination repeated a page; item coverage is unavailable.");
    seenPages.add(page);
    const response=await requestPage(path,startTimestamp,endTimestamp,page,deadline);rateLimitRemaining=response.rateLimitRemaining;
    const root=record(response.payload),pagination=record(root?.pagination),batch=dataRows(response.payload);
    if(!Array.isArray(root?.data)||!pagination||!("next" in pagination))throw new Error("Parrot pagination metadata is unavailable.");
    for(const row of batch){const id=text(row,"uuid");if(!id||seenIds.has(id))throw new Error("Parrot pagination contains missing or duplicate identities; retry the report.");seenIds.add(id)}
    rows.push(...batch);const next=nextPage(response.payload);
    if(pagination.next!==null&&(next===null||!Number.isSafeInteger(next)||next<0||!batch.length))throw new Error("Parrot pagination continuation is invalid.");
    if(next===null)break;
    if(pass===MAX_PAGES-1||rateLimitRemaining===0){truncated=true;break}
    page=next;
  }
  return{rows,rateLimitRemaining,truncated};
}

export function normalizeParrotSoldItems(input:{date:string;asOf:string;orders:JsonRecord[];items:JsonRecord[];truncated:boolean;rateLimitRemaining:number|null;inventoryBeerNames?:string[]}):ParrotSoldItemsReport{
  const finished=input.orders.filter(order=>(text(order,"status")||"").toUpperCase()==="FINISHED");
  const finishedIds=new Set(finished.map(order=>text(order,"uuid")).filter((value):value is string=>Boolean(value)));
  const active=input.items.filter(item=>(text(item,"itemStatus")||"ACTIVE").toUpperCase()==="ACTIVE"&&finishedIds.has(text(item,"orderUuid")||""));
  const aggregate=new Map<string,ParrotSoldItem>();
  const hourlyLines:Array<{name:string;category:string|null;quantity:number;createdAt:string|null}>=[];
  for(const item of active){
    const name=text(item,"itemName")||"Unnamed item",category=text(item,"categoryName"),quantity=numberValue(item,"quantity"),revenue=numberValue(item,"total");
    if(quantity<=0)continue;
    const key=`${name.toLocaleLowerCase("es-MX")}::${(category||"").toLocaleLowerCase("es-MX")}`;
    const current=aggregate.get(key)||{name,category,quantity:0,revenue:0};current.quantity+=quantity;current.revenue+=revenue;aggregate.set(key,current);
    hourlyLines.push({name,category,quantity,createdAt:text(item,"createdAt")});
  }
  const items=[...aggregate.values()].map(item=>({...item,quantity:round(item.quantity),revenue:round(item.revenue)})).sort((a,b)=>b.quantity-a.quantity||b.revenue-a.revenue||a.name.localeCompare(b.name,"es"));
  const hourlyMix=hourlyBeerOther(hourlyLines,input.inventoryBeerNames||[]);
  const knownOrderIds=new Set(input.orders.map(order=>text(order,"uuid")).filter(Boolean));
  const itemsComplete=!input.truncated&&!input.items.some(item=>(text(item,"itemStatus")||"ACTIVE").toUpperCase()==="ACTIVE"&&!knownOrderIds.has(text(item,"orderUuid")));
  const hourlyComplete=itemsComplete&&round(hourlyMix.reduce((sum,row)=>sum+row.beer+row.other,0))===round(items.reduce((sum,item)=>sum+item.quantity,0));
  const netSales=round(finished.reduce((sum,order)=>sum+numberValue(order,"total"),0));
  const grossSales=round(finished.reduce((sum,order)=>sum+numberValue(order,"totalPrice"),0));
  const discounts=round(finished.reduce((sum,order)=>sum+numberValue(order,"totalDiscounts"),0));
  const itemsSold=round(items.reduce((sum,item)=>sum+item.quantity,0));
  return{ok:true,schemaVersion:5,source:"parrot",date:input.date,asOf:input.asOf,freshness:"LIVE",sourceState:itemsComplete&&hourlyComplete?"LIVE":"INCOMPLETE",financial:{netSales,grossSales,discounts,finishedOrders:finished.length,itemsSold,averageOrder:finished.length?round(netSales/finished.length):0},summary:{distinctItems:items.length,quantity:itemsSold,lineRevenue:round(items.reduce((sum,item)=>sum+item.revenue,0))},items,hourlyMix,coverage:{ordersFetched:input.orders.length,itemsFetched:input.items.length,truncated:input.truncated,rateLimitRemaining:input.rateLimitRemaining,itemsComplete,hourlyComplete,source:"PROVIDER"}};
}

async function readParrotSoldItemsReport(date:string,options:{refresh?:boolean;savedOnly?:boolean;allowRetainedDay?:boolean}={}):Promise<ParrotSoldItemsReport>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error("Parrot sold-items date must be YYYY-MM-DD.");
  const now=new Date(),today=mexicoDate(now);if(date>today)throw new Error("Parrot sold items cannot be requested for a future service date.");
  const historical=date<today;
  if(options.savedOnly&&date!==today&&!options.allowRetainedDay)throw new Error('Saved current-day Parrot report is unavailable for this calendar date. Current state is unknown.');
  let archiveWarning:string|undefined;
  if(historical){
    try{
      const archive=(await getArchivedParrotDays(date,date,true)).get(date);
      if(archive?.itemDetail&&archive.lastSyncAt){
        const inventory=await getSharedDocument("parrot-inventory-apapacho");
        const report=normalizeParrotSoldItems({date,asOf:archive.lastSyncAt,...archive.itemDetail,truncated:false,rateLimitRemaining:null,inventoryBeerNames:beerNamesFromInventoryState(inventory?.state)});
        return{...report,sourceState:report.sourceState==="INCOMPLETE"?"INCOMPLETE":"CLOSED",coverage:{...report.coverage,source:"ARCHIVE"}};
      }
      archiveWarning="Complete closed-day item archive is not available; provider detail remains provisional.";
    }catch{archiveWarning="Closed-day archive read failed; provider detail remains provisional."}
  }
  const readCached=(value:unknown)=>historical||parrotLiveIdentity(value,date)?cached(value,date):null;
  const scope=historical?`parrot-report-items-${date}`:parrotLiveScope(date),document=await getSharedDocument(scope),existing=readCached(document?.state),cacheEligible=!historical||Boolean(existing&&isClosedParrotSnapshot(date,existing.asOf,now)),ttl=historical?HISTORICAL_TTL_MS:TODAY_TTL_MS;
  if(historical&&options.savedOnly){
    // A closed-day screen must never start a provider request, acquire a producer
    // lease or write a snapshot. Retained intraday evidence stays provisional.
    const coordinated=(await getSharedDocument(parrotLiveScope(date)))?.state;
    const candidates=[existing,parrotLiveIdentity(coordinated,date)?cached(coordinated,date):null].filter((row):row is ParrotSoldItemsReport=>Boolean(row&&Number.isFinite(Date.parse(row.asOf))&&Date.parse(row.asOf)<=now.getTime()));
    const retained=candidates.sort((a,b)=>Date.parse(b.asOf)-Date.parse(a.asOf))[0];
    if(!retained)throw new Error(`Saved Parrot item detail is unavailable for ${date}.`);
    return{...retained,freshness:'STALE',sourceState:retained.coverage.truncated||!retained.coverage.itemsComplete?'INCOMPLETE':'PROVISIONAL',coverage:{...retained.coverage,hourlyComplete:retained.coverage.hourlyComplete&&isClosedParrotSnapshot(date,retained.asOf,now)},warning:[archiveWarning,'Retained date-specific values; closed-day archive confirmation is unavailable. Original source time retained.'].filter(Boolean).join(' ')};
  }
  if(!historical&&(options.savedOnly||!liveSourceRefreshAllowed('PARROT'))){
    const retained=retainedLiveValue(existing,'Parrot sold items');
    return{...retained,sourceState:!retained.coverage.itemsComplete||!retained.coverage.hourlyComplete?'INCOMPLETE':retained.freshness==='STALE'?'LAST CONFIRMED':'LIVE'};
  }
  if(!options.refresh&&existing&&cacheEligible&&Date.now()-new Date(existing.asOf).getTime()<ttl)return{...existing,sourceState:!existing.coverage.itemsComplete||!existing.coverage.hourlyComplete?"INCOMPLETE":historical?existing.sourceState||"PROVISIONAL":"LIVE"};
  const lease=await tryAcquireSharedRefreshLease(scope,REFRESH_LEASE_MS);
  if(!lease.acquired){
    if(existing&&cacheEligible)return{...existing,freshness:"STALE",sourceState:existing.coverage.itemsComplete&&existing.coverage.hourlyComplete?'LAST CONFIRMED':'INCOMPLETE',warning:"Parrot sold-item refresh is already in progress. Showing the last successful House OS snapshot."};
    const concurrent=await waitForSharedSnapshot(scope,value=>{const next=readCached(value);return next&&(!historical||isClosedParrotSnapshot(date,next.asOf,now))?next:null});if(concurrent)return concurrent;
    throw new Error("Parrot sold-item initial sync is already in progress. Try again in a moment.");
  }
  try{
    const endTime=date===today?mexicoTime(now):"23:59:59",startTimestamp=`${date}T00:00:00-06:00`,endTimestamp=`${date}T${endTime}-06:00`;
    const inventoryDocument=await getSharedDocument("parrot-inventory-apapacho");
    const inventoryBeerNames=beerNamesFromInventoryState(inventoryDocument?.state);
    const deadline=Date.now()+60_000;
    const orders=await paged("/v1/orders",startTimestamp,endTimestamp,deadline);
    const items=orders.rateLimitRemaining===0?{rows:[],truncated:true,rateLimitRemaining:0}:await paged("/v2/order-items",startTimestamp,endTimestamp,deadline);
    const normalized=normalizeParrotSoldItems({date,asOf:new Date().toISOString(),orders:orders.rows,items:items.rows,truncated:orders.truncated||items.truncated,rateLimitRemaining:items.rateLimitRemaining??orders.rateLimitRemaining,inventoryBeerNames});
    const liveSales=historical?undefined:normalizeParrotSnapshot({date,asOf:normalized.asOf,orders:orders.rows,items:items.rows,rateLimitRemaining:normalized.coverage.rateLimitRemaining,truncated:orders.truncated||items.truncated});
    const liveDrinkGame=historical?undefined:normalizeParrotDrinkGame({date,asOf:normalized.asOf,orders:orders.rows,items:items.rows,rateLimitRemaining:normalized.coverage.rateLimitRemaining,truncated:orders.truncated||items.truncated});
    const overnight = historical ? null : overnightSales(date,endTimestamp,{orders:orders.rows,items:items.rows},!normalized.coverage.truncated && normalized.coverage.itemsComplete);
    const serviceProducts=normalized.coverage.itemsComplete?serviceProductParts(date,{orders:orders.rows,items:items.rows}):null;
    // Private half-hour totals only. No added provider calls, order IDs or guest data.
    const counterWatch=historical||normalized.sourceState!=='LIVE'?null:(()=>{
      const finished=finishedOrdersByCreation(date,{orders:orders.rows,items:items.rows});
      if(!finished||finished.length!==normalized.financial.finishedOrders||new Set(finished.map(o=>o.id)).size!==finished.length)return null;
      const created=new Map(orders.rows.map(o=>[o.uuid,Date.parse(String(o.createdAt))]));
      return volume(finished.filter(o=>o.net>0).map(o=>created.get(o.id)!),Date.parse(endTimestamp),Date.parse(startTimestamp));
    })();
    const snapshot={...normalized,...(counterWatch?{counterWatch}:{}),serviceProducts,liveSales,liveDrinkGame,...(overnight?{overnightSales:overnight}:{}),...(!historical?{coordinatedVersion:1,propertyId:process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'}:{}),sourceState:normalized.sourceState==="INCOMPLETE"?"INCOMPLETE" as const:historical?"PROVISIONAL" as const:"LIVE" as const,warning:archiveWarning};
    const latest=await getSharedDocument(scope),saved=await saveSharedDocument(scope,snapshot,latest?.revision||0,"SYSTEM · Parrot report items sync");if(saved.ok)return snapshot;
    const concurrent=readCached((await getSharedDocument(scope))?.state);
    if(concurrent&&(!historical||isClosedParrotSnapshot(date,concurrent.asOf,now)))return concurrent;
    throw new Error('Parrot canonical save conflicted; the new source population was not committed.');
  }catch(error){
    if(existing&&cacheEligible)return{...existing,freshness:"STALE",sourceState:existing.coverage.itemsComplete&&existing.coverage.hourlyComplete?'LAST CONFIRMED':'INCOMPLETE',warning:`Parrot item refresh failed: ${error instanceof Error?error.message:"Unknown error"}`};
    throw error;
  }finally{await releaseSharedRefreshLease(lease)}
}

/** Internal projections share a durable population but never inflate public report views. */
export async function getParrotSoldItemsReport(date:string,options:{refresh?:boolean;savedOnly?:boolean;allowRetainedDay?:boolean}={}):Promise<ParrotSoldItemsReport>{
 const value=await readParrotSoldItemsReport(date,options);
 const {counterWatch:_watch,serviceProducts:_products,overnightSales:_overnight,liveSales:_sales,liveDrinkGame:_drinks,coordinatedVersion:_version,propertyId:_property,...report}=value as ParrotSoldItemsReport&{counterWatch?:unknown;serviceProducts?:unknown;overnightSales?:unknown;liveDrinkGame?:unknown;coordinatedVersion?:number;propertyId?:string};
 return report;
}
