import {NextResponse} from "next/server";
import {getRevenueStrategyReadModel} from "@/server/revenue-strategy";

export const dynamic="force-dynamic";

export async function GET(){
  try{return NextResponse.json(await getRevenueStrategyReadModel(),{headers:{"cache-control":"no-store"}})}
  catch(error){return NextResponse.json({ok:false,error:error instanceof Error?error.message:"Revenue strategy unavailable."},{status:503,headers:{"cache-control":"no-store"}})}
}
