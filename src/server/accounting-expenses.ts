import {canEnterDeskCash,deskCashProperty,deskCategory,deskPurchaseTypes} from '@/domain/desk-cash';
import {cashAmountError,sameCashPurchase} from '@/domain/cash-expense';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {getSharedDocument,getSharedDocumentsRaw,readSharedDocumentFields,saveSharedDocument,commitAccountingDocuments} from './house-store';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {financialCalendarDate} from '@/domain/payment-reporting';
import {accountingPeriod,emptyExpenseLedger,ExpenseError,expenseValues,expenseRows,monthDates,previousAccountingMonth,summarizeExpenses,summarizeBusinessPnl,type ExpenseActor,type ExpenseLedger,type ExpenseRecord,type ExpenseValues,type ExpenseSummary,type MonthReport} from '@/domain/accounting-expenses';
import {accountingIncomeScopes,readAccountingIncome} from './accounting-income';
import {activeBarPurchases,emptyBarPurchaseLedger,type BarPurchase,type BarPurchaseLedger} from '@/domain/bar-purchases';
import type {AccountingWrite} from './accounting-transaction';
import type {PaymentRecord} from '@/domain/types';
import {purchaseExpenseCoverage} from '@/domain/bar-purchase-expense-coverage';
import type {PurchasingFact} from '@/domain/bar-alcohol-purchasing';

export const ACCOUNTING_PROPERTY=deskCashProperty;
const scope=`accounting-expenses:${ACCOUNTING_PROPERTY}`;
const fingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** Account selection is internal metadata, not a report input. Keep existing report keys compatible. */
function reportSummary(summary:ExpenseSummary,expenses:ExpenseRecord[]):ExpenseSummary{
 return{...summary,rows:summary.rows.map(({paidFromAccount,cashSource,receiptPath,...row})=>({...row,revision:expenses.find(e=>e.id===row.classificationId)?.reportingRevision??row.revision}))};
}
const intentHash=(body:Command)=>fingerprint({action:body.action,expenseId:body.expenseId,values:body.values,period:body.period,reason:body.reason,completeness:body.completeness,...(body.purchasePeriod!==undefined?{purchasePeriod:body.purchasePeriod,barPurchaseId:body.barPurchaseId,expectedPurchaseRevision:body.expectedPurchaseRevision}:{})});
export const ACCOUNTING_LEDGER_MAX_BYTES=2*1024*1024;
export function accountingAccess(profile:AccessProfile,propertyId:string){if(propertyId!==ACCOUNTING_PROPERTY||!hasPropertyAccess(profile,propertyId)||!hasPermission(profile,'MONEY_CONTROL'))throw new ExpenseError('Money Control and matching property access are required.',403);}
export const accountingIncomeAccess=(profile:AccessProfile)=>hasPermission(profile,'FINANCIAL_HISTORY')||hasPermission(profile,'OWNER_FINANCIAL_PULSE');
async function ledger(){
 const document=await getSharedDocument(scope),state=document?.state===undefined?undefined:structuredClone(document.state) as ExpenseLedger;
 if(state&&(state.schemaVersion!==1||state.propertyId!==ACCOUNTING_PROPERTY||!Array.isArray(state.expenses)||!Array.isArray(state.operations)||!state.reports||typeof state.reports!=='object'||state.expenses.some(e=>e.propertyId!==ACCOUNTING_PROPERTY||!Array.isArray(e.history)||(!Number.isSafeInteger(e.revision)||e.reportingRevision!==undefined&&(!Number.isSafeInteger(e.reportingRevision)||e.reportingRevision<1||e.reportingRevision>e.revision)))))throw new ExpenseError('Saved Accounting ledger is unreadable. History has been preserved.',503);
 if(state){try{if(state.removedExpenses!==undefined&&!Array.isArray(state.removedExpenses))throw Error();for(const e of [...state.expenses,...(state.removedExpenses??[])])expenseValues(Object.fromEntries(['expenseDate','category','amount','currency','description','supplier','reference','paid','paymentDate','paymentRequestId','barPurchaseId','treatment','paidFromAccount','cashSource','receiptPath'].map(k=>[k,e[k as keyof ExpenseValues]])));if(new Set(state.expenses.map(e=>e.id)).size!==state.expenses.length)throw Error();}catch{throw new ExpenseError('Saved expense values are inconsistent. Totals withheld; history preserved.',503);}}
 return{document,state:state??emptyExpenseLedger(ACCOUNTING_PROPERTY)};
}
type PurchaseView={propertyId:string;purchaseMonth:string;purchases:BarPurchase[];purchaseFact:PurchasingFact;currentPurchaseFact?:PurchasingFact;currentPurchaseState?:{purchaseMonth:string;purchases:BarPurchase[];purchaseFact:PurchasingFact}};
/** One existing saved-ledger read, only under Money Control. Never return raw Expense records via Bar APIs.
 * A supporting read failure qualifies coverage and cannot invalidate a durable purchase acknowledgement. */
export async function withPurchaseExpenseCoverage<T extends PurchaseView>(view:T,profile:AccessProfile):Promise<T>{
 let expenses:ExpenseRecord[]|null=null,coverage:'AVAILABLE'|'UNAVAILABLE'|'RESTRICTED'='RESTRICTED';
 if(view.propertyId===ACCOUNTING_PROPERTY&&hasPropertyAccess(profile,view.propertyId)&&hasPermission(profile,'MONEY_CONTROL')){
  try{accountingAccess(profile,view.propertyId);const saved=await ledger();if(saved.document){expenses=saved.state.expenses;coverage='AVAILABLE';}else coverage='UNAVAILABLE';}catch{coverage='UNAVAILABLE';}
 }
 const project=(fact:PurchasingFact,purchases:BarPurchase[])=>purchaseExpenseCoverage(fact,purchases,expenses,coverage);
 const purchaseFact=project(view.purchaseFact,view.purchases),current=view.currentPurchaseState;
 const currentPurchaseState=current?{...current,purchaseFact:project(current.purchaseFact,current.purchases)}:undefined;
 return{...view,purchaseFact,...(currentPurchaseState?{currentPurchaseState}:{}),...(view.currentPurchaseFact?{currentPurchaseFact:currentPurchaseState?.purchaseFact??purchaseFact}:{})};
}
async function sources(period:string,includeIncome:boolean){
 const dates=monthDates(period),purchaseScope=`bar-purchases:${ACCOUNTING_PROPERTY}:${period}`;
 const docs=await getSharedDocumentsRaw([purchaseScope,...(includeIncome?accountingIncomeScopes(dates,ACCOUNTING_PROPERTY):[])]);
 const bar=docs.get(purchaseScope),purchases=bar?.state as BarPurchaseLedger|undefined;
 if(purchases&&(purchases.schemaVersion!==1||purchases.period!==period||purchases.currency!=='MXN'||!Array.isArray(purchases.purchases)||new Set(purchases.purchases.map(p=>p.id)).size!==purchases.purchases.length))throw new ExpenseError('Saved Bar purchase source is unavailable. Totals withheld.',503);
 const result=includeIncome?await readAccountingIncome(dates,docs,ACCOUNTING_PROPERTY):{income:dates.map(date=>({date,amount:null,revision:null,confirmedAt:null})),businessIncome:dates.map(date=>({date,hostel:null,bar:null})),evidence:null};
 if(purchases?.removedPurchases!==undefined&&!Array.isArray(purchases.removedPurchases))throw new ExpenseError('Saved purchase history is unavailable.',503);
 return{purchases:purchases?.purchases??[],removedPurchases:purchases?.removedPurchases??[],...result,barRevision:bar?.revision??0};
}
export async function readAccounting(period:string,currency:string,profile:AccessProfile,actorId:string){
 accountingAccess(profile,ACCOUNTING_PROPERTY);if(!accountingPeriod(period)||!['MXN','USD','EUR','GBP','CAD'].includes(currency))throw new ExpenseError('Choose a valid month and currency.');
 const [{document,state},source,payments]=await Promise.all([ledger(),sources(period,accountingIncomeAccess(profile)),readSharedDocumentFields('house',['payments'])]);
 const summary=summarizeExpenses(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),period,currency,source.income),history=state.reports[period]??[],current=history.at(-1)??null;
 const exportMetadata:{canExport?:boolean;exportSnapshot?:string}={canExport:hasPermission(profile,'FINANCIAL_EXPORT'),exportSnapshot:hasPermission(profile,'FINANCIAL_EXPORT')?fingerprint({actorId,propertyId:ACCOUNTING_PROPERTY,period,currency,revision:document?.revision??0,purchaseRevision:source.barRevision,summary,income:source.evidence,reportVersion:current?.version,reportStatus:current?.status}):undefined};
 return{ok:true,...exportMetadata,storage:{bytes:Buffer.byteLength(JSON.stringify(state)),limitBytes:ACCOUNTING_LEDGER_MAX_BYTES,reviewAtBytes:ACCOUNTING_LEDGER_MAX_BYTES/2},propertyId:ACCOUNTING_PROPERTY,actorId,revision:document?.revision??0,purchaseRevision:source.barRevision,removedExpenses:(state.removedExpenses??[]).filter(e=>!e.barPurchaseId&&e.expenseDate.startsWith(period)),removedPurchases:source.removedPurchases,period,currency,summary,businessPnl:summarizeBusinessPnl(summary.rows,currency,source.businessIncome),report:accountingIncomeAccess(profile)?current:current?{id:current.id,version:current.version,status:current.status,generatedAt:current.generatedAt}:null,reportHistory:history.map(r=>({id:r.id,version:r.version,status:r.status,generatedAt:r.generatedAt,actor:r.actor,reason:r.reason})),reportOutdated:current?current.sourceKey!==fingerprint(reportSummary(summarizeExpenses(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),period,'MXN',source.income),state.expenses))||!!current.businessSourceKey&&current.businessSourceKey!==fingerprint(summarizeBusinessPnl(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),'MXN',source.businessIncome)):false,incomeEvidence:currency==='MXN'?source.evidence:null,incomeAllowed:accountingIncomeAccess(profile),payments:((payments?.state as {payments?:PaymentRecord[]})?.payments??[]).filter(p=>(p.propertyId||ACCOUNTING_PROPERTY)===ACCOUNTING_PROPERTY).map(p=>({id:p.id,vendor:p.vendor,purpose:p.purpose,amount:p.amount,status:p.status})),currencies:[...new Set(['MXN',...state.expenses.filter(e=>e.expenseDate.startsWith(period)).map(e=>e.currency)])]};
}
export async function accountingHistory(profile:AccessProfile,expenseId:string|null,period:string|null,version:number|null){
 accountingAccess(profile,ACCOUNTING_PROPERTY);const {state}=await ledger();
 if(expenseId){const record=[...state.expenses,...(state.removedExpenses??[])].find(e=>e.id===expenseId);if(!record)throw new ExpenseError('Expense not found.',404);return{ok:true,record};}
 if(!accountingIncomeAccess(profile))throw new ExpenseError('Financial-report authority is required for saved P&L history.',403);
 if(!accountingPeriod(period)||!Number.isSafeInteger(version))throw new ExpenseError('A valid month and report version are required.');
 const report=state.reports[period]?.find(r=>r.version===version);if(!report)throw new ExpenseError('Report version not found.',404);return{ok:true,report};
}
type Command={action?:unknown;operationId?:unknown;propertyId?:unknown;expectedRevision?:unknown;expenseId?:unknown;expectedRecordRevision?:unknown;values?:unknown;period?:unknown;reason?:unknown;completeness?:unknown;purchasePeriod?:unknown;barPurchaseId?:unknown;expectedPurchaseRevision?:unknown};
/** Actor-bound saved receipt only; never applies an expense or refreshes a source. */
export async function accountingOperation(profile:AccessProfile,actorId:string,operationId:string){
 accountingAccess(profile,ACCOUNTING_PROPERTY);if(!/^[-A-Za-z0-9]{8,80}$/.test(operationId))throw new ExpenseError('A valid operation ID is required.');
 const {document,state}=await ledger(),op=state.operations.find(o=>o.id===operationId),revision=document?.revision??0;
 if(!op)return{ok:true as const,status:'NOT_FOUND' as const,operationId,revision};
 if(op.actorId!==actorId)throw new ExpenseError('That receipt belongs to another actor.',403);
 if(op.recordId.includes(':ACCOUNTING-')&&!accountingIncomeAccess(profile))throw new ExpenseError('Financial-report authority is required for this receipt.',403);
 const expense=state.expenses.find(e=>op.recordId.endsWith(':'+e.id));
 return{ok:true as const,status:op.outcome==='CANCELLED'?'CANCELLED' as const:'COMMITTED' as const,operationId,revision,recordId:op.recordId,period:op.period??expense?.expenseDate.slice(0,7)??op.recordId.slice(0,7),currency:op.currency??expense?.currency??'MXN'};
}
/** Explicit cancellation fences the same operation in the same CAS as normal saves.
 * If its original request wins, recover that result. If cancellation wins, no late
 * original request can commit or replay. No record/history is deleted. */
export async function reconcileAccounting(original:Command,expectedRevision:unknown,profile:AccessProfile,actor:ExpenseActor){
 accountingAccess(profile,String(original?.propertyId));
 if(!original||typeof original!=='object'||Array.isArray(original)||!['SAVE','DELETE','GENERATE','CLOSE','REOPEN'].includes(String(original.action))||typeof original.operationId!=='string'||!/^[-A-Za-z0-9]{8,80}$/.test(original.operationId)||!Number.isSafeInteger(original.expectedRevision)||Number(original.expectedRevision)<0||!Number.isSafeInteger(expectedRevision)||Buffer.byteLength(JSON.stringify(original))>16_384)throw new ExpenseError('The exact original save and a current reconciliation revision are required.');
 if(!['SAVE','DELETE'].includes(String(original.action))&&!accountingIncomeAccess(profile))throw new ExpenseError('Financial-report authority is required for this reconciliation.',403);
 const {document,state}=await ledger(),revision=document?.revision??0,prior=state.operations.find(o=>o.id===original.operationId),intent=intentHash(original);
 if(prior){if(prior.actorId!==actor.id||prior.intent!==intent)throw new ExpenseError('This receipt belongs to another actor or intent.',409);return accountingOperation(profile,actor.id,original.operationId);}
 if(revision!==expectedRevision)throw new ExpenseError('Accounting changed during reconciliation. Keep the retained save and check its receipt again.',409);
 state.operations=[...state.operations,{id:original.operationId,intent,actorId:actor.id,actorName:actor.name,recordId:`CANCELLED:${original.operationId}`,at:new Date().toISOString(),outcome:'CANCELLED'}];
 await persist(state,revision,actor.name,original.operationId);return accountingOperation(profile,actor.id,original.operationId);
}
const reportOpen=(state:ExpenseLedger,period:string)=>{if(state.reports[period]?.at(-1)?.status==='CLOSED')throw new ExpenseError('This month is closed. Reopen it with a correction reason before changing expenses.',409);};
/** Manual purchase corrections never mutate an order, receipt, inventory or payment. */
async function preparePurchaseCorrection(body:Command,state:ExpenseLedger,actor:ExpenseActor,now:string,values?:ExpenseValues,old?:ExpenseRecord):Promise<AccountingWrite[]>{
 const period=body.purchasePeriod,id=values?.barPurchaseId??body.barPurchaseId,reason=typeof body.reason==='string'?body.reason.trim():'';
 if(!accountingPeriod(period)||typeof id!=='string'||!Number.isSafeInteger(body.expectedPurchaseRevision)||Number(body.expectedPurchaseRevision)<0)throw new ExpenseError('Reload the owning Bar purchase month before editing or deleting.');
 if(!reason||reason.length>2000)throw new ExpenseError('A correction or deletion reason is required.');
 if(old&&old.expenseDate.slice(0,7)!==period)throw new ExpenseError('The owning Bar purchase month changed. Refresh and review.',409);
 const purchaseScope=`bar-purchases:${ACCOUNTING_PROPERTY}:${period}`,doc=await getSharedDocument(purchaseScope),bar=structuredClone(doc?.state) as BarPurchaseLedger|undefined;
 if(!bar||bar.schemaVersion!==1||bar.period!==period||bar.currency!=='MXN'||!Array.isArray(bar.purchases)||new Set(bar.purchases.map(p=>p.id)).size!==bar.purchases.length)throw new ExpenseError('Owning Bar purchase source is unavailable. Nothing saved.',503);
 if(doc!.revision!==body.expectedPurchaseRevision)throw new ExpenseError('Bar purchases changed elsewhere. Refresh and review.',409);
 const purchase=activeBarPurchases(bar.purchases).find(p=>p.id===id);if(!purchase)throw new ExpenseError('Active Bar purchase not found. Refresh and review.',409);
 if(state.expenses.some(e=>e.barPurchaseId===id&&e.id!==old?.id))throw new ExpenseError('This Bar purchase already has an Accounting record. Refresh and edit that record.',409);
 reportOpen(state,period);const nextPeriod=values?.expenseDate.slice(0,7)??period;reportOpen(state,nextPeriod);
 if(values?.currency&&values.currency!=='MXN')throw new ExpenseError('Canonical Bar purchases are recorded in MXN. Currency conversion is not supported; correct the original currency through a reviewed Bar reconciliation.',409);
 const originalFieldsChanged=!values||values.amount!==purchase.amount||values.expenseDate!==purchase.purchaseDate;
 if(originalFieldsChanged&&(purchase.recordingBasis!=='MANUAL_TOTAL_ONLY'||purchase.orderId!==null||!Array.isArray(purchase.lines)||purchase.lines.length))throw new ExpenseError('This purchase has item/receipt backing or unconfirmed receipt provenance. Reconcile the original Bar invoice and receipt before changing its date, total or deleting it; stock was not reversed.',409);
 const before={purchaseDate:purchase.purchaseDate,amount:purchase.amount,currency:purchase.currency,...(purchase.description?{description:purchase.description}:{})},after=values?{purchaseDate:values.expenseDate,amount:values.amount,currency:'MXN' as const,description:values.description}:before;
 const correction={operationId:String(body.operationId),at:now,actor,reason,action:values?'EDIT' as const:'VOID' as const,before,after};
 const updated:BarPurchase={...purchase,...after,currency:'MXN',history:[...(purchase.history??[]),correction],...(!values?{voided:{at:now,actor,reason,operationId:String(body.operationId)}}:{})};
 const writes:AccountingWrite[]=[];
 if(nextPeriod!==period){
  const destinationScope=`bar-purchases:${ACCOUNTING_PROPERTY}:${nextPeriod}`,destination=await getSharedDocument(destinationScope),target=destination?.state===undefined?emptyBarPurchaseLedger(nextPeriod):structuredClone(destination.state) as BarPurchaseLedger;
  if(target.schemaVersion!==1||target.period!==nextPeriod||target.currency!=='MXN'||!Array.isArray(target.purchases))throw new ExpenseError('Destination purchase month is unavailable.',503);
  if(target.removedPurchases!==undefined&&!Array.isArray(target.removedPurchases))throw new ExpenseError('Destination purchase history is unavailable.',503);
  const previous=target.removedPurchases?.find(p=>p.id===id);
  if(target.purchases.some(p=>p.id===id)||previous&&(!previous.movedToPeriod||previous.voided)||!previous&&target.purchases.length+(target.removedPurchases?.length??0)>=300)throw new ExpenseError('Destination purchase month already contains an active or deleted identity or reached its safety bound. Reconcile its history before moving this entry.',409);
  bar.purchases=bar.purchases.filter(p=>p.id!==id);bar.removedPurchases=[...(bar.removedPurchases??[]),{...purchase,movedToPeriod:nextPeriod,history:updated.history}];
  writes.push({scope:destinationScope,state:{...target,purchases:[...target.purchases,updated],removedPurchases:(target.removedPurchases??[]).filter(p=>p.id!==id)},expectedRevision:destination?.revision??0});
 }else if(!values){bar.purchases=bar.purchases.filter(p=>p.id!==id);bar.removedPurchases=[...(bar.removedPurchases??[]),updated];}
 else bar.purchases=bar.purchases.map(p=>p.id===id?updated:p);
 return[{scope:purchaseScope,state:bar,expectedRevision:doc!.revision},...writes];
}
async function persist(state:ExpenseLedger,revision:number,actor:string,operationId:string){
 if(Buffer.byteLength(JSON.stringify(state))>ACCOUNTING_LEDGER_MAX_BYTES)throw new ExpenseError('Accounting history reached its 2 MiB safety bound. Nothing saved. A reviewed archival/rollover is required; no history was removed.',409);
 let saved;try{saved=await saveSharedDocument(scope,state,revision,actor);}catch{throw new ExpenseError('Save outcome is uncertain. Refresh saved expenses and review before any explicit retry; no action was replayed.',503);}
 if(!saved.ok)throw new ExpenseError('Accounting changed elsewhere. Nothing saved. Refresh and review before retrying.',409);
 const readback=await ledger();if(!isDeepStrictEqual(readback.state.operations.find(o=>o.id===operationId),state.operations.find(o=>o.id===operationId)))throw new ExpenseError('Save readback is unconfirmed. Refresh the saved result before retrying.',503);
 return readback;
}
// This is the only staff entry point. Never grant a synthetic Money Control
// profile or pass a caller-supplied Accounting command through to the writer.
export async function deskCashEntry(input:Record<string,unknown>,profile:AccessProfile,user:{id:string;displayName:string;role:string;active:boolean}){
 if(!canEnterDeskCash(user,profile))throw new ExpenseError('Cash entry unavailable.',403);
 const {action,operationId,values,confirmation}=input;
 if(typeof operationId!=='string'||!/^[-a-zA-Z0-9]{8,80}$/.test(operationId))throw new ExpenseError('Invalid cash operation.');
 const id='desk-'+fingerprint([user.id,operationId]);
 const receipt=async()=>{
  const {state}=await ledger();
  const op=state.operations.find(o=>o.id===id&&o.actorId===user.id&&o.outcome!=='CANCELLED');
  if(!op)return {confirmed:false as const};
  // Only an opaque acknowledgment of this user's own submission. No record,
  // receipt photo, ledger revision, purchase or financial totals leave here.
  return {confirmed:true as const,code:op.recordId.split(':').pop()!};
 };
 if(action==='CHECK'&&Object.keys(input).every(k=>['action','operationId'].includes(k)))return receipt();
 if(action!=='POST'||Object.keys(input).some(k=>!['action','operationId','values','confirmation'].includes(k))||
    !values||typeof values!=='object'||Array.isArray(values))throw new ExpenseError('Invalid cash entry.');
 const v=expenseValues(values as Record<string,unknown>);
 if(!v.cashSource||v.currency!=='MXN'||v.paidFromAccount!=='CASH'||v.paid!==true||v.paymentDate!==v.expenseDate||
    v.paymentRequestId!==null||v.barPurchaseId!==null||typeof v.treatment!=='string'||!Object.hasOwn(deskPurchaseTypes,v.treatment)||
    !deskCategory(v.category)||cashAmountError(v.amount)||(v.amount>=1000&&confirmation!==v.amount))throw new ExpenseError('Check the cash entry.');
 const {document}=await ledger();
 await applyAccounting({action:'SAVE',propertyId:ACCOUNTING_PROPERTY,operationId:id,expectedRevision:document?.revision??0,values:v},
  profile,{id:user.id,name:user.displayName});
 const result=await receipt();
 if(!result.confirmed)throw new ExpenseError('Save unconfirmed.',503);
 return result;
}

export async function changeAccounting(body:Command,profile:AccessProfile,actor:ExpenseActor){
 accountingAccess(profile,String(body.propertyId));
 return applyAccounting(body,profile,actor);
}
async function applyAccounting(body:Command,profile:AccessProfile,actor:ExpenseActor){
 if(Object.keys(body).some(k=>!['action','operationId','propertyId','expectedRevision','expenseId','expectedRecordRevision','values','period','reason','completeness','purchasePeriod','barPurchaseId','expectedPurchaseRevision'].includes(k))||typeof body.operationId!=='string'||!/^[-A-Za-z0-9]{8,80}$/.test(body.operationId)||!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<0)throw new ExpenseError('A stable operation ID and expected revision are required.');
 const {document,state}=await ledger(),revision=document?.revision??0,now=new Date().toISOString(),operationId=body.operationId;
 const intent=intentHash(body);
 const prior=state.operations.find(o=>o.id===operationId);if(prior){if(prior.intent!==intent||prior.actorId!==actor.id)throw new ExpenseError('This operation ID belongs to another intent or actor.',409);if(prior.outcome==='CANCELLED')throw new ExpenseError('This exact save was canonically cancelled and cannot be replayed.',409);const expense=state.expenses.find(e=>prior.recordId.endsWith(':'+e.id));return{period:prior.period??expense?.expenseDate.slice(0,7)??prior.recordId.slice(0,7),currency:prior.currency??expense?.currency??'MXN',recordId:prior.recordId,replayed:true};}
 if(revision!==body.expectedRevision)throw new ExpenseError('Accounting changed elsewhere. Nothing saved. Refresh and review before retrying.',409);
 let period:string,recordId:string,currency='MXN';const writes:AccountingWrite[]=[];
 if(body.action==='SAVE'){
  if(!body.values||typeof body.values!=='object'||Array.isArray(body.values))throw new ExpenseError('Expense values are required.');
  const values=expenseValues(body.values as Record<string,unknown>),old=body.expenseId?state.expenses.find(e=>e.id===body.expenseId):undefined;
  if(body.expenseId&&!old)throw new ExpenseError('Saved expense not found.',404);
  if(old?.voided)throw new ExpenseError('This entry was deleted. Its history is preserved.',409);
  // An older client omitting new metadata must not erase the assigned account.
  if(old&&values.paid===true&&!Object.hasOwn(body.values,'paidFromAccount')&&old.paidFromAccount!==undefined)values.paidFromAccount=old.paidFromAccount;
  if(old&&old.revision!==body.expectedRecordRevision)throw new ExpenseError('This expense changed. Refresh and review.',409);
  const reason=typeof body.reason==='string'?body.reason.trim():'';if(old&&!reason)throw new ExpenseError('A correction reason is required.');
  period=values.expenseDate.slice(0,7);currency=values.currency;reportOpen(state,period);if(old)reportOpen(state,old.expenseDate.slice(0,7));
  // The account and source describe a single actual. Never create an advance or a second cost.
  const cash=values.paidFromAccount==='CASH';
  if(old?.receiptPath){
   if(values.receiptPath&&values.receiptPath!==old.receiptPath)throw new ExpenseError('The original receipt must be preserved.');
   values.receiptPath=old.receiptPath;
  }
  if(cash&&old?.cashSource&&values.currency==='MXN')values.cashSource??=old.cashSource;
  if(cash&&values.currency==='MXN'&&(!old||old.paidFromAccount!=='CASH'||old.currency!=='MXN'||old.amount!==values.amount)){
   const error=cashAmountError(values.amount);if(error)throw new ExpenseError(error);
  }
  if(values.cashSource&&!old&&(!values.paymentDate||values.treatment==='UNCLASSIFIED'))throw new ExpenseError('Confirm the cash payment date and accounting treatment.');
  if(values.receiptPath&&!old?.receiptPath){
   if(!cash||!values.cashSource)throw new ExpenseError('A cash receipt needs a cash source.');
   await (await import('./cash-receipt')).verifyCashReceipt(values.receiptPath,actor.id);
  }
  if(cash&&!values.barPurchaseId){
   const bar=await sources(period,false);
   if(activeBarPurchases(bar.purchases).some(p=>sameCashPurchase(values,{currency:p.currency,amount:p.amount,description:p.description??'',expenseDate:p.purchaseDate,supplier:p.supplier.name??'',reference:p.invoiceReference??''})))throw new ExpenseError('Already recorded as a Bar purchase. Edit the existing purchase instead.',409);
   if(values.cashSource&&bar.barRevision)writes.push({scope:'bar-purchases:'+ACCOUNTING_PROPERTY+':'+period,expectedRevision:bar.barRevision,assertOnly:true});
  }
  for(const other of state.expenses.filter(e=>e.id!==old?.id)){
   if(!other.voided&&(cash||other.paidFromAccount==='CASH')&&sameCashPurchase(values,other))throw new ExpenseError('Possible duplicate cash expense. Check saved expenses and edit the existing entry. Separate purchases need distinct receipt references.',409);
   if(values.paymentRequestId&&other.paymentRequestId===values.paymentRequestId||values.barPurchaseId&&other.barPurchaseId===values.barPurchaseId||values.reference&&other.reference.toLowerCase()===values.reference.toLowerCase()&&other.supplier.toLowerCase()===values.supplier.toLowerCase())throw new ExpenseError('That payment, Bar purchase or supplier reference is already linked to a saved expense. Edit the existing record.',409);
  }
  if(old&&!old.barPurchaseId&&values.barPurchaseId)throw new ExpenseError('An Accounting actual cannot be converted into a different canonical Bar purchase.',409);
  if(old?.paymentRequestId&&(values.paymentRequestId!==old.paymentRequestId||values.amount!==old.amount||values.currency!==old.currency||values.paid!==old.paid||values.paymentDate!==old.paymentDate))throw new ExpenseError('This entry has a linked payment request. Correct or reconcile that payment through Payments before changing its financial fields; no payment was reversed.',409);
  if(old?.barPurchaseId&&values.barPurchaseId!==old.barPurchaseId)throw new ExpenseError('A canonical Bar purchase link cannot be removed or replaced.',409);
  if(values.paymentRequestId){const house=await readSharedDocumentFields('house',['payments']),payments=(house?.state as {payments?:PaymentRecord[]})?.payments;if(!Array.isArray(payments)||!payments.some(p=>p.id===values.paymentRequestId&&(p.propertyId||ACCOUNTING_PROPERTY)===ACCOUNTING_PROPERTY))throw new ExpenseError('Linked payment request is unavailable in this property.',409);}
  if(values.barPurchaseId){
   if(body.purchasePeriod!==undefined)writes.push(...await preparePurchaseCorrection(body,state,actor,now,values,old));
   else{const source=await sources(period,false),purchase=activeBarPurchases(source.purchases).find(p=>p.id===values.barPurchaseId);if(!purchase||purchase.purchaseDate!==values.expenseDate||purchase.amount!==values.amount||purchase.currency!==values.currency)throw new ExpenseError('Linked Bar amount/date/currency must match the existing canonical purchase. It will be counted once.',409);writes.push({scope:`bar-purchases:${ACCOUNTING_PROPERTY}:${period}`,expectedRevision:source.barRevision,assertOnly:true});}
  }
  const id=old?.id??`EXP-${fingerprint([ACCOUNTING_PROPERTY,operationId]).slice(0,24)}`;
  const before:ExpenseValues|null=old?expenseValues(Object.fromEntries(['expenseDate','category','amount','currency','description','supplier','reference','paid','paymentDate','paymentRequestId','barPurchaseId','treatment','paidFromAccount','cashSource','receiptPath'].map(k=>[k,old[k as keyof ExpenseValues]]))):null;
  const withoutAccount=({paidFromAccount,cashSource,receiptPath,...value}:ExpenseValues)=>value;
  const accountOnly=old&&before&&(Object.hasOwn(body.values,'paidFromAccount')||old.reportingRevision!==undefined)&&isDeepStrictEqual(withoutAccount(before),withoutAccount(values));
  // Preserve the exact financial representation (including nested key order) used by existing report receipts.
  const next:ExpenseRecord={...(accountOnly?{...old,paidFromAccount:values.paidFromAccount}:values),id,propertyId:ACCOUNTING_PROPERTY,revision:(old?.revision??0)+1,...(accountOnly?{reportingRevision:old.reportingRevision??old.revision}:{}),createdAt:old?.createdAt??now,history:[...(old?.history??[]),{operationId,at:now,actor,reason:reason||'Actual expense entered',before,after:values}]};
  if(accountOnly){
   if(values.cashSource)next.cashSource=values.cashSource;else delete next.cashSource;
   if(values.receiptPath)next.receiptPath=values.receiptPath;
  }
  state.expenses=old?state.expenses.map(e=>e.id===id?next:e):[...state.expenses,next];recordId=period+':'+id;
 }else if(body.action==='DELETE'){
  const old=body.expenseId?state.expenses.find(e=>e.id===body.expenseId):undefined,reason=typeof body.reason==='string'?body.reason.trim():'';
  if(!reason||reason.length>2000)throw new ExpenseError('A deletion reason is required.');
  if(body.expenseId&&!old)throw new ExpenseError('Saved expense not found.',404);
  if(old&&(old.voided||old.revision!==body.expectedRecordRevision))throw new ExpenseError('This expense changed or was already deleted. Refresh and review.',409);
  if(old?.paymentRequestId)throw new ExpenseError('This entry has a linked payment request. Reconcile it through Payments before deleting the expense; no payment was reversed.',409);
  if(old?.barPurchaseId!==undefined&&old.barPurchaseId!==(body.barPurchaseId??null))throw new ExpenseError('The owning Bar purchase identity must match.',409);
  if(body.barPurchaseId){writes.push(...await preparePurchaseCorrection(body,state,actor,now,undefined,old));period=String(body.purchasePeriod);currency='MXN';recordId=period+':'+(old?.id??body.barPurchaseId);}
  else{if(!old||old.barPurchaseId)throw new ExpenseError('Saved expense not found.',404);period=old.expenseDate.slice(0,7);currency=old.currency;recordId=period+':'+old.id;reportOpen(state,period);}
  if(old){const before=expenseValues(Object.fromEntries(['expenseDate','category','amount','currency','description','supplier','reference','paid','paymentDate','paymentRequestId','barPurchaseId','treatment','paidFromAccount','cashSource','receiptPath'].map(k=>[k,old[k as keyof ExpenseValues]])));state.expenses=state.expenses.filter(e=>e.id!==old.id);state.removedExpenses=[...(state.removedExpenses??[]),{...old,revision:old.revision+1,voided:{at:now,actor,reason,operationId},history:[...old.history,{operationId,at:now,actor,reason,action:'VOID' as const,before,after:before}]}];}
 }else if(['GENERATE','CLOSE','REOPEN'].includes(String(body.action))){
  if(!accountingIncomeAccess(profile))throw new ExpenseError('Existing financial-report authority is required to generate or close P&L.',403);
  if(!accountingPeriod(body.period)||body.period>=financialCalendarDate(now)!.slice(0,7))throw new ExpenseError('Month-end reports can be generated or closed only after the CDMX month ends.');
  period=body.period;const history=state.reports[period]??[],previous=history.at(-1),reason=typeof body.reason==='string'?body.reason.trim():'';
  if(body.action==='REOPEN'&&previous?.status!=='CLOSED')throw new ExpenseError('Only a closed month can be reopened.',409);
  if(body.action!=='REOPEN')reportOpen(state,period);
  if((body.action==='REOPEN'||body.action==='CLOSE')&&!reason)throw new ExpenseError('A close or correction reason is required.');
  const source=await sources(period,true),summary=reportSummary(summarizeExpenses(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),period,'MXN',source.income),state.expenses);
  if(body.action==='CLOSE'){
   const c=body.completeness as Record<string,unknown>|undefined;
   if(!previous||!c||c.income!==true||c.expenses!==true||c.inventoryAndOtherCosts!==true)throw new ExpenseError('Accounting must confirm all income, actual expenses and inventory/other P&L costs are complete.');
   if(summary.unclassifiedCount||state.expenses.some(e=>!e.voided&&e.expenseDate.startsWith(period)&&e.currency!=='MXN')||summary.income.amount===null)throw new ExpenseError('Unclassified treatment, unsupported FX or incomplete income prevents final close.',409);
   if(previous.sourceKey!==fingerprint(summary)||previous.businessSourceKey!==undefined&&previous.businessSourceKey!==fingerprint(summarizeBusinessPnl(summary.rows,'MXN',source.businessIncome)))throw new ExpenseError('Saved report is out of date. Generate and review the current report before closing.',409);
  }
  const report:MonthReport={id:`ACCOUNTING-${ACCOUNTING_PROPERTY}-${period}`,version:history.length+1,status:body.action==='CLOSE'?'CLOSED':'PROVISIONAL',generatedAt:now,actor,operationId,reason:reason||'Saved month report generated',summary,businessPnl:summarizeBusinessPnl(summary.rows,'MXN',source.businessIncome),businessSourceKey:fingerprint(summarizeBusinessPnl(summary.rows,'MXN',source.businessIncome)),sourceKey:fingerprint(summary),previousVersion:previous?.version??null,...(body.action==='CLOSE'?{completeness:{income:true,expenses:true,inventoryAndOtherCosts:true}}:{})};
  state.reports={...state.reports,[period]:[...history,report]};recordId=period+':'+report.id;
 }else throw new ExpenseError('Unknown Accounting action.');
 state.operations=[...state.operations,{id:operationId,intent,actorId:actor.id,recordId,at:now,period,currency}];
 if(writes.length){
  if(Buffer.byteLength(JSON.stringify(state))>ACCOUNTING_LEDGER_MAX_BYTES||writes.some(w=>w.state&&Buffer.byteLength(JSON.stringify(w.state))>ACCOUNTING_LEDGER_MAX_BYTES))throw new ExpenseError('Retained history reached the 2 MiB safety bound. Nothing saved; no history removed.',409);
  const hex=fingerprint([ACCOUNTING_PROPERTY,operationId]),auditId=`${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20,32)}`;let result;
  try{result=await commitAccountingDocuments(ACCOUNTING_PROPERTY,[{scope,state,expectedRevision:revision},...writes],{id:auditId,occurredAt:now,propertyId:ACCOUNTING_PROPERTY,eventType:`ACCOUNTING_${body.action}`,source:'HOUSE_OS',entityType:'ACCOUNTING_EXPENSE',entityId:recordId,actor:actor.name,payload:{operationId,actorId:actor.id,reason:body.reason,recordId}});}catch{throw new ExpenseError('Save outcome is uncertain. Check the retained receipt before any explicit retry; nothing was replayed.',503);}
  if(!result.ok)throw new ExpenseError('Accounting or its source changed elsewhere. Nothing saved. Refresh and review.',409);
  const saved=await ledger();if(!isDeepStrictEqual(saved.state.operations.find(o=>o.id===operationId),state.operations.find(o=>o.id===operationId)))throw new ExpenseError('Save readback is unconfirmed. Check the retained receipt.',503);
  for(const w of writes.filter(w=>!w.assertOnly)){const doc=await getSharedDocument(w.scope);if(!isDeepStrictEqual(doc?.state,w.state))throw new ExpenseError('Purchase readback is unconfirmed. Check the retained receipt before retrying.',503);}
 }else await persist(state,revision,actor.name,operationId);
 return{period,currency,recordId,replayed:false};
}

/** Existing secure scheduler only; no provider calls, browser timers or final close. */
export async function generateEndedAccountingMonth(){
 const period=previousAccountingMonth(),{document,state}=await ledger();if(!document)return{status:'NOT_STARTED',period};if(state.reports[period]?.length)return{status:'ALREADY_GENERATED',period};
 const source=await sources(period,true),summary=reportSummary(summarizeExpenses(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),period,'MXN',source.income),state.expenses),now=new Date().toISOString(),operationId=`MONTH-END-${period}`;
 const report:MonthReport={id:`ACCOUNTING-${ACCOUNTING_PROPERTY}-${period}`,version:1,status:'PROVISIONAL',generatedAt:now,actor:{id:'SYSTEM',name:'SYSTEM · month-end Accounting'},operationId,reason:'CDMX month ended; Accounting completeness confirmation pending',summary,businessPnl:summarizeBusinessPnl(summary.rows,'MXN',source.businessIncome),businessSourceKey:fingerprint(summarizeBusinessPnl(summary.rows,'MXN',source.businessIncome)),sourceKey:fingerprint(summary),previousVersion:null};
 state.reports={...state.reports,[period]:[report]};state.operations=[...state.operations,{id:operationId,intent:fingerprint(summary),actorId:'SYSTEM',recordId:period+':'+report.id,at:now}];
 await persist(state,document?.revision??0,report.actor.name,operationId);return{status:'GENERATED_PROVISIONAL',period};
}
