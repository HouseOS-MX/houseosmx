import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {getCloudbedsHistoricalHouseSummary,mexicoCityYesterday} from "@/server/cloudbeds-overview";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
const validDate=(value:string|null)=>Boolean(value&&/^\d{4}-\d{2}-\d{2}$/.test(value));

export async function GET(request:Request){
  const store=await cookies();
  const user=await sessionUser(store.get(COOKIE)?.value);
  if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
  const requestedDate=new URL(request.url).searchParams.get("date");
  if(requestedDate&&!validDate(requestedDate))return Response.json({ok:false,error:"Date must use YYYY-MM-DD."},{status:400,headers:{"cache-control":"no-store"}});
  const date=requestedDate||mexicoCityYesterday();
  try{
    const result=await getCloudbedsHistoricalHouseSummary(date);
    return Response.json(result,{status:200,headers:{"cache-control":"no-store"}});
  }catch(error){
    return Response.json({ok:false,source:"cloudbeds",date,error:error instanceof Error?error.message:"Cloudbeds historical dashboard failed."},{status:502,headers:{"cache-control":"no-store"}});
  }
}
