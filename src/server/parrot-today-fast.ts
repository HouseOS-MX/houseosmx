import {getIntegrationSecret} from "@/server/integration-secrets";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {APAPACHO_PARROT_STORES,normalizeParrotSnapshot,type ParrotTodaySnapshot} from "@/server/parrot";
import {releaseSharedRefreshLease,tryAcquireSharedRefreshLease,waitForSharedSnapshot} from "@/server/shared-refresh-lease";

const API_BASE="https://api.parrot.rest/external";
const SECRET_NAME="houseos_parrot_api_key";
const CACHE_MS=30_000;
const LEASE_MS=30_000;
const PAGE_SIZE=100;
const MAX_PAGES=6;
type JsonRecord=Record<string,unknown>;

function localParts(now=new Date()){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(now);const get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)?.value||"00";return{date:`${get("year")}-${get("month")}-${get("day")}`,time:`${get("hour")}:${get("minute")}:${get("second")}`}}
function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function rows(payload:unknown){const root=record(payload);return Array.isArray(root?.data)?root!.data.map(record).filter(Boolean) as JsonRecord[]:[]}
function next(payload:unknown){const root=record(payload),pagination=record(root?.pagination),value=pagination?.next;const parsed=typeof value==="number"?value:typeof value==="string"?Number(value):NaN;return Number.isFinite(parsed)?parsed:null}
function cached(value:unknown,date:string):ParrotTodaySnapshot|null{const row=record(value);return row?.ok===true&&row.source==="parrot"&&row.date===date?value as ParrotTodaySnapshot:null}

/** Read a retained date-scoped Parrot snapshot without refreshing the provider. */
export async function getRetainedParrotDaySnapshot(date:string):Promise<ParrotTodaySnapshot|null>{
  const document=await getSharedDocument(`parrot-sales-${date}`),snapshot=cached(document?.state,date);
  if(!snapshot||snapshot.coverage.truncated)return null;
  const summary=snapshot.summary;
  const values=[summary.revenue,summary.grossSales,summary.discounts,summary.finishedOrders,summary.itemsSold,summary.averageOrder];
  return values.every(value=>typeof value==="number"&&Number.isFinite(value))?snapshot:null;
}

async function request(path:string,query:Array<[string,string|number]>){
  const token=await getIntegrationSecret(SECRET_NAME);const url=new URL(`${API_BASE}${path}`);for(const [key,value] of query)url.searchParams.append(key,String(value));
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12_000);
  try{const response=await fetch(url,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`}});const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}if(!response.ok)throw new Error(`Parrot request failed (${response.status}).`);const raw=response.headers.get("x-rate-limit-remaining"),rateLimitRemaining=raw!==null&&Number.isFinite(Number(raw))?Number(raw):null;return{payload,rateLimitRemaining}}finally{clearTimeout(timer)}
}
async function paged(path:string,startTimestamp:string,endTimestamp:string){const all:JsonRecord[]=[];let page=0,rateLimitRemaining:number|null=null,truncated=false;for(let pass=0;pass<MAX_PAGES;pass++){const query:Array<[string,string|number]>=[["startTimestamp",startTimestamp],["endTimestamp",endTimestamp],["pageSize",PAGE_SIZE],["page",page],["sort","createdAt"]];for(const store of APAPACHO_PARROT_STORES)query.push(["storeUUID",store.uuid]);const response=await request(path,query);rateLimitRemaining=response.rateLimitRemaining;all.push(...rows(response.payload));const following=next(response.payload);if(following===null)break;if(pass===MAX_PAGES-1){truncated=true;break}page=following}return{rows:all,rateLimitRemaining,truncated}}

export async function getFastParrotTodaySnapshot():Promise<ParrotTodaySnapshot>{
  const now=new Date(),local=localParts(now),scope=`parrot-sales-${local.date}`,document=await getSharedDocument(scope),existing=cached(document?.state,local.date);
  if(existing&&Date.now()-new Date(existing.asOf).getTime()<CACHE_MS)return existing;
  const lease=await tryAcquireSharedRefreshLease(scope,LEASE_MS);
  if(!lease.acquired){
    const existingAsOf=existing?Date.parse(existing.asOf):Number.NEGATIVE_INFINITY;
    const concurrent=await waitForSharedSnapshot(scope,value=>{const next=cached(value,local.date);return next&&Date.parse(next.asOf)>existingAsOf?next:null},5000);
    if(concurrent)return concurrent;
    if(existing)return{...existing,freshness:"STALE",warning:"Live Parrot refresh is still running; showing the last House OS snapshot."};
    throw new Error("Parrot live sync is still starting.");
  }
  try{
    const start=`${local.date}T00:00:00-06:00`,end=`${local.date}T${local.time}-06:00`,asOf=new Date().toISOString();
    const [orders,items]=await Promise.all([paged("/v1/orders",start,end),paged("/v2/order-items",start,end)]);
    const snapshot=normalizeParrotSnapshot({date:local.date,asOf,orders:orders.rows,items:items.rows,rateLimitRemaining:items.rateLimitRemaining??orders.rateLimitRemaining,truncated:orders.truncated||items.truncated});
    const latest=await getSharedDocument(scope),saved=await saveSharedDocument(scope,snapshot,latest?.revision||0,"SYSTEM · Parrot fast live sync");if(saved.ok)return snapshot;return cached((await getSharedDocument(scope))?.state,local.date)||snapshot;
  }catch(error){if(existing)return{...existing,freshness:"STALE",warning:`Parrot refresh failed: ${error instanceof Error?error.message:"Unknown error"}`};throw error}finally{await releaseSharedRefreshLease(lease)}
}
