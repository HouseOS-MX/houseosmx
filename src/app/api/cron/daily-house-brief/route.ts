import {mexicoOperatingDate} from "@/server/daily-house-brief-snapshot";
import {publishDailyBrief} from "@/server/published-daily-house-brief";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const EXPECTED_SCHEDULES=new Set(["5-55/5 13 * * *","*/15 14-16 * * *"]);

/**
 * 07:05 Mexico City is the earliest publication target. Vercel retries every
 * five minutes through 07:55 and then every fifteen minutes through 10:45.
 * publishDailyBrief is readiness-gated and immutable, so incomplete sources
 * return no brief and a later retry can publish once the morning picture is
 * complete. Once published, every later invocation returns the same record.
 */
export async function GET(request:Request){
 const schedule=request.headers.get("x-vercel-cron-schedule");
 if(!schedule||!EXPECTED_SCHEDULES.has(schedule))return new Response(null,{status:404});
 const date=mexicoOperatingDate();
 try{
  const brief=await publishDailyBrief(date,"SYSTEM · 07:05+ Daily House Brief readiness publisher");
  if(!brief)return Response.json({ok:false,date,reason:"BRIEF_SOURCE_NOT_READY"},{status:503,headers:{"cache-control":"no-store"}});
  return Response.json({ok:true,date,publishedAt:brief.generatedAt},{headers:{"cache-control":"no-store"}});
 }catch{
  return Response.json({ok:false,date,reason:"BRIEF_PUBLICATION_FAILED"},{status:500,headers:{"cache-control":"no-store"}});
 }
}
