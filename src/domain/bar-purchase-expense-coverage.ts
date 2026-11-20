import type {ExpenseRecord} from './accounting-expenses';
import type {PurchasingFact,PurchaseExpenseCoverage} from './bar-alcohol-purchasing';
import {activeBarPurchases,barMoney,type BarPurchase} from './bar-purchases';

/** Read-only reconciliation. An expense date/category is not a verified alcohol purchase date/content.
 * Only explicit source links reconcile records; equal dates, amounts or descriptions never do. */
export function purchaseExpenseCoverage(fact:PurchasingFact,purchases:BarPurchase[],expenses:ExpenseRecord[]|null,state:PurchaseExpenseCoverage['state']='AVAILABLE'):PurchasingFact{
 const unavailable:PurchaseExpenseCoverage={state:state==='RESTRICTED'?'RESTRICTED':'UNAVAILABLE',amount:null,count:null,linkedCount:null,unresolvedLinks:null,pendingCount:null,otherCurrencies:null};
 let coverage=unavailable;
 if(state==='AVAILABLE'&&expenses){
  const active=activeBarPurchases(purchases),ids=new Set(active.map(p=>p.id));
  if(ids.size!==active.length||active.some(p=>p.currency!=='MXN'||!p.purchaseDate.startsWith(fact.period+'-')||!Number.isFinite(p.amount)||p.amount<0))return{...fact,amount:null,status:'UNAVAILABLE',expenseCoverage:unavailable,reason:'Saved purchase identity/date/currency is inconsistent. Totals withheld; original records preserved.'};
  const rows=expenses.filter(e=>!e.voided&&e.expenseDate.startsWith(fact.period+'-')&&e.category.level1==='Operations'&&e.category.level2==='Bar'&&['Beer','Liquor'].includes(e.category.level3));
  if(new Set(rows.map(e=>e.id)).size===rows.length&&rows.every(e=>Number.isFinite(e.amount)&&e.amount>=0)){
   const mxn=rows.filter(e=>e.currency==='MXN'),unlinked=mxn.filter(e=>!e.barPurchaseId&&e.paid===true);
   const amount=barMoney(unlinked.reduce((sum,e)=>sum+e.amount,0));
   if(Number.isSafeInteger(Math.round(amount*100)))coverage={state:'AVAILABLE',amount,count:unlinked.length,linkedCount:mxn.filter(e=>e.barPurchaseId&&ids.has(e.barPurchaseId)).length,unresolvedLinks:mxn.filter(e=>e.barPurchaseId&&!ids.has(e.barPurchaseId)).length,pendingCount:mxn.filter(e=>!e.barPurchaseId&&e.paid!==true).length,otherCurrencies:rows.length-mxn.length};
  }
 }
 // A zero in the separate ledger is not evidence of zero purchasing when expense coverage differs or is unknown.
 const withholdZero=fact.amount===0&&(coverage.state!=='AVAILABLE'||Boolean(coverage.count||coverage.unresolvedLinks||coverage.pendingCount||coverage.otherCurrencies));
 return{...fact,...(withholdZero?{amount:null,status:'UNAVAILABLE' as const}:{}),expenseCoverage:coverage,reason:fact.reason+' Expenses are shown separately on their saved expense-date basis, never added to purchase-date totals. Explicitly linked expenses are already represented by their purchase; unresolved links, unpaid/unknown payment states and other currencies are not added. Expense categories do not certify alcohol-only contents, goods receipt, COGS or physical stock.'};
}
