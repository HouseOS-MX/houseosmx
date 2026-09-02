import {getCanonicalData} from "@/server/canonical-data";
import {getCloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";
import {getParrotSalesSnapshot} from "@/server/parrot";
import {buildDailyFinancialFact,type DailyFinancialFact,type FinancialSourceStatus} from "@/domain/financial";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROPERTY_NAME="Apapacho Hostal";
const CURRENCY=(process.env.HOUSEOS_PROPERTY_CURRENCY||"MXN").trim().toUpperCase()||"MXN";

function localDate(now=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(now)}
function validDate(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)}

export async function loadDailyFinancialFact(date:string):Promise<DailyFinancialFact>{
  if(!validDate(date))throw new Error("Financial service date must be YYYY-MM-DD.");
  if(date>localDate())throw new Error("Financial facts cannot be generated for a future service date.");
  const [cloudbedsResult,parrotResult]=await Promise.allSettled([getCloudbedsRevenueReporting(date),getParrotSalesSnapshot(date)]);
  const cloudbeds=cloudbedsResult.status==="fulfilled"?cloudbedsResult.value:null;
  const parrot=parrotResult.status==="fulfilled"?parrotResult.value:null;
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
    parrot:parrot?{
      revenue:parrot.summary.revenue,
      grossSales:parrot.summary.grossSales,
      discounts:parrot.summary.discounts,
      orders:parrot.summary.finishedOrders,
      itemsSold:parrot.summary.itemsSold,
      averageOrder:parrot.summary.averageOrder,
    }:null,
    parrotError:parrotResult.status==="rejected"?(parrotResult.reason instanceof Error?parrotResult.reason.message:"Parrot POS reporting failed."):null,
  });
}

export async function getDailyFinancialFact(date:string,force=false){
  if(!validDate(date))throw new Error("Financial service date must be YYYY-MM-DD.");
  const today=localDate();
  return getCanonicalData<DailyFinancialFact>({
    domain:`financial-daily-${date}`,
    source:"CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS",
    propertyId:PROPERTY_ID,
    ttlMs:date===today?2*60_000:24*60*60_000,
    staleIfErrorMs:Number.MAX_SAFE_INTEGER,
    force,
    serviceDate:value=>value.date,
    loader:()=>loadDailyFinancialFact(date),
  });
}
