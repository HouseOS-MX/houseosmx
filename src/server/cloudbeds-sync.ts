import {readPreviewGuestFixture} from "@/server/preview-guest-fixtures";
import {readHotelDaySource} from "@/server/preview-hotel-day";
import {getCanonicalData,canonicalStatus} from "@/server/canonical-data";
import {getCloudbedsTodaySnapshot,type CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {getCloudbedsFinancialPulse,type CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import {getCloudbedsGuestIntelligence,type CloudbedsGuestIntelligence,type GuestNationalityDiagnostics,type GuestNationalitySummary} from "@/server/cloudbeds-guest-intelligence";
import {getCloudbedsBusinessData,type CloudbedsBusinessData} from "@/server/cloudbeds-business";
import {getCloudbedsRevenueReporting,type CloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const GUEST_DOMAIN="guests-current-v5";
const NATIONALITY_DOMAIN="guest-nationalities-current-v5";
const serviceDate=(value:{date?:string})=>value.date||null;

type CloudbedsNationalitySnapshot={ok:true;date:string;asOf:string;nationalities:GuestNationalitySummary;diagnostics:GuestNationalityDiagnostics};

export function reconcileNationalityCoverage(summary:GuestNationalitySummary,inHouseGuests:number):GuestNationalitySummary{
  const totalGuests=Math.max(0,Math.round(Number.isFinite(inHouseGuests)?inHouseGuests:summary.totalGuests));
  const representedGuests=Math.min(totalGuests,Math.max(0,summary.representedGuests));
  return{...summary,representedGuests,totalGuests,unknownGuests:Math.max(0,totalGuests-representedGuests)};
}

export async function getCanonicalCloudbedsToday(force=false){
  const fixture=await readHotelDaySource();
  if(fixture)return{data:fixture.today,sync:{...fixture.sync,domain:"pms-today"}};
  return getCanonicalData<CloudbedsTodaySnapshot>({domain:"pms-today",source:"CLOUDBEDS_PMS",propertyId:PROPERTY_ID,ttlMs:30_000,staleIfErrorMs:15*60_000,force,serviceDate,loader:getCloudbedsTodaySnapshot});
}

export async function getCanonicalCloudbedsFinance(force=false){
  return getCanonicalData<CloudbedsFinancialPulse>({domain:"finance-today",source:"CLOUDBEDS_REPORTING+CLOUDBEDS_ACCOUNTING",propertyId:PROPERTY_ID,ttlMs:60_000,staleIfErrorMs:30*60_000,force,serviceDate,loader:async()=>{
    const operational=await getCanonicalCloudbedsToday(force);
    const pulse=await getCloudbedsFinancialPulse();
    const snapshot=operational.data;
    return{...pulse,date:snapshot.date,property:snapshot.property,operations:{occupancyPct:snapshot.counts.occupancyPct,occupiedUnits:snapshot.counts.occupiedUnits,bookedUnits:snapshot.counts.bookedUnits,availableUnits:snapshot.counts.availableUnits,pendingArrivalUnits:snapshot.counts.pendingArrivalUnits,pendingDepartureUnits:snapshot.counts.pendingDepartureUnits}};
  }});
}

export async function getCanonicalCloudbedsGuests(force=false){
  const hotelDay=await readHotelDaySource();
  if(hotelDay)return{data:hotelDay.guests,sync:{...hotelDay.sync,domain:GUEST_DOMAIN}};
  const fixture=await readPreviewGuestFixture();
  if(fixture)return{data:fixture,sync:{domain:GUEST_DOMAIN,source:"SYNTHETIC_PREVIEW",scope:"preview-rehearsal:guest-moments",revision:0,syncedAt:fixture.asOf,serviceDate:fixture.date,freshness:"LIVE" as const,ageMs:0,attempts:0}};
  return getCanonicalData<CloudbedsGuestIntelligence>({domain:GUEST_DOMAIN,source:"CLOUDBEDS_PMS",propertyId:PROPERTY_ID,ttlMs:60_000,staleIfErrorMs:15*60_000,force,serviceDate,loader:()=>getCloudbedsGuestIntelligence({enrichHistory:true})});
}

export async function getCanonicalCloudbedsNationalities(force=false){
  const fixture=await readHotelDaySource();
  if(fixture)return{data:{ok:true as const,date:fixture.guests.date,asOf:fixture.guests.asOf,nationalities:fixture.guests.nationalities,diagnostics:fixture.guests.nationalityDiagnostics},sync:{...fixture.sync,domain:NATIONALITY_DOMAIN}};
  return getCanonicalData<CloudbedsNationalitySnapshot>({domain:NATIONALITY_DOMAIN,source:"CLOUDBEDS_PMS",propertyId:PROPERTY_ID,ttlMs:2*60_000,staleIfErrorMs:30*60_000,force,serviceDate,loader:async()=>{
    const [guests,today]=await Promise.all([getCanonicalCloudbedsGuests(force),getCanonicalCloudbedsToday(force)]);
    const nationalities=reconcileNationalityCoverage(guests.data.nationalities,today.data.counts.inHouseGuests);
    return{ok:true,date:guests.data.date,asOf:guests.data.asOf,nationalities,diagnostics:guests.data.nationalityDiagnostics};
  }});
}

export async function getCanonicalCloudbedsBusiness(force=false){
  return getCanonicalData<CloudbedsBusinessData>({domain:"business-mtd",source:"CLOUDBEDS_PMS+CLOUDBEDS_ACCOUNTING",propertyId:PROPERTY_ID,ttlMs:5*60_000,staleIfErrorMs:60*60_000,force,loader:getCloudbedsBusinessData});
}

export async function getCanonicalCloudbedsReporting(date:string,force=false){
  return getCanonicalData<CloudbedsRevenueReporting>({domain:`reporting-${date}`,source:"CLOUDBEDS_REPORTING",propertyId:PROPERTY_ID,ttlMs:date===new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())?5*60_000:6*60*60_000,staleIfErrorMs:24*60*60_000,force,serviceDate,loader:()=>getCloudbedsRevenueReporting(date)});
}

export async function syncCloudbedsAll(force=true){
  const results=await Promise.allSettled([
    getCanonicalCloudbedsToday(force),
    getCanonicalCloudbedsFinance(force),
    getCanonicalCloudbedsGuests(force),
    getCanonicalCloudbedsBusiness(force),
  ]);
  const names=["pms-today","finance-today",GUEST_DOMAIN,"business-mtd"];
  const domains=results.map((result,index)=>result.status==="fulfilled"?{domain:names[index],ok:true,freshness:result.value.sync.freshness,syncedAt:result.value.sync.syncedAt,revision:result.value.sync.revision}:{domain:names[index],ok:false,error:result.reason instanceof Error?result.reason.message:"Synchronization failed"});
  return{ok:domains.every(x=>x.ok),asOf:new Date().toISOString(),propertyId:PROPERTY_ID,domains};
}

export async function cloudbedsSyncStatus(){
  const domains=await Promise.all(["pms-today","finance-today",GUEST_DOMAIN,"business-mtd",NATIONALITY_DOMAIN].map(domain=>canonicalStatus(domain,PROPERTY_ID)));
  return{ok:true,asOf:new Date().toISOString(),propertyId:PROPERTY_ID,domains};
}
