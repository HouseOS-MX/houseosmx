import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {barInventoryAuthority,canEditBarInventoryThresholds,barInventoryScope,changeBarInventoryStandard,inventoryProperty,readBarInventoryStandard} from "@/server/bar-inventory-standard";
import {providerUnavailableResponse} from "@/server/provider-errors";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const headers={"cache-control":"no-store"};
async function access(request:Request){
  const propertyId=new URL(request.url).searchParams.get("propertyId")||inventoryProperty();
  try{barInventoryScope(propertyId);}catch{return {response:Response.json({error:"Invalid property."},{status:400,headers})};}
  const user=await sessionUser((await cookies()).get("houseos_session")?.value);
  if(!user)return {response:Response.json({error:"Your session has expired. Sign in before accessing inventory."},{status:401,headers})};
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!barInventoryAuthority(profile,propertyId).read)return {response:Response.json({error:"Bar inventory read access is required for this property."},{status:403,headers})};
  return {propertyId,user,profile,permissions:{...barInventoryAuthority(profile,propertyId),thresholdEdit:canEditBarInventoryThresholds(profile,propertyId,user)}};
}
export async function GET(request:Request){try{
  if(new URL(request.url).searchParams.has('view')){
    const view=await import('@/server/madrilena-attribution-repair-view');if(!view.validRepairQuery(request))return Response.json({error:'Invalid fixed repair view.'},{status:400,headers});
    const actor=await access(request);if(actor.response)return actor.response;
    return view.repairReviewResponse({propertyId:actor.propertyId!,user:actor.user!,profile:actor.profile!},new URL(request.url).searchParams.has('receipt'));
  }
  const actor=await access(request);if(actor.response)return actor.response;
  return Response.json({...await readBarInventoryStandard(actor.propertyId!),permissions:actor.permissions},{headers});
}catch(error){return providerUnavailableResponse(error);}}
async function postHandler(request:Request){try{
  if(new URL(request.url).searchParams.has('view')){
    const view=await import('@/server/madrilena-attribution-repair-view');if(!view.validRepairQuery(request))return Response.json({error:'Invalid fixed repair view.'},{status:400,headers});
    const actor=await access(request);if(actor.response)return actor.response;
    return view.repairSubmitResponse(request,{propertyId:actor.propertyId!,user:actor.user!,profile:actor.profile!});
  }
  const actor=await access(request);if(actor.response)return actor.response;
  const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({error:"Inventory action is required."},{status:400,headers});
  const result=await changeBarInventoryStandard(actor.propertyId!,actor.profile!,actor.user!.displayName,body,actor.user!);
  return Response.json(result.status===200?{...result.document,permissions:actor.permissions}:result,{status:result.status,headers});
}catch(error){return providerUnavailableResponse(error);}}

export const POST=withHumanAttribution(postHandler);
