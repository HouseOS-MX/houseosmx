import {getCanonicalData,readCanonicalData,readCanonicalDataMany,type CanonicalResult} from "@/server/canonical-data";
import {getCloudbedsRevenueReporting,type CloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";
import {getCanonicalCloudbedsReporting} from "@/server/cloudbeds-sync";
import {getArchivedParrotDays} from "@/server/parrot-history-read";
import {getFastParrotTodaySnapshot} from "@/server/parrot-today-fast";
import {getParrotSoldItemsReport} from "@/server/parrot-report-items";
import {buildDailyFinancialFact,type DailyFinancialFact,type FinancialSourceStatus} from "@/domain/financial";
import {barSourceStateMessage,type BarSourceState} from "@/domain/bar-source-state";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROPERTY_NAME="Apapacho Hostal";
const CURRENCY=(process.env.HOUSEOS_PROPERTY_CURRENCY||"MXN").trim().toUpperCase()||"MXN";

function localDate(now=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(now)}
function validDate(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)}

function retainedParrot(fact:DailyFinancialFact|null|undefined){
  if(!fact)return null;
  const values=[fact.revenue.barRevenue,fact.bar.grossSales,fact.bar.discounts,fact.bar.orders,fact.bar.itemsSold,fact.bar.averageOrder];
  if(!values.every(value=>typeof value==="number"&&Number.isFinite(value)))return null;
  return{revenue:fact.revenue.barRevenue!,grossSales:fact.bar.grossSales!,discounts:fact.bar.discounts!,orders:fact.bar.orders!,itemsSold:fact.bar.itemsSold!,averageOrder:fact.bar.averageOrder!};
}

export async function loadDailyFinancialFact(date:string,retainedFact?:DailyFinancialFact|null):Promise<DailyFinancialFact>{
  if(!validDate(date))throw new Error("Financial service date must be YYYY-MM-DD.");
  if(date>localDate())throw new Error("Financial facts cannot be generated for a future service date.");
  const today=localDate();
  const [cloudbedsResult,parrotResult]=await Promise.allSettled([
    getCloudbedsRevenueReporting(date),
    date===today?getFastParrotTodaySnapshot():getArchivedParrotDays(date,date).then(async rows=>{
      const archived=rows.get(date);if(archived)return{archived};
      return{provisional:await getParrotSoldItemsReport(date)};
    }),
  ]);
  const cloudbeds=cloudbedsResult.status==="fulfilled"?cloudbedsResult.value:null;
  const parrot=parrotResult.status==="fulfilled"?parrotResult.value:null;
  const live=date===today&&parrot&&"summary" in parrot?parrot:null;
  const archived=date<today&&parrot&&"archived" in parrot?parrot.archived:null;
  const provisional=date<today&&parrot&&"provisional" in parrot?parrot.provisional:null;
  const retained=retainedParrot(retainedFact);
  const retainedState:BarSourceState=parrotResult.status==="rejected"||retainedFact?.sources.parrot.sourceState==="CLOSED"?"LAST CONFIRMED":"PROVISIONAL";
  return buildDailyFinancialFact({
    property:{id:PROPERTY_ID,name:PROPERTY_NAME},
    date,
    asOf:new Date().toISOString(),
    currency:CURRENCY,
    cloudbeds:cloudbeds?{
      status:cloudbeds.status as FinancialSourceStatus,
      message:cloudbeds.message,
      roomRevenue:cloudbeds.today.roomRevenue,
      totalRevenue:cloudbeds.today.totalRevenue,
      itemsAndServicesRevenue:cloudbeds.today.itemsAndServicesRevenue,
      adjustments:cloudbeds.today.adjustments,
      occupancyPct:cloudbeds.today.occupancyPct,
      adr:cloudbeds.today.adr,
      revpar:cloudbeds.today.revpar,
    }:null,
    cloudbedsError:cloudbedsResult.status==="rejected"?(cloudbedsResult.reason instanceof Error?cloudbedsResult.reason.message:"Cloudbeds financial reporting failed."):null,
    parrotBasis:date===today?"LIVE_INTRADAY":"CLOSED_DAY_ARCHIVE",
    parrot:live?{
      status:live.freshness==="LIVE"&&!live.coverage.truncated?"LIVE":"PARTIAL",
      basis:"LIVE_INTRADAY",
      sourceState:live.freshness==="LIVE"&&!live.coverage.truncated?"LIVE":"LAST CONFIRMED",
      message:live.freshness==="LIVE"&&!live.coverage.truncated?"Parrot live finished-order sales are authoritative for the current Bar date.":live.warning||"Current Parrot sales are last-known or incomplete.",
      revenue:live.summary.revenue,
      grossSales:live.summary.grossSales,
      discounts:live.summary.discounts,
      orders:live.summary.finishedOrders,
      itemsSold:live.summary.itemsSold,
      averageOrder:live.summary.averageOrder,
    }:archived?{
      status:"LIVE",
      basis:"CLOSED_DAY_ARCHIVE",
      sourceState:"CLOSED",
      message:`${barSourceStateMessage("CLOSED",date)} · ${archived.lastSyncAt||"successful full-day sync"}`,
      revenue:archived.revenue,
      grossSales:archived.grossSales,
      discounts:archived.discounts,
      orders:archived.orders,
      itemsSold:archived.itemsSold,
      averageOrder:archived.averageOrder,
    }:provisional?{
      status:"PARTIAL",
      basis:"RETAINED_PROVISIONAL",
      sourceState:provisional.freshness==="LIVE"&&!provisional.coverage.truncated?"PROVISIONAL":"LAST CONFIRMED",
      message:barSourceStateMessage(provisional.freshness==="LIVE"&&!provisional.coverage.truncated?"PROVISIONAL":"LAST CONFIRMED",date),
      revenue:provisional.financial.netSales,
      grossSales:provisional.financial.grossSales,
      discounts:provisional.financial.discounts,
      orders:provisional.financial.finishedOrders,
      itemsSold:provisional.financial.itemsSold,
      averageOrder:provisional.financial.averageOrder,
    }:retained?{
      status:"PARTIAL",
      basis:"RETAINED_PROVISIONAL",
      sourceState:retainedState,
      message:barSourceStateMessage(retainedState,date),
      ...retained,
    }:null,
    parrotError:parrotResult.status==="rejected"?(parrotResult.reason instanceof Error?parrotResult.reason.message:"Parrot POS reporting failed."):null,
  });
}

export async function getDailyFinancialFact(date:string,force=false){
  if(!validDate(date))throw new Error("Financial service date must be YYYY-MM-DD.");
  const today=localDate();
  const expectedBasis=date===today?"LIVE_INTRADAY":"CLOSED_DAY_ARCHIVE";
  const retained=await readCanonicalData<DailyFinancialFact>(`financial-daily-${date}`,PROPERTY_ID);
  const basisChanged=Boolean(retained&&retained.data.sources.parrot.basis!==expectedBasis);
  return getCanonicalData<DailyFinancialFact>({
    domain:`financial-daily-${date}`,
    source:"CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS",
    propertyId:PROPERTY_ID,
    ttlMs:date===today?2*60_000:24*60*60_000,
    staleIfErrorMs:Number.MAX_SAFE_INTEGER,
    force:force||basisChanged,
    serviceDate:value=>value.date,
    loader:()=>loadDailyFinancialFact(date,retained?.data),
  });
}

// Two completed month windows plus prior-year ISO weekdays outside those months.
const MAX_COMPLETED_BED_DATES=68;
const MAX_BED_SOURCE_REFRESHES=4;
const BED_RETENTION_CONCURRENCY=4;
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
const realDate=(date:string)=>validDate(date)&&Number.isFinite(Date.parse(`${date}T12:00:00Z`))&&new Date(`${date}T12:00:00Z`).toISOString().slice(0,10)===date;

function establishedBedFact(fact:DailyFinancialFact|undefined,date:string){
  return Boolean(fact?.date===date&&fact.property?.id===PROPERTY_ID&&fact.currency===CURRENCY&&fact.sources?.cloudbeds.status==="LIVE"&&finite(fact.revenue?.roomRevenue));
}

function completedBedReport(result:CanonicalResult<CloudbedsRevenueReporting>|undefined,date:string){
  const report=result?.data;
  // Apapacho service dates close at midnight Mexico City (UTC-06).
  const closeAt=Date.parse(`${date}T00:00:00-06:00`)+24*60*60_000;
  return Boolean(report?.date===date&&report.source==="CLOUDBEDS_DAILY_FINANCIAL"&&report.status==="LIVE"&&finite(report.today?.roomRevenue)&&finite(report.today?.totalRevenue)&&Date.parse(result!.sync.syncedAt)>=closeAt&&Date.parse(result!.sync.syncedAt)<=Date.now());
}

/** The existing daily fact shape; Bed recovery never refreshes or reclassifies Parrot. */
function completedBedFact(date:string,report:CloudbedsRevenueReporting,previous:DailyFinancialFact|null){
  if(previous&&(previous.date!==date||previous.property.id!==PROPERTY_ID||previous.currency!==CURRENCY))throw new Error("Retained financial fact identity does not match the completed service date.");
  const fact=buildDailyFinancialFact({property:{id:PROPERTY_ID,name:PROPERTY_NAME},date,asOf:new Date().toISOString(),currency:CURRENCY,
    cloudbeds:{status:"LIVE",message:report.message,...report.today},parrot:null});
  if(!previous)return fact;
  const houseRevenue=finite(previous.revenue.barRevenue)?Math.round((report.today.roomRevenue!+previous.revenue.barRevenue+Number.EPSILON)*100)/100:null;
  return{...previous,asOf:fact.asOf,completeness:houseRevenue!==null&&previous.sources.parrot.status==="LIVE"?"COMPLETE" as const:"PARTIAL" as const,
    revenue:{...previous.revenue,roomRevenue:fact.revenue.roomRevenue,cloudbedsReportedTotalRevenue:fact.revenue.cloudbedsReportedTotalRevenue,cloudbedsItemsAndServicesRevenue:fact.revenue.cloudbedsItemsAndServicesRevenue,cloudbedsAdjustments:fact.revenue.cloudbedsAdjustments,
      houseRevenue,roomSharePct:houseRevenue!==null&&houseRevenue>0?Math.round(report.today.roomRevenue!/houseRevenue*10000)/100:null,barSharePct:houseRevenue!==null&&houseRevenue>0?Math.round(previous.revenue.barRevenue!/houseRevenue*10000)/100:null},
    rooms:{...previous.rooms,...fact.rooms},sources:{...previous.sources,cloudbeds:fact.sources.cloudbeds}} satisfies DailyFinancialFact;
}

/** Bounded self-healing for completed Bed comparisons, using canonical history only. */
export async function ensureCompletedBedFinancialFacts(dates:string[],retained:Map<string,CanonicalResult<unknown>>){
  const unique=[...new Set(dates)],today=localDate();
  if(unique.length>MAX_COMPLETED_BED_DATES)throw new Error("Completed Bed retention exceeds the 68-service-date safety bound.");
  if(unique.some(date=>!realDate(date)||date>=today))throw new Error("Bed retention accepts completed service dates only.");
  const missing=unique.filter(date=>!establishedBedFact((retained.get(`financial-daily-${date}`)?.data as DailyFinancialFact|undefined),date));
  if(!missing.length)return retained;
  for(const date of missing)retained.delete(`financial-daily-${date}`);
  const reports=await readCanonicalDataMany<CloudbedsRevenueReporting>(missing.map(date=>`reporting-${date}`),PROPERTY_ID);
  // Recently failed reports consume no new provider budget, so one unavailable date cannot starve other gaps.
  let refreshes=0;
  const jobs=missing.map(date=>{const report=reports.get(`reporting-${date}`);
    const recentFailure=report?.data.date===date&&report.data.source==="CLOUDBEDS_DAILY_FINANCIAL"&&report.data.status!=="LIVE"&&report.sync.ageMs<6*60*60_000;
    const refresh=!completedBedReport(report,date)&&!recentFailure&&refreshes<MAX_BED_SOURCE_REFRESHES;
    if(refresh)refreshes+=1;return{date,report,refresh};});
  let index=0;
  await Promise.all(Array.from({length:Math.min(BED_RETENTION_CONCURRENCY,jobs.length)},async()=>{
    for(let job=jobs[index++];job;job=jobs[index++]){
      try{
        const report=job.refresh?await getCanonicalCloudbedsReporting(job.date,true):job.report;
        if(!completedBedReport(report,job.date))continue;
        const date=job.date,result=await getCanonicalData<DailyFinancialFact>({domain:`financial-daily-${date}`,source:"CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS",propertyId:PROPERTY_ID,
          ttlMs:24*60*60_000,force:true,staleIfErrorMs:Number.MAX_SAFE_INTEGER,serviceDate:value=>value.date,preserve:value=>establishedBedFact(value,date),
          reconcile:(previous,next)=>previous?completedBedFact(date,report!.data,previous):next,
          loader:async()=>completedBedFact(date,report!.data,null)});
        if(establishedBedFact(result.data,date))retained.set(`financial-daily-${date}`,result);
      }catch{/* Source/storage failure leaves the required date missing; comparison remains fail-closed. */}
    }
  }));
  return retained;
}
