import {mexicoOperatingDate} from "@/server/daily-house-brief-snapshot";
import {publishDailyBrief} from "@/server/published-daily-house-brief";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const EXPECTED_SCHEDULE="3 13 * * *";

/**
 * Vercel invokes this at 13:03 UTC, which is 07:03 in Mexico City.
 * The 3-minute buffer lets the 07:00 operating-day rollover settle before
 * House OS gathers and freezes the shared morning brief. The operation is
 * idempotent and immutable: once the date has a published morning brief,
 * repeated calls return that same brief rather than rewriting it.
 */
export async function GET(request:Request){
 if(request.headers.get("x-vercel-cron-schedule")!==EXPECTED_SCHEDULE)return new Response(null,{status:404});
 const date=mexicoOperatingDate();
 try{
  const brief=await publishDailyBrief(date,"SYSTEM · 07:03 Daily House Brief");
  return Response.json({ok:Boolean(brief),date},{headers:{"cache-control":"no-store"}});
 }catch{
  return Response.json({ok:false,date},{status:500,headers:{"cache-control":"no-store"}});
 }
}
