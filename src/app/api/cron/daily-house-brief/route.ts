import {runMorningCycle} from "@/server/morning-cycle";
import {refreshRecurringActivityHorizon} from "@/server/activity-recurrence-store";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const EXPECTED_SCHEDULE="5 13 * * *";

/**
 * Independent 07:05 safety path. Supabase owns the primary autonomous morning
 * cycle; Vercel also runs the same idempotent reset/readiness/publication
 * sequence once at 07:05 so the morning is not dependent on one scheduler.
 */
export async function GET(request:Request){
 if(request.headers.get("x-vercel-cron-schedule")!==EXPECTED_SCHEDULE)return new Response(null,{status:404});
 try{
  const result=await runMorningCycle({actor:"SYSTEM · Vercel Morning Cycle",source:"SYSTEM",note:"Vercel 07:05 Daily Brief safety cycle."});
  const recurringActivities=await refreshRecurringActivityHorizon();
  return Response.json({...result,recurringActivities},{status:result.ok?200:503,headers:{"cache-control":"no-store"}});
 }catch(error){
  return Response.json({ok:false,briefPublished:false,error:error instanceof Error?error.message:"Morning cycle failed."},{status:500,headers:{"cache-control":"no-store"}});
 }
}
