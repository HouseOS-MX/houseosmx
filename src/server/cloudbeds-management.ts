import {cloudbedsFetch} from './cloudbeds-request';
import type {CloudbedsRevenuePeriod} from "@/server/cloudbeds-reporting-revenue";
import {getCloudbedsCollectionsForDate} from "@/server/cloudbeds-collections";
import type {CloudbedsBusinessData} from "@/server/cloudbeds-business";
import {getCanonicalCloudbedsBusiness,getCanonicalCloudbedsFinance,getCanonicalCloudbedsReporting} from "@/server/cloudbeds-sync";
import {getCanonicalData} from './canonical-data';

const DASHBOARD_BASE="https://api.cloudbeds.com/api/v1.2/getDashboard";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
type ConfirmedManagementInputs={finance:Awaited<ReturnType<typeof getCanonicalCloudbedsFinance>>;business:Awaited<ReturnType<typeof getCanonicalCloudbedsBusiness>>};
type Row=Record<string,unknown>;
export type ManagementDay={date:string;status:"LIVE"|"PARTIAL"|"UNAVAILABLE";occupancyPct:number|null;bookedUnits:number|null;adr:number|null;revpar:number|null;roomRevenue:number|null;totalRevenue:number|null;collected:number|null;refunds:number|null;arrivals:number|null;departures:number|null;inHouse:number|null;source:string;note:string};
export type ForwardDay={date:string;occupancyPct:number|null;bookedUnits:number|null;livePhysicalUnits:number|null;arrivals:number|null;departures:number|null;inHouse:number|null;status:"LIVE"|"UNAVAILABLE"};
export type CloudbedsManagementView={ok:true;asOf:string;currency:string;livePhysicalUnits:number;configuredCapacity:number;today:ManagementDay;yesterday:ManagementDay;tomorrow:ManagementDay;forward14:ForwardDay[];monthToDate:CloudbedsRevenuePeriod;business:CloudbedsBusinessData;source:"CLOUDBEDS_MANAGEMENT"};
const rec=(v:unknown):Row|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Row:null;
const num=(r:Row|null,keys:string[])=>{if(!r)return null;for(const k of keys){const v=r[k];if(typeof v==="number"&&Number.isFinite(v))return v;if(typeof v==="string"&&v.trim()&&Number.isFinite(Number(v)))return Number(v)}return null};
const localDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const shiftDate=(date:string,days:number)=>{const [y,m,d]=date.split("-").map(Number);return new Date(Date.UTC(y,m-1,d+days)).toISOString().slice(0,10)};
async function dashboard(date:string){const key=(process.env.CLOUDBEDS_API_KEY||"").trim();if(!key)throw new Error("CLOUDBEDS_API_KEY is not configured.");const url=new URL(DASHBOARD_BASE);url.searchParams.set("propertyID",PROPERTY_ID);url.searchParams.set("date",date);const response=await cloudbedsFetch(url,{cache:"no-store",headers:{accept:"application/json","x-api-key":key,"X-PROPERTY-ID":PROPERTY_ID}});const text=await response.text();let payload:unknown=null;try{payload=text?JSON.parse(text):null}catch{payload=null}if(!response.ok){const error=new Error(`Cloudbeds dashboard failed (${response.status}).`) as Error&{status?:number};error.status=response.status;throw error;}const root=rec(payload);const data=rec(root?.data)??root,occupancyPct=num(data,["percentageOccupied"]),bookedUnits=num(data,["roomsOccupied"]),livePhysicalUnits=occupancyPct!==null&&occupancyPct>0&&bookedUnits!==null?Math.round(bookedUnits*100/occupancyPct):null;return{occupancyPct,bookedUnits,livePhysicalUnits,arrivals:num(data,["arrivals"]),departures:num(data,["departures"]),inHouse:num(data,["inHouse"])};}
export async function getCloudbedsForwardOccupancy(dates:string[]):Promise<ForwardDay[]>{
  if(dates.length>14)throw new Error("Cloudbeds forward occupancy request exceeds the 14-date safety bound.");
  return Promise.all(dates.map(async date=>{try{return{date,...await dashboard(date),status:"LIVE" as const};}catch{return{date,occupancyPct:null,bookedUnits:null,livePhysicalUnits:null,arrivals:null,departures:null,inHouse:null,status:"UNAVAILABLE" as const};}}));
}
const reportLive=(status:string)=>status==="LIVE"||status==="PARTIAL";
async function forwardHorizon(today:string){const dates=Array.from({length:14},(_,i)=>shiftDate(today,i+1));const asOf=new Date().toISOString(),rows=await getCloudbedsForwardOccupancy(dates);return{rows,asOf};}

/** Same established domain and retention; outside the producer this is saved-only. */
export async function getCanonicalCloudbedsManagement(force=false,confirmed?:ConfirmedManagementInputs){const result=await getCanonicalData<CloudbedsManagementView>({liveSource:'CLOUDBEDS',domain:'management',source:'CLOUDBEDS_MANAGEMENT',propertyId:PROPERTY_ID,ttlMs:5*60_000,staleIfErrorMs:30*60_000,force,serviceDate:value=>value.today.date,loader:()=>getCloudbedsManagementView(confirmed)});if(result.data.today.date!==localDate())throw new Error('Saved management source has a different operating date.');return result;}

export async function getCloudbedsManagementView(confirmed?:ConfirmedManagementInputs):Promise<CloudbedsManagementView>{
  const todayDate=localDate();const yesterdayDate=shiftDate(todayDate,-1);
  const [pulseResult,yesterdayResult,yesterdayCollections,forward,businessResult]=await Promise.all([confirmed?.finance??getCanonicalCloudbedsFinance(),getCanonicalCloudbedsReporting(yesterdayDate),getCloudbedsCollectionsForDate(yesterdayDate),forwardHorizon(todayDate),confirmed?.business??getCanonicalCloudbedsBusiness()]);
  const forward14=forward.rows;
  const pulse=pulseResult.data;const yesterdayReport=yesterdayResult.data;const business=businessResult.data;
  const todayReport=pulse.revenueReporting.today;const currency=pulse.financial?.currency||yesterdayCollections.currency||business.balances.currency||"MXN";
  const today:ManagementDay={date:todayDate,status:reportLive(pulse.revenueReporting.status)?"LIVE":"PARTIAL",occupancyPct:pulse.operations.occupancyPct,bookedUnits:pulse.operations.bookedUnits,adr:todayReport.adr,revpar:todayReport.revpar,roomRevenue:todayReport.roomRevenue,totalRevenue:todayReport.totalRevenue,collected:pulse.financial?.collected??null,refunds:pulse.financial?.refunds??null,arrivals:null,departures:null,inHouse:pulse.operations.occupiedUnits,source:"Canonical Cloudbeds PMS + Reporting + Accounting",note:"Today combines the canonical PMS occupancy snapshot, Cloudbeds reporting performance and Accounting cash movement."};
  const yp=yesterdayReport.today;const yesterday:ManagementDay={date:yesterdayDate,status:reportLive(yesterdayReport.status)||yesterdayCollections.status==="LIVE"?"LIVE":"PARTIAL",occupancyPct:yp.occupancyPct,bookedUnits:null,adr:yp.adr,revpar:yp.revpar,roomRevenue:yp.roomRevenue,totalRevenue:yp.totalRevenue,collected:yesterdayCollections.collected,refunds:yesterdayCollections.refunds,arrivals:null,departures:null,inHouse:null,source:"Canonical Cloudbeds Daily Financial + Accounting",note:"Yesterday is closed-day reporting plus transaction-time collections. Missing values remain unavailable rather than estimated."};
  const td=forward14[0]||null;const tomorrow:ManagementDay={date:td?.date||shiftDate(todayDate,1),status:td?.status==="LIVE"?"LIVE":"UNAVAILABLE",occupancyPct:td?.occupancyPct??null,bookedUnits:td?.bookedUnits??null,adr:null,revpar:null,roomRevenue:null,totalRevenue:null,collected:null,refunds:null,arrivals:td?.arrivals??null,departures:td?.departures??null,inHouse:td?.inHouse??null,source:"Cloudbeds PMS Dashboard",note:td?.status==="LIVE"?"Tomorrow shows only known forward PMS facts. House OS does not forecast revenue here.":"Cloudbeds tomorrow dashboard unavailable."};
  const asOf=[pulseResult.sync.syncedAt,businessResult.sync.syncedAt,forward.asOf].sort((a,b)=>Date.parse(a)-Date.parse(b))[0];
  return{ok:true,asOf,currency,livePhysicalUnits:pulse.operations.availableUnits,configuredCapacity:pulse.operations.configuredBedCapacity,today,yesterday,tomorrow,forward14,monthToDate:pulse.revenueReporting.monthToDate,business,source:"CLOUDBEDS_MANAGEMENT"};
}
