import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {MAX_BAR_DETAIL_DAYS,periodDays,validServiceDate} from "@/domain/reporting-period";
import {getBarPeriodItemsReport} from "@/server/bar-period";
import {sessionUser} from "@/server/house-store";

export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
const mexicoToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export async function GET(request:Request){
 const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 const canView=await userHasPermissionResolved(user,"BAR_PERFORMANCE_VIEW")||await userHasPermissionResolved(user,"REPORT_FINANCE_VIEW")||await userHasPermissionResolved(user,"BAR_VIEW");if(!canView)return permissionDenied("BAR_PERFORMANCE_VIEW");
 const params=new URL(request.url).searchParams,startDate=params.get("startDate"),endDate=params.get("endDate");
 if(!validServiceDate(startDate)||!validServiceDate(endDate))return Response.json({ok:false,error:"startDate and endDate must be YYYY-MM-DD."},{status:400,headers:{"cache-control":"no-store"}});
 if(endDate!<startDate!)return Response.json({ok:false,error:"Reporting period end date cannot be before its start date."},{status:400,headers:{"cache-control":"no-store"}});
 if(endDate!>mexicoToday())return Response.json({ok:false,error:"Bar reporting periods cannot include future service dates."},{status:400,headers:{"cache-control":"no-store"}});
 const days=periodDays(startDate!,endDate!);if(days>MAX_BAR_DETAIL_DAYS)return Response.json({ok:false,error:`Detailed sold-item and alcohol-profit analysis is limited to ${MAX_BAR_DETAIL_DAYS} days to protect Parrot rate limits. Financial Bar totals and daily trend remain available for longer periods.`,detailLimitDays:MAX_BAR_DETAIL_DAYS},{status:422,headers:{"cache-control":"no-store"}});
 try{return Response.json(await getBarPeriodItemsReport(startDate!,endDate!),{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Bar period detail failed."},{status:502,headers:{"cache-control":"no-store"}})}
}
