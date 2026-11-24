import {cloudbedsBudgetActive,cloudbedsCollectionScope,cloudbedsProducerReadFetch} from './cloudbeds-request';
const INSIGHTS_BASE="https://api.cloudbeds.com/datainsights/v1.1";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

type JsonRecord=Record<string,unknown>;
export type RevenueReportingStatus="LIVE"|"PARTIAL"|"AUTH_REQUIRED"|"UNAVAILABLE";
const forecastErrorCategories=['RATE_LIMITED','TIMEOUT','AUTHENTICATION','UPSTREAM_UNAVAILABLE','MALFORMED_RESPONSE','UNKNOWN'] as const;
const forecastErrorReasons=['NETWORK','TIMEOUT','CANCELLED','DEADLINE_EXCEEDED','BUDGET_EXHAUSTED','COORDINATION_FAILED'] as const;
export type ForecastDiagnostics={
  requestOutcome:"FULFILLED"|"AUTH_REQUIRED"|"PROVIDER_REJECTED"|"TIMEOUT"|"TRANSPORT_ERROR"|"DEFERRED";
  httpStatus:number|null;
  errorCategory:(typeof forecastErrorCategories)[number]|null;
  errorReason:(typeof forecastErrorReasons)[number]|null;
  attemptCount:number|null;
  admission:"NOT_REPORTED"|"NO_ATTEMPT_REPORTED"|"ATTEMPT_REPORTED";
  jsonParsed:boolean|null;
  providerSuccess:boolean|null;
  providerErrorPresent:boolean;
  resultsArray:boolean;
  rowCount:number;
  exactDateMatchCount:number;
  selectedRowMatchesDate:boolean;
  matchedRowHasRoomRevenue:boolean;
  matchedRowValueFinite:boolean;
  mappedValueFinite:boolean;
};

export type CloudbedsRevenuePeriod={
  roomRevenue:number|null;
  totalRevenue:number|null;
  itemsAndServicesRevenue:number|null;
  adjustments:number|null;
  adr:number|null;
  revpar:number|null;
  occupancyPct:number|null;
};

export type CloudbedsRevenueReporting={
  status:RevenueReportingStatus;
  message:string;
  date:string;
  source:"CLOUDBEDS_DAILY_FINANCIAL";
  today:CloudbedsRevenuePeriod;
  monthToDate:CloudbedsRevenuePeriod;
  forecastToday:CloudbedsRevenuePeriod;
  /** Bounded producer evidence; no values, payloads or new confirmation clock. */
  forecastDiagnostics?:ForecastDiagnostics;
};

function record(value:unknown):JsonRecord|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as JsonRecord:null}
function numberValue(value:unknown):number|null{if(typeof value==="number"&&Number.isFinite(value))return value;if(typeof value==="string"){const cleaned=value.replace(/[$,%\s,]/g,"");if(cleaned&&Number.isFinite(Number(cleaned)))return Number(cleaned)}return null}
function firstString(row:JsonRecord|null,keys:string[]):string|null{if(!row)return null;for(const key of keys){const value=row[key];if(typeof value==="string"&&value.trim())return value.trim()}return null}
function rounded(value:number|null){return value===null?null:Math.round((value+Number.EPSILON)*100)/100}

function insightsToken(){return(process.env.CLOUDBEDS_ACCOUNTING_TOKEN||process.env.CLOUDBEDS_ACCESS_TOKEN||process.env.CLOUDBEDS_API_KEY||"").trim()}

type ForecastReceipt={httpStatus:number|null;jsonParsed:boolean|null};
async function insightsGet(path:string,query:Record<string,string|number|undefined>={},receipt?:ForecastReceipt){
  const token=insightsToken();
  if(!token){const error=new Error("Cloudbeds Insights credential is not configured.") as Error&{status?:number};error.status=401;throw error}
  const url=new URL(`${INSIGHTS_BASE}${path}`);for(const [key,value] of Object.entries(query))if(value!==undefined)url.searchParams.set(key,String(value));
  // Only today's forecast uses the producer's admitted-attempt/body deadline.
  // Keep other and historical report limits so optional work cannot expand.
  const currentForecast=path.endsWith('/room_revenue_14_days_forecast')&&query.date===new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())&&cloudbedsBudgetActive();
  const controller=new AbortController();const timer=currentForecast?null:setTimeout(()=>controller.abort(),15000);
  try{
    const response=await cloudbedsProducerReadFetch(url,{method:"GET",cache:"no-store",signal:controller.signal,headers:{accept:"application/json",Authorization:`Bearer ${token}`,"X-PROPERTY-ID":PROPERTY_ID}});
    if(receipt)receipt.httpStatus=response.status;
    const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null;if(receipt)receipt.jsonParsed=Boolean(text)}catch{payload=text;if(receipt)receipt.jsonParsed=false}
    if(!response.ok){const root=record(payload);const nested=record(root?.error);const message=firstString(root,["message","detail","title"])||firstString(nested,["message","description","detail","title"])||`Cloudbeds Insights failed (${response.status}).`;const error=new Error(message) as Error&{status?:number};error.status=response.status;throw error}
    return payload;
  }finally{if(timer!==null)clearTimeout(timer)}
}

function period(root:JsonRecord|null,key:"today"|"month_to_date",roomRoot:JsonRecord|null,statsRoot:JsonRecord|null,occupancyRoot:JsonRecord|null):CloudbedsRevenuePeriod{
  const room=record(roomRoot?.[key]);const stats=record(statsRoot?.[key]);const occupancy=record(occupancyRoot?.[key]);
  let occupancyPct=numberValue(occupancy?.occupancy_percentage);if(occupancyPct!==null&&occupancyPct>=0&&occupancyPct<=1)occupancyPct*=100;
  return{
    roomRevenue:rounded(numberValue(room?.room_revenue)),
    totalRevenue:rounded(numberValue(stats?.total_revenue)),
    itemsAndServicesRevenue:rounded(numberValue(stats?.items_and_services_revenue)),
    adjustments:rounded(numberValue(stats?.adjustments)),
    adr:rounded(numberValue(room?.adr)),
    revpar:rounded(numberValue(room?.revpar)),
    occupancyPct:rounded(occupancyPct),
  };
}

const emptyPeriod=():CloudbedsRevenuePeriod=>({roomRevenue:null,totalRevenue:null,itemsAndServicesRevenue:null,adjustments:null,adr:null,revpar:null,occupancyPct:null});

type ConfirmedForecastRead={payload:unknown;receipt:ForecastReceipt;confirmedAt:string};
const forecastReads=new WeakMap<object,Map<string,(Promise<ConfirmedForecastRead>&{receipt:ForecastReceipt})>>();
function forecastRead(date:string,receipt:ForecastReceipt):Promise<unknown>{
 const scope=cloudbedsCollectionScope();if(!scope)return insightsGet('/classic_reports/daily_financial_report/room_revenue_14_days_forecast',{date},receipt);
 const cache=forecastReads.get(scope)??new Map<string,Promise<ConfirmedForecastRead>&{receipt:ForecastReceipt}>();
 if(scope&&cache)forecastReads.set(scope,cache);let work=cache?.get(date);
 if(!work){const original:ForecastReceipt={httpStatus:null,jsonParsed:null};work=Object.assign(insightsGet('/classic_reports/daily_financial_report/room_revenue_14_days_forecast',{date},original).then(payload=>({payload,receipt:original,confirmedAt:new Date().toISOString()})),{receipt:original});cache?.set(date,work);}
 return work.then(value=>{Object.assign(receipt,value.receipt);return value.payload;},error=>{Object.assign(receipt,work!.receipt);throw error;});
}
export async function readConfirmedRoomForecast(date:string){
 const receipt:ForecastReceipt={httpStatus:null,jsonParsed:null},payload=await forecastRead(date,receipt),root=record(payload);
 const matches=Array.isArray(root?.results)?root.results.map(record).filter(row=>row?.date===date):[];
 if(root?.success===false||root?.error||matches.length!==1||numberValue(matches[0]?.room_revenue)===null)throw Error('No complete exact-date room forecast is available.');
 const scope=cloudbedsCollectionScope(),confirmed=scope?await forecastReads.get(scope)!.get(date)!:null;
 return{value:rounded(numberValue(matches[0]!.room_revenue))!,confirmedAt:confirmed?.confirmedAt??new Date().toISOString()};
}

function forecastPeriod(payload:unknown,date:string):CloudbedsRevenuePeriod{
  const root=record(payload);const results=Array.isArray(root?.results)?root!.results.map(record).filter(Boolean) as JsonRecord[]:[];
  const row=results.find(item=>firstString(item,["date"])===date)??results[0]??null;
  if(!row)return emptyPeriod();
  let occupancyPct=numberValue(row.occupancy);if(occupancyPct!==null&&occupancyPct>=0&&occupancyPct<=1)occupancyPct*=100;
  return{roomRevenue:rounded(numberValue(row.room_revenue)),totalRevenue:null,itemsAndServicesRevenue:null,adjustments:null,adr:rounded(numberValue(row.adr)),revpar:rounded(numberValue(row.revpar)),occupancyPct:rounded(occupancyPct)};
}

function forecastDiagnostics(result:PromiseSettledResult<unknown>,receipt:ForecastReceipt,date:string,mapped:CloudbedsRevenuePeriod):ForecastDiagnostics{
  const root=result.status==="fulfilled"?record(result.value):null,resultsArray=Array.isArray(root?.results);
  const rows=resultsArray?(root!.results as unknown[]).map(record).filter((row):row is JsonRecord=>row!==null):[];
  const matches=rows.filter(row=>firstString(row,["date"])===date),matched=matches[0]??null,selected=matched??rows[0]??null;
  const error=result.status==="rejected"?record(result.reason):null;
  const providerStatus=[receipt.httpStatus,error?.httpStatus,error?.status].find(value=>typeof value==="number"&&Number.isInteger(value)&&value>=100&&value<=599);
  const httpStatus=typeof providerStatus==="number"?providerStatus:null;
  const errorCategory=typeof error?.category==="string"&&(forecastErrorCategories as readonly string[]).includes(error.category)?error.category as NonNullable<ForecastDiagnostics['errorCategory']>:null;
  const errorReason=typeof error?.reason==="string"&&(forecastErrorReasons as readonly string[]).includes(error.reason)?error.reason as NonNullable<ForecastDiagnostics['errorReason']>:null;
  // Existing request helpers report zero for admission deferral or 1–3 attempts.
  // Missing/invalid counts stay unknown; never infer admission from a failure label.
  const attemptCount=typeof error?.attemptCount==="number"&&Number.isInteger(error.attemptCount)&&error.attemptCount>=0&&error.attemptCount<=3?error.attemptCount:null;
  const admission:ForecastDiagnostics['admission']=attemptCount===null?"NOT_REPORTED":attemptCount===0?"NO_ATTEMPT_REPORTED":"ATTEMPT_REPORTED";
  const requestOutcome:ForecastDiagnostics['requestOutcome']=result.status==="fulfilled"?"FULFILLED":error?.deferred===true?"DEFERRED":error?.category==="TIMEOUT"||error?.name==="AbortError"||error?.name==="TimeoutError"||error?.reason==="TIMEOUT"?"TIMEOUT":httpStatus===401||httpStatus===403||error?.category==="AUTHENTICATION"?"AUTH_REQUIRED":httpStatus!==null?"PROVIDER_REJECTED":"TRANSPORT_ERROR";
  return{requestOutcome,httpStatus,errorCategory,errorReason,attemptCount,admission,jsonParsed:receipt.jsonParsed,providerSuccess:typeof root?.success==="boolean"?root.success:null,providerErrorPresent:root?.error!==undefined&&root.error!==null,resultsArray,rowCount:rows.length,exactDateMatchCount:matches.length,selectedRowMatchesDate:Boolean(selected&&firstString(selected,["date"])===date),matchedRowHasRoomRevenue:Boolean(matched&&Object.hasOwn(matched,"room_revenue")),matchedRowValueFinite:numberValue(matched?.room_revenue)!==null,mappedValueFinite:typeof mapped.roomRevenue==="number"&&Number.isFinite(mapped.roomRevenue)};
}
function logForecastDiagnostics(date:string,diagnostics:ForecastDiagnostics){
  // Diagnostic failure must never alter provider outcomes, retries or clocks.
  try{console.info('[houseos-cloudbeds-forecast]',JSON.stringify({date:/^\d{4}-\d{2}-\d{2}$/.test(date)?date:null,...diagnostics}))}catch{/* Preserve the original report result. */}
}

const reportingInFlight=new Map<string,Promise<CloudbedsRevenueReporting>>();
/** Share identical active DFR reads; do not retain completed provider responses here. */
export async function getCloudbedsRevenueReporting(date:string):Promise<CloudbedsRevenueReporting>{
 const existing=reportingInFlight.get(date);if(existing)return existing;
 const pending=loadCloudbedsRevenueReporting(date);reportingInFlight.set(date,pending);
 try{return await pending}finally{if(reportingInFlight.get(date)===pending)reportingInFlight.delete(date)}
}
async function loadCloudbedsRevenueReporting(date:string):Promise<CloudbedsRevenueReporting>{
  try{
    const forecastReceipt:ForecastReceipt={httpStatus:null,jsonParsed:null};
    const [roomResult,statsResult,occupancyResult,forecastResult]=await Promise.allSettled([
      insightsGet("/classic_reports/daily_financial_report/room_revenue",{date}),
      insightsGet("/classic_reports/daily_financial_report/daily_statistics",{date}),
      insightsGet("/classic_reports/daily_financial_report/occupancy_rate",{date}),
      forecastRead(date,forecastReceipt),
    ]);
    const roomRoot=roomResult.status==="fulfilled"?record(roomResult.value):null;
    const statsRoot=statsResult.status==="fulfilled"?record(statsResult.value):null;
    const occupancyRoot=occupancyResult.status==="fulfilled"?record(occupancyResult.value):null;
    const today=period(null,"today",roomRoot,statsRoot,occupancyRoot);
    const monthToDate=period(null,"month_to_date",roomRoot,statsRoot,occupancyRoot);
    const forecastToday=forecastResult.status==="fulfilled"?forecastPeriod(forecastResult.value,date):emptyPeriod();
    const diagnostics=forecastDiagnostics(forecastResult,forecastReceipt,date,forecastToday);
    logForecastDiagnostics(date,diagnostics);
    const hasRoom=today.roomRevenue!==null;
    const hasTotal=today.totalRevenue!==null;
    const status:RevenueReportingStatus=hasRoom&&hasTotal?"LIVE":hasRoom||hasTotal?"PARTIAL":"UNAVAILABLE";
    const errors=[roomResult,statsResult,occupancyResult,forecastResult].filter(result=>result.status==="rejected").map(result=>result.status==="rejected"&&result.reason instanceof Error?result.reason.message:"Cloudbeds report unavailable");
    return{status,message:status==="LIVE"?"Room revenue and total revenue are sourced directly from Cloudbeds Daily Financial reporting for the selected service date. Current-day expected room revenue uses the Cloudbeds 14-day forecast feed.":status==="PARTIAL"?`Cloudbeds Daily Financial reporting is partially available.${errors.length?` ${errors.join(" | ")}`:""}`:`Cloudbeds Daily Financial revenue reporting returned no usable revenue values.${errors.length?` ${errors.join(" | ")}`:""}`,date,source:"CLOUDBEDS_DAILY_FINANCIAL",today,monthToDate,forecastToday,forecastDiagnostics:diagnostics};
  }catch(error){
    const status=(error as Error&{status?:number}).status;const authRequired=status===401||status===403;
    return{status:authRequired?"AUTH_REQUIRED":"UNAVAILABLE",message:authRequired?"The Cloudbeds credential cannot read Daily Financial reporting.":error instanceof Error?error.message:"Cloudbeds Daily Financial reporting unavailable.",date,source:"CLOUDBEDS_DAILY_FINANCIAL",today:emptyPeriod(),monthToDate:emptyPeriod(),forecastToday:emptyPeriod()};
  }
}
