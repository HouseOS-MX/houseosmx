import {isHostelworldWeeklyObservationDay,syncHostelworldReputation} from "@/server/hostelworld-reputation-sync";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const EXPECTED_SCHEDULE="0 14 * * 1";
const authorized=(request:Request)=>{const secret=process.env.CRON_SECRET?.trim();return secret?request.headers.get("authorization")===`Bearer ${secret}`:request.headers.get("x-vercel-cron-schedule")===EXPECTED_SCHEDULE};

/** Monday 08:00 America/Mexico_City; one direct, append-only weekly observation. */
export async function GET(request:Request){
  if(!authorized(request))return new Response(null,{status:404});
  if(!isHostelworldWeeklyObservationDay())return Response.json({ok:true,status:"NOT_DUE"},{headers:{"cache-control":"no-store"}});
  const result=await syncHostelworldReputation();
  return Response.json(result,{status:result.ok?200:503,headers:{"cache-control":"no-store"}});
}
