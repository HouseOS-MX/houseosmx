import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved,resolvedAccessProfileForUser} from "@/server/access-control";
import {getBarPeriodItemsReport} from "@/server/bar-period";
import {getSavedBarDashboardDay} from '@/server/bar-dashboard-day';
import {barDashboardDates} from '@/domain/bar-dashboard-day';
import {getYesterdayBarGuestYield} from '@/server/bar-guest-yield';
import {unavailableBarGuestYield} from '@/domain/bar-guest-yield';

export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function GET(request:Request){
 const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 const canView=await userHasPermissionResolved(user,"BAR_PERFORMANCE_VIEW")||await userHasPermissionResolved(user,"REPORT_FINANCE_VIEW")||await userHasPermissionResolved(user,"BAR_VIEW");if(!canView)return permissionDenied("BAR_PERFORMANCE_VIEW");
 const date=new URL(request.url).searchParams.get("date");if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return Response.json({ok:false,error:"A YYYY-MM-DD service date is required."},{status:400,headers:{"cache-control":"no-store"}});
 if(new URL(request.url).searchParams.get('view')==='dashboard'){
  const dates=barDashboardDates();
  if(date!==dates.today)return Response.json({ok:false,error:'The Bar calendar date changed; awaiting the next saved-data read.'},{status:409,headers:{'cache-control':'no-store'}});
  const read=async(day:string)=>{try{return await getSavedBarDashboardDay(day)}catch{return{ok:false as const,date:day,error:`Saved Bar data unavailable for ${day}. No provider refresh was requested.`}}};
  const [today,yesterday]=await Promise.all([read(dates.today),read(dates.yesterday)]);
  const profile=await resolvedAccessProfileForUser(user);
  const guestYield=profile?await getYesterdayBarGuestYield(yesterday,profile):unavailableBarGuestYield(dates.yesterday,'Guest population access required',true);
  return Response.json({ok:true,date:dates.today,today,yesterday,guestYield},{headers:{'cache-control':'no-store'}});
 }
 try{
  // Share Reports' population, completeness rules and costing; never mix in the
  // separately retained sales snapshot's potentially truncated item count.
  const report=await getBarPeriodItemsReport(date,date),sales=report.financial;
  return Response.json({ok:true,date,asOf:report.sourceDays[0].asOf,source:report.source,sourceState:report.sourceState,sourceDays:report.sourceDays,coverage:report.coverage,summary:report.summary,sales:{netSales:sales.netSales,grossSales:sales.grossSales,discounts:sales.discounts,orders:sales.finishedOrders,itemsSold:sales.itemsSold,averageOrder:sales.averageOrder},economics:report.economics,hourlyMix:report.hourlyMix,salesFreshness:report.freshness,itemsFreshness:report.freshness,inventoryFreshness:report.inventoryFreshness,warning:report.warning},{headers:{"cache-control":"no-store"}});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Alcohol profitability report failed."},{status:502,headers:{"cache-control":"no-store"}})}
}
