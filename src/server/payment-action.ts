import {expenseTaxonomy} from "@/config/finance/expense-taxonomy";
import {randomUUID} from "node:crypto";
import {hasPermission,type AccessProfile} from "@/config/access/permissions";
import type {PaymentRecord,PaymentStatus} from "@/domain/types";

export class PaymentActionError extends Error { constructor(message:string,public status:number){super(message)} }
export const paymentStages:PaymentStatus[]=["REQUESTED","REVIEWED","APPROVED","SCHEDULED","PAID","VERIFIED"];
export function applyPaymentAction(state:Record<string,unknown>,body:Record<string,unknown>,profile:AccessProfile,actor:string){
 const control=hasPermission(profile,"MONEY_CONTROL"),create=hasPermission(profile,"PAYMENT_REQUEST_CREATE")||control;
 if(body.action==="CREATE"?!create:!control)throw new PaymentActionError(`Permission required: ${body.action==="CREATE"?"PAYMENT_REQUEST_CREATE":"MONEY_CONTROL"}. Nothing was saved.`,403);
 if(!Array.isArray(state.payments))throw new PaymentActionError("Canonical payments are unavailable. Nothing was saved.",409);
 const payments=state.payments as PaymentRecord[];let payment:PaymentRecord,previous:string|undefined;
 if(body.action==="CREATE"){
  const allowed=new Set(["action","expectedRevision","vendor","purpose","amount","due","category"]);
  if(Object.keys(body).some(key=>!allowed.has(key))||typeof body.amount!=="number"||!Number.isFinite(body.amount)||body.amount<=0||[body.vendor,body.purpose,body.due].some(v=>typeof v!=="string"||!v.trim()||v.length>2000))throw new PaymentActionError("A vendor, purpose, positive amount and due date are required. New requests cannot set status, proof or authority.",400);
  const category=body.category===undefined?undefined:expenseTaxonomy.find(c=>{const input=body.category as Record<string,unknown>;return c.level1===input?.level1&&c.level2===input?.level2&&c.level3===input?.level3});
  if(body.category!==undefined&&!category)throw new PaymentActionError("Choose a valid expense category from the published taxonomy.",400);
  payment={category:category?{...category}:undefined,id:`PR-${randomUUID()}`,vendor:String(body.vendor).trim(),purpose:String(body.purpose).trim(),amount:body.amount,owner:actor,due:String(body.due).trim(),status:"REQUESTED",factura:"PENDING"};
 }else if(body.action==="ADVANCE"){
  if(Object.keys(body).some(key=>!["action","expectedRevision","paymentId","expectedStatus"].includes(key)))throw new PaymentActionError("Unsupported payment action fields. Nothing was saved.",400);
  const current=payments.find(p=>p.id===body.paymentId);
  if(!current||current.status!==body.expectedStatus)throw new PaymentActionError("Payment changed. Refresh and review before trying again. Nothing was saved.",409);
  const index=paymentStages.indexOf(current.status);
  if(index<0||index===paymentStages.length-1)throw new PaymentActionError("Payment has no permitted next status.",409);
  previous=current.status;payment={...current,status:paymentStages[index+1]};
 }else throw new PaymentActionError("Unknown payment action.",400);
 const now=new Date().toISOString(),audit={id:`AUD-${randomUUID()}`,time:now,occurredAt:now,type:"PAYMENT",actor,source:"HOUSE_OS",entityType:"PAYMENT",entityId:payment.id,record:`${payment.id} ${previous?`${previous} → `:"created → "}${payment.status}`,before:previous,after:payment.status};
 return {payment,state:{...state,payments:body.action==="CREATE"?[payment,...payments]:payments.map(p=>p.id===payment.id?payment:p),auditTrail:[audit,...(Array.isArray(state.auditTrail)?state.auditTrail:[])].slice(0,250)}};
}
