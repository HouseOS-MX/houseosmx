import {storageHealth} from "@/server/house-store";
import {getCloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {getCloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";
import {getCloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import {getCloudbedsGuestIntelligence} from "@/server/cloudbeds-guest-intelligence";
import {provenance,sourceRegistry,type FreshnessState,type SourceKey} from "@/config/integrations/source-registry";

export type IntegrationHealthRow={key:string;label:string;status:FreshnessState;latencyMs:number|null;lastSuccess:string|null;serviceDate:string|null;message:string;source?:SourceKey};
const timed=async<T>(fn:()=>Promise<T>)=>{const started=Date.now();try{return{ok:true as const,value:await fn(),latencyMs:Date.now()-started}}catch(error){return{ok:false as const,error:error instanceof Error?error.message:"Unavailable",latencyMs:Date.now()-started}}};

export async function getIntegrationHealth(){
  const storagePromise=timed(storageHealth);
  const pmsPromise=timed(getCloudbedsTodaySnapshot);
  const pms=await pmsPromise;
  const date=pms.ok?pms.value.date:new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const [storage,reporting,accounting,guest]=await Promise.all([storagePromise,timed(()=>getCloudbedsRevenueReporting(date)),timed(getCloudbedsFinancialPulse),timed(()=>getCloudbedsGuestIntelligence({enrichHistory:false}))]);
  const rows:IntegrationHealthRow[]=[];
  if(storage.ok){const h=storage.value;rows.push({key:"house-db",label:"House OS database",status:h.ok?"LIVE":"UNAVAILABLE",latencyMs:storage.latencyMs,lastSuccess:h.ok?new Date().toISOString():null,serviceDate:null,message:h.ok?`${h.mode}${h.managed?" · managed":" · local fallback"}`:h.error||"Storage unavailable",source:"HOUSE_OS_DATABASE"});}else rows.push({key:"house-db",label:"House OS database",status:"UNAVAILABLE",latencyMs:storage.latencyMs,lastSuccess:null,serviceDate:null,message:storage.error,source:"HOUSE_OS_DATABASE"});
  if(pms.ok){const p=provenance("CLOUDBEDS_PMS",pms.value.asOf,pms.value.date);rows.push({key:"cloudbeds-pms",label:"Cloudbeds PMS",status:p.status,latencyMs:pms.latencyMs,lastSuccess:pms.value.asOf,serviceDate:pms.value.date,message:`${pms.value.counts.bookedUnits} booked · ${pms.value.counts.occupancyPct}% occupancy`,source:"CLOUDBEDS_PMS"});}else rows.push({key:"cloudbeds-pms",label:"Cloudbeds PMS",status:"UNAVAILABLE",latencyMs:pms.latencyMs,lastSuccess:null,serviceDate:date,message:pms.error,source:"CLOUDBEDS_PMS"});
  if(reporting.ok){const p=provenance("CLOUDBEDS_REPORTING",reporting.value.asOf,reporting.value.date,reporting.value.status==="PARTIAL"?"PARTIAL":undefined);rows.push({key:"cloudbeds-reporting",label:"Cloudbeds Reporting",status:p.status,latencyMs:reporting.latencyMs,lastSuccess:reporting.value.asOf,serviceDate:reporting.value.date,message:`Daily Financial · ${reporting.value.status}`,source:"CLOUDBEDS_REPORTING"});}else rows.push({key:"cloudbeds-reporting",label:"Cloudbeds Reporting",status:"UNAVAILABLE",latencyMs:reporting.latencyMs,lastSuccess:null,serviceDate:date,message:reporting.error,source:"CLOUDBEDS_REPORTING"});
  if(accounting.ok){const status=accounting.value.accounting.status==="LIVE"?"LIVE":accounting.value.accounting.status==="UNAVAILABLE"?"UNAVAILABLE":"PARTIAL";rows.push({key:"cloudbeds-accounting",label:"Cloudbeds Accounting",status,latencyMs:accounting.latencyMs,lastSuccess:status==="LIVE"?accounting.value.asOf:null,serviceDate:accounting.value.date,message:accounting.value.accounting.message,source:"CLOUDBEDS_ACCOUNTING"});}else rows.push({key:"cloudbeds-accounting",label:"Cloudbeds Accounting",status:"UNAVAILABLE",latencyMs:accounting.latencyMs,lastSuccess:null,serviceDate:date,message:accounting.error,source:"CLOUDBEDS_ACCOUNTING"});
  if(guest.ok){rows.push({key:"cloudbeds-guests",label:"Cloudbeds Guest API",status:"LIVE",latencyMs:guest.latencyMs,lastSuccess:guest.value.asOf,serviceDate:guest.value.date,message:`${guest.value.guests.length} arriving / in-house guest records`,source:"CLOUDBEDS_PMS"});}else rows.push({key:"cloudbeds-guests",label:"Cloudbeds Guest API",status:"UNAVAILABLE",latencyMs:guest.latencyMs,lastSuccess:null,serviceDate:date,message:guest.error,source:"CLOUDBEDS_PMS"});
  rows.push({key:"parrot",label:"Parrot",status:sourceRegistry.PARROT.state==="LIVE"?"LIVE":"UNAVAILABLE",latencyMs:null,lastSuccess:null,serviceDate:null,message:sourceRegistry.PARROT.notes,source:"PARROT"});
  return{ok:true,asOf:new Date().toISOString(),rows,summary:{live:rows.filter(x=>x.status==="LIVE").length,partial:rows.filter(x=>x.status==="PARTIAL"||x.status==="STALE").length,unavailable:rows.filter(x=>x.status==="UNAVAILABLE").length}};
}
