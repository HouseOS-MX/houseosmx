import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getParrotSoldItemsReport} from "@/server/parrot-report-items";
import {getParrotInventorySnapshot,getParrotSalesSnapshot,getParrotTodaySnapshot} from "@/server/parrot";
import {calculateAlcoholEconomics} from "@/domain/bar-alcohol";

export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
const mexicoToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export async function GET(request:Request){
 const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 const canView=await userHasPermissionResolved(user,"BAR_PERFORMANCE_VIEW")||await userHasPermissionResolved(user,"REPORT_FINANCE_VIEW")||await userHasPermissionResolved(user,"BAR_VIEW");if(!canView)return permissionDenied("BAR_PERFORMANCE_VIEW");
 const date=new URL(request.url).searchParams.get("date");if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return Response.json({ok:false,error:"A YYYY-MM-DD service date is required."},{status:400,headers:{"cache-control":"no-store"}});
 try{
  const today=mexicoToday();
  const [sold,inventory,sales]=await Promise.all([getParrotSoldItemsReport(date),getParrotInventorySnapshot(),date===today?getParrotTodaySnapshot():getParrotSalesSnapshot(date)]);
  const economics=calculateAlcoholEconomics({items:sold.items,supplies:inventory.items.map(item=>({name:item.name,sku:item.sku,price:item.price,priceWithTaxes:item.priceWithTaxes,presentationUnit:item.presentationUnit,recipeUnit:item.recipeUnit,presentationToRecipeMultiplier:item.presentationToRecipeMultiplier})),costSource:{status:inventory.freshness==="STALE"?"STALE":"CURRENT",asOf:inventory.asOf,message:date===today?"Parrot supply prices are current. Only direct piece/unit matches are costed.":"Historical sales are costed against the current Parrot supply-price snapshot. Treat this as an estimate until purchase-cost history is stored."}});
  return Response.json({ok:true,date,asOf:sales.asOf,sales:{netSales:sales.summary.revenue,grossSales:sales.summary.grossSales,discounts:sales.summary.discounts,orders:sales.summary.finishedOrders,itemsSold:sales.summary.itemsSold,averageOrder:sales.summary.averageOrder},economics,hourlyMix:sold.hourlyMix,salesFreshness:sales.freshness,itemsFreshness:sold.freshness,inventoryFreshness:inventory.freshness,warning:sold.warning||sales.warning||inventory.warning},{headers:{"cache-control":"no-store"}});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Alcohol profitability report failed."},{status:502,headers:{"cache-control":"no-store"}})}
}
