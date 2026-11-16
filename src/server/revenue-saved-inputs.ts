import {getCanonicalData,readCanonicalData,readCanonicalDataMany,type CanonicalResult} from './canonical-data';
import {getCanonicalCloudbedsManagement} from './cloudbeds-management';
import {getCanonicalCloudbedsFinance,getCanonicalCloudbedsBusiness,getCanonicalCloudbedsReporting} from './cloudbeds-sync';
import type {CloudbedsRevenueReporting} from './cloudbeds-reporting-revenue';
import {collectRevenueStrategyReadModel} from './revenue-strategy';
import {demandHistory,getCommercialWave1Policy,privateRoomReadModel,recordDemandSnapshot,weekRevenue,type CommercialSourceInputs} from './commercial-wave1';
import {LIVE_REFRESH_MS,LIVE_RETAIN_MS,liveSourceRefreshAllowed,sourceAge} from './live-source-policy';
import {syncFutureOccupancyThreeSIfActivated} from './future-occupancy-three-s';
import {emitRevenueDiagnostic,noteRevenueNotReached} from './canonical-refresh-diagnostics';

const PROPERTY=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
export const REVENUE_INPUT_DOMAIN='revenue-strategy-inputs-v1';
type Report=CanonicalResult<CloudbedsRevenueReporting>;
export type RevenueSavedInputs=CommercialSourceInputs&{schemaVersion:1;propertyId:string;revenueDefinitionKey:string;priorComparableResult:Report|null;priorFullResult:Report|null;coverage:{management:'CONFIRMED';privateRooms:'CONFIRMED'|'UNAVAILABLE';history:'CONFIRMED';revenue:string};sourceConfirmations:{management:string;forwardDemand:string|null;privateRooms:string|null}};
const localDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const shift=(date:string,days:number)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86_400_000).toISOString().slice(0,10);
const priorYear=(date:string)=>{const[y,m,d]=date.split('-').map(Number);return new Date(Date.UTC(y-1,m-1,Math.min(d,new Date(Date.UTC(y-1,m,0)).getUTCDate()))).toISOString().slice(0,10)};
const monthEnd=(date:string)=>{const[y,m]=date.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)};

/** No loader, retry, history update or provider fallback exists on this path. */
export async function getSavedRevenueInputs():Promise<RevenueSavedInputs&{ageMs:number;freshness:'CURRENT'|'LAST_CONFIRMED'}>{
 const saved=await readCanonicalData<RevenueSavedInputs>(REVENUE_INPUT_DOMAIN,PROPERTY),source=saved?.data;
 let rejection:string|null;
 try{rejection=!source?'NO_USABLE_SOURCE':source.schemaVersion!==1?'SCHEMA_MISMATCH':source.propertyId!==PROPERTY?'PROPERTY_MISMATCH':source.date!==localDate()?'DATE_MISMATCH':source.management?.today.date!==source.date?'MANAGEMENT_DATE_MISMATCH':source.revenue?.date!==source.date?'REVENUE_DATE_MISMATCH':source.revenue.propertyId!==PROPERTY?'REVENUE_PROPERTY_MISMATCH':sourceAge(source.asOf)>LIVE_RETAIN_MS?(Number.isFinite(sourceAge(source.asOf))?'SOURCE_EXPIRED':'SOURCE_TIME_INVALID_OR_FUTURE'):saved!.sync.syncedAt!==source.asOf?'ENVELOPE_CLOCK_MISMATCH':null;}
 catch(error){emitRevenueDiagnostic(PROPERTY,'READER_REJECTED',{reason:'PREDICATE_EXCEPTION'},error);throw error;}
 emitRevenueDiagnostic(PROPERTY,rejection?'READER_REJECTED':'READER_ACCEPTED',{reason:rejection,revision:saved?.sync.revision,date:localDate(),sourceDate:source?.date,managementDate:source?.management?.today?.date,revenueDate:source?.revenue?.date,syncedAt:saved?.sync.syncedAt,asOf:source?.asOf,ageMs:source?sourceAge(source.asOf):null,propertyMatches:source?.propertyId===PROPERTY,clockMatches:saved?.sync.syncedAt===source?.asOf});
 if(rejection||!source)throw new Error('Saved Revenue source is unavailable or expired. The shared refresh must confirm it.');
 const ageMs=sourceAge(source.asOf),freshness=ageMs<=LIVE_REFRESH_MS?'CURRENT' as const:'LAST_CONFIRMED' as const;
 return{...source,ageMs,freshness};
}

/** Existing interval/lease is the only caller; no viewer can mint this capability. */
export async function refreshSavedRevenueInputs(management?:Awaited<ReturnType<typeof getCanonicalCloudbedsManagement>>){
 if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY))throw new Error('Revenue source collection requires the shared refresh.');
 let pending:Promise<RevenueSavedInputs>|undefined;
 return getCanonicalData<RevenueSavedInputs>({domain:REVENUE_INPUT_DOMAIN,source:'CLOUDBEDS_REVENUE_INPUTS',propertyId:PROPERTY,liveSource:'CLOUDBEDS',ttlMs:LIVE_REFRESH_MS,staleIfErrorMs:LIVE_RETAIN_MS,force:true,serviceDate:value=>value.date,loader:()=>{if(!pending){emitRevenueDiagnostic(PROPERTY,'COLLECTOR_STARTED');pending=collectInputs(management);}return pending;}});
}

/** Added to the existing leased Cloudbeds cycle, never called by a page. */
export async function refreshSharedFinancialSources(){
 if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY))throw new Error('Financial source collection requires the shared refresh.');
 const date=localDate(),results=await Promise.allSettled([getCanonicalCloudbedsFinance(true),getCanonicalCloudbedsBusiness(true)]);
 const finance=results[0],business=results[1];
 if(finance.status==='fulfilled'&&finance.value.sync.freshness==='LIVE'&&finance.value.data.revenueReporting.date===date){
  const current=finance.value;
  // The Finance pulse already obtained this exact DFR; publish that evidence
  // into the existing reporting domain instead of calling the provider twice.
  await getCanonicalData({domain:`reporting-${date}`,source:'CLOUDBEDS_REPORTING',propertyId:PROPERTY,liveSource:'CLOUDBEDS',ttlMs:LIVE_REFRESH_MS,staleIfErrorMs:24*60*60_000,force:true,serviceDate:value=>value.date,loader:async()=>({...current.data.revenueReporting,asOf:current.sync.syncedAt})});
 }
 const [{refreshOverviewAccommodationPerformance},{refreshOverviewBedFinancialFacts}]=await Promise.all([import('./accommodation-performance'),import('./overview-financial-pulse')]);
 const reportsRead=Promise.allSettled([refreshOverviewAccommodationPerformance(),refreshOverviewBedFinancialFacts()]);
 const modelRead=(async()=>{if(finance.status!=='fulfilled'||business.status!=='fulfilled'){noteRevenueNotReached(PROPERTY,'FINANCIAL_PREREQUISITE',finance.status==='rejected'?finance.reason:business.status==='rejected'?business.reason:undefined,{financeFulfilled:finance.status==='fulfilled',businessFulfilled:business.status==='fulfilled'});return{management:false,revenue:false,futureOccupancy:false};}
  let management:Awaited<ReturnType<typeof getCanonicalCloudbedsManagement>>;
  try{management=await getCanonicalCloudbedsManagement(true,{finance:finance.value,business:business.value});}catch(error){noteRevenueNotReached(PROPERTY,'MANAGEMENT_READ',error);throw error;}
  const managementReady=management.sync.freshness==='LIVE';
  const work=await Promise.allSettled([managementReady?syncFutureOccupancyThreeSIfActivated({view:management.data,freshness:management.sync.freshness}):Promise.reject(new Error('Current management unavailable')),refreshSavedRevenueInputs(management)]);
  return{management:managementReady,revenue:work[1].status==='fulfilled'&&work[1].value.sync.freshness==='LIVE'&&work[1].value.data.coverage.revenue!=='UNAVAILABLE',futureOccupancy:work[0].status==='fulfilled'};
 })();
 const [reports,models]=await Promise.all([reportsRead,modelRead]);
 const accommodation=reports[0],bed=reports[1];
 return{finance:finance.status==='fulfilled'&&finance.value.sync.freshness==='LIVE',business:business.status==='fulfilled'&&business.value.sync.freshness==='LIVE',...models,accommodation:accommodation.status==='fulfilled'&&accommodation.value.today.freshness!=='UNAVAILABLE',completedBed:bed.status==='fulfilled'?bed.value:null};
}

async function collectInputs(confirmedManagement?:Awaited<ReturnType<typeof getCanonicalCloudbedsManagement>>):Promise<RevenueSavedInputs>{
 const observe=<T>(dependency:string,work:Promise<T>)=>work.catch(error=>{emitRevenueDiagnostic(PROPERTY,'COLLECTOR_REJECTED',{dependency},error);throw error;});
 const observedAt=new Date().toISOString(),date=localDate(),priorDate=priorYear(date),priorEnd=monthEnd(priorDate);
 // Keep the two existing comparison definitions, including their distinct leap
 // day behavior; this loading correction does not revise financial date math.
 const [year,month,day]=date.split('-').map(Number),priorCommercialDate=new Date(Date.UTC(year-1,month-1,day)).toISOString().slice(0,10);
 const weekday=new Date(`${date}T00:00:00Z`).getUTCDay()||7,weekDates=Array.from({length:weekday},(_,i)=>shift(date,i-weekday+1));
 const dates=[...new Set([...weekDates,priorDate,priorEnd,priorCommercialDate])];
 const retained=await observe('RETAINED_REPORTS',readCanonicalDataMany<CloudbedsRevenueReporting>(dates.map(day=>`reporting-${day}`),PROPERTY));
 // Reuse confirmed completed history with its original clock, not a new stamp.
 const reports=new Map<string,Promise<Report>>();
 const report:typeof getCanonicalCloudbedsReporting=(day)=>{
  let current=reports.get(day);if(current)return current;
  const saved=retained.get(`reporting-${day}`),closed=day<date&&saved?.data.date===day&&saved.data.source==='CLOUDBEDS_DAILY_FINANCIAL'&&saved.data.status==='LIVE'&&Number.isFinite(Date.parse(saved.sync.syncedAt))&&Date.parse(saved.sync.syncedAt)>=Date.parse(`${day}T00:00:00-06:00`)+86_400_000&&Date.parse(saved.sync.syncedAt)<=Date.now();
  current=closed?Promise.resolve(saved!):getCanonicalCloudbedsReporting(day);reports.set(day,current);return current;
 };
 const policyRead=observe('POLICY',getCommercialWave1Policy()),privateObservedAt=new Date().toISOString(),privateRead=policyRead.then(current=>privateRoomReadModel(date,60,current.policy.demand)).catch(()=>null);
 const [current,managementResult,revenue,weekTotal,priorComparableResult,priorFullResult,before,privateRooms,priorDayReport]=await Promise.all([policyRead,confirmedManagement??observe('MANAGEMENT',getCanonicalCloudbedsManagement()),observe('STRATEGY',collectRevenueStrategyReadModel()),observe('WEEK_REPORTS',weekRevenue(date,report)),report(priorDate).catch(()=>null),report(priorEnd).catch(()=>null),observe('DEMAND_HISTORY',demandHistory()),privateRead,report(priorCommercialDate).catch(()=>null)]);
 if(managementResult.sync.freshness!=='LIVE'||sourceAge(managementResult.data.asOf)>LIVE_REFRESH_MS||managementResult.data.today.date!==date){emitRevenueDiagnostic(PROPERTY,'COLLECTOR_REJECTED',{reason:'MANAGEMENT_NOT_CURRENT',freshness:managementResult.sync.freshness,asOf:managementResult.data.asOf,ageMs:sourceAge(managementResult.data.asOf),date,managementDate:managementResult.data.today.date});throw new Error('Revenue source collection did not confirm current inputs.');}
 // Inventory recommendations are an independent slice. Their explicit failure
 // must not discard confirmed financial actuals; no failed demand confirmation
 // or new demand-history entry is manufactured below.
 const history=revenue.inventory.length?await observe('DEMAND_HISTORY_SAVE',recordDemandSnapshot({observedDate:date,observedAt:revenue.asOf,days:revenue.inventory.map(day=>({date:day.date,bookedUnits:day.bookedUnits,occupancyPct:day.occupancyPct}))})):before.history;
 const asOf=[observedAt,managementResult.data.asOf,revenue.asOf,privateObservedAt].sort((a,b)=>Date.parse(a)-Date.parse(b))[0];
 const {definitionKey:revenueDefinitionKey,...revenueValue}=revenue;
 emitRevenueDiagnostic(PROPERTY,'COLLECTED',{date,asOf,managementDate:managementResult.data.today.date,revenueDate:revenue.date,revenueStatus:revenue.status});
 return{schemaVersion:1,propertyId:PROPERTY,date,asOf,management:managementResult.data,revenue:revenueValue,revenueDefinitionKey,weekTotal,priorDayReport,priorComparableResult,priorFullResult,privateRooms,history,coverage:{management:'CONFIRMED',privateRooms:privateRooms?'CONFIRMED':'UNAVAILABLE',history:'CONFIRMED',revenue:revenue.status},sourceConfirmations:{management:managementResult.data.asOf,forwardDemand:revenue.status==='UNAVAILABLE'?null:revenue.asOf,privateRooms:privateRooms?privateObservedAt:null}};
}
