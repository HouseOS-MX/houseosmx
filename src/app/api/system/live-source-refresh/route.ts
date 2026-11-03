import {timingSafeEqual} from 'node:crypto';
import {LIVE_PROPERTY,refreshLiveSource} from '@/server/live-source-refresh';
import {withCanonicalSourceRequest} from '@/server/canonical-refresh-diagnostics';
import {liveRefreshStatus} from '@/server/live-refresh-cadence';
import {privateRevisionReadiness} from '@/server/backend-revision-bus';
import {getCanonicalCloudbedsToday,getCanonicalCloudbedsGuests} from '@/server/cloudbeds-sync';
import {getParrotSoldItemsReport} from '@/server/parrot-report-items';
import {LIVE_REFRESH_MS} from '@/server/live-source-policy';
import {getFastParrotTodaySnapshot} from '@/server/parrot-today-fast';
import {getParrotDrinkGameTodaySnapshot} from '@/server/parrot-drink-game';
import {parrotLiveReadersReady} from '@/server/parrot-live-population';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=240;
export async function GET(request:Request){
 const secret=process.env.CRON_SECRET?.trim(),expected=secret?Buffer.from(`Bearer ${secret}`):null,actual=Buffer.from(request.headers.get('authorization')||'');
 // No schedule-header fallback, client-selected property, force flag, or Preview provider access.
 if(process.env.VERCEL_ENV!=='production'||!expected||actual.length!==expected.length||!timingSafeEqual(actual,expected))return new Response(null,{status:404});
 if(new URL(request.url).searchParams.get('status')==='1'){
  const sources=await Promise.all([liveRefreshStatus(LIVE_PROPERTY,'CLOUDBEDS'),liveRefreshStatus(LIVE_PROPERTY,'PARROT')]);
  const cadenceReady=sources.every(s=>s.attempts.length===2&&s.attempts[0].interval===s.attempts[1].interval+1&&s.attempts.every(a=>a.status==='CONFIRMED')&&Date.now()-Date.parse(s.attempts[0].completedAt||'')>=0&&Date.now()-Date.parse(s.attempts[0].completedAt||'')<LIVE_REFRESH_MS);
  // Saved getters have no producer capability here. A completed job marker alone
  // cannot certify that genuine source evidence is fresh or the bridge is joined.
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const [pms,guests,items,sales,drinks]=await Promise.allSettled([getCanonicalCloudbedsToday(),getCanonicalCloudbedsGuests(),getParrotSoldItemsReport(date,{savedOnly:true}),getFastParrotTodaySnapshot(),getParrotDrinkGameTodaySnapshot()]);
  const parrotReadersReady=items.status==='fulfilled'&&sales.status==='fulfilled'&&drinks.status==='fulfilled'&&parrotLiveReadersReady(date,items.value,sales.value,drinks.value);
  const savedEvidenceReady=parrotReadersReady&&[pms,guests].every(r=>r.status==='fulfilled'&&r.value.sync.freshness==='LIVE'&&r.value.sync.ageMs>=0&&r.value.sync.ageMs<=LIVE_REFRESH_MS&&r.value.data.date===date);
  const privateNotificationsReady=await privateRevisionReadiness(),ok=cadenceReady&&savedEvidenceReady&&privateNotificationsReady;
  return Response.json({ok,cadenceReady,savedEvidenceReady,parrotReadersReady,privateNotificationsReady,sources},{status:ok?200:503,headers:{'cache-control':'no-store'}});
 }
 return withCanonicalSourceRequest(async()=>{
  const results=await Promise.all([refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS'),refreshLiveSource(LIVE_PROPERTY,'PARROT')]);
  const ok=results.every(r=>r.status==='CONFIRMED'||r.status==='NOT_DUE'&&r.previousStatus==='CONFIRMED');
  return Response.json({ok,results},{status:ok?200:503,headers:{'cache-control':'no-store'}});
 });
}
/** Release bootstrap uses the same authenticated, interval-fenced producer.
 * It grants no override, provider force option or alternative property. */
export const POST=GET;
