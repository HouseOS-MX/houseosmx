import {timingSafeEqual} from 'node:crypto';
import {captureMembership} from '@/server/membership-evidence';
import {LIVE_PROPERTY,refreshLiveSource} from '@/server/live-source-refresh';
import {withCanonicalSourceRequest} from '@/server/canonical-refresh-diagnostics';
import {liveRefreshStatus,liveCadenceReady} from '@/server/live-refresh-cadence';
import {privateRevisionReadiness} from '@/server/backend-revision-bus';
import {readLiveCoreReadiness} from '@/server/live-core-readiness';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=240;
export async function GET(request:Request){
 const secret=process.env.CRON_SECRET?.trim(),expected=secret?Buffer.from(`Bearer ${secret}`):null,actual=Buffer.from(request.headers.get('authorization')||'');
 // No schedule-header fallback, client-selected property, force flag, or Preview provider access.
 if(process.env.VERCEL_ENV!=='production'||!expected||actual.length!==expected.length||!timingSafeEqual(actual,expected))return new Response(null,{status:404});
 if(new URL(request.url).searchParams.get('status')==='1'){
  const sources=await Promise.all([liveRefreshStatus(LIVE_PROPERTY,'CLOUDBEDS'),liveRefreshStatus(LIVE_PROPERTY,'PARROT')]);
  // Saved getters have no producer capability here. A completed job marker alone
  // cannot certify that genuine source evidence is fresh or the bridge is joined.
  const {date,parrotReadersReady,savedEvidenceReady}=await readLiveCoreReadiness();
  const cadenceReady=liveCadenceReady(sources,date);
  const privateNotificationsReady=await privateRevisionReadiness(),ok=cadenceReady&&savedEvidenceReady&&privateNotificationsReady;
  return Response.json({ok,cadenceReady,savedEvidenceReady,parrotReadersReady,privateNotificationsReady,sources},{status:ok?200:503,headers:{'cache-control':'no-store'}});
 }
 return withCanonicalSourceRequest(async()=>{
  const {value:results,evidence:membershipEvidence}=await captureMembership(()=>Promise.all([refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS'),refreshLiveSource(LIVE_PROPERTY,'PARROT')]));
  const ok=results.every(r=>r.status==='CONFIRMED'||r.status==='NOT_DUE'&&r.previousStatus==='CONFIRMED');
  return Response.json({ok,results,membershipEvidence},{status:ok?200:503,headers:{'cache-control':'no-store'}});
 });
}
/** Release bootstrap uses the same authenticated, interval-fenced producer.
 * It grants no override, provider force option or alternative property. */
export const POST=GET;
