import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {getSharedDocument,getSharedDocumentsRaw,readSharedDocumentFields,saveSharedDocument} from './house-store';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {financialCalendarDate} from '@/domain/payment-reporting';
import {accountingPeriod,emptyExpenseLedger,ExpenseError,expenseValues,expenseRows,incomeDay,monthDates,previousAccountingMonth,summarizeExpenses,type ExpenseActor,type ExpenseLedger,type ExpenseRecord,type ExpenseValues,type MonthReport} from '@/domain/accounting-expenses';
import type {DailyFinancialFact} from '@/domain/financial';
import type {BarPurchaseLedger} from '@/domain/bar-purchases';
import type {PaymentRecord} from '@/domain/types';

export const ACCOUNTING_PROPERTY='8335835769864192';
const scope=`accounting-expenses:${ACCOUNTING_PROPERTY}`;
const fingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const intentHash=(body:Command)=>fingerprint({action:body.action,expenseId:body.expenseId,values:body.values,period:body.period,reason:body.reason,completeness:body.completeness});
export const ACCOUNTING_LEDGER_MAX_BYTES=2*1024*1024;
export function accountingAccess(profile:AccessProfile,propertyId:string){if(propertyId!==ACCOUNTING_PROPERTY||!hasPropertyAccess(profile,propertyId)||!hasPermission(profile,'MONEY_CONTROL'))throw new ExpenseError('Money Control and matching property access are required.',403);}
export const accountingIncomeAccess=(profile:AccessProfile)=>hasPermission(profile,'FINANCIAL_HISTORY')||hasPermission(profile,'OWNER_FINANCIAL_PULSE');
async function ledger(){
 const document=await getSharedDocument(scope),state=document?.state===undefined?undefined:structuredClone(document.state) as ExpenseLedger;
 if(state&&(state.schemaVersion!==1||state.propertyId!==ACCOUNTING_PROPERTY||!Array.isArray(state.expenses)||!Array.isArray(state.operations)||!state.reports||typeof state.reports!=='object'||state.expenses.some(e=>e.propertyId!==ACCOUNTING_PROPERTY||!Array.isArray(e.history)||!Number.isSafeInteger(e.revision))))throw new ExpenseError('Saved Accounting ledger is unreadable. History has been preserved.',503);
 if(state){try{for(const e of state.expenses)expenseValues(Object.fromEntries(['expenseDate','category','amount','currency','description','supplier','reference','paid','paymentDate','paymentRequestId','barPurchaseId','treatment'].map(k=>[k,e[k as keyof ExpenseValues]])));if(new Set(state.expenses.map(e=>e.id)).size!==state.expenses.length)throw Error();}catch{throw new ExpenseError('Saved expense values are inconsistent. Totals withheld; history preserved.',503);}}
 return{document,state:state??emptyExpenseLedger(ACCOUNTING_PROPERTY)};
}
async function sources(period:string,includeIncome:boolean){
 const dates=monthDates(period),purchaseScope=`bar-purchases:${ACCOUNTING_PROPERTY}:${period}`;
 const docs=await getSharedDocumentsRaw([purchaseScope,...(includeIncome?dates.map(d=>`canonical:${ACCOUNTING_PROPERTY}:financial-daily-${d}`):[])]);
 const bar=docs.get(purchaseScope),purchases=bar?.state as BarPurchaseLedger|undefined;
 if(purchases&&(purchases.schemaVersion!==1||purchases.period!==period||purchases.currency!=='MXN'||!Array.isArray(purchases.purchases)||new Set(purchases.purchases.map(p=>p.id)).size!==purchases.purchases.length))throw new ExpenseError('Saved Bar purchase source is unavailable. Totals withheld.',503);
 const income=dates.map(date=>{const doc=docs.get(`canonical:${ACCOUNTING_PROPERTY}:financial-daily-${date}`),value=doc?.state as {propertyId?:string;serviceDate?:string;data:DailyFinancialFact;syncedAt:string}|undefined;return incomeDay(value?.propertyId===ACCOUNTING_PROPERTY&&value.serviceDate===date?value.data:null,date,ACCOUNTING_PROPERTY,doc?.revision??null,value?.syncedAt??null);});
 return{purchases:purchases?.purchases??[],income,barRevision:bar?.revision??0};
}
export async function readAccounting(period:string,currency:string,profile:AccessProfile,actorId:string){
 accountingAccess(profile,ACCOUNTING_PROPERTY);if(!accountingPeriod(period)||!['MXN','USD','EUR','GBP','CAD'].includes(currency))throw new ExpenseError('Choose a valid month and currency.');
 const [{document,state},source,payments]=await Promise.all([ledger(),sources(period,accountingIncomeAccess(profile)),readSharedDocumentFields('house',['payments'])]);
 const summary=summarizeExpenses(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),period,currency,source.income),history=state.reports[period]??[],current=history.at(-1)??null;
 return{ok:true,storage:{bytes:Buffer.byteLength(JSON.stringify(state)),limitBytes:ACCOUNTING_LEDGER_MAX_BYTES,reviewAtBytes:ACCOUNTING_LEDGER_MAX_BYTES/2},propertyId:ACCOUNTING_PROPERTY,actorId,revision:document?.revision??0,period,currency,summary,report:accountingIncomeAccess(profile)?current:current?{id:current.id,version:current.version,status:current.status,generatedAt:current.generatedAt}:null,reportHistory:history.map(r=>({id:r.id,version:r.version,status:r.status,generatedAt:r.generatedAt,actor:r.actor,reason:r.reason})),reportOutdated:current?current.sourceKey!==fingerprint(summarizeExpenses(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),period,'MXN',source.income)):false,incomeAllowed:accountingIncomeAccess(profile),payments:((payments?.state as {payments?:PaymentRecord[]})?.payments??[]).filter(p=>(p.propertyId||ACCOUNTING_PROPERTY)===ACCOUNTING_PROPERTY).map(p=>({id:p.id,vendor:p.vendor,purpose:p.purpose,amount:p.amount,status:p.status})),currencies:[...new Set(['MXN',...state.expenses.filter(e=>e.expenseDate.startsWith(period)).map(e=>e.currency)])]};
}
export async function accountingHistory(profile:AccessProfile,expenseId:string|null,period:string|null,version:number|null){
 accountingAccess(profile,ACCOUNTING_PROPERTY);const {state}=await ledger();
 if(expenseId){const record=state.expenses.find(e=>e.id===expenseId);if(!record)throw new ExpenseError('Expense not found.',404);return{ok:true,record};}
 if(!accountingIncomeAccess(profile))throw new ExpenseError('Financial-report authority is required for saved P&L history.',403);
 if(!accountingPeriod(period)||!Number.isSafeInteger(version))throw new ExpenseError('A valid month and report version are required.');
 const report=state.reports[period]?.find(r=>r.version===version);if(!report)throw new ExpenseError('Report version not found.',404);return{ok:true,report};
}
type Command={action?:unknown;operationId?:unknown;propertyId?:unknown;expectedRevision?:unknown;expenseId?:unknown;expectedRecordRevision?:unknown;values?:unknown;period?:unknown;reason?:unknown;completeness?:unknown};
/** Actor-bound saved receipt only; never applies an expense or refreshes a source. */
export async function accountingOperation(profile:AccessProfile,actorId:string,operationId:string){
 accountingAccess(profile,ACCOUNTING_PROPERTY);if(!/^[-A-Za-z0-9]{8,80}$/.test(operationId))throw new ExpenseError('A valid operation ID is required.');
 const {document,state}=await ledger(),op=state.operations.find(o=>o.id===operationId),revision=document?.revision??0;
 if(!op)return{ok:true as const,status:'NOT_FOUND' as const,operationId,revision};
 if(op.actorId!==actorId)throw new ExpenseError('That receipt belongs to another actor.',403);
 if(op.recordId.includes(':ACCOUNTING-')&&!accountingIncomeAccess(profile))throw new ExpenseError('Financial-report authority is required for this receipt.',403);
 const expense=state.expenses.find(e=>op.recordId.endsWith(':'+e.id));
 return{ok:true as const,status:op.outcome==='CANCELLED'?'CANCELLED' as const:'COMMITTED' as const,operationId,revision,recordId:op.recordId,period:expense?.expenseDate.slice(0,7)??op.recordId.slice(0,7),currency:expense?.currency??'MXN'};
}
/** Explicit cancellation fences the same operation in the same CAS as normal saves.
 * If its original request wins, recover that result. If cancellation wins, no late
 * original request can commit or replay. No record/history is deleted. */
export async function reconcileAccounting(original:Command,expectedRevision:unknown,profile:AccessProfile,actor:ExpenseActor){
 accountingAccess(profile,String(original?.propertyId));
 if(!original||typeof original!=='object'||Array.isArray(original)||!['SAVE','GENERATE','CLOSE','REOPEN'].includes(String(original.action))||typeof original.operationId!=='string'||!/^[-A-Za-z0-9]{8,80}$/.test(original.operationId)||!Number.isSafeInteger(original.expectedRevision)||Number(original.expectedRevision)<0||!Number.isSafeInteger(expectedRevision)||Buffer.byteLength(JSON.stringify(original))>16_384)throw new ExpenseError('The exact original save and a current reconciliation revision are required.');
 if(original.action!=='SAVE'&&!accountingIncomeAccess(profile))throw new ExpenseError('Financial-report authority is required for this reconciliation.',403);
 const {document,state}=await ledger(),revision=document?.revision??0,prior=state.operations.find(o=>o.id===original.operationId),intent=intentHash(original);
 if(prior){if(prior.actorId!==actor.id||prior.intent!==intent)throw new ExpenseError('This receipt belongs to another actor or intent.',409);return accountingOperation(profile,actor.id,original.operationId);}
 if(revision!==expectedRevision)throw new ExpenseError('Accounting changed during reconciliation. Keep the retained save and check its receipt again.',409);
 state.operations=[...state.operations,{id:original.operationId,intent,actorId:actor.id,actorName:actor.name,recordId:`CANCELLED:${original.operationId}`,at:new Date().toISOString(),outcome:'CANCELLED'}];
 await persist(state,revision,actor.name,original.operationId);return accountingOperation(profile,actor.id,original.operationId);
}
const reportOpen=(state:ExpenseLedger,period:string)=>{if(state.reports[period]?.at(-1)?.status==='CLOSED')throw new ExpenseError('This month is closed. Reopen it with a correction reason before changing expenses.',409);};
async function persist(state:ExpenseLedger,revision:number,actor:string,operationId:string){
 if(Buffer.byteLength(JSON.stringify(state))>ACCOUNTING_LEDGER_MAX_BYTES)throw new ExpenseError('Accounting history reached its 2 MiB safety bound. Nothing saved. A reviewed archival/rollover is required; no history was removed.',409);
 let saved;try{saved=await saveSharedDocument(scope,state,revision,actor);}catch{throw new ExpenseError('Save outcome is uncertain. Refresh saved expenses and review before any explicit retry; no action was replayed.',503);}
 if(!saved.ok)throw new ExpenseError('Accounting changed elsewhere. Nothing saved. Refresh and review before retrying.',409);
 const readback=await ledger();if(!isDeepStrictEqual(readback.state.operations.find(o=>o.id===operationId),state.operations.find(o=>o.id===operationId)))throw new ExpenseError('Save readback is unconfirmed. Refresh the saved result before retrying.',503);
 return readback;
}
export async function changeAccounting(body:Command,profile:AccessProfile,actor:ExpenseActor){
 accountingAccess(profile,String(body.propertyId));
 if(Object.keys(body).some(k=>!['action','operationId','propertyId','expectedRevision','expenseId','expectedRecordRevision','values','period','reason','completeness'].includes(k))||typeof body.operationId!=='string'||!/^[-A-Za-z0-9]{8,80}$/.test(body.operationId)||!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<0)throw new ExpenseError('A stable operation ID and expected revision are required.');
 const {document,state}=await ledger(),revision=document?.revision??0,now=new Date().toISOString(),operationId=body.operationId;
 const intent=intentHash(body);
 const prior=state.operations.find(o=>o.id===operationId);if(prior){if(prior.intent!==intent||prior.actorId!==actor.id)throw new ExpenseError('This operation ID belongs to another intent or actor.',409);if(prior.outcome==='CANCELLED')throw new ExpenseError('This exact save was canonically cancelled and cannot be replayed.',409);const expense=state.expenses.find(e=>prior.recordId.endsWith(':'+e.id));return{period:expense?.expenseDate.slice(0,7)??prior.recordId.slice(0,7),currency:expense?.currency??'MXN',recordId:prior.recordId,replayed:true};}
 if(revision!==body.expectedRevision)throw new ExpenseError('Accounting changed elsewhere. Nothing saved. Refresh and review before retrying.',409);
 let period:string,recordId:string,currency='MXN';
 if(body.action==='SAVE'){
  if(!body.values||typeof body.values!=='object'||Array.isArray(body.values))throw new ExpenseError('Expense values are required.');
  const values=expenseValues(body.values as Record<string,unknown>),old=body.expenseId?state.expenses.find(e=>e.id===body.expenseId):undefined;
  if(body.expenseId&&!old)throw new ExpenseError('Saved expense not found.',404);
  if(old&&old.revision!==body.expectedRecordRevision)throw new ExpenseError('This expense changed. Refresh and review.',409);
  const reason=typeof body.reason==='string'?body.reason.trim():'';if(old&&!reason)throw new ExpenseError('A correction reason is required.');
  period=values.expenseDate.slice(0,7);currency=values.currency;reportOpen(state,period);if(old)reportOpen(state,old.expenseDate.slice(0,7));
  for(const other of state.expenses.filter(e=>e.id!==old?.id)){
   if(values.paymentRequestId&&other.paymentRequestId===values.paymentRequestId||values.barPurchaseId&&other.barPurchaseId===values.barPurchaseId||values.reference&&other.reference.toLowerCase()===values.reference.toLowerCase()&&other.supplier.toLowerCase()===values.supplier.toLowerCase())throw new ExpenseError('That payment, Bar purchase or supplier reference is already linked to a saved expense. Edit the existing record.',409);
  }
  if(old?.barPurchaseId&&values.barPurchaseId!==old.barPurchaseId)throw new ExpenseError('A canonical Bar purchase link cannot be removed or replaced.',409);
  if(values.paymentRequestId){const house=await readSharedDocumentFields('house',['payments']),payments=(house?.state as {payments?:PaymentRecord[]})?.payments;if(!Array.isArray(payments)||!payments.some(p=>p.id===values.paymentRequestId&&(p.propertyId||ACCOUNTING_PROPERTY)===ACCOUNTING_PROPERTY))throw new ExpenseError('Linked payment request is unavailable in this property.',409);}
  if(values.barPurchaseId){const source=await sources(period,false),purchase=source.purchases.find(p=>p.id===values.barPurchaseId);if(!purchase||purchase.purchaseDate!==values.expenseDate||purchase.amount!==values.amount||purchase.currency!==values.currency)throw new ExpenseError('Linked Bar amount/date/currency must match the existing canonical purchase. It will be counted once.',409);}
  const id=old?.id??`EXP-${fingerprint([ACCOUNTING_PROPERTY,operationId]).slice(0,24)}`;
  const before:ExpenseValues|null=old?expenseValues(Object.fromEntries(Object.keys(values).map(k=>[k,old[k as keyof ExpenseValues]]))):null;
  const next:ExpenseRecord={...values,id,propertyId:ACCOUNTING_PROPERTY,revision:(old?.revision??0)+1,createdAt:old?.createdAt??now,history:[...(old?.history??[]),{operationId,at:now,actor,reason:reason||'Actual expense entered',before,after:values}]};
  state.expenses=old?state.expenses.map(e=>e.id===id?next:e):[...state.expenses,next];recordId=period+':'+id;
 }else if(['GENERATE','CLOSE','REOPEN'].includes(String(body.action))){
  if(!accountingIncomeAccess(profile))throw new ExpenseError('Existing financial-report authority is required to generate or close P&L.',403);
  if(!accountingPeriod(body.period)||body.period>=financialCalendarDate(now)!.slice(0,7))throw new ExpenseError('Month-end reports can be generated or closed only after the CDMX month ends.');
  period=body.period;const history=state.reports[period]??[],previous=history.at(-1),reason=typeof body.reason==='string'?body.reason.trim():'';
  if(body.action==='REOPEN'&&previous?.status!=='CLOSED')throw new ExpenseError('Only a closed month can be reopened.',409);
  if(body.action!=='REOPEN')reportOpen(state,period);
  if((body.action==='REOPEN'||body.action==='CLOSE')&&!reason)throw new ExpenseError('A close or correction reason is required.');
  const source=await sources(period,true),summary=summarizeExpenses(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),period,'MXN',source.income);
  if(body.action==='CLOSE'){
   const c=body.completeness as Record<string,unknown>|undefined;
   if(!previous||!c||c.income!==true||c.expenses!==true||c.inventoryAndOtherCosts!==true)throw new ExpenseError('Accounting must confirm all income, actual expenses and inventory/other P&L costs are complete.');
   if(summary.unclassifiedCount||state.expenses.some(e=>e.expenseDate.startsWith(period)&&e.currency!=='MXN')||summary.income.amount===null)throw new ExpenseError('Unclassified treatment, unsupported FX or incomplete income prevents final close.',409);
   if(previous.sourceKey!==fingerprint(summary))throw new ExpenseError('Saved report is out of date. Generate and review the current report before closing.',409);
  }
  const report:MonthReport={id:`ACCOUNTING-${ACCOUNTING_PROPERTY}-${period}`,version:history.length+1,status:body.action==='CLOSE'?'CLOSED':'PROVISIONAL',generatedAt:now,actor,operationId,reason:reason||'Saved month report generated',summary,sourceKey:fingerprint(summary),previousVersion:previous?.version??null,...(body.action==='CLOSE'?{completeness:{income:true,expenses:true,inventoryAndOtherCosts:true}}:{})};
  state.reports={...state.reports,[period]:[...history,report]};recordId=period+':'+report.id;
 }else throw new ExpenseError('Unknown Accounting action.');
 state.operations=[...state.operations,{id:operationId,intent,actorId:actor.id,recordId,at:now}];await persist(state,revision,actor.name,operationId);
 return{period,currency,recordId,replayed:false};
}

/** Existing secure scheduler only; no provider calls, browser timers or final close. */
export async function generateEndedAccountingMonth(){
 const period=previousAccountingMonth(),{document,state}=await ledger();if(!document)return{status:'NOT_STARTED',period};if(state.reports[period]?.length)return{status:'ALREADY_GENERATED',period};
 const source=await sources(period,true),summary=summarizeExpenses(expenseRows(state.expenses,source.purchases,ACCOUNTING_PROPERTY,period),period,'MXN',source.income),now=new Date().toISOString(),operationId=`MONTH-END-${period}`;
 const report:MonthReport={id:`ACCOUNTING-${ACCOUNTING_PROPERTY}-${period}`,version:1,status:'PROVISIONAL',generatedAt:now,actor:{id:'SYSTEM',name:'SYSTEM · month-end Accounting'},operationId,reason:'CDMX month ended; Accounting completeness confirmation pending',summary,sourceKey:fingerprint(summary),previousVersion:null};
 state.reports={...state.reports,[period]:[report]};state.operations=[...state.operations,{id:operationId,intent:fingerprint(summary),actorId:'SYSTEM',recordId:period+':'+report.id,at:now}];
 await persist(state,document?.revision??0,report.actor.name,operationId);return{status:'GENERATED_PROVISIONAL',period};
}
