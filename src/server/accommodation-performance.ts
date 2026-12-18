import {cloudbedsBudgetActive,cloudbedsProducerReadFetch} from './cloudbeds-request';
import {buildFilteredAccommodation,unavailableAccommodation,type AccommodationCategory,type AccommodationPerformance,type AccommodationScope,type FilteredAccommodationFacts} from "@/domain/accommodation-performance";
import {cloudbedsAccommodationTypeGroups} from "@/config/integrations/cloudbeds-apapacho";
import {getCanonicalData,readCanonicalData,readCanonicalDataMany} from "@/server/canonical-data";
import {LIVE_REFRESH_MS,sourceAge,liveSourceRefreshAllowed} from './live-source-policy';
import {reportingDates} from "@/domain/reporting-period";
import {pricedAccommodation} from "@/domain/private-stay-rate";
import {savedStayLedger} from "./private-stay-rate";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const CURRENCY=(process.env.HOUSEOS_PROPERTY_CURRENCY||"MXN").trim().toUpperCase();
const BASE="https://api.cloudbeds.com/datainsights/v1.1";
const TTL=2*60_000,SOURCE_FRESH_MS=30*60_000;
type Row=Record<string,unknown>;
const rec=(value:unknown):Row|null=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Row:null;
const number=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)?value:typeof value==="string"&&value.trim()&&Number.isFinite(Number(value))?Number(value):null;
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const shift=(date:string,days:number)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);
const stateFor=(start:string,end:string):AccommodationPerformance["serviceState"]=>start>today()?"BOOKED":end<today()?"CLOSED":start===end?"OPEN":"MIXED";
const domain=(start:string,end:string)=>`accommodation-report-v2-${start}-${end}`;
const closedAt=(day:string)=>Date.parse(`${day}T00:00:00-06:00`)+86_400_000;
const postCloseEvidence=(day:string,sourceAt:string,confirmedAt:string)=>Number.isFinite(sourceAge(sourceAt))&&Number.isFinite(sourceAge(confirmedAt))&&Date.parse(sourceAt)>=closedAt(day)&&Date.parse(confirmedAt)>=closedAt(day);

/** Exact names are report CDF values verified in Mario's authenticated Cloudbeds UI. */
export function accommodationReportQuery(startDate:string,endDate:string,category:AccommodationCategory,types:readonly string[]=cloudbedsAccommodationTypeGroups[category]){
 reportingDates(startDate,endDate);
 return {property_ids:[Number(PROPERTY_ID)],filters:{and:[
  {cdf:{type:"default",column:"stay_date"},operator:"greater_than_or_equal",value:startDate},
  {cdf:{type:"default",column:"stay_date"},operator:"less_than",value:shift(endDate,1)},
  {or:types.map(value=>({cdf:{type:"default",column:"room_type"},operator:"equals",value}))},
 ]},settings:{details:false,totals:true,transpose:false,subtotals:false}};
}
async function insights(path:string,body?:unknown):Promise<unknown>{
 const token=(process.env.CLOUDBEDS_ACCOUNTING_TOKEN||process.env.CLOUDBEDS_ACCESS_TOKEN||process.env.CLOUDBEDS_API_KEY||"").trim();
 if(!token)throw new Error("Cloudbeds filtered reporting requires the existing Data Insights credential.");
 // The producer already bounds each admitted request/body and its whole lease.
 // A caller timer must not expire while these serialized reads await admission.
 const response=await cloudbedsProducerReadFetch(`${BASE}${path}`,{method:body===undefined?"GET":"POST",cache:"no-store",...(cloudbedsBudgetActive()?{}:{signal:AbortSignal.timeout(15_000)}),headers:{accept:"application/json","content-type":"application/json",Authorization:`Bearer ${token}`,"X-PROPERTY-ID":PROPERTY_ID},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!response.ok)throw new Error(`Cloudbeds filtered reporting failed (${response.status}).`);
 return response.json();
}
// The documented summary is a dictionary of CDF metrics. Unknown shapes fail closed.
function metric(metrics:Row,cdf:string,aggregation:string){
 const nested=rec(metrics[cdf]),values=[nested?.[aggregation],metrics[`${cdf}|%DELIMITER%|${aggregation}`]].filter(value=>value!==undefined).map(number);
 if(!values.length||values.some(value=>value===null)||new Set(values).size>1)return null;
 return values[0];
}
export function normalizeAccommodationReportSummary(payload:unknown):FilteredAccommodationFacts{
 const root=rec(payload),metrics=rec(root?.metrics),count=number(root?.total);
 if(!metrics||count===null||!Number.isInteger(count)||count<=0)throw new Error("Cloudbeds filtered report has no confirmed category population.");
 if(count>=12_000)throw new Error("Cloudbeds filtered report reached the documented Run record bound; selected period is incomplete.");
 const facts={revenue:metric(metrics,"room_revenue","sum"),soldAccommodations:metric(metrics,"rooms_sold","sum"),rate:metric(metrics,"adr","aggregated"),occupancyPct:metric(metrics,"occupancy","aggregated"),sourceCapacity:metric(metrics,"capacity_count","sum")};
 if(Object.values(facts).every(value=>value===null))throw new Error("Cloudbeds filtered report metric shape is unrecognized.");
 return facts;
}
async function load(scope:AccommodationScope){
 const [dorm,privateResult,freshness]=await Promise.allSettled([
  insights("/stock_reports/110/query/summary?mode=Run&format=raw",accommodationReportQuery(scope.startDate,scope.endDate,"DORM")).then(normalizeAccommodationReportSummary),
  insights("/stock_reports/110/query/summary?mode=Run&format=raw",accommodationReportQuery(scope.startDate,scope.endDate,"PRIVATE")).then(normalizeAccommodationReportSummary),
  insights("/datasets/7/updated_at"),
 ]);
 const timestamp=freshness.status==="fulfilled"?rec(freshness.value)?.updated_at:null;
 const asOf=typeof timestamp==="string"&&Number.isFinite(Date.parse(timestamp))&&Date.parse(timestamp)<=Date.now()+60_000?timestamp:null;
 const issues=([ ["DORM",dorm],["PRIVATE",privateResult] ] as const).flatMap(([category,result])=>result.status==="rejected"?[{code:"FILTERED_REPORT_UNAVAILABLE",category,message:result.reason instanceof Error?result.reason.message:"Cloudbeds filtered report unavailable."}]:[]);
 return buildFilteredAccommodation({scope,serviceState:stateFor(scope.startDate,scope.endDate),asOf,retrievedAt:new Date().toISOString(),freshness:asOf&&Date.now()-Date.parse(asOf)<=SOURCE_FRESH_MS?"CURRENT":"LAST_CONFIRMED",dorm:dorm.status==="fulfilled"?dorm.value:null,private:privateResult.status==="fulfilled"?privateResult.value:null,issues});
}
async function filteredAccommodation(startDate:string,endDate=startDate):Promise<AccommodationPerformance>{
 reportingDates(startDate,endDate);
 const scope={propertyId:PROPERTY_ID,startDate,endDate,currency:CURRENCY},state=stateFor(startDate,endDate);
 if(endDate>today())return unavailableAccommodation(scope,state,"Forward category rates are not supplied; Expected Revenue continues through its existing forecast source.");
 const key=domain(startDate,endDate),retained=await readCanonicalData<AccommodationPerformance>(key,PROPERTY_ID);
 try{
  const result=await getCanonicalData<AccommodationPerformance>({domain:key,source:"CLOUDBEDS_FILTERED_REPORT_110",propertyId:PROPERTY_ID,ttlMs:TTL,staleIfErrorMs:30*60_000,force:Boolean(retained&&retained.data.serviceState!==state),serviceDate:value=>value.startDate,loader:()=>load(scope)});
  const model=result.data;
  if(model.schemaVersion!==2||model.propertyId!==PROPERTY_ID||model.currency!==CURRENCY||model.startDate!==startDate||model.endDate!==endDate)throw new Error("Retained accommodation report scope is inconsistent.");
  return {...model,serviceState:state,freshness:model.freshness==="UNAVAILABLE"?"UNAVAILABLE":result.sync.freshness==="STALE"||!model.asOf||Date.now()-Date.parse(model.asOf)>SOURCE_FRESH_MS?"LAST_CONFIRMED":model.freshness};
 }catch(error){return unavailableAccommodation(scope,state,error instanceof Error?error.message:"Cloudbeds filtered reporting unavailable.");}
}
export async function getAccommodationPerformance(startDate:string,endDate=startDate):Promise<AccommodationPerformance>{
 const [model,ledger]=await Promise.all([filteredAccommodation(startDate,endDate),savedStayLedger(today())]);
 return pricedAccommodation(model,ledger);
}
export async function getOverviewAccommodationPerformance(){
 const date=today(),dates=[date,shift(date,-1)],saved=await readCanonicalDataMany<AccommodationPerformance>(dates.map(value=>domain(value,value)),PROPERTY_ID);
 const project=(day:string)=>{
  const scope={propertyId:PROPERTY_ID,startDate:day,endDate:day,currency:CURRENCY},state=stateFor(day,day),read=saved.get(domain(day,day)),model=read?.data;
  if(!read||!model||model.schemaVersion!==2||model.reportId!==110||model.propertyId!==PROPERTY_ID||model.currency!==CURRENCY||model.startDate!==day||model.endDate!==day||!model.asOf||!Number.isFinite(sourceAge(model.asOf))||!Number.isFinite(sourceAge(read.sync.syncedAt)))return unavailableAccommodation(scope,state,"Saved category evidence is unavailable; the shared refresh must confirm it.");
  // A confirmed complete closed report is retained history, not a live refresh.
  const completed=state==='CLOSED'&&model.serviceState==='CLOSED'&&model.completeness==='COMPLETE'&&model.freshness==='CURRENT'&&postCloseEvidence(day,model.asOf,read.sync.syncedAt);
  if(!completed&&sourceAge(read.sync.syncedAt)>SOURCE_FRESH_MS)return unavailableAccommodation(scope,state,"Saved category evidence expired; the shared refresh must confirm it.");
  return {...model,freshness:model.freshness==='UNAVAILABLE'?'UNAVAILABLE' as const:!completed&&(state==='CLOSED'||model.serviceState!==state||sourceAge(model.asOf)>SOURCE_FRESH_MS||sourceAge(read.sync.syncedAt)>LIVE_REFRESH_MS)?'LAST_CONFIRMED' as const:model.freshness};
 };
 const ledger=await savedStayLedger(date);
 return {ok:true as const,today:pricedAccommodation(project(date),ledger),yesterday:pricedAccommodation(project(dates[1]),ledger)};
}

/** Producer-only collection; ordinary Overview reads never invoke this path. */
export async function refreshOverviewAccommodationPerformance(){
 if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID))throw new Error('Shared Cloudbeds refresh ownership is required.');
 const date=today(),previous=shift(date,-1),retained=await readCanonicalData<AccommodationPerformance>(domain(previous,previous),PROPERTY_ID),closed=retained?.data;
 const established=closed?.schemaVersion===2&&closed.reportId===110&&closed.propertyId===PROPERTY_ID&&closed.currency===CURRENCY&&closed.startDate===previous&&closed.endDate===previous&&closed.serviceState==='CLOSED'&&closed.completeness==='COMPLETE'&&closed.freshness==='CURRENT'&&closed.asOf&&retained&&postCloseEvidence(previous,closed.asOf,retained.sync.syncedAt);
 const [current,yesterday]=await Promise.all([filteredAccommodation(date),established?Promise.resolve(closed):filteredAccommodation(previous)]);
 return {ok:true as const,today:current,yesterday};
}
