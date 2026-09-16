import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {randomUUID} from 'node:crypto';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import type {PaymentRecord} from '@/domain/types';
import {paymentStages,paymentPolicy,paymentPolicyError,type PaymentActor,type PaymentEvidence,type PaymentHistoryEntry} from '@/domain/payment-governance';
export {paymentStages} from '@/domain/payment-governance';
export class PaymentActionError extends Error {constructor(message:string,public status:number){super(message)}}
const rejectFields=(body:Record<string,unknown>,allowed:string[])=>{if(Object.keys(body).some(key=>!allowed.includes(key)))throw new PaymentActionError('Unsupported payment fields. Nothing was saved.',400)};
export function applyPaymentAction(state:Record<string,unknown>,body:Record<string,unknown>,profile:AccessProfile,actorName:string,actorId=profile.id){
 const control=hasPermission(profile,'MONEY_CONTROL'),create=hasPermission(profile,'PAYMENT_REQUEST_CREATE')||control;
 if(body.action==='CREATE'?!create:!control)throw new PaymentActionError(`Permission required: ${body.action==='CREATE'?'PAYMENT_REQUEST_CREATE':'MONEY_CONTROL'}. Nothing was saved.`,403);
 if(!Array.isArray(state.payments))throw new PaymentActionError('Canonical payments are unavailable. Nothing was saved.',409);
 const payments=state.payments as PaymentRecord[],now=new Date().toISOString(),actor:PaymentActor={id:actorId,name:actorName};let payment:PaymentRecord,previous:PaymentRecord['status']|undefined;
 if(body.action==='CREATE'){
  rejectFields(body,['action','expectedRevision','vendor','purpose','amount','due','category']);
  if(body.category!==undefined&&!control)throw new PaymentActionError('Expense classification requires Money Control authority. Submit the request without a category.',403);
  if(typeof body.amount!=='number'||!Number.isFinite(body.amount)||body.amount<=0||[body.vendor,body.purpose,body.due].some(v=>typeof v!=='string'||!v.trim()||v.length>2000))throw new PaymentActionError('A vendor, purpose, positive amount and due date are required. New requests cannot set status, proof or authority.',400);
  const category=body.category===undefined?undefined:expenseTaxonomy.find(c=>{const input=body.category as Record<string,unknown>;return c.level1===input?.level1&&c.level2===input?.level2&&c.level3===input?.level3});
  if(body.category!==undefined&&!category)throw new PaymentActionError('Choose a valid expense category from the published taxonomy.',400);
  payment={category:category?{...category}:undefined,id:`PR-${randomUUID()}`,vendor:String(body.vendor).trim(),purpose:String(body.purpose).trim(),amount:body.amount,owner:actorName,requester:actor,createdAt:now,due:String(body.due).trim(),status:'REQUESTED',factura:'PENDING',evidence:[]};
 }else{
  const current=payments.find(p=>p.id===body.paymentId);
  if(!current||current.status!==body.expectedStatus)throw new PaymentActionError('Payment changed. Refresh and review before trying again. Nothing was saved.',409);
  previous=current.status;
  if(body.action==='ADVANCE'){
   rejectFields(body,['action','expectedRevision','paymentId','expectedStatus','verificationConfirmed']);
   const index=paymentStages.indexOf(current.status);
   if(index<0||index===paymentStages.length-1)throw new PaymentActionError('Payment has no permitted next status.',409);
   const denied=paymentPolicyError(current,body.verificationConfirmed);if(denied)throw new PaymentActionError(denied,400);
   payment={...current,status:paymentStages[index+1]};
   if(payment.status==='PAID')payment.paidAt=now;
   if(payment.status==='VERIFIED')payment.verification={at:now,actor,policyVersion:paymentPolicy.version,statement:paymentPolicy.verificationStatement,evidenceIds:(current.evidence??[]).map(e=>e.id),legacyProofReferences:[...(current.proof??[])],bankReconciled:false,independentVerifierRequired:false};
  }else if(body.action==='CLASSIFY'){
   rejectFields(body,['action','expectedRevision','paymentId','expectedStatus','category']);
   const input=body.category as Record<string,unknown>|undefined;
   const category=expenseTaxonomy.find(c=>c.level1===input?.level1&&c.level2===input?.level2&&c.level3===input?.level3);
   if(!category)throw new PaymentActionError('Choose a valid expense category from the published taxonomy.',400);
   if(current.category?.level1===category.level1&&current.category?.level2===category.level2&&current.category?.level3===category.level3)throw new PaymentActionError('This classification is already recorded. Nothing was changed.',409);
   payment={...current,category:{...category}};
  }else if(body.action==='ADD_EVIDENCE'){
   rejectFields(body,['action','expectedRevision','paymentId','expectedStatus','kind','reference','note']);
   if(!['INVOICE','RECEIPT','PAYMENT_PROOF','OTHER'].includes(String(body.kind))||typeof body.reference!=='string'||!body.reference.trim()||body.reference.length>2000||typeof body.note!=='string'||body.note.length>2000)throw new PaymentActionError('Choose an evidence type and enter a supporting reference. Nothing was saved.',400);
   if(current.evidence?.some(e=>e.kind===body.kind&&e.reference===String(body.reference).trim()))throw new PaymentActionError('This supporting reference is already associated with the payment.',409);
   const evidence:PaymentEvidence={id:`PE-${randomUUID()}`,kind:body.kind as PaymentEvidence['kind'],reference:body.reference.trim(),note:body.note.trim(),recordedAt:now,actor,provenance:'OPERATOR_REFERENCE'};
   payment={...current,evidence:[...(current.evidence??[]),evidence]};
  }else throw new PaymentActionError('Unknown payment action.',400);
 }
 const entry:PaymentHistoryEntry={id:`PH-${randomUUID()}`,action:body.action as PaymentHistoryEntry['action'],from:previous,to:payment.status,at:now,actor,policyVersion:paymentPolicy.version,evidenceIds:(payment.evidence??[]).map(e=>e.id)};
 if(body.action==='CLASSIFY'){entry.categoryBefore=payments.find(p=>p.id===payment.id)?.category;entry.categoryAfter=payment.category;}
 payment={...payment,history:[...(payment.history??[]),entry]};
 const audit={id:`AUD-${randomUUID()}`,time:now,occurredAt:now,type:'PAYMENT',actor:actorName,actorId,source:'HOUSE_OS',entityType:'PAYMENT',entityId:payment.id,record:`${payment.id} ${body.action==='CLASSIFY'?'expense classification recorded':body.action==='ADD_EVIDENCE'?'supporting reference added':`${previous?`${previous} → `:'created → '}${payment.status}`}`,before:previous,after:payment.status};
 return {payment,state:{...state,payments:body.action==='CREATE'?[payment,...payments]:payments.map(p=>p.id===payment.id?payment:p),auditTrail:[audit,...(Array.isArray(state.auditTrail)?state.auditTrail:[])].slice(0,250)}};
}
