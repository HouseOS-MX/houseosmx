import {createHash,randomUUID} from "node:crypto";
import {hasPermission,type AccessProfile} from "@/config/access/permissions";
import {expenseTaxonomy} from "@/config/finance/expense-taxonomy";
import {PaymentActionError} from "@/server/payment-action";
export function applyCashRequest(state:Record<string,unknown>,body:Record<string,unknown>,profile:AccessProfile,actor:string,actorId=actor){
 if(!hasPermission(profile,"MONEY_CONTROL"))throw new PaymentActionError("MONEY_CONTROL required. Nothing was saved.",403);
 if(Object.keys(body).some(k=>!["purpose","detail","amount","due","source","category","expectedRevision","requestId"].includes(k))||typeof body.amount!=="number"||!Number.isFinite(body.amount)||body.amount<=0||typeof body.purpose!=="string"||!body.purpose.trim()||body.purpose.length>2000||typeof body.due!=="string"||!body.due.trim()||!['PETTY_CASH','RECEPTION_DRAWER','BAR_DRAWER'].includes(String(body.source)))throw new PaymentActionError("Purpose, positive amount, due date and valid cash source required.",400);
 if(body.detail!==undefined&&(typeof body.detail!=="string"||body.detail.length>20000))throw new PaymentActionError("Cash request detail must be text of up to 20,000 characters.",400);
 const detail=typeof body.detail==="string"?body.detail:undefined;
 const input=body.category as Record<string,unknown>|undefined;
 const category=expenseTaxonomy.find(c=>c.level1===input?.level1&&c.level2===input?.level2&&c.level3===input?.level3);
 if(!category)throw new PaymentActionError("Choose a valid expense category.",400);
 if(!Array.isArray(state.cashRequests))throw new PaymentActionError("Canonical cash requests unavailable.",409);
 if(body.requestId!==undefined && (typeof body.requestId!=="string"||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.requestId)))throw new PaymentActionError("Invalid cash request identity.",400);
 const id=body.requestId?"CR-"+createHash("sha256").update(JSON.stringify([actorId,body.requestId])).digest("hex"):"CR-"+randomUUID();
 const existing=state.cashRequests.find(row=>row?.id===id);
 if(existing){
  if((existing.detail??"")!==(detail??"")||existing.purpose!==body.purpose.trim()||existing.amountRequested!==body.amount||existing.dueAt!==body.due.trim()||existing.source!==body.source||!["level1","level2","level3"].every(k=>existing.category?.[k]===input?.[k]))throw new PaymentActionError("This cash request already exists with different details.",409);
  return {cashRequest:existing,state};
 }
 const cashRequest={id,requestor:actor,purpose:body.purpose.trim(),...(detail?{detail}:{}),amountRequested:body.amount,cashReleased:0,receipts:0,cashReturned:0,status:"REQUESTED",category:{...category},source:body.source,dueAt:body.due.trim()};
 const at=new Date().toISOString();
 return {cashRequest,state:{...state,cashRequests:[cashRequest,...state.cashRequests],auditTrail:[{id:`AUD-${randomUUID()}`,time:at,occurredAt:at,type:"CASH",actor,entityId:cashRequest.id,record:`${cashRequest.id} created → REQUESTED`,after:"REQUESTED"},...(Array.isArray(state.auditTrail)?state.auditTrail:[])].slice(0,250)}};
}
