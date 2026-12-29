import {refreshGuestScreening} from '@/server/guest-screening';
import {captureHouseScore} from '@/server/house-score-capture';
import {timingSafeEqual} from 'node:crypto';
import {LIVE_PROPERTY,refreshLiveSource} from '@/server/live-source-refresh';
import {withCanonicalSourceRequest} from '@/server/canonical-refresh-diagnostics';
import {liveRefreshStatus,liveCadenceReady} from '@/server/live-refresh-cadence';
import {privateRevisionReadiness} from '@/server/backend-revision-bus';
import {readLiveCoreReadiness} from '@/server/live-core-readiness';
import {generateEndedAccountingMonth} from '@/server/accounting-expenses';
import {captureTurnoverSheet} from '@/server/turnover-sheet';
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
  const results=await Promise.all([refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS'),refreshLiveSource(LIVE_PROPERTY,'PARROT')]);
  const ok=results.every(r=>r.status==='CONFIRMED'||r.status==='NOT_DUE'&&r.previousStatus==='CONFIRMED');
  // Independent saved-data work: never refreshes a provider or changes source health.
  // A financial failure is explicit in its own receipt and cannot block Cleaning.
  const screening=refreshGuestScreening()
    .catch(()=>{console.error('guest_screening_failed');return 'UNAVAILABLE';});
  const scoreRead=captureHouseScore()
    .catch(()=>{console.error('house_score_capture_failed');return {current:'UNAVAILABLE',previous:'UNAVAILABLE'};});
  const turnoverSheet=await captureTurnoverSheet().catch(()=>{console.error('turnover_sheet_capture_failed');return 'UNAVAILABLE';});
  let accountingMonthEnd:Awaited<ReturnType<typeof generateEndedAccountingMonth>>|{status:'FAILED'};
  try{accountingMonthEnd=await generateEndedAccountingMonth();}catch{accountingMonthEnd={status:'FAILED'};console.error(JSON.stringify({event:'accounting_month_end_failed',readiness:'PROVISIONAL_REPORT_UNAVAILABLE'}));}
  return Response.json({ok,results,accountingMonthEnd,turnoverSheet,guestScreening:await screening,houseScore:await scoreRead},{status:ok?200:503,headers:{'cache-control':'no-store'}});
 });
}
/** Release bootstrap uses the same authenticated, interval-fenced producer.
 * It grants no override, provider force option or alternative property. */
export const POST=GET;
