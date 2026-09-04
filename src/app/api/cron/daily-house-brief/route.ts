import {mexicoOperatingDate} from "@/server/daily-house-brief-snapshot";
import {publishDailyBrief} from "@/server/published-daily-house-brief";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const EXPECTED_SCHEDULE="5 13 * * *";

/**
 * Vercel makes the first publication attempt at 07:05 Mexico City.
 * publishDailyBrief is readiness-gated and immutable: if required sources are
 * incomplete, nothing is frozen. An open House OS session then keeps retrying
 * through the operating-day bridge until the morning picture is ready. Once
 * published, every reader receives the same shared record.
 */
export async function GET(request:Request){
 if(request.headers.get("x-vercel-cron-schedule")!==EXPECTED_SCHEDULE)return new Response(null,{status:404});
 const date=mexicoOperatingDate();
 try{
  const brief=await publishDailyBrief(date,"SYSTEM · 07:05 Daily House Brief readiness publisher");
  if(!brief)return Response.json({ok:false,date,reason:"BRIEF_SOURCE_NOT_READY"},{status:503,headers:{"cache-control":"no-store"}});
  return Response.json({ok:true,date,publishedAt:brief.generatedAt},{headers:{"cache-control":"no-store"}});
 }catch{
  return Response.json({ok:false,date,reason:"BRIEF_PUBLICATION_FAILED"},{status:500,headers:{"cache-control":"no-store"}});
 }
}
