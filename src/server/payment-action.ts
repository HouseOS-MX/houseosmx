import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {createHash,randomUUID} from 'node:crypto';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import type {ExpenseCategory,PaymentRecord} from '@/domain/types';
import {paymentPolicy,paymentPolicyError,paymentTransitionPolicy,paymentReviewError,paymentRequesterId,validPaymentEvidence,type PaymentActor,type PaymentEvidence,type PaymentHistoryEntry} from '@/domain/payment-governance';
import {paymentAuthority} from '@/domain/payment-authority';
import {paymentBelongsTo,sameExpenseCategory,validMoney,validBudgetPeriod,validPaymentBucket,fixedBudgetBucket,bucketClassificationError,defaultAllocationMonth,type PaymentBudget} from '@/domain/payment-budget';
import {financialCalendarDate} from '@/domain/payment-reporting';
export {paymentStages} from '@/domain/payment-governance';
export class PaymentActionError extends Error {constructor(message:string,public status:number){super(message)}}
export type PaymentContext={propertyId:string;isOwner:boolean};
export const paymentBudgetPolicy='payment-monthly-budget-control-v2';
const rejectFields=(body:Record<string,unknown>,allowed:string[])=>{if(Object.keys(body).some(key=>!allowed.includes(key)))throw new PaymentActionError('Unsupported payment fields. Nothing was saved.',400)};
const categoryFor=(value:unknown):ExpenseCategory=>{
 const input=value as ExpenseCategory|undefined;
 const category=expenseTaxonomy.find(c=>sameExpenseCategory(c,input));
 if(!category)throw new PaymentActionError('Choose a valid expense category from the published taxonomy.',400);
 return {...category};
};
export function paymentBudgets(state:Record<string,unknown>):PaymentBudget[]{
 if(state.paymentBudgets===undefined)return [];
 if(!Array.isArray(state.paymentBudgets))throw new PaymentActionError('Canonical budgets are unavailable. Nothing was saved.',409);
 return state.paymentBudgets as PaymentBudget[];
}
export function authorizePaymentAction(action:unknown,profile:AccessProfile,context:PaymentContext){
 const authority=paymentAuthority(profile,context.isOwner);
 const allowed=action==='CREATE'?authority.create:action==='CLASSIFY'?authority.classify:action==='APPROVE'?authority.approve:action==='SCHEDULE'?authority.schedule:action==='RECORD_PAYMENT'?authority.pay:action==='SET_BUDGET'?authority.manageBudget:action==='ADD_EVIDENCE'?authority.evidence:action==='ADVANCE'?hasPermission(profile,'MONEY_CONTROL'):false;
 if(!hasPropertyAccess(profile,context.propertyId)||!allowed)throw new PaymentActionError('Payment authority required: MONEY_CONTROL or the corresponding payment capability. Nothing was saved.',403);
}
export function applyPaymentBudgetAction(state:Record<string,unknown>,body:Record<string,unknown>,profile:AccessProfile,actorName:string,actorId:string,context:PaymentContext):{budget:PaymentBudget;payment:undefined;state:Record<string,unknown>}{
 authorizePaymentAction('SET_BUDGET',profile,context);
 if(body.action!=='SET_BUDGET')throw new PaymentActionError('Unknown budget action.',400);
 const budgets=paymentBudgets(state),now=new Date().toISOString(),actor:PaymentActor={id:actorId,name:actorName};
 const auditTrail=(record:Record<string,unknown>)=>[record,...(Array.isArray(state.auditTrail)?state.auditTrail:[])].slice(0,250);
  rejectFields(body,['action','expectedRevision','period','bucket','amount','reason','requestId','expectedBudgetRevision']);
  if(!validBudgetPeriod(body.period)||!fixedBudgetBucket(body.bucket)||!validMoney(body.amount,true)||typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>2000)throw new PaymentActionError('Choose a month, Hostel Operating or Bar Fixed, a non-negative MXN budget and a reason.',400);
  const bucket=body.bucket,matches=budgets.filter(b=>b.propertyId===context.propertyId&&b.period===body.period&&b.bucket===bucket);
  if(matches.length>1)throw new PaymentActionError('Conflicting canonical budgets. Nothing was saved.',409);
  const previous=matches[0];
  if(previous&&(!Number.isInteger(previous.revision)||previous.revision<1||!Array.isArray(previous.history)))throw new PaymentActionError('Canonical budget history is invalid.',409);
  const requestId=body.requestId;
  if(requestId!==undefined&&(typeof requestId!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)))throw new PaymentActionError('Invalid budget submission reference.',400);
  const prior=typeof requestId==='string'&&previous?.history.find(entry=>entry.actor.id===actorId&&entry.requestId===requestId);
  if(prior&&previous){
   if(prior.reason!==body.reason.trim()||prior.amount!==body.amount)throw new PaymentActionError('This budget submission already contains other details.',409);
   return {budget:previous,payment:undefined,state};
  }
  if(body.expectedBudgetRevision!==undefined&&body.expectedBudgetRevision!==(previous?.revision??0))throw new PaymentActionError('The budget changed. Review the saved amount before applying your draft.',409);
  const budget:PaymentBudget={id:previous?.id||`PB-${randomUUID()}`,propertyId:context.propertyId,period:body.period,bucket,amount:body.amount,revision:(previous?.revision||0)+1,history:[...(previous?.history||[]),{...(typeof requestId==='string'?{requestId}:{}),beforeAmount:previous?.amount??null,amount:body.amount,reason:body.reason.trim(),at:now,actor}]};
  return {budget,payment:undefined,state:{...state,paymentBudgets:previous?budgets.map(b=>b.id===previous.id?budget:b):[...budgets,budget],auditTrail:auditTrail({id:`AUD-${randomUUID()}`,time:now,occurredAt:now,type:'PAYMENT_BUDGET',actor:actorName,actorId,source:'HOUSE_OS',entityId:budget.id,record:`${budget.period} ${bucket} budget recorded`,before:previous?.amount,after:budget.amount})}};

}
export function applyPaymentAction(state:Record<string,unknown>,body:Record<string,unknown>,profile:AccessProfile,actorName:string,actorId=profile.id,context:PaymentContext={propertyId:'8335835769864192',isOwner:false}){
 authorizePaymentAction(body.action,profile,context);
 if(!Array.isArray(state.payments))throw new PaymentActionError('Canonical payments are unavailable. Nothing was saved.',409);
 const payments=state.payments as PaymentRecord[],now=new Date().toISOString(),actor:PaymentActor={id:actorId,name:actorName};
 const auditTrail=(record:Record<string,unknown>)=>[record,...(Array.isArray(state.auditTrail)?state.auditTrail:[])].slice(0,250);
 let receipt:{requestId:string;intentHash:string}|undefined;
 let payment:PaymentRecord,previous:PaymentRecord['status']|undefined,reviewEntry:PaymentHistoryEntry|undefined;
 if(body.action==='CREATE'){
  if(body.category!==undefined)throw new PaymentActionError('Expense classification belongs to Money Control review. Submit the request without a category.',403);
  rejectFields(body,['action','expectedRevision','vendor','purpose','amount','due','requestId']);
  if(!validMoney(body.amount)||[body.vendor,body.purpose].some(v=>typeof v!=='string'||!v.trim()||v.length>2000)||typeof body.due!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(body.due)||!financialCalendarDate(body.due))throw new PaymentActionError('A vendor, purpose, positive MXN amount and valid due date are required.',400);
  if(body.requestId!==undefined&&(typeof body.requestId!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.requestId)))throw new PaymentActionError('Invalid payment request ID.',400);
  const id=body.requestId?'PR-'+createHash('sha256').update(JSON.stringify([context.propertyId,actorId,body.requestId])).digest('hex'):'PR-'+randomUUID();
  const prior=payments.find(p=>p.id===id);
  if(prior){
    if(prior.vendor!==String(body.vendor).trim()||prior.purpose!==String(body.purpose).trim()||prior.amount!==body.amount||prior.due!==body.due)throw new PaymentActionError('The original request was already saved with other details.',409);
    return {payment:prior,budget:undefined,state};
  }
  payment={id,budgetControlVersion:2,propertyId:context.propertyId,vendor:String(body.vendor).trim(),purpose:String(body.purpose).trim(),amount:body.amount,owner:actorName,requester:actor,createdAt:now,due:body.due,status:'REQUESTED',factura:'PENDING',evidence:[]};
 }else{
  const current=payments.find(p=>p.id===body.paymentId);
  if(current&&paymentBelongsTo(current,context.propertyId,context.propertyId)&&body.requestId!==undefined){
   if(typeof body.requestId!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.requestId))throw new PaymentActionError('Invalid payment operation ID.',400);
   const fields=Object.keys(body).filter(key=>!['expectedRevision','requestId','expectedStatus'].includes(key)).sort();
   receipt={requestId:body.requestId,intentHash:createHash('sha256').update(JSON.stringify(fields.map(key=>[key,body[key]]))).digest('hex')};
   const existing=current.history?.find(item=>item.actor.id===actorId&&item.requestId===receipt!.requestId);
   if(existing){
    if(existing.intentHash!==receipt.intentHash)throw new PaymentActionError('An earlier payment action used this ID with different details.',409);
    return {payment:current,budget:undefined,state};
   }
  }
  if(!current||current.status!==body.expectedStatus||!paymentBelongsTo(current,context.propertyId,context.propertyId))throw new PaymentActionError('Payment changed or belongs to another property. Refresh before retrying.',409);
  previous=current.status;
  if(body.action==='APPROVE'){
   rejectFields(body,['action','expectedRevision','requestId','paymentId','expectedStatus','period','bucket','category']);
   if(!['REQUESTED','REVIEWED'].includes(current.status))throw new PaymentActionError('Only REQUESTED or REVIEWED payments can be approved. Existing approvals are preserved.',409);
   const requesterId=paymentRequesterId(current);
   if(!requesterId)throw new PaymentActionError('Original requester identity is unavailable or conflicting. Approval is blocked; historical facts are unchanged.',409);
   if(requesterId===actor.id)throw new PaymentActionError('The requester cannot approve their own payment, even in another role. A different authorized user must approve. Nothing was saved.',403);
   const category=categoryFor(body.category??current.category),bucket=body.bucket??current.budgetBucket,period=body.period??current.allocationMonth;
   const reviewed={...current,category,budgetBucket:bucket as PaymentRecord['budgetBucket'],allocationMonth:period as string};
   const reviewError=paymentReviewError(reviewed);if(reviewError)throw new PaymentActionError(reviewError,400);
   const changed=current.status==='REQUESTED'||!sameExpenseCategory(current.category,category)||current.budgetBucket!==bucket||current.allocationMonth!==period;
   if(changed){
    authorizePaymentAction('CLASSIFY',profile,context);
    reviewEntry={id:`PH-${randomUUID()}`,action:'CLASSIFY',from:current.status,to:'REVIEWED',at:now,actor,policyVersion:paymentTransitionPolicy,evidenceIds:(current.evidence||[]).map(e=>e.id),categoryBefore:current.category,categoryAfter:category,budgetBucket:reviewed.budgetBucket,allocationMonth:reviewed.allocationMonth};
   }
   // Allocation is an explicit reporting classification, never a fabricated budget snapshot.
   // Both review and approval enter the one canonical CAS save below.
   payment={...reviewed,status:'APPROVED',approval:{at:now,actor,policyVersion:paymentTransitionPolicy,allocation:{propertyId:context.propertyId,period:reviewed.allocationMonth!,bucket:reviewed.budgetBucket!,category,currency:'MXN'}}};
  }else if(body.action==='SCHEDULE'){
   rejectFields(body,['action','expectedRevision','requestId','paymentId','expectedStatus','scheduledPaymentDate']);
   if(!['APPROVED','SCHEDULED'].includes(current.status))throw new PaymentActionError('Only a payment pending request can have an intended payment date.',409);
   if(typeof body.scheduledPaymentDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(body.scheduledPaymentDate)||!financialCalendarDate(body.scheduledPaymentDate))throw new PaymentActionError('A valid scheduled payment date is required. Due date is unchanged. Nothing was saved.',400);
   payment={...current,status:'SCHEDULED',scheduledPaymentDate:body.scheduledPaymentDate,scheduledAt:now,scheduledBy:actor};
  }else if(body.action==='RECORD_PAYMENT'){
   rejectFields(body,['action','expectedRevision','requestId','paymentId','expectedStatus','paidAmount','paidDate','reference','note']);
   if(!['APPROVED','SCHEDULED'].includes(current.status))throw new PaymentActionError('Only an APPROVED or SCHEDULED payment pending request can be recorded paid.',409);
   if(!validMoney(current.amount)||!validMoney(body.paidAmount)||Math.round(body.paidAmount*100)!==Math.round(current.amount*100))throw new PaymentActionError('Record a valid paid amount equal to the full approved amount to close this obligation. Partial or excess settlement cannot be marked PAID / CLOSED. Nothing was saved.',400);
   if(typeof body.paidDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(body.paidDate)||!financialCalendarDate(body.paidDate)||body.paidDate>financialCalendarDate(now)!)throw new PaymentActionError('Record a valid actual paid date, not a future date. Nothing was saved.',400);
   if((body.reference!==undefined&&(typeof body.reference!=='string'||body.reference.length>2000))||(body.note!==undefined&&(typeof body.note!=='string'||body.note.length>2000)))throw new PaymentActionError('Payment reference and note must be text.',400);
   const evidence:PaymentEvidence[]=[...(current.evidence||[])];
   if(typeof body.reference==='string'&&body.reference.trim())evidence.push({id:`PE-${randomUUID()}`,kind:'PAYMENT_PROOF',reference:body.reference.trim(),note:String(body.note||'').trim(),recordedAt:now,actor,provenance:'OPERATOR_REFERENCE'});
   if(!evidence.some(validPaymentEvidence))throw new PaymentActionError('Enter a valid supporting reference with Record Paid or use an existing valid reference. Nothing was saved.',400);
   payment={...current,status:'PAID',paidAmount:body.paidAmount,paidAt:body.paidDate,paymentRecordedAt:now,paymentRecordedBy:actor,evidence};
  }else if(body.action==='ADVANCE'){
   // Compatibility only: old clients cannot bypass the budget/pay commands.
   rejectFields(body,['action','expectedRevision','requestId','paymentId','expectedStatus','verificationConfirmed']);
   if(current.status==='REQUESTED'){const reviewError=paymentReviewError(current);if(reviewError)throw new PaymentActionError(reviewError,400);payment={...current,status:'REVIEWED'};}
   else if(current.status==='APPROVED')throw new PaymentActionError('Use Schedule payment with a valid scheduled payment date. Nothing was saved.',409);
   else if(current.status==='PAID'){
    const denied=paymentPolicyError(current,body.verificationConfirmed);if(denied)throw new PaymentActionError(denied,400);
    payment={...current,status:'VERIFIED',verification:{at:now,actor,policyVersion:paymentPolicy.version,statement:paymentPolicy.verificationStatement,evidenceIds:(current.evidence||[]).map(e=>e.id),legacyProofReferences:[...(current.proof||[])],bankReconciled:false,independentVerifierRequired:false}};
   }else throw new PaymentActionError('Use budget approval or record payment; legacy stage advancement cannot bypass these controls.',409);
  }else if(body.action==='CLASSIFY'){
   rejectFields(body,['action','expectedRevision','requestId','paymentId','expectedStatus','category','bucket','period']);
   if(!['REQUESTED','REVIEWED'].includes(current.status))throw new PaymentActionError('Approved and paid classification is frozen. Nothing was saved.',409);
   const category=categoryFor(body.category);
   const bucket=body.bucket??current.budgetBucket,period=body.period??defaultAllocationMonth(current);
   if((body.bucket!==undefined&&!validPaymentBucket(bucket))||!validBudgetPeriod(period))throw new PaymentActionError('Choose a valid budget bucket and allocation month.',400);
   if(validPaymentBucket(bucket)){const error=bucketClassificationError(category,bucket);if(error)throw new PaymentActionError(error,400);}
   if(current.status==='REVIEWED'&&sameExpenseCategory(current.category,category)&&current.budgetBucket===bucket&&current.allocationMonth===period)throw new PaymentActionError('This classification is already recorded. Nothing was changed.',409);
   const classified={...current,category,allocationMonth:period,...(validPaymentBucket(bucket)?{budgetBucket:bucket}:{})};
   const reviewError=paymentReviewError(classified);if(reviewError)throw new PaymentActionError(reviewError,400);
   payment={...classified,status:'REVIEWED'};
  }else if(body.action==='ADD_EVIDENCE'){
   rejectFields(body,['action','expectedRevision','requestId','paymentId','expectedStatus','kind','reference','note']);
   if(!['INVOICE','RECEIPT','PAYMENT_PROOF','OTHER'].includes(String(body.kind))||typeof body.reference!=='string'||!body.reference.trim()||body.reference.length>2000||typeof body.note!=='string'||body.note.length>2000)throw new PaymentActionError('Choose an evidence type and enter a supporting reference. Nothing was saved.',400);
   if(current.evidence?.some(e=>e.kind===body.kind&&e.reference===String(body.reference).trim()))throw new PaymentActionError('This supporting reference is already associated with the payment.',409);
   const evidence:PaymentEvidence={id:`PE-${randomUUID()}`,kind:body.kind as PaymentEvidence['kind'],reference:body.reference.trim(),note:body.note.trim(),recordedAt:now,actor,provenance:'OPERATOR_REFERENCE'};
   payment={...current,evidence:[...(current.evidence??[]),evidence]};
  }else throw new PaymentActionError('Unknown payment action.',400);
 }
 const entry:PaymentHistoryEntry={...receipt,id:`PH-${randomUUID()}`,action:body.action as PaymentHistoryEntry['action'],from:reviewEntry?'REVIEWED':previous,to:payment.status,at:now,actor,policyVersion:body.action==='ADVANCE'&&payment.status==='VERIFIED'?paymentPolicy.version:paymentTransitionPolicy,evidenceIds:(payment.evidence||[]).map(e=>e.id)};
 if(body.action==='CLASSIFY'){entry.categoryBefore=payments.find(p=>p.id===payment.id)?.category;entry.categoryAfter=payment.category;entry.budgetBucket=payment.budgetBucket;entry.allocationMonth=payment.allocationMonth;}
 if(body.action==='APPROVE')entry.approval=payment.approval;
 if(body.action==='SCHEDULE')entry.scheduledPaymentDate=payment.scheduledPaymentDate;
 if(body.action==='RECORD_PAYMENT'){entry.paidAmount=payment.paidAmount;entry.paidAt=payment.paidAt;}
 payment={...payment,history:[...(payment.history||[]),...(reviewEntry?[reviewEntry]:[]),entry]};
 return {payment,budget:undefined,state:{...state,payments:body.action==='CREATE'?[payment,...payments]:payments.map(p=>p.id===payment.id?payment:p),auditTrail:auditTrail({id:`AUD-${randomUUID()}`,time:now,occurredAt:now,type:'PAYMENT',actor:actorName,actorId,source:'HOUSE_OS',entityType:'PAYMENT',entityId:payment.id,record:`${payment.id} ${body.action} · ${payment.status}`,before:previous,after:payment.status})}};
}
