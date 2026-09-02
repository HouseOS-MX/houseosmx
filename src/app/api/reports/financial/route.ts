import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getDailyFinancialFact} from "@/server/financial-history";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const validDate=(value:string|null)=>Boolean(value&&/^\d{4}-\d{2}-\d{2}$/.test(value));

export async function GET(request:Request){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  if(!await userHasPermissionResolved(user,"FINANCIAL_HISTORY"))return permissionDenied("FINANCIAL_HISTORY");
  const date=new URL(request.url).searchParams.get("date");
  if(!validDate(date))return Response.json({ok:false,error:"A YYYY-MM-DD service date is required."},{status:400,headers:{"cache-control":"no-store"}});
  try{
    const result=await getDailyFinancialFact(date!);
    return Response.json({ok:true,fact:result.data,sync:result.sync},{headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,error:error instanceof Error?error.message:"Financial report failed."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
