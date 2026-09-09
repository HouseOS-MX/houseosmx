import {withActionTiming} from "@/server/action-timing";
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess,type Permission} from "@/config/access/permissions";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {applyPaymentAction,PaymentActionError} from "@/server/payment-action";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
async function access(){
 const jar=await cookies(),user=await sessionUser(jar.get("houseos_session")?.value);
 if(!user)throw new PaymentActionError("Sign in to use payments.",401);
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"))throw new PaymentActionError("Property access required.",403);
 return {user,profile};
}
const failed=(error:unknown)=>reply({ok:false,error:error instanceof PaymentActionError?error.message:"Payment persistence could not be confirmed. Refresh before retrying."},error instanceof PaymentActionError?error.status:503);
export async function GET(){try{
 const {profile}=await access();
 if(!(["MONEY_CONTROL","PAYMENT_REQUEST_CREATE","GUEST_BALANCE_VIEW"] as Permission[]).some(p=>hasPermission(profile,p)))throw new PaymentActionError("Payment view permission required.",403);
 const doc=await getSharedDocument("house"),state=doc?.state as Record<string,unknown>|undefined;
 if(!doc||!Array.isArray(state?.payments))throw new PaymentActionError("Canonical payments are unavailable.",409);
 return reply({ok:true,revision:doc.revision,payments:state.payments});
}catch(error){return failed(error)}}
async function postUntimed(request:Request){try{
 const {user,profile}=await access(),body=await request.json().catch(()=>null);
 if(!body||typeof body!=="object"||Array.isArray(body)||!Number.isInteger(body.expectedRevision)||body.expectedRevision<0)throw new PaymentActionError("A valid expected revision is required.",400);
 // Authorize before reading or changing canonical state; CREATE never inherits control.
 if(body.action==="CREATE"?!(hasPermission(profile,"PAYMENT_REQUEST_CREATE")||hasPermission(profile,"MONEY_CONTROL")):!hasPermission(profile,"MONEY_CONTROL"))throw new PaymentActionError(`Permission required: ${body.action==="CREATE"?"PAYMENT_REQUEST_CREATE":"MONEY_CONTROL"}. Nothing was saved.`,403);
 const doc=await getSharedDocument("house");
 if(!doc||doc.revision!==body.expectedRevision)throw new PaymentActionError("Shared state changed. Nothing was saved. Refresh and review before retrying.",409);
 const result=applyPaymentAction(doc.state as Record<string,unknown>,body,profile,user.displayName,user.id);
 const saved=await saveSharedDocument("house",result.state,doc.revision,user.displayName);
 if(!saved.ok)throw new PaymentActionError("Shared state changed. Nothing was saved. Refresh and review before retrying.",409);
 return reply({ok:true,revision:saved.document.revision,payments:result.state.payments,payment:result.payment});
}catch(error){return failed(error)}}

export async function POST(request:Request){return withActionTiming(()=>postUntimed(request));}
