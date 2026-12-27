import {withHumanAttribution} from '@/server/human-attribution-context';
import {applyCashRequest} from "@/server/cash-request-action";
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {PaymentActionError} from "@/server/payment-action";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
async function access(){
 const jar=await cookies(),user=await sessionUser(jar.get("houseos_session")?.value);
 if(!user)throw new PaymentActionError("Sign in to request cash.",401);
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"))throw new PaymentActionError("Property access required.",403);
 return {user,profile};
}
const failed=(error:unknown)=>reply({ok:false,error:error instanceof PaymentActionError?error.message:"Cash persistence could not be confirmed. Refresh before retrying."},error instanceof PaymentActionError?error.status:503);
async function postHandler(request:Request){try{
 const {user,profile}=await access(),body=await request.json().catch(()=>null);
 if(!body||typeof body!=="object"||Array.isArray(body)||!Number.isInteger(body.expectedRevision)||body.expectedRevision<0)throw new PaymentActionError("A valid expected revision is required.",400);
 // Cash requests retain their existing MONEY_CONTROL boundary.
 if(!hasPermission(profile,"MONEY_CONTROL"))throw new PaymentActionError("Permission required: MONEY_CONTROL. Nothing was saved.",403);
 const doc=await getSharedDocument("house");
 if(!doc)throw new PaymentActionError("Shared state changed. Nothing was saved. Refresh and review before retrying.",409);
 const result=applyCashRequest(doc.state as Record<string,unknown>,body,profile,user.displayName,user.id);
 if(result.state===doc.state)return reply({ok:true,revision:doc.revision,cashRequest:result.cashRequest});
 if(doc.revision!==body.expectedRevision)throw new PaymentActionError("Shared state changed. Refresh and review before retrying.",409);
 const saved=await saveSharedDocument("house",result.state,doc.revision,user.displayName);
 if(!saved.ok)throw new PaymentActionError("Shared state changed. Nothing was saved. Refresh and review before retrying.",409);
 return reply({ok:true,revision:saved.document.revision,cashRequest:result.cashRequest});
}catch(error){return failed(error)}}

export const POST=withHumanAttribution(postHandler);
