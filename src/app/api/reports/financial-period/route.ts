import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {defaultFinancialTargetConfig,normalizeFinancialTargetConfig} from "@/domain/financial-targets";
import {financialPeriodTargetRows} from "@/domain/financial-period";
import {periodDays,validServiceDate} from "@/domain/reporting-period";
import {getFinancialPeriodComparison} from "@/server/financial-period";
import {getSharedDocument,sessionUser} from "@/server/house-store";

export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
const mexicoToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export async function GET(request:Request){
 const store=await cookies(),user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 if(!await userHasPermissionResolved(user,"FINANCIAL_HISTORY"))return permissionDenied("FINANCIAL_HISTORY");
 const params=new URL(request.url).searchParams,startDate=params.get("startDate"),endDate=params.get("endDate");
 if(!validServiceDate(startDate)||!validServiceDate(endDate))return Response.json({ok:false,error:"startDate and endDate must be YYYY-MM-DD."},{status:400,headers:{"cache-control":"no-store"}});
 if(endDate!<startDate!)return Response.json({ok:false,error:"Reporting period end date cannot be before its start date."},{status:400,headers:{"cache-control":"no-store"}});
 if(endDate!>mexicoToday())return Response.json({ok:false,error:"Financial reporting periods cannot include future service dates."},{status:400,headers:{"cache-control":"no-store"}});
 try{
  const [comparison,targetDoc]=await Promise.all([getFinancialPeriodComparison(startDate!,endDate!),getSharedDocument("financial-targets")]);
  const config=normalizeFinancialTargetConfig(targetDoc?.state??defaultFinancialTargetConfig);
  return Response.json({ok:true,startDate,endDate,days:periodDays(startDate!,endDate!),actual:comparison.actual,lastYear:comparison.lastYear,lastYearStartDate:comparison.lastYearStartDate,lastYearEndDate:comparison.lastYearEndDate,targets:financialPeriodTargetRows(comparison.actual,comparison.lastYear,config),targetConfig:config},{headers:{"cache-control":"no-store"}});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Financial period report failed."},{status:502,headers:{"cache-control":"no-store"}})}
}
