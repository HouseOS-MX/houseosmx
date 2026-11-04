import {withLiveSourceRefresh,type LiveSource} from './live-source-policy';
import {runLiveRefreshInterval,type RefreshPhase} from './live-refresh-cadence';
import {getCanonicalCloudbedsToday,getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities} from './cloudbeds-sync';
import {getCloudbedsOperationsQueue} from './cloudbeds-operations';
import {refreshTurnoverSource} from './turnover-source-refresh';
import {getCloudbedsDobSnapshot,DOB_REFRESH_MS} from './cloudbeds-dob-snapshot';
import {getCloudbedsTravelPartySummary,getBirthdayPartyContexts} from './cloudbeds-travel-party';
import {getParrotSoldItemsReport} from './parrot-report-items';
import {getParrotInventorySnapshot} from './parrot';
import {getFastParrotWeekSnapshot} from './parrot-week-fast';
import {getCloudbedsCapacitySnapshot} from './cloudbeds-capacity';
import {liveCalendarDate,readLiveCoreReadiness} from './live-core-readiness';
import {sourceAge,LIVE_REFRESH_MS} from './live-source-policy';
import {sanitizeSupportingFailures,supportingFailureFromError,unknownSupportingFailure} from './supporting-refresh-outcome';

export const LIVE_PROPERTY=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
type Phase=RefreshPhase;
async function cloudbedsRefresh(){
 const phases:Phase[]=[];
 const today=await getCanonicalCloudbedsToday(true);phases.push({name:'pms-today',ok:today.sync.freshness==='LIVE'});
 if(today.sync.freshness!=='LIVE')return phases;
 // Queue backing is established once from this same saved PMS population/date.
 const queue=await getCloudbedsOperationsQueue();
 const turnover=await refreshTurnoverSource(queue);phases.push({name:'turnover-backing',ok:!turnover.turnoverGovernance});
 const guests=await getCanonicalCloudbedsGuests(true);phases.push({name:'guests',ok:guests.sync.freshness==='LIVE'});
 if(guests.sync.freshness!=='LIVE')return phases;
 if(guests.data.date!==today.data.date){phases.push({name:'source-date-alignment',ok:false});return phases;}
 const extras=await Promise.allSettled([
  getCanonicalCloudbedsNationalities().then(value=>value.sync.freshness==='LIVE'),getCloudbedsTravelPartySummary().then(()=>true),getCloudbedsCapacitySnapshot({force:true}).then(value=>value.freshness==='LIVE'),
  getCloudbedsDobSnapshot({date:guests.data.date,horizonEnd:guests.data.birthdayHorizonEnd,fallbackGuests:guests.data.guests,expectedGuests:today.data.counts.inHouseGuests,membership:today.data},false,{requireRefreshOutcome:true}).then(async dob=>{await getBirthdayPartyContexts(dob.birthdays.upcomingBirthdays);return dob;}),
 ]);
 for(let i=0;i<3;i++){const extra=extras[i];phases.push({name:['nationalities','travel-party','capacity'][i],ok:extra.status==='fulfilled'&&extra.value===true});}
 const dob=extras[3],dobReady=dob.status==='fulfilled'&&dob.value.refreshSucceeded===true&&dob.value.status!=='FAILED'&&dob.value.date===guests.data.date&&dob.value.horizonEnd===guests.data.birthdayHorizonEnd&&sourceAge(dob.value.lastAttemptAt)<DOB_REFRESH_MS;
 const failureDiagnostics=dob.status==='fulfilled'?dob.value.refreshFailureDiagnostics:supportingFailureFromError(dob.reason);
 phases.push({name:'dob-birthday',ok:dobReady,...(dobReady&&dob.status==='fulfilled'&&dob.value.status==='PARTIAL'?{coverage:'PARTIAL' as const}:{}),...(failureDiagnostics?{failureDiagnostics:sanitizeSupportingFailures(failureDiagnostics)}:!dobReady?{failureDiagnostics:unknownSupportingFailure('FRESH')}:{})});
 return phases;
}
async function parrotRefresh(){
 const date=liveCalendarDate();
 const inventory=await getParrotInventorySnapshot().then(value=>value.freshness==='LIVE',()=>false);
 const items=await getParrotSoldItemsReport(date,{refresh:true});
 const week=await getFastParrotWeekSnapshot({requireRefreshOutcome:true}).then(value=>value,()=>null);
 const weekReady=Boolean(week&&week.refreshSucceeded===true&&sourceAge(week.asOf)<=LIVE_REFRESH_MS&&week.days.some(day=>day.date===date&&day.status==='LIVE')&&week.freshness!=='STALE');
 return[{name:'inventory',ok:inventory},{name:'current-day-items-and-orders',ok:items.freshness==='LIVE'&&items.coverage.itemsComplete&&items.coverage.hourlyComplete},{name:'archive-first-week',ok:weekReady,...(weekReady&&week?.freshness==='PARTIAL'?{coverage:week.days.some(day=>day.sourceState==='PROVISIONAL')?'PROVISIONAL' as const:'PARTIAL' as const}:{})}];
}
export async function refreshLiveSource(propertyId:string,source:LiveSource,run?:()=>Promise<Phase[]>){
 if(propertyId!==LIVE_PROPERTY)throw new Error('Unsupported live-source property.');
 return runLiveRefreshInterval(propertyId,source,async()=>{
  const phases=await withLiveSourceRefresh(propertyId,source,run??(source==='CLOUDBEDS'?cloudbedsRefresh:parrotRefresh));
  const core=await readLiveCoreReadiness(source);
  return[...phases,{name:'saved-core-evidence',ok:core.savedEvidenceReady,date:core.date}];
 });
}
