import {withHumanAttribution} from '@/server/human-attribution-context';
import {withActionTiming} from "@/server/action-timing";
import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {submitNoShowResolution} from "@/server/front-desk-no-show";
import {sessionUser} from "@/server/house-store";
import type {NoShowContactOutcome,NoShowInventoryOutcome,NoShowPaymentOutcome,NoShowReservationOutcome} from "@/domain/front-desk-no-show";

export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
async function actor(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value)}

async function postUntimed(request:Request){
 const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"GUEST_CASE_EDIT"))return permissionDenied("GUEST_CASE_EDIT");
 const body=await request.json().catch(()=>null);if(!body||typeof body!=="object"||Array.isArray(body))return Response.json({ok:false,error:"No-show resolution body is required."},{status:400});
 const row=body as Record<string,unknown>,caseId=text(row.caseId);
 try{
  const result=await submitNoShowResolution(caseId,{contactOutcome:text(row.contactOutcome) as NoShowContactOutcome,contactNote:text(row.contactNote)||undefined,paymentOutcome:text(row.paymentOutcome) as NoShowPaymentOutcome,paymentNote:text(row.paymentNote)||undefined,inventoryOutcome:text(row.inventoryOutcome) as NoShowInventoryOutcome,inventoryNote:text(row.inventoryNote)||undefined,reservationOutcome:text(row.reservationOutcome) as NoShowReservationOutcome,resolutionNote:text(row.resolutionNote)},user.displayName,typeof row.expectedAt==="string"?row.expectedAt:undefined);
  return Response.json({ok:true,...result},{status:200,headers:{"cache-control":"no-store"}});
 }catch(error){const message=error instanceof Error?error.message:"No-show resolution failed.";return Response.json({ok:false,error:message},{status:409,headers:{"cache-control":"no-store"}})}
}

async function postHandler(request:Request){return withActionTiming(()=>postUntimed(request));}

export const POST=withHumanAttribution(postHandler);
