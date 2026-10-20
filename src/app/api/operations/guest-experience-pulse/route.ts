import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {getThreeSOverview} from "@/server/three-s-read";
import {readHostelworldReputation} from "@/server/hostelworld-reputation";
import type {GuestReputationPulse,GuestSignalsPulse} from "@/domain/guest-experience-pulse";
import {compareReviewCounts} from "@/domain/guest-experience-pulse";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const COOKIE="houseos_session";

async function reputationPulse():Promise<Omit<GuestReputationPulse,"ok">>{
  try{
    const reputation=await readHostelworldReputation();
    const previous=reputation.state?.snapshots.filter(row=>row.observedDate<(reputation.latest?.observedDate??"")).at(-1)??reputation.previous;
    return{
      hostelworld:reputation.latest?{rating:reputation.latest.rating,scale:reputation.latest.scale,reviewCount:reputation.latest.reviewCount,asOf:reputation.latest.observedDate,sourceStatus:reputation.freshness}:null,
      hostelworldStatus:reputation.freshness,
      hostelworldReadState:reputation.latest?"AVAILABLE":"NO_SNAPSHOT",
      reviewCountChange:compareReviewCounts(reputation.latest,previous),
    };
  }catch{
    return{hostelworld:null,hostelworldStatus:"UNAVAILABLE",hostelworldReadState:"UNAVAILABLE",reviewCountChange:compareReviewCounts(null,null)};
  }
}

async function signalsPulse():Promise<Omit<GuestSignalsPulse,"ok">>{
  try{
    const model=await getThreeSOverview();
    const guestSignals=model.signals.filter(signal=>signal.domain==="GUEST_EXPERIENCE");
    return{signals:{
      sourceStatus:"CURRENT",
      active:guestSignals.length,
      attention:guestSignals.filter(signal=>signal.severity==="ATTENTION"||signal.severity==="CRITICAL").length,
      strongest:guestSignals[0]?{title:guestSignals[0].title,severity:guestSignals[0].severity,status:guestSignals[0].status}:null,
    }};
  }catch{
    return{signals:{sourceStatus:"UNAVAILABLE",active:null,attention:null,strongest:null}};
  }
}

export async function GET(request:Request){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"HOUSE_OVERVIEW_VIEW"))return permissionDenied("HOUSE_OVERVIEW_VIEW");
  const section=new URL(request.url).searchParams.get("section");
  // Independent section reads avoid coupling Overview to another source's latency.
  const [reputation,signals]=await Promise.all([
    section==="signals"?null:reputationPulse(),
    section==="hostelworld"?null:signalsPulse(),
  ]);
  return Response.json({ok:true,...reputation,...signals,reviews:{connected:false,newCount:null}},{headers:{"cache-control":"no-store"}});
}
