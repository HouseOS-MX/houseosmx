import {withLiveSourceRefresh,liveSourceRefreshAllowed,type LiveSource} from './live-source-policy';
import {runLiveRefreshInterval,type RefreshPhase} from './live-refresh-cadence';
import {getCanonicalCloudbedsToday,getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities,type GuestHistoryPhase} from './cloudbeds-sync';
import {getCloudbedsOperationsQueue} from './cloudbeds-operations';
import {captureInspectionHistory} from './turnover-inspection-history';
import {refreshTurnoverSource} from './turnover-source-refresh';
import {getCloudbedsDobSnapshot,DOB_REFRESH_MS,type DobHorizonPhase} from './cloudbeds-dob-snapshot';
import {getCloudbedsTravelPartySource,getBirthdayPartyContexts} from './cloudbeds-travel-party';
import {getParrotSoldItemsReport} from './parrot-report-items';
import {getParrotInventorySnapshot} from './parrot';
import {getFastParrotWeekSnapshot} from './parrot-week-fast';
import {getCloudbedsCapacitySnapshot} from './cloudbeds-capacity';
import {liveCalendarDate,readLiveCoreReadiness} from './live-core-readiness';
import {sourceAge,LIVE_REFRESH_MS} from './live-source-policy';
import {sanitizeSupportingFailures,supportingFailureFromError,unknownSupportingFailure} from './supporting-refresh-outcome';
import {runFrontDeskAutomation} from './front-desk-automation';

import {refreshScheduledGuestControls} from './scheduled-guest-controls';
import {refreshSharedFinancialSources} from './revenue-saved-inputs';
import {syncPrivateStayRates} from './private-stay-sync';
import {refreshOverviewAccommodationPerformance} from './accommodation-performance';
import {collectMissingPnlDay,refreshOverviewMoney} from './overview-money';
import type {CanonicalSyncMeta} from './canonical-data';
import {moneyCalendarDate,priorMoneyDate} from '@/domain/overview-money';
import {guestDayDomain,guestDaySource} from './overview-closed-day';
import {getCanonicalData} from './canonical-data';
import {readClosedGuestCounts} from './cloudbeds';
import {cloudbedsEnrichmentAllowed,cloudbedsBudgetOpen,returningGuestHistoryAllowed,withOptionalCloudbedsReads,withCommittedRevenueGuestHistory} from './cloudbeds-request';
// Initialize the pure report projection before a producer's timed budget starts.
import './dob-reported-population';

export const LIVE_PROPERTY=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
type Phase=RefreshPhase;
function clockChecks(asOf:string|undefined,limit:number,strict=false){
 const at=Date.parse(asOf??''),age=sourceAge(asOf??'');
 return{ageMs:Number.isFinite(age)?age:null,checks:{clockValid:Number.isFinite(at),clockNotFuture:Number.isFinite(at)&&at<=Date.now(),clockFresh:strict?age<limit:age<=limit}};
}
function sourceChecks(sync:CanonicalSyncMeta|undefined,domain:string,date:string,dated=true){
 const clock=clockChecks(sync?.syncedAt,LIVE_REFRESH_MS);
 return{ageMs:clock.ageMs,checks:{freshness:sync?.freshness==='LIVE',domain:sync?.domain===domain,source:sync?.source==='CLOUDBEDS_PMS',scope:sync?.scope===`canonical:${LIVE_PROPERTY}:${domain}`,serviceDate:!dated||sync?.serviceDate===date,...clock.checks,clockDate:clock.checks.clockValid&&moneyCalendarDate(Date.parse(sync!.syncedAt))===date}};
}
async function cloudbedsRefresh(publish:(phases:Phase[])=>Promise<void>,history:GuestHistoryPhase,horizon:DobHorizonPhase,startAccommodation:(confirmed:boolean)=>void,startMoney:(date:string)=>void,began:number){
 const phases:Phase[]=[];
 const today=await getCanonicalCloudbedsToday(true);phases.push({name:'pms-today',ok:today.sync.freshness==='LIVE'});
 let moneyAttempted=false;
 const collectMoney=(observedNative:object|null=null)=>{
  if(moneyAttempted)return;moneyAttempted=true;
  const pms=sourceChecks(today.sync,'pms-today',today.data.date),context={currentDate:today.data.date===liveCalendarDate(),property:today.data.property?.id===LIVE_PROPERTY,producer:liveSourceRefreshAllowed('CLOUDBEDS',LIVE_PROPERTY),budget:cloudbedsBudgetOpen()},checks={context,pms:pms.checks};
  const admitted=Object.values(checks).every(group=>Object.values(group).every(Boolean));
  try{console.info(JSON.stringify({event:'overview_money_barrier',schemaVersion:2,elapsedMs:Date.now()-began,admitted,checks,agesMs:{pms:pms.ageMs},observedNative}));}catch{/* Diagnostics cannot change admission. */}
  if(admitted)startMoney(today.data.date);
 };
 try{
 if(today.sync.freshness!=='LIVE')return phases;
 // Saved category evidence is independent of downstream operational controls.
 // Queue its existing reads before roster/enrichment can consume the lease.
 if(today.data.date===liveCalendarDate())startAccommodation(today.data.property?.id===LIVE_PROPERTY&&Object.values(sourceChecks(today.sync,'pms-today',today.data.date).checks).every(Boolean));
 // Queue backing is established once from this same saved PMS population/date.
 const queue=await getCloudbedsOperationsQueue();
 const turnover=await refreshTurnoverSource(queue);phases.push({name:'turnover-backing',ok:!turnover.turnoverGovernance});
 if(today.data?.source==='cloudbeds'&&today.data.date===liveCalendarDate()&&today.data.property.id===LIVE_PROPERTY){
  try{await captureInspectionHistory(today.data,queue);}
  catch{console.error('Occupancy history unavailable during Cloudbeds refresh');}
 }
 // Reconciliation belongs to this existing shared interval, not each browser.
 try{const value=await runFrontDeskAutomation();phases.push({name:'front-desk-controls',ok:value.ok===true,...(value.ok?{receipt:{schemaVersion:1,kind:'FRONT_DESK',date:today.data.date,confirmedAt:new Date().toISOString(),value:{...value,sourceAsOf:today.sync.syncedAt}}}: {})});}
 catch{phases.push({name:'front-desk-controls',ok:false});}
 await publish(phases);
 let guests:Awaited<ReturnType<typeof getCanonicalCloudbedsGuests>>;
 try{guests=await getCanonicalCloudbedsGuests(true,history)}catch{phases.push({name:'guests',ok:false});return phases;}
 phases.push({name:'guests',ok:guests.sync.freshness==='LIVE'});
 if(guests.sync.freshness!=='LIVE')return phases;
 if(guests.data.date!==today.data.date){phases.push({name:'source-date-alignment',ok:false});return phases;}
 // Arrival history needs a turn before the supporting queues can consume its
 // SECONDARY allowance. Stop starting new pages after six seconds, serialize
 // them, and retain every original admission/deadline/CAS guard.
 if(history.run&&guests.data.guests.some(g=>g.checkIn?.slice(0,10)===today.data.date&&['confirmed','not_confirmed'].includes(g.status)&&(g.returning==null||!g.returningHistory?.confirmedAt||sourceAge(g.returningHistory.confirmedAt)>=15*60_000))){
  try{if(returningGuestHistoryAllowed()){history.attempted=true;history.ok=await withOptionalCloudbedsReads(()=>history.run!(20,6000));}}
  catch{history.attempted=true;history.ok=false;}
 }
 const native=await Promise.allSettled([
  getCanonicalCloudbedsNationalities(),getCloudbedsTravelPartySource(),getCloudbedsCapacitySnapshot({force:true}),
  getCloudbedsDobSnapshot({date:guests.data.date,horizonEnd:guests.data.birthdayHorizonEnd,fallbackGuests:guests.data.guests,expectedGuests:today.data.counts.inHouseGuests,membership:today.data,reportProfile:{date:guests.data.date,asOf:guests.sync.syncedAt}},false,{requireRefreshOutcome:true,deferHorizon:horizon}),
 ]);
 const [nationality,travel,capacity,currentDob]=native,date=today.data.date;
 // Native work keeps its original priority/order and core outcomes. These
 // observations cannot certify or disqualify independent dated financial reads.
 const n=nationality.status==='fulfilled'?nationality.value:undefined,t=travel.status==='fulfilled'?travel.value:undefined,c=capacity.status==='fulfilled'?capacity.value:undefined,d=currentDob.status==='fulfilled'?currentDob.value:undefined;
 const guestSource=sourceChecks(guests.sync,'guests-current-v5',date),nationalitySource=sourceChecks(n?.sync,'guest-nationalities-current-v6',date),travelSource=sourceChecks(t?.sync,'travel-party-current',date,false);
 const capacityClock=clockChecks(c?.asOf,LIVE_REFRESH_MS),dobAttempt=clockChecks(d?.lastAttemptAt,DOB_REFRESH_MS,true),dobToday=clockChecks(d?.todayCheck?.confirmedAt??undefined,DOB_REFRESH_MS);
 const context={nationalityRead:nationality.status==='fulfilled',nationalityDate:n?.data?.date===date,travelRead:travel.status==='fulfilled',capacityRead:capacity.status==='fulfilled',capacityLive:c?.freshness==='LIVE',capacityProperty:c?.property?.id===LIVE_PROPERTY,capacityDate:c?.date===date,dobRead:currentDob.status==='fulfilled',dobRefresh:d?.refreshSucceeded===true,dobStatus:d?.status!=='FAILED',dobDate:d?.date===date,dobHorizon:d?.horizonEnd===guests.data.birthdayHorizonEnd,dobTodayDate:d?.todayCheck?.date===date,dobTodayComplete:d?.todayCheck?.status==='COMPLETE',dobTodayScope:d?.todayCheck?.scope==='VERIFIED_CURRENT_GUESTS'};
 collectMoney({checks:{context,guests:guestSource.checks,nationality:nationalitySource.checks,travel:travelSource.checks,capacityClock:capacityClock.checks,dobAttempt:dobAttempt.checks,dobToday:dobToday.checks},agesMs:{guests:guestSource.ageMs,nationality:nationalitySource.ageMs,travel:travelSource.ageMs,capacity:capacityClock.ageMs,dobAttempt:dobAttempt.ageMs,dobToday:dobToday.ageMs}});
 // Current membership and native current sources retain their original priority.
 // Use the existing SECONDARY reserve/cap once before unrelated supporting
 // work can exhaust it. No committed-revenue priority elevation at this point.
 if(!history.attempted&&history.run&&guests.data.guests.some(g=>g.checkIn?.slice(0,10)===date&&['confirmed','not_confirmed'].includes(g.status)&&(g.returning==null||!g.returningHistory?.confirmedAt||sourceAge(g.returningHistory.confirmedAt)>=15*60_000))){
  try{
   if(returningGuestHistoryAllowed()){history.attempted=true;history.ok=await withOptionalCloudbedsReads(()=>history.run!(4));}
  }catch{history.attempted=true;history.ok=false;}
 }
 // Preserve each original phase's result, including failures of its derived work.
 const extras=await Promise.allSettled([
  nationality.status==='fulfilled'?Promise.resolve(nationality.value.sync.freshness==='LIVE'):Promise.reject(nationality.reason),
  travel.status==='fulfilled'?Promise.resolve(true):Promise.reject(travel.reason),
  capacity.status==='fulfilled'?Promise.resolve(capacity.value.freshness==='LIVE'):Promise.reject(capacity.reason),
  currentDob.status==='fulfilled'?(async()=>{await getBirthdayPartyContexts(currentDob.value.birthdays.upcomingBirthdays);return currentDob.value;})():Promise.reject(currentDob.reason),
 ]);
 for(let i=0;i<3;i++){const extra=extras[i];phases.push({name:['nationalities','travel-party','capacity'][i],ok:extra.status==='fulfilled'&&extra.value===true});}
 const dob=extras[3],dobReady=dob.status==='fulfilled'&&dob.value.refreshSucceeded===true&&dob.value.status!=='FAILED'&&dob.value.date===guests.data.date&&dob.value.horizonEnd===guests.data.birthdayHorizonEnd&&sourceAge(dob.value.lastAttemptAt)<DOB_REFRESH_MS;
 const failureDiagnostics=dob.status==='fulfilled'?dob.value.refreshFailureDiagnostics:supportingFailureFromError(dob.reason);
 phases.push({name:'dob-birthday',ok:dobReady,...(dobReady&&dob.status==='fulfilled'&&dob.value.status==='PARTIAL'?{coverage:'PARTIAL' as const}:{}),...(failureDiagnostics?{failureDiagnostics:sanitizeSupportingFailures(failureDiagnostics)}:!dobReady?{failureDiagnostics:unknownSupportingFailure('FRESH')}:{})});
 if(dob.status==='fulfilled'){
  try{const value=await refreshScheduledGuestControls(dob.value);phases.push({name:'guest-controls',ok:true,receipt:{schemaVersion:1,kind:'GUEST_CONTROLS',date:today.data.date,confirmedAt:new Date().toISOString(),value}});}
  catch{phases.push({name:'guest-controls',ok:false});}
 }
 return phases;
 }finally{
  // An unrelated required-work failure must retain its original outcome while
  // eligible financial inputs finish under this same lease/deadline, once only.
  collectMoney();
 }
}
async function parrotRefresh(){
 const date=liveCalendarDate();
 const inventory=await getParrotInventorySnapshot({refresh:true}).then(async value=>{
  try{const result=await(await import('./bar-replenishment')).refreshBarStockAlarms(value);if(!result.ok)console.warn(JSON.stringify({event:'bar_min_alarm_update_unavailable',category:result.reason}));}
  catch{console.warn(JSON.stringify({event:'bar_min_alarm_update_unavailable',category:'ALARM_STORAGE_UNAVAILABLE'}));}
  return value.freshness==='LIVE';
 },()=>false);
 const items=await getParrotSoldItemsReport(date,{refresh:true});
 const week=await getFastParrotWeekSnapshot({requireRefreshOutcome:true}).then(value=>value,()=>null);
 const weekReady=Boolean(week&&week.refreshSucceeded===true&&sourceAge(week.asOf)<=LIVE_REFRESH_MS&&week.days.some(day=>day.date===date&&day.status==='LIVE')&&week.freshness!=='STALE');
 const phases:Phase[]=[{name:'inventory',ok:inventory},{name:'current-day-items-and-orders',ok:items.freshness==='LIVE'&&items.coverage.itemsComplete&&items.coverage.hourlyComplete},{name:'archive-first-week',ok:weekReady,...(weekReady&&week?.freshness==='PARTIAL'?{coverage:week.days.some(day=>day.sourceState==='PROVISIONAL')?'PROVISIONAL' as const:'PARTIAL' as const}:{})}];
 // Uses committed source state only; never a browser/extra provider request.
 // Failure is explicit supporting work and cannot undo healthy source commits.
 try{const draft=await(await import('./bar-automatic-draft')).prepareAutomaticBarDraft();const ok=!['UNAVAILABLE','CONFLICT'].includes(draft.status);phases.push({name:'bar-weekly-draft',ok,requiredForCore:false});if(!ok)console.warn(JSON.stringify({event:'bar_weekly_draft_unavailable',status:draft.status,reason:draft.reason}));}
 catch{phases.push({name:'bar-weekly-draft',ok:false,requiredForCore:false});console.warn(JSON.stringify({event:'bar_weekly_draft_unavailable',reason:'DRAFT_STORAGE_UNAVAILABLE'}));}
 return phases;
}
export async function refreshLiveSource(propertyId:string,source:LiveSource,run?:()=>Promise<Phase[]>){
 if(propertyId!==LIVE_PROPERTY)throw new Error('Unsupported live-source property.');
 return runLiveRefreshInterval(propertyId,source,async publish=>{
  return withLiveSourceRefresh(propertyId,source,async()=>{
   const began=Date.now();let money:Promise<Awaited<ReturnType<typeof refreshOverviewMoney>>|null>|null=null;
   let accommodation:Promise<Awaited<ReturnType<typeof refreshOverviewAccommodationPerformance>>|null>=Promise.resolve(null);
   let counts:Promise<void>|undefined,pricing:Promise<void>|undefined;
   const startAccommodation= (confirmed:boolean)=>{
    accommodation=withOptionalCloudbedsReads(refreshOverviewAccommodationPerformance).catch(()=>null);
    // Share the PMS lease and budget. An unrelated later phase (e.g. birthdays)
    // must not suppress yesterday's counts. Reconcile late changes hourly.
    counts=withOptionalCloudbedsReads(async()=>{
     if(!confirmed||!cloudbedsBudgetOpen()||!liveSourceRefreshAllowed('CLOUDBEDS',propertyId))return;
     const date=priorMoneyDate(moneyCalendarDate());
     const result=await getCanonicalData({
      liveSource:'CLOUDBEDS',domain:guestDayDomain(date),source:guestDaySource,propertyId,
      ttlMs:60*60_000,loader:()=>readClosedGuestCounts(date),serviceDate:value=>value.date
     });
     console.info(JSON.stringify({event:'overview_closed_guests',date,ok:result.sync.freshness==='LIVE'&&result.data.date===date}));
    }).catch(()=>{console.warn('overview_closed_guests_unavailable');});
   };
   const startMoney=(date:string)=>{if(money)return;const startedAfterMs=Date.now()-began;money=withOptionalCloudbedsReads(()=>refreshOverviewMoney(date)).catch(()=>null).then(result=>{try{console.info(JSON.stringify({event:'overview_money_collection',startedAfterMs,settledAfterMs:Date.now()-began,ok:result?.ok??false,todaySaved:result?.todaySaved??null,yesterdaySaved:result?.yesterdaySaved??null}));}catch{/* Diagnostics cannot change collection. */}return result;});
    pricing=Promise.all([money,accommodation]).then(()=>withOptionalCloudbedsReads(()=>syncPrivateStayRates(date)))
      .then(result=>{if(result)console.info(JSON.stringify({event:'private_stay_sync',...result}));})
      .catch(()=>{console.warn('private_stay_sync_unavailable');});
   };
   try{
   const history:GuestHistoryPhase={},horizon:DobHorizonPhase={};
   const phases=await (run??(source==='CLOUDBEDS'?()=>cloudbedsRefresh(publish,history,horizon,startAccommodation,startMoney,began):parrotRefresh))();
   const core=await readLiveCoreReadiness(source);
   const completed=[...phases,{name:'saved-core-evidence',ok:core.savedEvidenceReady,date:core.date}];
   if(!run&&source==='PARROT'&&completed.some(p=>p.name==='current-day-items-and-orders'&&p.ok)){
    // Collect the full prior calendar day once the day closes. Existing archive
    // and 24-hour report cache take priority, never an intraday substitute.
    const now=new Date(),date=priorMoneyDate(moneyCalendarDate());
    if(now.getUTCHours()>=6&&now.getUTCHours()<=13&&now.getUTCMinutes()>=5&&now.getUTCMinutes()<10){
     try{
      const day=await getParrotSoldItemsReport(date);
      console.info(JSON.stringify({event:'overview_closed_bar',date,ok:day.date===date&&!day.coverage.truncated&&day.coverage.itemsComplete&&day.coverage.hourlyComplete}));
     }catch{console.warn('overview_closed_bar_unavailable')}
    }
   }
   if(run||source!=='CLOUDBEDS')return completed;
   // Required work still gates the remaining financial/history tail. The one
   // accommodation collection already shares this same lease/queue/deadline.
   // The same active lease/queue/deadline remains held for supporting work.
   const financial:Phase={name:'saved-financial-sources',ok:false,requiredForCore:false};
   if(!completed.every(p=>p.ok))return[...completed,financial];
   await publish(completed,{completedCore:true});
   await money; // Same completed reads feed the later legacy collectors; never start again.
   let revenueCommitted=false;
   try{if(cloudbedsEnrichmentAllowed('CURRENT')){const value=await withOptionalCloudbedsReads(()=>refreshSharedFinancialSources(accommodation));revenueCommitted=value.revenueCommitted;financial.ok=value.finance&&value.business&&value.management&&value.revenue&&value.futureOccupancy&&value.accommodation;if(value.completedBed&&value.completedBed.confirmed<value.completedBed.required)financial.coverage='PARTIAL';}}catch{/* The supporting failure remains explicit; confirmed core is retained. */}
   const birthdayHorizon:Phase={name:'birthday-horizon',ok:false,requiredForCore:false};
   try{const value=horizon.run?await withOptionalCloudbedsReads(horizon.run):null;birthdayHorizon.ok=Boolean(value&&value.refreshSucceeded!==false);if(birthdayHorizon.ok&&value?.birthdays.quality.status==='PARTIAL')birthdayHorizon.coverage='PARTIAL';}catch{/* Saved current/DOB checks and retained booked birthdays remain intact. */}
   const guestHistory:Phase={name:'guest-history',ok:false,requiredForCore:false};
   try{const runHistory=history.run;guestHistory.ok=history.attempted?history.ok===true:runHistory?await withOptionalCloudbedsReads(()=>revenueCommitted&&birthdayHorizon.ok?withCommittedRevenueGuestHistory(runHistory):runHistory()):false;if(guestHistory.ok&&history.coverage)guestHistory.coverage=history.coverage;}catch{/* Current membership and original history confirmations remain saved. */}
   const result=[...completed,financial,birthdayHorizon,guestHistory];
   // Reconcile closed collection days overnight, after the operational work.
   const hour=new Date().getUTCHours();
   if(hour>=7&&hour<12&&cloudbedsBudgetOpen()){
    const ok=await withOptionalCloudbedsReads(()=>collectMissingPnlDay(moneyCalendarDate())).catch(()=>false);
    result.push({name:'pnl-collections',ok,requiredForCore:false});
   }
   return result;
   }finally{await Promise.all([accommodation,money,counts,pricing]);}
  });
 });
}
