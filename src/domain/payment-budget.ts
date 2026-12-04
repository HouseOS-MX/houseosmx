import type {ExpenseCategory, PaymentRecord} from './types';
import type {PaymentActor} from './payment-governance';
export const paymentBuckets=['HOSTEL_OPERATING','BAR_FIXED','BAR_ALCOHOL_DYNAMIC','OUTSIDE_NORMAL'] as const;
export type PaymentBucket=typeof paymentBuckets[number];
export type FixedBudgetBucket='HOSTEL_OPERATING'|'BAR_FIXED';
export const budgetBucketLabels:Record<PaymentBucket,string>={HOSTEL_OPERATING:'Hostel Operating Budget',BAR_FIXED:'Bar Fixed Budget',BAR_ALCOHOL_DYNAMIC:'Bar alcohol · dynamic cost',OUTSIDE_NORMAL:'Exception / outside normal operating budget'};
export const validPaymentBucket=(value:unknown):value is PaymentBucket=>paymentBuckets.includes(value as PaymentBucket);
export const fixedBudgetBucket=(value:unknown):value is FixedBudgetBucket=>value==='HOSTEL_OPERATING'||value==='BAR_FIXED';
export type PaymentBudget={id:string;propertyId:string;period:string;bucket:FixedBudgetBucket;amount:number;revision:number;history:{requestId?:string;beforeAmount?:number|null;amount:number;reason:string;at:string;actor:PaymentActor}[]};
export type BudgetPosition={
 propertyId:string;period:string;bucket:PaymentBucket;category?:ExpenseCategory;currency:'MXN';
 budgetId:string|null;budgetRevision:number|null;budget:number|null;actual:number;committed:number;request:number;remainingBefore:number|null;projected:number;remainingAfter:number|null;overage:number|null;
 result:'WITHIN_BUDGET'|'OVER_BUDGET'|'NO_BUDGET_DEFINED'|'INCOMPLETE_HISTORY'|'DYNAMIC_COST'|'OUTSIDE_NORMAL';incompletePaymentIds:string[];
};
export type PaymentAllocation={propertyId:string;period:string;bucket:PaymentBucket;category:ExpenseCategory;currency:'MXN'};
export type PaymentApproval={at:string;actor:PaymentActor;policyVersion:string;allocation?:PaymentAllocation;position?:BudgetPosition;legacyAllocationReason?:string;exception?:{reason:string;authority:'OWNER'}};
export const validBudgetPeriod=(period:unknown):period is string=>typeof period==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period);
export const sameExpenseCategory=(a:ExpenseCategory|undefined,b:ExpenseCategory|undefined)=>Boolean(a&&b&&a.level1===b.level1&&a.level2===b.level2&&a.level3===b.level3);
export const validMoney=(value:unknown,zero=false):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=(zero?0:0.01)&&Number.isSafeInteger(Math.round(value*100))&&Math.abs(value*100-Math.round(value*100))<0.00001;
export const paymentBelongsTo=(payment:PaymentRecord,propertyId:string,legacyPropertyId:string)=>(payment.propertyId||legacyPropertyId)===propertyId;
export const defaultAllocationMonth=(payment:PaymentRecord)=>payment.approval?.allocation?.period||payment.approval?.position?.period||payment.allocationMonth||payment.due.slice(0,7);
export const requiresOwnerException=(position:BudgetPosition)=>!['WITHIN_BUDGET','DYNAMIC_COST'].includes(position.result);
export function bucketClassificationError(category:ExpenseCategory,bucket:PaymentBucket):string|null{
 if(category.level1==='Capital Expenditures'&&bucket!=='OUTSIDE_NORMAL')return 'CAPEX belongs outside the normal operating budgets.';
 if(category.level2==='Bar'&&['Beer','Liquor'].includes(category.level3)&&bucket!=='BAR_ALCOHOL_DYNAMIC')return 'Alcohol purchasing belongs to BAR_ALCOHOL_DYNAMIC, outside Bar Fixed.';
 return null;
}
function calculatePosition(payments:PaymentRecord[],budgets:PaymentBudget[],propertyId:string,period:string,bucket:PaymentBucket,legacyPropertyId:string,requestAmount=0,excludedId?:string,category?:ExpenseCategory):BudgetPosition{
 if(!validBudgetPeriod(period)||!validPaymentBucket(bucket)||!validMoney(requestAmount,true))throw new Error('A valid bucket, month and request amount are required.');
 const matches=budgets.filter(b=>b.propertyId===propertyId&&b.period===period&&b.bucket===bucket);
 if(matches.length>1)throw new Error('Conflicting canonical budgets. Budget comparison is unavailable.');
 const budget=fixedBudgetBucket(bucket)?matches[0]:undefined;
 if(budget&&(!validMoney(budget.amount,true)||!Number.isInteger(budget.revision)||budget.revision<1))throw new Error('Canonical budget is invalid. Budget comparison is unavailable.');
 let actual=0,committed=0;const incompletePaymentIds:string[]=[];
 for(const payment of payments){
  if(payment.id===excludedId||!paymentBelongsTo(payment,propertyId,legacyPropertyId)||!['APPROVED','SCHEDULED','PAID','VERIFIED'].includes(payment.status))continue;
  // Only explicit frozen allocation consumes budget. Never infer legacy months
  // or buckets from due dates, paid dates, taxonomy or stock depletion.
  const allocation=payment.approval?.allocation??payment.approval?.position;
  if(!allocation||!validPaymentBucket(allocation.bucket)||!validBudgetPeriod(allocation.period)||allocation.propertyId!==propertyId){incompletePaymentIds.push(payment.id);continue;}
  if(allocation.bucket!==bucket||allocation.period!==period)continue;
  const paid=['PAID','VERIFIED'].includes(payment.status),amount=paid?(payment.paidAmount??payment.amount):payment.amount;
  if(!validMoney(amount)||!allocation.category){incompletePaymentIds.push(payment.id);continue;}
  if(paid)actual+=Math.round(amount*100);else committed+=Math.round(amount*100);
 }
 const requestCents=Math.round(requestAmount*100);
 if(!Number.isSafeInteger(actual)||!Number.isSafeInteger(committed)||!Number.isSafeInteger(actual+committed+requestCents))throw new Error('Budget totals exceed the supported currency range. Budget comparison is unavailable.');
 const projected=(actual+committed+requestCents)/100,amount=budget?.amount??null;
 const difference=(left:number,right:number)=>(Math.round(left*100)-Math.round(right*100))/100;
 return {propertyId,period,bucket,category:category?{...category}:undefined,currency:'MXN',budgetId:budget?.id??null,budgetRevision:budget?.revision??null,budget:amount,
  actual:actual/100,committed:committed/100,request:requestCents/100,projected,remainingBefore:amount===null?null:difference(amount,(actual+committed)/100),remainingAfter:amount===null?null:difference(amount,projected),overage:amount===null?null:Math.max(0,difference(projected,amount)),
  result:bucket==='BAR_ALCOHOL_DYNAMIC'?'DYNAMIC_COST':bucket==='OUTSIDE_NORMAL'?'OUTSIDE_NORMAL':amount===null?'NO_BUDGET_DEFINED':incompletePaymentIds.length?'INCOMPLETE_HISTORY':projected>amount?'OVER_BUDGET':'WITHIN_BUDGET',incompletePaymentIds};
}
export function paymentBudgetPosition(payments:PaymentRecord[],budgets:PaymentBudget[],request:PaymentRecord,propertyId:string,period:string,legacyPropertyId:string):BudgetPosition{
 if(!request.category||!validMoney(request.amount)||!validPaymentBucket(request.budgetBucket))throw new Error('Classify the request with a valid category and budget bucket before approval.');
 const error=bucketClassificationError(request.category,request.budgetBucket);if(error)throw new Error(error);
 return calculatePosition(payments,budgets,propertyId,period,request.budgetBucket,legacyPropertyId,request.amount,request.id,request.category);
}
export function monthlyBudgetPosition(payments:PaymentRecord[],budgets:PaymentBudget[],propertyId:string,period:string,bucket:FixedBudgetBucket):BudgetPosition{
 return calculatePosition(payments,budgets,propertyId,period,bucket,propertyId);
}
