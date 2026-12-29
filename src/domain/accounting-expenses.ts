import {cashSources,type CashSource} from './cash-expense';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import type {ExpenseCategory} from './types';
import {activeBarPurchases,type BarPurchase} from './bar-purchases';
import type {DailyFinancialFact} from './financial';
import {financialCalendarDate} from './payment-reporting';
import {sameExpenseCategory,validMoney,validBudgetPeriod} from './payment-budget';

// The document revision can advance independently of a save. Keep the receipt
// identity stable across explicit retries, including drafts from older clients.
export type AccountingCommand={action?:unknown;operationId?:unknown;propertyId?:unknown;expectedRevision?:unknown;expenseId?:unknown;expectedRecordRevision?:unknown;values?:unknown;period?:unknown;reason?:unknown;completeness?:unknown;purchasePeriod?:unknown;barPurchaseId?:unknown;expectedPurchaseRevision?:unknown};
export const accountingIntent=(body:AccountingCommand)=>({action:body.action,expenseId:body.expenseId,values:body.values,period:body.period,reason:body.reason,completeness:body.completeness,...(body.purchasePeriod!==undefined?{purchasePeriod:body.purchasePeriod,barPurchaseId:body.barPurchaseId,expectedPurchaseRevision:body.expectedPurchaseRevision}:{})});

export const accountingTreatments={UNCLASSIFIED:'Awaiting P&L treatment',PNL_COST:'P&L cost',CAPITAL:'Capital asset',INVENTORY:'Inventory purchase',PRINCIPAL:'Loan principal',TAX_LIABILITY:'Tax liability',OTHER_NON_PNL:'Other non-P&L'} as const;
export type AccountingTreatment=keyof typeof accountingTreatments;
export type ExpenseActor={id:string;name:string};
export const paidFromAccounts={BBVA:'BBVA',LITTLE:'Little',CASH:'Cash'} as const;
export type PaidFromAccount=keyof typeof paidFromAccounts;
export const expenseBusinesses={HOSTEL:'Hostel',BAR:'Bar'} as const;
export type ExpenseBusiness=keyof typeof expenseBusinesses;
export type ExpenseValues={expenseDate:string;category:ExpenseCategory;amount:number;currency:string;description:string;supplier:string;reference:string;paid:boolean|null;paymentDate:string|null;paymentRequestId:string|null;barPurchaseId:string|null;treatment:AccountingTreatment;paidFromAccount?:PaidFromAccount|null;cashSource?:CashSource;receiptPath?:string};
export type ExpenseRecord=ExpenseValues&{id:string;propertyId:string;revision:number;/** Last report-relevant revision; internal account-only edits still advance the normal CAS revision. */reportingRevision?:number;createdAt:string;voided?:{at:string;actor:ExpenseActor;reason:string;operationId:string};history:Array<{operationId:string;at:string;actor:ExpenseActor;reason:string;action?:'VOID';before:ExpenseValues|null;after:ExpenseValues}>};
export type ExpenseRow=Omit<ExpenseValues,'category'>&{category:ExpenseCategory|null;id:string;revision:number;source:'ACCOUNTING'|'BAR_PURCHASE';classificationId:string|null;purchaseHistory?:BarPurchase['history']};
export type IncomeDay={date:string;amount:number|null;revision:number|null;confirmedAt:string|null};
export type ExpenseSummary={period:string;currency:string;rows:ExpenseRow[];recordedTotal:number;pnlCosts:number;nonPnlTotal:number;unclassifiedTotal:number;unclassifiedCount:number;categories:Array<{category:ExpenseCategory|null;amount:number}>;income:{amount:number|null;observedAmount:number|null;availableDays:number;requiredDays:number;days:IncomeDay[];basis:string};provisionalResult:number|null;basis:string;qualifications:string[]};
export type BusinessIncomeDay={date:string;hostel:number|null;bar:number|null};
export type BusinessPnl=Record<ExpenseBusiness,{recordedTotal:number;pnlCosts:number;nonPnlTotal:number;unclassifiedTotal:number;unclassifiedCount:number;income:number|null;observedIncome:number|null;availableDays:number;requiredDays:number;provisionalResult:number|null}>;
export type MonthReport={id:string;version:number;status:'PROVISIONAL'|'CLOSED';generatedAt:string;actor:ExpenseActor;operationId:string;reason:string;summary:ExpenseSummary;sourceKey:string;businessPnl?:BusinessPnl;businessSourceKey?:string;completeness?:{income:true;expenses:true;inventoryAndOtherCosts:true};previousVersion:number|null};
export type ExpenseLedger={schemaVersion:1;propertyId:string;expenses:ExpenseRecord[];removedExpenses?:ExpenseRecord[];reports:Record<string,MonthReport[]>;operations:Array<{id:string;intent:string;actorId:string;recordId:string;at:string;outcome?:'CANCELLED';actorName?:string;period?:string;currency?:string}>};
export const emptyExpenseLedger=(propertyId:string):ExpenseLedger=>({schemaVersion:1,propertyId,expenses:[],reports:{},operations:[]});
export class ExpenseError extends Error{constructor(message:string,public status=400){super(message);}}
export function accountingDate(value:unknown):value is string{return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&financialCalendarDate(value)===value;}
export function accountingPeriod(value:unknown):value is string{return validBudgetPeriod(value)&&Number(value.slice(0,4))>=1900;}
export function monthDates(period:string,today=financialCalendarDate(new Date().toISOString())!){
 if(!accountingPeriod(period)||period>today.slice(0,7))throw new ExpenseError('Choose a current or past reporting month.');
 const end=new Date(Date.UTC(Number(period.slice(0,4)),Number(period.slice(5,7)),0)).toISOString().slice(0,10),last=end<today?end:today;
 return Array.from({length:Number(last.slice(8,10))},(_,i)=>`${period}-${String(i+1).padStart(2,'0')}`);
}
export function previousAccountingMonth(at=new Date()){
 const date=financialCalendarDate(at.toISOString())!,first=new Date(date.slice(0,7)+'-01T12:00:00Z');first.setUTCDate(0);return first.toISOString().slice(0,7);
}
const text=(v:unknown,label:string,required=false)=>{if(typeof v!=='string'||v.length>2000||required&&!v.trim())throw new ExpenseError(`${label} is required or invalid.`);return v.trim();};
export function expenseValues(input:Record<string,unknown>,today=financialCalendarDate(new Date().toISOString())!):ExpenseValues{
 if(Object.keys(input).some(k=>!['expenseDate','category','amount','currency','description','supplier','reference','paid','paymentDate','paymentRequestId','barPurchaseId','treatment','paidFromAccount','cashSource','receiptPath'].includes(k)))throw new ExpenseError('Unsupported expense fields. Nothing saved.');
 if(!accountingDate(input.expenseDate)||!accountingPeriod(input.expenseDate.slice(0,7))||input.expenseDate>today)throw new ExpenseError('Enter a valid actual expense date from 1900 onward, including past entries, not a future date.');
 const category=expenseTaxonomy.find(c=>sameExpenseCategory(c,input.category as ExpenseCategory));if(!category)throw new ExpenseError('Choose the existing expense category, subcategory and type.');
 if(!validMoney(input.amount))throw new ExpenseError('Enter a positive amount with at most two decimals.');
 if(typeof input.currency!=='string'||!['MXN','USD','EUR','GBP','CAD'].includes(input.currency))throw new ExpenseError('Choose a supported currency. No exchange rate is inferred.');
 if(input.paid!==null&&typeof input.paid!=='boolean')throw new ExpenseError('Choose paid, unpaid or not recorded.');
 if(input.paymentDate!==null&&(!input.paid||!accountingDate(input.paymentDate)||input.paymentDate>today))throw new ExpenseError('Enter a valid past payment date only for a paid expense.');
 if(input.paidFromAccount!==undefined&&input.paidFromAccount!==null&&(typeof input.paidFromAccount!=='string'||!Object.hasOwn(paidFromAccounts,input.paidFromAccount)||input.paid!==true||input.barPurchaseId!==null))throw new ExpenseError('Choose BBVA, Little, Cash or unassigned for a paid manual expense.');
 if(input.cashSource!==undefined&&(typeof input.cashSource!=='string'||!Object.hasOwn(cashSources,input.cashSource)||input.paidFromAccount!=='CASH'||input.currency!=='MXN'))throw new ExpenseError('Choose a valid cash source for an MXN cash expense.');
 if(input.receiptPath!==undefined&&(typeof input.receiptPath!=='string'||!/^\d{4}-\d{2}-\d{2}\/cash-expense-[a-f0-9]{64}\/[a-f0-9]{64}-receipt\.jpg$/.test(input.receiptPath)))throw new ExpenseError('Invalid receipt attachment.');
 if(!Object.hasOwn(accountingTreatments,String(input.treatment)))throw new ExpenseError('Choose an explicit Accounting report treatment.');
 const link=(v:unknown)=>v===null?null:text(v,'Linked record',true);
 return{...(input.cashSource?{cashSource:input.cashSource as CashSource}:{}),...(input.receiptPath?{receiptPath:input.receiptPath as string}:{}),expenseDate:input.expenseDate,category:{...category},amount:input.amount,currency:input.currency,description:text(input.description,'Description',true),supplier:text(input.supplier??'','Supplier'),reference:text(input.reference??'','Reference'),paid:input.paid,paymentDate:input.paymentDate as string|null,paymentRequestId:link(input.paymentRequestId),barPurchaseId:link(input.barPurchaseId),treatment:input.treatment as AccountingTreatment,...(input.paidFromAccount!==undefined?{paidFromAccount:input.paidFromAccount as PaidFromAccount|null}:{})};
}
/** Display grouping only: shared costs stay under Hostel; canonical Bar purchases stay under Bar. */
export function expenseBusiness(row:{barPurchaseId?:string|null;category:ExpenseCategory|null}):ExpenseBusiness{
 if(row.barPurchaseId)return 'BAR';
 return row.category?.level2==='Bar'||row.category?.level3==='Bar Staff Wages'?'BAR':'HOSTEL';
}
export function summarizeBusinessPnl(rows:ExpenseRow[],currency:string,days:BusinessIncomeDay[]):BusinessPnl{
 const group=(business:ExpenseBusiness)=>{
  const selected=rows.filter(r=>r.currency===currency&&expenseBusiness(r)===business),pnl=selected.filter(r=>r.treatment==='PNL_COST'),unknown=selected.filter(r=>r.treatment==='UNCLASSIFIED');
  const amounts=days.map(d=>currency==='MXN'?(business==='HOSTEL'?d.hostel:d.bar):null),available=amounts.filter((n):n is number=>n!==null),income=amounts.length&&available.length===amounts.length?sum(available.map(amount=>({amount}))):null;
  return{recordedTotal:sum(selected),pnlCosts:sum(pnl),nonPnlTotal:sum(selected.filter(r=>!['PNL_COST','UNCLASSIFIED'].includes(r.treatment))),unclassifiedTotal:sum(unknown),unclassifiedCount:unknown.length,income,observedIncome:available.length?sum(available.map(amount=>({amount}))):null,availableDays:available.length,requiredDays:days.length,provisionalResult:income===null||unknown.length?null:Math.round((income-sum(pnl))*100)/100};
 };
 return{HOSTEL:group('HOSTEL'),BAR:group('BAR')};
}
const sum=(rows:Array<{amount:number}>)=>{const n=rows.reduce((a,r)=>a+Math.round(r.amount*100),0);if(!Number.isSafeInteger(n))throw new ExpenseError('Recorded total exceeds the supported currency range.',409);return n/100;};
export function expenseRows(expenses:ExpenseRecord[],purchases:BarPurchase[],propertyId:string,period:string):ExpenseRow[]{
 const rows:ExpenseRow[]=expenses.filter(e=>!e.voided&&e.propertyId===propertyId&&e.expenseDate.startsWith(period)&&!e.barPurchaseId).map(({history,propertyId,reportingRevision,...e})=>({...e,source:'ACCOUNTING',classificationId:e.id}));
 for(const purchase of activeBarPurchases(purchases)){
  if(!purchase.purchaseDate.startsWith(period)||purchase.currency!=='MXN'||!validMoney(purchase.amount))throw new ExpenseError('Canonical Bar purchase identity/amount is inconsistent.',503);
  const matches=expenses.filter(e=>!e.voided&&e.propertyId===propertyId&&e.barPurchaseId===purchase.id);if(matches.length>1)throw new ExpenseError('Duplicate Bar purchase classification.',409);
  const e=matches[0];if(e&&(e.amount!==purchase.amount||e.expenseDate!==purchase.purchaseDate||e.currency!==purchase.currency))throw new ExpenseError('Bar source differs from its saved Accounting classification.',409);
  rows.push({id:purchase.id,revision:e?.revision??0,source:'BAR_PURCHASE',classificationId:e?.id??null,purchaseHistory:purchase.history??[],expenseDate:purchase.purchaseDate,category:e?.category??null,amount:purchase.amount,currency:purchase.currency,description:purchase.description||e?.description||'Recorded Bar purchase · category and treatment await Accounting',supplier:e?.supplier||purchase.supplier.name||'',reference:e?.reference||purchase.invoiceReference||'',paid:e?.paid??null,paymentDate:e?.paymentDate??null,paymentRequestId:e?.paymentRequestId??null,barPurchaseId:purchase.id,treatment:e?.treatment??'UNCLASSIFIED'});
 }
 if(expenses.some(e=>!e.voided&&e.propertyId===propertyId&&e.expenseDate.startsWith(period)&&e.barPurchaseId&&!activeBarPurchases(purchases).some(p=>p.id===e.barPurchaseId)))throw new ExpenseError('Linked canonical Bar purchase is unavailable. Totals withheld.',503);
 return rows.sort((a,b)=>b.expenseDate.localeCompare(a.expenseDate)||a.id.localeCompare(b.id));
}
export function incomeDay(fact:DailyFinancialFact|null,date:string,propertyId:string,revision:number|null,confirmedAt:string|null,now=new Date()):IncomeDay{
 const today=financialCalendarDate(now.toISOString())!,time=Date.parse(confirmedAt||''),original=Date.parse(fact?.asOf||''),dayEnd=Date.parse(date+'T00:00:00-06:00')+86_400_000;
 const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
 const compatible=fact?.property.id===propertyId&&fact.date===date&&fact.currency==='MXN'&&fact.completeness==='COMPLETE'&&fact.sources.cloudbeds.status==='LIVE'&&fact.sources.parrot.status==='LIVE'&&finite(fact.revenue.roomRevenue)&&finite(fact.revenue.barRevenue)&&finite(fact.revenue.houseRevenue)&&Math.round((fact.revenue.roomRevenue+fact.revenue.barRevenue)*100)===Math.round(fact.revenue.houseRevenue*100)&&Number.isFinite(time)&&Number.isFinite(original)&&original<=time&&time<=now.getTime()&&(date===today?fact.sources.parrot.basis==='LIVE_INTRADAY'&&(!fact.sources.parrot.sourceState||fact.sources.parrot.sourceState==='LIVE')&&now.getTime()-original<=300_000:fact.sources.parrot.basis==='CLOSED_DAY_ARCHIVE'&&(!fact.sources.parrot.sourceState||fact.sources.parrot.sourceState==='CLOSED')&&original>=dayEnd);
 return{date,amount:compatible?fact!.revenue.houseRevenue:null,revision,confirmedAt};
}
export function summarizeExpenses(rows:ExpenseRow[],period:string,currency:string,days:IncomeDay[]):ExpenseSummary{
 const eligible=rows.filter(e=>e.currency===currency),pnl=eligible.filter(e=>e.treatment==='PNL_COST'),unknown=eligible.filter(e=>e.treatment==='UNCLASSIFIED'),nonPnl=eligible.filter(e=>!['PNL_COST','UNCLASSIFIED'].includes(e.treatment));
 const currencyDays=currency==='MXN'?days:days.map(d=>({...d,amount:null}));
 const complete=currencyDays.length>0&&currencyDays.every(d=>d.amount!==null),available=currencyDays.filter((d):d is IncomeDay&{amount:number}=>d.amount!==null),income=complete?sum(available):null,observed=available.length?sum(available):null;
 const categories=new Map<string,{category:ExpenseCategory|null;amount:number}>();for(const r of eligible){const k=JSON.stringify(r.category),old=categories.get(k);categories.set(k,{category:r.category,amount:((old?Math.round(old.amount*100):0)+Math.round(r.amount*100))/100});}
 return{period,currency,rows:eligible,recordedTotal:sum(eligible),pnlCosts:sum(pnl),nonPnlTotal:sum(nonPnl),unclassifiedTotal:sum(unknown),unclassifiedCount:unknown.length,categories:[...categories.values()],income:{amount:income,observedAmount:observed,availableDays:available.length,requiredDays:days.length,days:currencyDays,basis:'Cloudbeds payments less refunds by collection date in Mexico City + verified Parrot finished-order net sales. Today is intraday, never a closed day.'},provisionalResult:income===null||unknown.length?null:Math.round((income-sum(pnl))*100)/100,basis:'Actual expense date in America/Mexico_City, independent of payment date. Explicit Accounting classification; no automatic recognition from payments or orders.',qualifications:['Recorded expenses only; completeness is not inferred from an empty ledger.','Inventory purchases are not COGS. No valuation, depreciation, tax or FX calculation is inferred.','Result excludes unentered costs and income outside the displayed source basis until Accounting confirms completeness.',...(currency!=='MXN'?['Income/result unavailable in this currency; no FX rate is applied.']:[]),...(!complete?['Missing, provisional or stale income days remain unknown.']:[])]};
}
