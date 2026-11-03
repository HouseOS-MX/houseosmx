import {tryAcquireSharedRefreshLease} from './shared-refresh-lease';
import {LIVE_REFRESH_MS,withLiveSourceRefresh,type LiveSource} from './live-source-policy';
import {getCanonicalCloudbedsToday,getCanonicalCloudbedsGuests,getCanonicalCloudbedsNationalities} from './cloudbeds-sync';
import {getCloudbedsOperationsQueue} from './cloudbeds-operations';
import {refreshTurnoverSource} from './turnover-source-refresh';
import {getCloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {getCloudbedsTravelPartySummary,getBirthdayPartyContexts} from './cloudbeds-travel-party';
import {getParrotSoldItemsReport} from './parrot-report-items';
import {getParrotInventorySnapshot} from './parrot';
import {getFastParrotWeekSnapshot} from './parrot-week-fast';
import {getCloudbedsCapacitySnapshot} from './cloudbeds-capacity';

export const LIVE_PROPERTY=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
type Phase={name:string;ok:boolean};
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
  getCloudbedsDobSnapshot({date:guests.data.date,horizonEnd:guests.data.birthdayHorizonEnd,fallbackGuests:guests.data.guests,expectedGuests:today.data.counts.inHouseGuests}).then(async dob=>{await getBirthdayPartyContexts(dob.birthdays.upcomingBirthdays);return dob.status==='COMPLETE';}),
 ]);
 for(let i=0;i<extras.length;i++){const extra=extras[i];phases.push({name:['nationalities','travel-party','capacity','dob-birthday'][i],ok:extra.status==='fulfilled'&&extra.value});}
 return phases;
}
async function parrotRefresh(){
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const inventory=await getParrotInventorySnapshot().then(value=>value.freshness==='LIVE',()=>false);
 const items=await getParrotSoldItemsReport(date,{refresh:true});
 const week=await getFastParrotWeekSnapshot().then(value=>value.freshness==='LIVE',()=>false);
 return[{name:'inventory',ok:inventory},{name:'current-day-items-and-orders',ok:items.freshness==='LIVE'&&items.coverage.itemsComplete&&items.coverage.hourlyComplete},{name:'archive-first-week',ok:week}];
}
/** The existing durable CAS lease is also the five-minute cadence fence. Do not
 * release it early: multiple scheduler invocations/devices cannot refresh again. */
export async function refreshLiveSource(propertyId:string,source:LiveSource,run?:()=>Promise<Phase[]>){
 if(propertyId!==LIVE_PROPERTY)throw new Error('Unsupported live-source property.');
 const lease=await tryAcquireSharedRefreshLease(`live:${propertyId}:${source}`,LIVE_REFRESH_MS);
 if(!lease.acquired)return{propertyId,source,status:'NOT_DUE' as const,nextAllowedAt:lease.expiresAt,phases:[]};
 try{
  const phases=await withLiveSourceRefresh(propertyId,source,run??(source==='CLOUDBEDS'?cloudbedsRefresh:parrotRefresh));
  return{propertyId,source,status:phases.every(p=>p.ok)?'CONFIRMED' as const:'PARTIAL' as const,nextAllowedAt:lease.expiresAt,phases};
 }catch{return{propertyId,source,status:'FAILED' as const,nextAllowedAt:lease.expiresAt,phases:[]};}
}
