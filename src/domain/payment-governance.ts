import type {PaymentRecord,PaymentStatus} from './types';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {sameExpenseCategory,validBudgetPeriod,validPaymentBucket,bucketClassificationError,validMoney} from './payment-budget';
export const paymentStages:PaymentStatus[]=['REQUESTED','REVIEWED','APPROVED','SCHEDULED','PAID','VERIFIED'];
export type PaymentActor={id:string;name:string};
export type PaymentEvidence={id:string;kind:'INVOICE'|'RECEIPT'|'PAYMENT_PROOF'|'OTHER';reference:string;note:string;recordedAt:string;actor:PaymentActor;provenance:'OPERATOR_REFERENCE'};
export type PaymentHistoryEntry={id:string;requestId?:string;intentHash?:string;action:'CREATE'|'ADVANCE'|'ADD_EVIDENCE'|'CLASSIFY'|'APPROVE'|'SCHEDULE'|'RECORD_PAYMENT';from?:PaymentStatus;to:PaymentStatus;at:string;actor:PaymentActor;policyVersion:string;evidenceIds:string[];categoryBefore?:PaymentRecord["category"];categoryAfter?:PaymentRecord["category"];budgetBucket?:import('./payment-budget').PaymentBucket;allocationMonth?:string;approval?:import('./payment-budget').PaymentApproval;scheduledPaymentDate?:string;paidAmount?:number;paidAt?:string};
export const paymentTransitionPolicy='payment-governed-transitions-v4';
export function paymentStatusLabel(payment:Pick<PaymentRecord,'status'|'amount'|'paidAmount'>):string{
 if(payment.status==='APPROVED'||payment.status==='SCHEDULED')return 'PAYMENT PENDING';
 if(payment.status==='PAID'||payment.status==='VERIFIED')return validMoney(payment.amount)&&validMoney(payment.paidAmount)&&Math.round(payment.amount*100)===Math.round(payment.paidAmount*100)?'PAID / CLOSED':`${payment.status} · historical settlement unconfirmed`;
 return payment.status;
}
export function paymentReviewError(payment:PaymentRecord):string|null{
 const missing:string[]=[];
 if(!expenseTaxonomy.some(category=>sameExpenseCategory(category,payment.category)))missing.push('expense category');
 if(!validPaymentBucket(payment.budgetBucket))missing.push('operating budget bucket');
 if(!validBudgetPeriod(payment.allocationMonth))missing.push('allocation month');
 if(missing.length)return `Complete valid review classification: ${missing.join(', ')}. Nothing was saved.`;
 return bucketClassificationError(payment.category!,payment.budgetBucket!);
}
/** Only immutable recorded identities establish the requester, never a role/name. */
export function paymentRequesterId(payment:PaymentRecord):string|null{
 const ids=[payment.requester?.id,...(payment.history||[]).filter(entry=>entry.action==='CREATE').map(entry=>entry.actor.id)].filter((id):id is string=>typeof id==='string'&&Boolean(id.trim()));
 const unique=[...new Set(ids)];return unique.length===1?unique[0]:null;
}
export function validPaymentEvidence(evidence:unknown):evidence is PaymentEvidence{
 if(!evidence||typeof evidence!=='object')return false;
 const record=evidence as PaymentEvidence;
 return typeof record.id==='string'&&Boolean(record.id.trim())&&['INVOICE','RECEIPT','PAYMENT_PROOF','OTHER'].includes(record.kind)&&typeof record.reference==='string'&&Boolean(record.reference.trim())&&record.reference.length<=2000&&record.provenance==='OPERATOR_REFERENCE'&&typeof record.actor?.id==='string'&&Boolean(record.actor.id.trim())&&typeof record.recordedAt==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(record.recordedAt)&&Number.isFinite(Date.parse(record.recordedAt));
}
export type PaymentVerification={at:string;actor:PaymentActor;policyVersion:string;statement:string;evidenceIds:string[];legacyProofReferences:string[];bankReconciled:false;independentVerifierRequired:false};
/** Future published Standards supply a new rule version here, never reinterpret old facts.
 * This version establishes no thresholds or mandatory evidence types. */
export const paymentPolicy=Object.freeze({version:'payment-record-check-v1',controlCapability:'MONEY_CONTROL' as const,verificationStatement:'I confirm this is the intended payment, the amount and payee match, it is PAID, and the available supporting references are consistent with this payment.'});
export function paymentPolicyError(payment:PaymentRecord,confirmed:unknown):string|null{
 if(payment.status==='PAID'&&confirmed!==true)return 'Confirm the intended payment, amount, payee, PAID state and available supporting references before verification. Nothing was saved.';
 return null;
}
