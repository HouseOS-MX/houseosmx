import type {PaymentRecord,PaymentStatus} from './types';
export const paymentStages:PaymentStatus[]=['REQUESTED','REVIEWED','APPROVED','SCHEDULED','PAID','VERIFIED'];
export type PaymentActor={id:string;name:string};
export type PaymentEvidence={id:string;kind:'INVOICE'|'RECEIPT'|'PAYMENT_PROOF'|'OTHER';reference:string;note:string;recordedAt:string;actor:PaymentActor;provenance:'OPERATOR_REFERENCE'};
export type PaymentHistoryEntry={id:string;action:'CREATE'|'ADVANCE'|'ADD_EVIDENCE'|'CLASSIFY'|'APPROVE'|'RECORD_PAYMENT';from?:PaymentStatus;to:PaymentStatus;at:string;actor:PaymentActor;policyVersion:string;evidenceIds:string[];categoryBefore?:PaymentRecord["category"];categoryAfter?:PaymentRecord["category"];budgetBucket?:import('./payment-budget').PaymentBucket;allocationMonth?:string;approval?:import('./payment-budget').PaymentApproval;paidAmount?:number;paidAt?:string};
export type PaymentVerification={at:string;actor:PaymentActor;policyVersion:string;statement:string;evidenceIds:string[];legacyProofReferences:string[];bankReconciled:false;independentVerifierRequired:false};
/** Future published Standards supply a new rule version here, never reinterpret old facts.
 * This version establishes no thresholds or mandatory evidence types. */
export const paymentPolicy=Object.freeze({version:'payment-record-check-v1',controlCapability:'MONEY_CONTROL' as const,verificationStatement:'I confirm this is the intended payment, the amount and payee match, it is PAID, and the available supporting references are consistent with this payment.'});
export function paymentPolicyError(payment:PaymentRecord,confirmed:unknown):string|null{
 if(payment.status==='PAID'&&confirmed!==true)return 'Confirm the intended payment, amount, payee, PAID state and available supporting references before verification. Nothing was saved.';
 return null;
}
