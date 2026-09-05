import {authorizeApi} from "@/server/api-authorization";
import {NextResponse} from "next/server";
import {getRevenueStrategyReadModel} from "@/server/revenue-strategy";

export const dynamic="force-dynamic";

export async function GET(){
 const access=await authorizeApi(["ROOM_REVENUE_VIEW","OWNER_FINANCIAL_HEALTH","OWNER_FINANCIAL_PULSE"]);if(access.response)return access.response;

  try{return NextResponse.json(await getRevenueStrategyReadModel(),{headers:{"cache-control":"no-store"}})}
  catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:"Revenue strategy unavailable."},{status:503,headers:{"cache-control":"no-store"}})}
}
