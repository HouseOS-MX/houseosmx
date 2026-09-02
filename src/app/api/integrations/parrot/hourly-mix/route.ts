import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getParrotSoldItemsReport} from "@/server/parrot-report-items";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const mexicoToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

export async function GET(request:Request){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"BAR_VIEW"))return permissionDenied("BAR_VIEW");
  const requested=new URL(request.url).searchParams.get("date"),date=requested||mexicoToday();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return Response.json({ok:false,error:"A YYYY-MM-DD service date is required."},{status:400,headers:{"cache-control":"no-store"}});
  try{
    const report=await getParrotSoldItemsReport(date);
    return Response.json({ok:true,source:report.source,date:report.date,asOf:report.asOf,freshness:report.freshness,warning:report.warning,hourlyMix:report.hourlyMix,coverage:report.coverage},{headers:{"cache-control":"no-store"}});
  }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Parrot hourly drink mix unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}
