import {getDobRosterCountryContext} from "./country-context-roster";
import {dobPopulationFromToday} from "./cloudbeds-dob-population";
import {dobGuestKey} from "./cloudbeds-dob";
import {getCanonicalData,canonicalStatus,readCanonicalData} from "@/server/canonical-data";
import {readPreviewGuestSource} from "@/server/preview-guest-fixtures";
import {operatingDateFor} from '@/domain/operating-day';
import {withUnfinishedReleases} from './unfinished-releases';
import {firstPhysicalInspectionAt} from './binding-store';
import {mergeUnitUses,type UnitUse} from './map-unit-use';
import {getCloudbedsTodaySnapshot,readCompletedMapUses,type CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {mergeCloudbedsTodaySnapshots} from "@/server/cloudbeds-departures";
import {getCloudbedsFinancialPulse,type CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import {getCloudbedsGuestIntelligence,type DeferredGuestHistory,type CloudbedsGuestIntelligence,type GuestCountriesRepresented,type GuestNationalityDiagnostics,type GuestNationalitySummary,type GuestTruthCounts} from "@/server/cloudbeds-guest-intelligence";
import {saveSharedDocument} from './house-store';
import {liveSourceRefreshAllowed,LIVE_REFRESH_MS,sourceAge} from './live-source-policy';
import {getCloudbedsBusinessData,type CloudbedsBusinessData} from "@/server/cloudbeds-business";
import {getCloudbedsRevenueReporting,type CloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";

import type {CanonicalCountryContextGaps} from "./cloudbeds-nationalities";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const GUEST_DOMAIN="guests-current-v5";
const NATIONALITY_DOMAIN="guest-nationalities-current-v6";
const serviceDate=(value:{date?:string})=>value.date||null;

type CloudbedsNationalitySnapshot={ok:true;date:string;asOf:string;currentMembershipKey?:string;nationalities:GuestNationalitySummary;residenceCountries:GuestNationalitySummary;guestCountriesRepresented:GuestCountriesRepresented;nationalityTruth:GuestTruthCounts;residenceCountryTruth:GuestTruthCounts;diagnostics:GuestNationalityDiagnostics;countryContextGaps?:CanonicalCountryContextGaps};

export function reconcileNationalityCoverage(summary:GuestNationalitySummary,inHouseGuests:number):GuestNationalitySummary{
  const totalGuests=inHouseGuests,representedGuests=summary.countries.reduce((sum,row)=>sum+row.count,0);
  if(!Number.isInteger(totalGuests)||totalGuests<0||summary.countries.some(row=>!Number.isInteger(row.count)||row.count<=0)||representedGuests>totalGuests||summary.totalGuests>totalGuests||representedGuests!==summary.representedGuests)throw new Error("Country rows do not reconcile with current PMS membership.");
  return{...summary,representedGuests,totalGuests,unknownGuests:totalGuests-representedGuests};
}

export function reconcileGuestCountriesRepresented(summary:GuestCountriesRepresented,inHouseGuests:number):GuestCountriesRepresented{
  const base=reconcileNationalityCoverage(summary,inHouseGuests);
  if(summary.fromExplicitNationality+summary.fromResidenceFallback!==base.representedGuests)throw new Error("Current country assignment provenance does not reconcile.");
  return{...summary,...base,uniqueCountries:base.countries.length};
}

async function loadTodayWithMapHistory(previous:CloudbedsTodaySnapshot|null){
  const today=await getCloudbedsTodaySnapshot();
  const prior=previous?.property.id===today.property.id?previous.mapUseHistory:undefined;
  const shiftDate=(value:string,days:number)=>new Date(Date.parse(value)+days*86400000).toISOString().slice(0,10);
  const yesterday=shiftDate(today.date,-1);
  if(prior?.through===yesterday)return {...today,mapUseHistory:prior};
  try{
    // At rollover read completed Cloudbeds room segments once for the house.
    // Older snapshots bootstrap from the first physical inspection on record.
    const first=prior?null:await firstPhysicalInspectionAt(today.property.id);
    const earliest=prior?.from??(first?operatingDateFor(new Date(first)):today.date);
    const units:Record<string,UnitUse>={...prior?.units};
    const from=prior?shiftDate(prior.through,1):earliest;
    // Bound a cold start to one date window per scheduled refresh.
    const through=shiftDate(from,1)<yesterday?shiftDate(from,1):yesterday;
    if(from<=through)mergeUnitUses(units,await readCompletedMapUses(from,through));
    if(previous?.completedMapUses&&previous.date<=yesterday)mergeUnitUses(units,previous.completedMapUses);
    return {...today,mapUseHistory:{from:earliest,through,units}};
  }catch{
    // Retain the coverage boundary for the next retry. Readers reject gaps.
    return {...today,mapUseHistory:prior};
  }
}
export async function getCanonicalCloudbedsToday(force=false){
  const fixture=await readPreviewGuestSource();
  if(fixture)return{data:mergeCloudbedsTodaySnapshots(null,fixture.today),sync:{...fixture.sync,domain:"pms-today"}};
  return getCanonicalData<CloudbedsTodaySnapshot>({liveSource:'CLOUDBEDS',domain:"pms-today",source:"CLOUDBEDS_PMS",propertyId:PROPERTY_ID,ttlMs:5*60_000,staleIfErrorMs:15*60_000,force,serviceDate,reconcile:mergeCloudbedsTodaySnapshots,loadWithPrevious:async previous=>withUnfinishedReleases(await loadTodayWithMapHistory(previous),previous)});
}

export async function getCanonicalCloudbedsFinance(force=false){
  const result=await getCanonicalData<CloudbedsFinancialPulse>({liveSource:'CLOUDBEDS',domain:"finance-today",source:"CLOUDBEDS_REPORTING+CLOUDBEDS_ACCOUNTING",propertyId:PROPERTY_ID,ttlMs:60_000,staleIfErrorMs:30*60_000,force,serviceDate,loader:async()=>{
    const operational=await getCanonicalCloudbedsToday();
    const pulse=await getCloudbedsFinancialPulse(operational.data);
    const snapshot=operational.data;
    return{...pulse,asOf:[pulse.asOf,operational.sync.syncedAt].sort((a,b)=>Date.parse(a)-Date.parse(b))[0],date:snapshot.date,property:snapshot.property,operations:{occupancyPct:snapshot.counts.occupancyPct,occupiedUnits:snapshot.counts.occupiedUnits,bookedUnits:snapshot.counts.bookedUnits,availableUnits:snapshot.counts.availableUnits,configuredBedCapacity:snapshot.counts.configuredBedCapacity,pendingArrivalUnits:snapshot.counts.pendingArrivalUnits,pendingDepartureUnits:snapshot.counts.pendingDepartureUnits}};
  }});
  if(result.data.date!==new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())||result.data.property?.id!==PROPERTY_ID)throw new Error('Saved finance source has a different property or date.');
  return result;
}

export type GuestHistoryPhase={run?:(lookupLimit?:number,maxElapsedMs?:number)=>Promise<boolean>;coverage?:'PARTIAL';attempted?:boolean;ok?:boolean};
export async function getCanonicalCloudbedsGuests(force=false,historyPhase?:GuestHistoryPhase){
  const fixture=await readPreviewGuestSource();
  if(fixture)return{data:fixture.intelligence,sync:{...fixture.sync,domain:GUEST_DOMAIN}};
  let deferred:DeferredGuestHistory|undefined;
  const result=await getCanonicalData<CloudbedsGuestIntelligence>({liveSource:'CLOUDBEDS',domain:GUEST_DOMAIN,source:"CLOUDBEDS_PMS",propertyId:PROPERTY_ID,ttlMs:5*60_000,staleIfErrorMs:15*60_000,force,serviceDate,loader:async()=>getCloudbedsGuestIntelligence({enrichHistory:true,previous:(await readCanonicalData<CloudbedsGuestIntelligence>(GUEST_DOMAIN,PROPERTY_ID))?.data,...(historyPhase?{deferHistory:(phase:DeferredGuestHistory)=>{deferred=phase;}}:{})})});
  if(historyPhase&&deferred&&result.sync.freshness==='LIVE'&&result.data===deferred.source){
    const prepared=deferred;let used=false;
    const eligible=()=>liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID)&&result.data.source==='CLOUDBEDS_PMS'&&result.data.returningHistoryPropertyID===PROPERTY_ID&&result.data.date===new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())&&sourceAge(result.data.asOf)<=LIVE_REFRESH_MS&&result.data.asOf===result.sync.syncedAt;
    historyPhase.run=async(lookupLimit,maxElapsedMs)=>{
      if(used||!eligible())return false;used=true;
      const stopAt=typeof maxElapsedMs==='number'&&Number.isFinite(maxElapsedMs)?Date.now()+Math.max(0,Math.min(6000,maxElapsedMs)):undefined;
      const next=await prepared.enrich(lookupLimit,stopAt);
      if(!eligible())return false;
      historyPhase.coverage=next.returningGuestsStatus==='PARTIAL'?'PARTIAL':undefined;
      if(JSON.stringify(next)===JSON.stringify(result.data))return next.historyEnriched>0&&next.returningGuestsStatus!=='UNAVAILABLE';
      // Exact original revision fences every concurrent membership/date/stay
      // change. No read/retry may merge history into a newer population.
      const saved=await saveSharedDocument(result.sync.scope,{schemaVersion:1,domain:GUEST_DOMAIN,source:result.sync.source,propertyId:PROPERTY_ID,syncedAt:result.sync.syncedAt,serviceDate:result.sync.serviceDate,data:next,attempts:result.sync.attempts},result.sync.revision,'SYSTEM · canonical sync');
      return saved.ok&&next.historyEnriched>0&&next.returningGuestsStatus!=='UNAVAILABLE';
    };
  }
  return result;
}

export async function getCanonicalCloudbedsNationalities(force=false){
  const [guests,today]=await Promise.all([getCanonicalCloudbedsGuests(force),getCanonicalCloudbedsToday(force)]);
  const population=dobPopulationFromToday(today.data);
  if(!population?.authoritative||guests.data.date!==population.date)throw new Error("Authoritative current PMS country population unavailable.");
  const currentMembershipKey=JSON.stringify([population.date,population.stays.map(stay=>[stay.reservationID,stay.guestCount]).sort(),[...new Set(guests.data.guests.map(guest=>JSON.stringify([dobGuestKey(guest),guest.reservationID,guest.status,guest.checkIn])))].sort()]);
  const read=(refresh:boolean)=>getCanonicalData<CloudbedsNationalitySnapshot>({liveSource:'CLOUDBEDS',domain:NATIONALITY_DOMAIN,source:"CLOUDBEDS_PMS",propertyId:PROPERTY_ID,ttlMs:5*60_000,staleIfErrorMs:30*60_000,force:refresh,serviceDate,loader:async()=>{
    const countrySource=await getDobRosterCountryContext(guests.data.guests,guests.data.date,population,guests.data.countryContextEvidence);
    const nationalities=reconcileNationalityCoverage(countrySource.nationalities,population.expectedGuests);
    const residenceCountries=reconcileNationalityCoverage(countrySource.residenceCountries,population.expectedGuests);
    if(guests.sync.freshness==="STALE")countrySource.countryContextGaps.identitySourceConfirmed=false;
    const guestCountriesRepresented=reconcileGuestCountriesRepresented(countrySource.guestCountriesRepresented,today.data.counts.inHouseGuests);
    const unresolved=population.expectedGuests-countrySource.nationalityTruth.total;
    const nationalityTruth={...countrySource.nationalityTruth,INCOMPLETE:countrySource.nationalityTruth.INCOMPLETE+unresolved,total:population.expectedGuests};
    const residenceMissing=population.expectedGuests-countrySource.residenceCountryTruth.total;
    const residenceCountryTruth={...countrySource.residenceCountryTruth,INCOMPLETE:countrySource.residenceCountryTruth.INCOMPLETE+residenceMissing,total:population.expectedGuests};
    return{ok:true,date:guests.data.date,asOf:new Date().toISOString(),currentMembershipKey,nationalities,residenceCountries,guestCountriesRepresented,nationalityTruth,residenceCountryTruth,diagnostics:countrySource.diagnostics,countryContextGaps:countrySource.countryContextGaps};
  }});
  const compatible=(value:CloudbedsNationalitySnapshot)=>{
    if(value.currentMembershipKey!==currentMembershipKey)return false;
    try{const context=reconcileGuestCountriesRepresented(value.guestCountriesRepresented,population.expectedGuests);return context.totalGuests===value.guestCountriesRepresented.totalGuests&&context.unknownGuests===value.guestCountriesRepresented.unknownGuests}catch{return false}
  };
  let result=await read(force);
  // Upgrade the existing canonical document; never serve a historical or
  // headline-clamped cache as the current report, even after a failed refresh.
  if(!compatible(result.data)&&!force)result=await read(true);
  if(!compatible(result.data))throw new Error("Current PMS country context could not be reconciled.");
  return result;
}

export async function getCanonicalCloudbedsBusiness(force=false){
  const result=await getCanonicalData<CloudbedsBusinessData>({liveSource:'CLOUDBEDS',domain:"business-mtd",source:"CLOUDBEDS_PMS+CLOUDBEDS_ACCOUNTING",propertyId:PROPERTY_ID,ttlMs:5*60_000,staleIfErrorMs:60*60_000,force,loader:getCloudbedsBusinessData});
  if(result.data.propertyId!==PROPERTY_ID||result.data.bookingMix?.period.to!==new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()))throw new Error('Saved business source has a different property or date.');
  return result;
}

export async function getCanonicalCloudbedsReporting(date:string,force=false){
  const result=await getCanonicalData<CloudbedsRevenueReporting>({liveSource:'CLOUDBEDS',domain:`reporting-${date}`,source:"CLOUDBEDS_REPORTING",propertyId:PROPERTY_ID,ttlMs:date===new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())?5*60_000:6*60*60_000,staleIfErrorMs:24*60*60_000,force,serviceDate,loader:()=>getCloudbedsRevenueReporting(date)});
  if(result.data.date!==date)throw new Error('Saved reporting source has a different service date.');
  return result;
}

export async function syncCloudbedsAll(force=true){
  const {refreshLiveSource}=await import('./live-source-refresh');
  const operational=await refreshLiveSource(PROPERTY_ID,'CLOUDBEDS');
  const results=await Promise.allSettled([
    getCanonicalCloudbedsFinance(force),
    getCanonicalCloudbedsBusiness(force),
  ]);
  const names=["finance-today","business-mtd"];
  const domains=results.map((result,index)=>result.status==="fulfilled"?{domain:names[index],ok:true,freshness:result.value.sync.freshness,syncedAt:result.value.sync.syncedAt,revision:result.value.sync.revision}:{domain:names[index],ok:false,error:result.reason instanceof Error?result.reason.message:"Synchronization failed"});
  return{ok:domains.every(x=>x.ok)&&['CONFIRMED','NOT_DUE'].includes(operational.status),asOf:new Date().toISOString(),propertyId:PROPERTY_ID,domains,operational};
}

export async function cloudbedsSyncStatus(){
  const domains=await Promise.all(["pms-today","finance-today",GUEST_DOMAIN,"business-mtd",NATIONALITY_DOMAIN].map(domain=>canonicalStatus(domain,PROPERTY_ID)));
  return{ok:true,asOf:new Date().toISOString(),propertyId:PROPERTY_ID,domains};
}
