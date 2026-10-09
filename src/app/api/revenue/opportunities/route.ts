import {authorizeDataAccess,revenueStrategyReadPermissions} from '@/server/data-access';
import {NextResponse} from "next/server";
import {getRevenueStrategyReadModel} from "@/server/revenue-strategy";

export const dynamic="force-dynamic";

export async function GET(){
  const auth=await authorizeDataAccess(revenueStrategyReadPermissions);if('response' in auth)return auth.response;
  try{return NextResponse.json(await getRevenueStrategyReadModel(),{headers:{"cache-control":"no-store"}})}
  catch(error){return NextResponse.json({ok:false,error:"Revenue strategy unavailable."},{status:503,headers:{"cache-control":"no-store"}})}
}
