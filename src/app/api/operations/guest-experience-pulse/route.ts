import {cookies} from "next/headers";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {SIGNAL_PROPERTY,signalAuthority} from "@/domain/manual-signals";
import {sessionUser} from "@/server/house-store";
import {getThreeSOverview,readStaffGuestSignals} from "@/server/three-s-read";
import {readHostelworldReputation} from "@/server/hostelworld-reputation";
import type {GuestReputationPulse,GuestSignalsPulse} from "@/domain/guest-experience-pulse";
import {compareReviewCounts,projectGuestSignals} from "@/domain/guest-experience-pulse";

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

async function signalsPulse(manualDetails:boolean,operational=false):Promise<Omit<GuestSignalsPulse,"ok">|null>{
  try{
    if(operational)return {signals:await readStaffGuestSignals(manualDetails)};
    const model=await getThreeSOverview({manualDetails:true});
    if(model.propertyId!==SIGNAL_PROPERTY)return null;
    return{signals:projectGuestSignals(model,manualDetails)};
  }catch{
    return{signals:{sourceStatus:"UNAVAILABLE",active:null,attention:null,strongest:null}};
  }
}

export async function GET(request:Request){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPermission(profile,"HOUSE_OVERVIEW_VIEW"))return permissionDenied("HOUSE_OVERVIEW_VIEW");
  const query=new URL(request.url).searchParams,requested=query.get('propertyId'),section=query.get("section");
  const operational=query.get('audience')==='staff';
  if(operational&&!hasPermission(profile,'STAFF_OVERVIEW_VIEW'))return permissionDenied('STAFF_OVERVIEW_VIEW');
  if(!hasPropertyAccess(profile,SIGNAL_PROPERTY)||(requested!==null&&requested!==SIGNAL_PROPERTY))return Response.json({ok:false,error:"Overview access to Apapacho is required."},{status:403,headers:{"cache-control":"no-store"}});
  // Independent section reads avoid coupling Overview to another source's latency.
  const [reputation,signals]=await Promise.all([
    section==="signals"?null:reputationPulse(),
    section==="hostelworld"?null:signalsPulse(signalAuthority(user.role,profile).read,operational),
  ]);
  if(section!=="hostelworld"&&signals===null)return Response.json({ok:false,error:"Property access denied."},{status:403,headers:{"cache-control":"no-store"}});
  return Response.json({ok:true,...reputation,...signals,reviews:{connected:false,newCount:null}},{headers:{"cache-control":"no-store"}});
}
