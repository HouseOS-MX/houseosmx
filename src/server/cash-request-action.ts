import {randomUUID} from "node:crypto";
import {hasPermission,type AccessProfile} from "@/config/access/permissions";
import {expenseTaxonomy} from "@/config/finance/expense-taxonomy";
import {PaymentActionError} from "@/server/payment-action";
export function applyCashRequest(state:Record<string,unknown>,body:Record<string,unknown>,profile:AccessProfile,actor:string){
 if(!hasPermission(profile,"MONEY_CONTROL"))throw new PaymentActionError("MONEY_CONTROL required. Nothing was saved.",403);
 if(Object.keys(body).some(k=>!["purpose","amount","due","source","category","expectedRevision"].includes(k))||typeof body.amount!=="number"||!Number.isFinite(body.amount)||body.amount<=0||typeof body.purpose!=="string"||!body.purpose.trim()||body.purpose.length>2000||typeof body.due!=="string"||!body.due.trim()||!['PETTY_CASH','RECEPTION_DRAWER','BAR_DRAWER'].includes(String(body.source)))throw new PaymentActionError("Purpose, positive amount, due date and valid cash source required.",400);
 const input=body.category as Record<string,unknown>|undefined;
 const category=expenseTaxonomy.find(c=>c.level1===input?.level1&&c.level2===input?.level2&&c.level3===input?.level3);
 if(!category)throw new PaymentActionError("Choose a valid expense category.",400);
 if(!Array.isArray(state.cashRequests))throw new PaymentActionError("Canonical cash requests unavailable.",409);
 const cashRequest={id:`CR-${randomUUID()}`,requestor:actor,purpose:body.purpose.trim(),amountRequested:body.amount,cashReleased:0,receipts:0,cashReturned:0,status:"REQUESTED",category:{...category},source:body.source,dueAt:body.due.trim()};
 const at=new Date().toISOString();
 return {cashRequest,state:{...state,cashRequests:[cashRequest,...state.cashRequests],auditTrail:[{id:`AUD-${randomUUID()}`,time:at,occurredAt:at,type:"CASH",actor,entityId:cashRequest.id,record:`${cashRequest.id} created → REQUESTED`,after:"REQUESTED"},...(Array.isArray(state.auditTrail)?state.auditTrail:[])].slice(0,250)}};
}
