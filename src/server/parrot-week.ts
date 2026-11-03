import {getIntegrationSecret} from "@/server/integration-secrets";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {APAPACHO_PARROT_STORES} from "@/server/parrot";
import {releaseSharedRefreshLease,tryAcquireSharedRefreshLease,waitForSharedSnapshot} from "@/server/shared-refresh-lease";
import {operatingWeek} from "@/domain/operating-week";
import type {BarPaceModel} from "@/domain/bar-live-pace";
import type {BarSourceState} from "@/domain/bar-source-state";

const API_BASE="https://api.parrot.rest/external";
const SECRET_NAME="houseos_parrot_api_key";
const CACHE_MS=5*60_000;
const REFRESH_LEASE_MS=90_000;
const PAGE_SIZE=100;
const MAX_PAGES_PER_FEED=8;
const TZ="America/Mexico_City";

type JsonRecord=Record<string,unknown>;
export type ParrotWeekDay={date:string;day:string;status:"COMPLETE"|"LIVE"|"FUTURE"|"UNAVAILABLE"|"INCOMPLETE";sourceState?:BarSourceState;sourceStatus?:string;revenue:number|null;grossSales:number|null;discounts:number|null;orders:number|null;itemsSold:number|null;averageOrder:number|null;previousRevenue:number|null;previousVsPct:number|null};
export type ParrotWeekSnapshot={
  ok:true;schemaVersion?:number;source:"parrot";asOf:string;freshness:"LIVE"|"STALE"|"PARTIAL";warning?:string;
  refreshSucceeded?:boolean;
  week:{weekNumber:number;weekYear:number;monday:string;sunday:string;label:string};
  summary:{revenue:number|null;grossSales:number|null;discounts:number|null;orders:number|null;itemsSold:number|null;averageOrder:number|null;bestDay:string|null;bestDayRevenue:number|null;samePointLastWeekRevenue:number|null;vsSamePointLastWeekPct:number|null;lastFullWeekRevenue:number|null;elapsedDays:number;availableElapsedDays:number;closedRevenue:number|null;closedDays:number;closedDaysAvailable:number};
  days:ParrotWeekDay[];
  paceModel?:BarPaceModel|null;
  comparison:{monday:string;sunday:string;through:string;label:string};
  coverage:{ordersFetched:number;itemsFetched:number;previousWeekOrdersFetched:number;currentDaysAvailable:number;previousDaysAvailable:number;truncated:boolean;rateLimitRemaining:number|null};
};

type Feed={rows:JsonRecord[];rateLimitRemaining:number|null;truncated:boolean};
type DayFeed={date:string;orders:Feed;items:Feed|null};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function str(row:JsonRecord|null,key:string){const value=row?.[key];return typeof value==="string"&&value.trim()?value.trim():null}
function num(row:JsonRecord|null,key:string){const value=row?.[key];if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"&&value.trim()&&Number.isFinite(Number(value)))return Number(value);return 0}
function dataRows(payload:unknown){const root=record(payload);return Array.isArray(root?.data)?root!.data.map(record).filter(Boolean) as JsonRecord[]:[]}
function nextPage(payload:unknown){const root=record(payload),pagination=record(root?.pagination),next=pagination?.next;if(typeof next==="number"&&Number.isFinite(next))return next;if(typeof next==="string"&&next.trim()&&Number.isFinite(Number(next)))return Number(next);return null}
function round(value:number){return Math.round((value+Number.EPSILON)*100)/100}
function shiftDate(date:string,days:number){const [y,m,d]=date.split("-").map(Number);return new Date(Date.UTC(y,m-1,d+days,12)).toISOString().slice(0,10)}
function mexicoParts(value:Date){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(value);const get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)?.value||"00";return{date:`${get("year")}-${get("month")}-${get("day")}`,time:`${get("hour")}:${get("minute")}:${get("second")}`}}
function mexicoTimeOf(value:string|null){if(!value)return null;const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return null;return mexicoParts(parsed).time}
function weekday(date:string){return new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short"}).format(new Date(`${date}T12:00:00Z`)).toUpperCase()}
function cacheCandidate(value:unknown,monday:string):ParrotWeekSnapshot|null{const row=record(value),week=record(row?.week);return row?.ok===true&&row?.source==="parrot"&&week?.monday===monday?value as ParrotWeekSnapshot:null}
function messageFrom(payload:unknown,status:number){const row=record(payload);for(const key of ["error","message","detail"]){const value=row?.[key];if(typeof value==="string"&&value.trim())return value.trim().slice(0,220)}return `Parrot request failed (${status}).`}

async function request(path:string,query:Array<[string,string|number]>) {
  const token=await getIntegrationSecret(SECRET_NAME);const url=new URL(`${API_BASE}${path}`);for(const [key,value] of query)url.searchParams.append(key,String(value));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
  try{
    const response=await fetch(url,{method:"GET",cache:"no-store",signal:controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`}});
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}
    if(!response.ok)throw new Error(messageFrom(payload,response.status));
    const remainingHeader=response.headers.get("x-rate-limit-remaining"),remaining=remainingHeader!==null&&Number.isFinite(Number(remainingHeader))?Number(remainingHeader):null;
    return{payload,rateLimitRemaining:remaining};
  }finally{clearTimeout(timer)}
}

async function paged(path:string,startTimestamp:string,endTimestamp:string):Promise<Feed>{
  const rows:JsonRecord[]=[];let page=0,rateLimitRemaining:number|null=null,truncated=false;
  for(let pass=0;pass<MAX_PAGES_PER_FEED;pass++){
    const query:Array<[string,string|number]>=[["startTimestamp",startTimestamp],["endTimestamp",endTimestamp],["pageSize",PAGE_SIZE],["page",page],["sort","createdAt"]];
    for(const store of APAPACHO_PARROT_STORES)query.push(["storeUUID",store.uuid]);
    const response=await request(path,query);rateLimitRemaining=response.rateLimitRemaining;rows.push(...dataRows(response.payload));const next=nextPage(response.payload);
    if(next===null)break;if(pass===MAX_PAGES_PER_FEED-1){truncated=true;break}page=next;
  }
  return{rows,rateLimitRemaining,truncated};
}

async function fetchDay(date:string,endTime:string,withItems:boolean):Promise<DayFeed>{
  const start=`${date}T00:00:00-06:00`,end=`${date}T${endTime}-06:00`;
  const orders=await paged("/v1/orders",start,end);
  const items=withItems?await paged("/v2/order-items",start,end):null;
  return{date,orders,items};
}

function summarizeDay(date:string,feed:DayFeed|null,status:ParrotWeekDay["status"]){
  if(!feed)return{date,day:weekday(date),status:"UNAVAILABLE" as const,revenue:null,grossSales:null,discounts:null,orders:null,itemsSold:null,averageOrder:null};
  const finished=feed.orders.rows.filter(order=>(str(order,"status")||"").toUpperCase()==="FINISHED");
  const ids=new Set(finished.map(order=>str(order,"uuid")).filter((value):value is string=>Boolean(value)));
  const activeItems=(feed.items?.rows??[]).filter(item=>(str(item,"itemStatus")||"ACTIVE").toUpperCase()==="ACTIVE"&&ids.has(str(item,"orderUuid")||""));
  const revenue=finished.reduce((sum,row)=>sum+num(row,"total"),0),gross=finished.reduce((sum,row)=>sum+num(row,"totalPrice"),0),discounts=finished.reduce((sum,row)=>sum+num(row,"totalDiscounts"),0),itemsSold=activeItems.reduce((sum,row)=>sum+num(row,"quantity"),0);
  return{date,day:weekday(date),status,revenue:round(revenue),grossSales:round(gross),discounts:round(discounts),orders:finished.length,itemsSold:Math.round(itemsSold),averageOrder:finished.length?round(revenue/finished.length):0};
}

function finishedOrders(feed:DayFeed|null){return feed?feed.orders.rows.filter(row=>(str(row,"status")||"").toUpperCase()==="FINISHED"):null}
function orderRevenue(rows:JsonRecord[]){return round(rows.reduce((sum,row)=>sum+num(row,"total"),0))}
function priorComparableRevenue(feed:DayFeed|null,live:boolean,localTime:string){
  const rows=finishedOrders(feed);
  if(!rows)return null;
  const comparable=live?rows.filter(row=>{const time=mexicoTimeOf(str(row,"finishedAt")||str(row,"createdAt"));return Boolean(time&&time<=localTime)}):rows;
  return orderRevenue(comparable);
}

export async function getParrotWeekSnapshot():Promise<ParrotWeekSnapshot>{
  const now=new Date(),local=mexicoParts(now),week=operatingWeek(local.date),scope=`parrot-week-${week.monday}`,document=await getSharedDocument(scope),cached=cacheCandidate(document?.state,week.monday);
  if(cached&&Date.now()-new Date(cached.asOf).getTime()<CACHE_MS)return cached;
  const lease=await tryAcquireSharedRefreshLease(scope,REFRESH_LEASE_MS);
  if(!lease.acquired){
    if(cached)return{...cached,freshness:"STALE",warning:"Parrot weekly refresh is already in progress. Showing the last successful House OS snapshot."};
    const concurrent=await waitForSharedSnapshot(scope,value=>cacheCandidate(value,week.monday),10_000);if(concurrent)return concurrent;
    throw new Error("Parrot weekly initial sync is already in progress. Try again in a moment.");
  }

  try{
    const previousMonday=shiftDate(week.monday,-7),previousSunday=shiftDate(week.sunday,-7),dayIndex=Math.max(0,Math.min(6,Math.round((new Date(`${local.date}T12:00:00Z`).getTime()-new Date(`${week.monday}T12:00:00Z`).getTime())/86_400_000))),elapsedDays=dayIndex+1,comparisonThrough=shiftDate(previousMonday,dayIndex);
    const currentDates=Array.from({length:elapsedDays},(_,index)=>shiftDate(week.monday,index));
    const previousDates=Array.from({length:7},(_,index)=>shiftDate(previousMonday,index));
    const errors:string[]=[];

    const currentResults=await Promise.all(currentDates.map(async date=>{
      try{return await fetchDay(date,date===local.date?local.time:"23:59:59",true)}catch(error){errors.push(`${date}: ${error instanceof Error?error.message:"Parrot unavailable"}`);return null}
    }));
    const previousResults=await Promise.all(previousDates.map(async date=>{
      try{return await fetchDay(date,"23:59:59",false)}catch(error){errors.push(`${date}: ${error instanceof Error?error.message:"Parrot unavailable"}`);return null}
    }));

    const currentMap=new Map(currentResults.filter((row):row is DayFeed=>Boolean(row)).map(row=>[row.date,row]));
    const previousMap=new Map(previousResults.filter((row):row is DayFeed=>Boolean(row)).map(row=>[row.date,row]));
    const days:ParrotWeekDay[]=Array.from({length:7},(_,index)=>{
      const date=shiftDate(week.monday,index);
      if(index>dayIndex)return{date,day:weekday(date),status:"FUTURE",revenue:null,grossSales:null,discounts:null,orders:null,itemsSold:null,averageOrder:null,previousRevenue:null,previousVsPct:null};
      const live=date===local.date;
      const current=summarizeDay(date,currentMap.get(date)??null,live?"LIVE":"COMPLETE");
      const previousDate=shiftDate(date,-7),previousRevenue=priorComparableRevenue(previousMap.get(previousDate)??null,live,local.time);
      const previousVsPct=current.revenue!==null&&previousRevenue!==null&&previousRevenue>0?round((current.revenue-previousRevenue)/previousRevenue*100):null;
      return{...current,previousRevenue,previousVsPct};
    });

    const elapsed=days.slice(0,elapsedDays),available=elapsed.filter(day=>day.status!=="UNAVAILABLE"),currentComplete=available.length===elapsedDays;
    const revenue=currentComplete?round(available.reduce((sum,day)=>sum+(day.revenue??0),0)):null;
    const grossSales=currentComplete?round(available.reduce((sum,day)=>sum+(day.grossSales??0),0)):null;
    const discounts=currentComplete?round(available.reduce((sum,day)=>sum+(day.discounts??0),0)):null;
    const orders=currentComplete?available.reduce((sum,day)=>sum+(day.orders??0),0):null;
    const itemsSold=currentComplete?available.reduce((sum,day)=>sum+(day.itemsSold??0),0):null;
    const best=[...available].filter(day=>day.revenue!==null).sort((a,b)=>(b.revenue??0)-(a.revenue??0))[0]??null;
    const closedDays=dayIndex,closedRows=days.slice(0,closedDays),closedAvailable=closedRows.filter(day=>day.status==="COMPLETE"),closedDaysAvailable=closedAvailable.length;
    const closedRevenue=closedDays===0?0:closedDaysAvailable===closedDays?round(closedAvailable.reduce((sum,day)=>sum+(day.revenue??0),0)):null;

    const previousAvailable=previousDates.filter(date=>previousMap.has(date));
    const allPreviousAvailable=previousAvailable.length===7;
    const lastFullWeekRevenue=allPreviousAvailable?orderRevenue(previousDates.flatMap(date=>finishedOrders(previousMap.get(date)??null)??[])):null;
    const samePointFeeds=previousDates.slice(0,elapsedDays).map(date=>previousMap.get(date)??null);
    const samePointComplete=samePointFeeds.every(Boolean);
    let samePointLastWeekRevenue:number|null=null;
    if(samePointComplete){
      const rows=samePointFeeds.flatMap((feed,index)=>{
        const finished=finishedOrders(feed)??[];
        if(index<dayIndex)return finished;
        return finished.filter(row=>{const time=mexicoTimeOf(str(row,"finishedAt")||str(row,"createdAt"));return Boolean(time&&time<=local.time)});
      });
      samePointLastWeekRevenue=orderRevenue(rows);
    }
    const vsSamePointLastWeekPct=revenue!==null&&samePointLastWeekRevenue!==null&&samePointLastWeekRevenue>0?round((revenue-samePointLastWeekRevenue)/samePointLastWeekRevenue*100):null;
    const allFeeds=[...currentResults,...previousResults].filter((row):row is DayFeed=>Boolean(row));
    const ordersFetched=currentResults.filter((row):row is DayFeed=>Boolean(row)).reduce((sum,row)=>sum+row.orders.rows.length,0);
    const itemsFetched=currentResults.filter((row):row is DayFeed=>Boolean(row)).reduce((sum,row)=>sum+(row.items?.rows.length??0),0);
    const previousWeekOrdersFetched=previousResults.filter((row):row is DayFeed=>Boolean(row)).reduce((sum,row)=>sum+row.orders.rows.length,0);
    const rateLimitRemaining=allFeeds.map(row=>row.items?.rateLimitRemaining??row.orders.rateLimitRemaining).find(value=>value!==null)??null;
    const truncated=allFeeds.some(row=>row.orders.truncated||Boolean(row.items?.truncated));
    const freshness:ParrotWeekSnapshot["freshness"]=errors.length?"PARTIAL":"LIVE";
    const warning=errors.length?`Some Parrot daily reads failed (${errors.length}). Available days remain visible; unavailable days are not treated as zero sales.`:undefined;

    const snapshot:ParrotWeekSnapshot={
      ok:true,source:"parrot",asOf:now.toISOString(),freshness,warning,week,
      summary:{revenue,grossSales,discounts,orders,itemsSold,averageOrder:revenue!==null&&orders!==null&&orders>0?round(revenue/orders):revenue===0?0:null,bestDay:best?.date??null,bestDayRevenue:best?.revenue??null,samePointLastWeekRevenue,vsSamePointLastWeekPct,lastFullWeekRevenue,elapsedDays,availableElapsedDays:available.length,closedRevenue,closedDays,closedDaysAvailable},
      days,
      comparison:{monday:previousMonday,sunday:previousSunday,through:comparisonThrough,label:`Same point last week · ${previousMonday} → ${comparisonThrough} ${local.time.slice(0,5)}`},
      coverage:{ordersFetched,itemsFetched,previousWeekOrdersFetched,currentDaysAvailable:available.length,previousDaysAvailable:previousAvailable.length,truncated,rateLimitRemaining},
    };
    const latest=await getSharedDocument(scope),saved=await saveSharedDocument(scope,snapshot,latest?.revision||0,"SYSTEM · Parrot weekly sync");
    if(saved.ok)return snapshot;
    const concurrent=await getSharedDocument(scope);
    return cacheCandidate(concurrent?.state,week.monday)||snapshot;
  }catch(error){
    if(cached)return{...cached,freshness:"STALE",warning:`Parrot weekly refresh failed: ${error instanceof Error?error.message:"Unknown error"}`};
    throw error;
  }finally{await releaseSharedRefreshLease(lease)}
}
