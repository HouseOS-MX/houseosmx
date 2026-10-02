import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getNationalityReport} from "@/server/nationality-report";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"cache-control":"no-store"};
export async function GET(request:Request){
  const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers});
  if(!await userHasPermissionResolved(user,"TOOLS_REPORTS"))return permissionDenied("TOOLS_REPORTS");
  if(!await userHasPermissionResolved(user,"REPORT_GUEST_VIEW"))return permissionDenied("REPORT_GUEST_VIEW");
  if(new URL(request.url).searchParams.size)return Response.json({ok:false,error:"Nationality Report supports the current in-house snapshot only; no historical range."},{status:400,headers});
  try{return Response.json({ok:true,report:await getNationalityReport()},{headers})}
  catch{return Response.json({ok:false,error:"NATIONALITY SOURCE UNAVAILABLE · Current canonical population could not be established."},{status:502,headers})}
}
