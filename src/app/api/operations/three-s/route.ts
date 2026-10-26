import {cookies} from "next/headers";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {SIGNAL_PROPERTY,signalAuthority} from "@/domain/manual-signals";
import {restrictManualSignalDetails} from "@/domain/manual-signal-visibility";
import {sessionUser} from "@/server/house-store";
import {getThreeSOverview} from "@/server/three-s-read";

export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(request:Request){
 const headers={"cache-control":"no-store"},user=await sessionUser((await cookies()).get("houseos_session")?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers});
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPermission(profile,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");
 const requested=new URL(request.url).searchParams.get('propertyId');
 if(!hasPropertyAccess(profile,SIGNAL_PROPERTY)||(requested!==null&&requested!==SIGNAL_PROPERTY))return Response.json({ok:false,error:"Operations access to Apapacho is required."},{status:403,headers});
 try{
  const model=await getThreeSOverview({manualDetails:true});
  if(model.propertyId!==SIGNAL_PROPERTY||!hasPropertyAccess(profile,model.propertyId))return Response.json({ok:false,error:"Property access denied."},{status:403,headers});
  return Response.json({ok:true,data:restrictManualSignalDetails(model,signalAuthority(user.role,profile).read)},{headers});
 }catch{return Response.json({ok:false,error:"Three-S truth unavailable."},{status:503,headers});}
}
