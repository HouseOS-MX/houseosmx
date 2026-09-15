import {NextResponse} from "next/server";
import {getRevenueStrategyReadModel} from "@/server/revenue-strategy";
import {requireReadPermission} from "@/server/api-read-access";

export const dynamic="force-dynamic";

export async function GET(){
  // This full response includes reservation IDs, guest names and stay dates.
  const denied=await requireReadPermission("RESERVATION_DETAIL_VIEW");if(denied)return denied;
  try{return NextResponse.json(await getRevenueStrategyReadModel(),{headers:{"cache-control":"no-store"}})}
  catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:"Revenue strategy unavailable."},{status:503,headers:{"cache-control":"no-store"}})}
}
