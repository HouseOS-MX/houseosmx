import {withHumanAttribution} from '@/server/human-attribution-context';
import {withActionTiming} from "@/server/action-timing";
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess,type Permission} from "@/config/access/permissions";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {applyPaymentAction,applyPaymentBudgetAction,authorizePaymentAction,paymentBudgets,PaymentActionError} from "@/server/payment-action";
import {paymentAuthority} from '@/domain/payment-authority';
import {paymentBelongsTo} from '@/domain/payment-budget';
import type {PaymentRecord} from '@/domain/types';
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
async function access(){
 const jar=await cookies(),user=await sessionUser(jar.get("houseos_session")?.value);
 if(!user)throw new PaymentActionError("Sign in to use payments.",401);
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,propertyId))throw new PaymentActionError("Property access required.",403);
 return {user,profile};
}
const failed=(error:unknown)=>reply({ok:false,error:error instanceof PaymentActionError?error.message:"Payment persistence could not be confirmed. Refresh before retrying."},error instanceof PaymentActionError?error.status:503);
function snapshot(state:Record<string,unknown>,profile:Awaited<ReturnType<typeof access>>['profile'],isOwner:boolean,actorId:string){
 const authority=paymentAuthority(profile,isOwner);
 return {propertyId,actorId,authority,payments:(state.payments as PaymentRecord[]).filter(p=>paymentBelongsTo(p,propertyId,propertyId)),budgets:authority.classify||authority.approve||authority.pay?paymentBudgets(state).filter(b=>b.propertyId===propertyId):[]};
}
export async function GET(){try{
 const {profile,user}=await access();
 if(!(["MONEY_CONTROL","PAYMENT_REQUEST_CREATE","PAYMENT_REQUEST_EDIT","PAYMENT_REQUEST_APPROVE","PAYMENT_RESOLUTION_RECORD","GUEST_BALANCE_VIEW"] as Permission[]).some(p=>hasPermission(profile,p)))throw new PaymentActionError("Payment view permission required.",403);
 const doc=await getSharedDocument("house"),state=doc?.state as Record<string,unknown>|undefined;
 if(!doc||!Array.isArray(state?.payments))throw new PaymentActionError("Canonical payments are unavailable.",409);
 return reply({ok:true,revision:doc.revision,...snapshot(state!,profile,user.role==='Owner',user.id)});
}catch(error){return failed(error)}}
async function postUntimed(request:Request){try{
 const {user,profile}=await access(),body=await request.json().catch(()=>null);
 if(!body||typeof body!=="object"||Array.isArray(body)||!Number.isInteger(body.expectedRevision)||body.expectedRevision<0)throw new PaymentActionError("A valid expected revision is required.",400);
 // Authorize before reading or changing canonical state; CREATE never inherits control.
 const context={propertyId,isOwner:user.role==='Owner'};
 authorizePaymentAction(body.action,profile,context);
 const doc=await getSharedDocument("house");
 if(!doc||doc.revision!==body.expectedRevision)throw new PaymentActionError("Shared state changed. Nothing was saved. Refresh and review before retrying.",409);
 const result=(body.action==='SET_BUDGET'?applyPaymentBudgetAction:applyPaymentAction)(doc.state as Record<string,unknown>,body,profile,user.displayName,user.id,context);
 const saved=await saveSharedDocument("house",result.state,doc.revision,user.displayName);
 if(!saved.ok)throw new PaymentActionError("Shared state changed. Nothing was saved. Refresh and review before retrying.",409);
 return reply({ok:true,revision:saved.document.revision,...snapshot(result.state,profile,context.isOwner,user.id),payment:result.payment,budget:result.budget});
}catch(error){return failed(error)}}

async function postHandler(request:Request){return withActionTiming(()=>postUntimed(request));}

export const POST=withHumanAttribution(postHandler);
