import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {readOperationalReportingRange} from "@/server/operational-reporting-daily";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";

export async function GET(request:Request){
 const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 if(!await userHasPermissionResolved(user,"REPORT_GUEST_VIEW"))return permissionDenied("REPORT_GUEST_VIEW");
 const url=new URL(request.url),date=url.searchParams.get("date"),startDate=date||url.searchParams.get("startDate")||"",endDate=date||url.searchParams.get("endDate")||"";
 try{return Response.json({ok:true,report:await readOperationalReportingRange(startDate,endDate)},{headers:{"cache-control":"no-store"}});}
 catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Operational reporting history is unavailable."},{status:400,headers:{"cache-control":"no-store"}});}
}
