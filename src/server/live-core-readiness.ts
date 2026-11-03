import {getCanonicalCloudbedsToday,getCanonicalCloudbedsGuests} from './cloudbeds-sync';
import {getParrotSoldItemsReport} from './parrot-report-items';
import {getFastParrotTodaySnapshot} from './parrot-today-fast';
import {getParrotDrinkGameTodaySnapshot} from './parrot-drink-game';
import {parrotLiveReadersReady} from './parrot-live-population';
import {LIVE_REFRESH_MS,type LiveSource} from './live-source-policy';

export const liveCalendarDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
/** Called outside producer capability: completion is supported by durable saved
 * consumers, never by the producer's uncommitted return value. */
export async function readLiveCoreReadiness(source?:LiveSource){
 const date=liveCalendarDate();
 const [pms,guests,items,sales,drinks]=await Promise.allSettled([
  source==='PARROT'?Promise.resolve(null):getCanonicalCloudbedsToday(),
  source==='PARROT'?Promise.resolve(null):getCanonicalCloudbedsGuests(),
  source==='CLOUDBEDS'?Promise.resolve(null):getParrotSoldItemsReport(date,{savedOnly:true}),
  source==='CLOUDBEDS'?Promise.resolve(null):getFastParrotTodaySnapshot(),
  source==='CLOUDBEDS'?Promise.resolve(null):getParrotDrinkGameTodaySnapshot(),
 ]);
 const cloudbedsReady=source==='PARROT'||[pms,guests].every(r=>r.status==='fulfilled'&&r.value!==null&&r.value.sync.freshness==='LIVE'&&Number.isFinite(r.value.sync.ageMs)&&r.value.sync.ageMs>=0&&r.value.sync.ageMs<=LIVE_REFRESH_MS&&r.value.data.date===date);
 const parrotReadersReady=source==='CLOUDBEDS'||items.status==='fulfilled'&&items.value!==null&&sales.status==='fulfilled'&&sales.value!==null&&drinks.status==='fulfilled'&&drinks.value!==null&&parrotLiveReadersReady(date,items.value,sales.value,drinks.value);
 return{date,cloudbedsReady,parrotReadersReady,savedEvidenceReady:cloudbedsReady&&parrotReadersReady};
}
