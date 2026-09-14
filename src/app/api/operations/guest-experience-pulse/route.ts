import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {getThreeSOverview} from "@/server/three-s-read";
import {readHostelworldReputation} from "@/server/hostelworld-reputation";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const COOKIE="houseos_session";

export async function GET(){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"HOUSE_OVERVIEW_VIEW"))return permissionDenied("HOUSE_OVERVIEW_VIEW");
  try{
    const [model,reputation]=await Promise.all([getThreeSOverview(),readHostelworldReputation().catch(()=>null)]);
    const guestSignals=model.signals.filter(signal=>signal.domain==="GUEST_EXPERIENCE");
    const attention=guestSignals.filter(signal=>signal.severity==="ATTENTION"||signal.severity==="CRITICAL");
    return Response.json({
      ok:true,
      hostelworld:reputation?.latest?{rating:reputation.latest.rating,scale:reputation.latest.scale,reviewCount:reputation.latest.reviewCount,asOf:reputation.latest.observedDate,sourceStatus:reputation.freshness}:null,
      hostelworldStatus:reputation?.freshness??"UNAVAILABLE",
      reviews:{connected:false,newCount:null},
      signals:{
        active:guestSignals.length,
        attention:attention.length,
        strongest:guestSignals[0]?{title:guestSignals[0].title,severity:guestSignals[0].severity,status:guestSignals[0].status}:null,
      },
    },{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,error:error instanceof Error?error.message:"Guest Experience pulse unavailable."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
