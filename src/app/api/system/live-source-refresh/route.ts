import {timingSafeEqual} from 'node:crypto';
import {LIVE_PROPERTY,refreshLiveSource} from '@/server/live-source-refresh';
import {withCanonicalSourceRequest} from '@/server/canonical-refresh-diagnostics';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=240;
export async function GET(request:Request){
 const secret=process.env.CRON_SECRET?.trim(),expected=secret?Buffer.from(`Bearer ${secret}`):null,actual=Buffer.from(request.headers.get('authorization')||'');
 // No schedule-header fallback, client-selected property, force flag, or Preview provider access.
 if(process.env.VERCEL_ENV!=='production'||!expected||actual.length!==expected.length||!timingSafeEqual(actual,expected))return new Response(null,{status:404});
 return withCanonicalSourceRequest(async()=>{
  const results=await Promise.all([refreshLiveSource(LIVE_PROPERTY,'CLOUDBEDS'),refreshLiveSource(LIVE_PROPERTY,'PARROT')]);
  const ok=results.every(r=>r.status==='CONFIRMED'||r.status==='NOT_DUE');
  return Response.json({ok,results},{status:ok?200:503,headers:{'cache-control':'no-store'}});
 });
}
