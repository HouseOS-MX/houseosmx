import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {hasPermission} from "@/config/access/permissions";
import type {CapacityResolutionItem,CapacityResolutionOutcome} from "@/domain/capacity-exception";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {getCapacityControlView,submitCapacityResolution,verifyCapacityResolution} from "@/server/capacity-control";
import {sessionUser} from "@/server/house-store";

export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
const outcomes=new Set<CapacityResolutionOutcome>(["REASSIGNED_WITHIN_PROPERTY","RELOCATED_EXTERNAL","CANCELLATION_CONFIRMED","SOURCE_CORRECTION_CONFIRMED","OTHER_CONFIRMED"]);
function resolutionItems(value:unknown):CapacityResolutionItem[]{if(!Array.isArray(value))return[];return value.map(item=>item&&typeof item==="object"&&!Array.isArray(item)?item as Record<string,unknown>:null).filter(Boolean).map(row=>({reservationID:text(row!.reservationID),units:Number(row!.units),outcome:text(row!.outcome) as CapacityResolutionOutcome,note:text(row!.note)})).filter(item=>item.reservationID&&outcomes.has(item.outcome));}

export async function GET(){const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");try{const [view,profile]=await Promise.all([getCapacityControlView(),resolvedAccessProfileForUser(user)]);return Response.json({...view,actionAccess:{canResolve:Boolean(profile&&hasPermission(profile,"GUEST_CASE_EDIT")),canVerify:Boolean(profile&&hasPermission(profile,"RESPONSIBLE_PERSON_SET"))}},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Capacity control unavailable."},{status:503,headers:{"cache-control":"no-store"}})}}

async function postHandler(request:Request){const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"Capacity action body is required."},{status:400});const row=body as Record<string,unknown>,action=text(row.action),controlId=text(row.controlId);if(!controlId||!action)return Response.json({ok:false,error:"controlId and action are required."},{status:400});try{
 if(action==="SUBMIT_RESOLUTION"){if(!await userHasPermissionResolved(user,"GUEST_CASE_EDIT"))return permissionDenied("GUEST_CASE_EDIT");const items=resolutionItems(row.items);if(!items.length)return Response.json({ok:false,error:"At least one explicit reservation outcome is required."},{status:400});const result=await submitCapacityResolution(controlId,items,{id:user.id,name:user.displayName},row.requestId===undefined?undefined:text(row.requestId));return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}})}
 if(action==="VERIFY"){if(!await userHasPermissionResolved(user,"RESPONSIBLE_PERSON_SET"))return permissionDenied("RESPONSIBLE_PERSON_SET");const result=await verifyCapacityResolution(controlId,{id:user.id,name:user.displayName});return Response.json({ok:true,...result},{headers:{"cache-control":"no-store"}})}
 return Response.json({ok:false,error:"SUBMIT_RESOLUTION or VERIFY action is required."},{status:400});
 }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Capacity action failed."},{status:409,headers:{"cache-control":"no-store"}})}
}

export const POST=withHumanAttribution(postHandler);
