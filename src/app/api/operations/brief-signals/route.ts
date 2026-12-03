import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {getThreeSAlerts} from "@/server/three-s-read";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

const rank=(severity:string)=>({CRITICAL:4,ATTENTION:3,WATCH:2,INFO:1}[severity]||0);

export async function GET(){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"HOUSE_OVERVIEW_VIEW"))return permissionDenied("HOUSE_OVERVIEW_VIEW");
  try{
    const model=await getThreeSAlerts('brief');
    const standards=new Map(model.standards.map(standard=>[standard.id,standard]));
    const signals=[...model.signals]
      .sort((a,b)=>rank(b.severity)-rank(a.severity)||String(b.detected_at).localeCompare(String(a.detected_at)))
      .map(signal=>({
        id:signal.id,
        domain:signal.domain,
        title:signal.title,
        summary:signal.summary,
        severity:signal.severity,
        polarity:signal.polarity,
        confidence:signal.confidence,
        status:signal.status,
        occurrenceCount:signal.occurrence_count,
        standard:signal.standard_id?standards.get(signal.standard_id)?.title||null:null,
      }));
    return Response.json({ok:true,signals,counts:{active:signals.length,critical:signals.filter(x=>x.severity==="CRITICAL").length,attention:signals.filter(x=>x.severity==="ATTENTION").length,watch:signals.filter(x=>x.severity==="WATCH").length}},{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,error:error instanceof Error?error.message:"Brief Signals unavailable."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
