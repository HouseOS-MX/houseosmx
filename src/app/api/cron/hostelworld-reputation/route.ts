import {isHostelworldWeeklyObservationDay,syncHostelworldReputation} from "@/server/hostelworld-reputation-sync";
import {isAuthorizedCron} from "@/server/cron-authorization";

export const runtime="nodejs";
export const dynamic="force-dynamic";

/** Monday 08:00 America/Mexico_City; one direct, append-only weekly observation. */
export async function GET(request:Request){
  if(!isAuthorizedCron(request))return new Response(null,{status:404});
  if(!isHostelworldWeeklyObservationDay())return Response.json({ok:true,status:"NOT_DUE"},{headers:{"cache-control":"no-store"}});
  const result=await syncHostelworldReputation();
  return Response.json(result,{status:result.ok?200:503,headers:{"cache-control":"no-store"}});
}
