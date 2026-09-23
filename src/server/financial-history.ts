import {getCanonicalData,readCanonicalData} from "@/server/canonical-data";
import {getCloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";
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
