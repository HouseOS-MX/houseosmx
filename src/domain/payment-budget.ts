import type {ExpenseCategory, PaymentRecord} from './types';
import type {PaymentActor} from './payment-governance';
import {financialCalendarDate} from './payment-reporting';

export type PaymentBudget = {
 id:string; propertyId:string; period:string; category:ExpenseCategory; amount:number;
 revision:number; history:{amount:number; reason:string; at:string; actor:PaymentActor}[];
};
export type BudgetPosition = {
 propertyId:string; period:string; category:ExpenseCategory; currency:'MXN';
 budgetId:string|null; budgetRevision:number|null; budget:number|null;
 actual:number; committed:number; request:number; remainingBefore:number|null;
 projected:number; remainingAfter:number|null; overage:number|null;
 result:'WITHIN_BUDGET'|'OVER_BUDGET'|'NO_BUDGET_DEFINED'|'INCOMPLETE_HISTORY';
 incompletePaymentIds:string[];
};
export type PaymentApproval = {
 at:string; actor:PaymentActor; policyVersion:string; position:BudgetPosition;
 exception?:{reason:string; authority:'OWNER'};
};
export const validBudgetPeriod=(period:unknown):period is string=>typeof period==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period);
export const sameExpenseCategory=(a:ExpenseCategory|undefined,b:ExpenseCategory|undefined)=>Boolean(a&&b&&a.level1===b.level1&&a.level2===b.level2&&a.level3===b.level3);
export const validMoney=(value:unknown,zero=false):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=(zero?0:0.01)&&Number.isSafeInteger(Math.round(value*100))&&Math.abs(value*100-Math.round(value*100))<0.00001;
export const paymentBelongsTo=(payment:PaymentRecord,propertyId:string,legacyPropertyId:string)=> (payment.propertyId||legacyPropertyId)===propertyId;

/** Budget allocation is frozen at approval. Settlement releases the commitment and
 * records actual against that same allocation; paid date is a separate cash fact.
 * Legacy records are never assigned an approval period by guessing from due dates. */
export function paymentBudgetPosition(payments:PaymentRecord[],budgets:PaymentBudget[],request:PaymentRecord,propertyId:string,period:string,legacyPropertyId:string):BudgetPosition{
 if(!validBudgetPeriod(period)||!request.category||!validMoney(request.amount))throw new Error('A valid category, month and request amount are required.');
 const matches=budgets.filter(b=>b.propertyId===propertyId&&b.period===period&&sameExpenseCategory(b.category,request.category));
 if(matches.length>1)throw new Error('Conflicting canonical budgets. Approval is unavailable.');
 const budget=matches[0];
 if(budget&&(!validMoney(budget.amount,true)||!Number.isInteger(budget.revision)||budget.revision<1))throw new Error('Canonical budget is invalid. Approval is unavailable.');
 let actual=0,committed=0;const incompletePaymentIds:string[]=[];
 for(const payment of payments){
  if(payment.id===request.id||!paymentBelongsTo(payment,propertyId,legacyPropertyId))continue;
  if(!['APPROVED','SCHEDULED','PAID','VERIFIED'].includes(payment.status))continue;
  if(payment.category&&!sameExpenseCategory(payment.category,request.category))continue;
  const paid=['PAID','VERIFIED'].includes(payment.status);
  const allocation=payment.approval?.position;
  const month=allocation?.period||(paid?financialCalendarDate(payment.paidAt||'')?.slice(0,7):undefined);
  if(month&&month!==period)continue;
  const amount=paid?(payment.paidAmount??payment.amount):payment.amount;
  if(!payment.category||!month||!validMoney(amount)||!validBudgetPeriod(month)|| (allocation&&(!sameExpenseCategory(allocation.category,payment.category)||allocation.propertyId!==propertyId))){incompletePaymentIds.push(payment.id);continue;}
  if(paid)actual+=Math.round(amount*100);else committed+=Math.round(amount*100);
 }
 if(!Number.isSafeInteger(actual)||!Number.isSafeInteger(committed)||!Number.isSafeInteger(actual+committed+Math.round(request.amount*100)))throw new Error('Budget totals exceed the supported currency range. Approval is unavailable.');
 actual/=100;committed/=100;
 const requestAmount=Math.round(request.amount*100)/100,projected=(Math.round(actual*100)+Math.round(committed*100)+Math.round(requestAmount*100))/100;
 const amount=budget?.amount??null;
 const difference=(left:number,right:number)=>(Math.round(left*100)-Math.round(right*100))/100;
 return {propertyId,period,category:{...request.category},currency:'MXN',budgetId:budget?.id??null,budgetRevision:budget?.revision??null,budget:amount,
  actual,committed,request:requestAmount,remainingBefore:amount===null?null:difference(amount,actual+committed),projected,
  remainingAfter:amount===null?null:difference(amount,projected),overage:amount===null?null:Math.max(0,difference(projected,amount)),
  result:incompletePaymentIds.length?'INCOMPLETE_HISTORY':amount===null?'NO_BUDGET_DEFINED':projected>amount?'OVER_BUDGET':'WITHIN_BUDGET',incompletePaymentIds};
}
