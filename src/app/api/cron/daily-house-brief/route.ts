import {mexicoOperatingDate,seedDailyBriefSnapshot} from "@/server/daily-house-brief-snapshot";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const EXPECTED_SCHEDULE="5 13 * * *";

/**
 * Vercel invokes this at 13:05 UTC, which is 07:05 in Mexico City.
 * The operation is idempotent: once the date has a snapshot, repeated calls do
 * not rewrite it or trigger external PMS work. No guest data is returned.
 */
export async function GET(request:Request){
 if(request.headers.get("x-vercel-cron-schedule")!==EXPECTED_SCHEDULE)return new Response(null,{status:404});
 const date=mexicoOperatingDate();
 try{
  const snapshot=await seedDailyBriefSnapshot(date,"SYSTEM · 07:05 Daily House Brief");
  return Response.json({ok:Boolean(snapshot),date},{headers:{"cache-control":"no-store"}});
 }catch{
  return Response.json({ok:false,date},{status:500,headers:{"cache-control":"no-store"}});
 }
}
