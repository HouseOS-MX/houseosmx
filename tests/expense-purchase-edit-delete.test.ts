import {beforeEach,afterEach,afterAll,it,expect,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import type {AccessProfile} from '@/config/access/permissions';
import {emptyExpenseLedger,type ExpenseLedger} from '@/domain/accounting-expenses';
import {recordedBarPurchases,type BarPurchaseLedger} from '@/domain/bar-purchases';
const fault=vi.hoisted(()=>{const originalPath=process.env.HOUSEOS_DB_PATH;process.env.HOUSEOS_DB_PATH=(process.env.RUNNER_TEMP||process.env.TEMP||'/tmp')+'/expense-purchase-edit-delete-c-01-'+Date.now()+'-'+Math.random().toString(36).slice(2)+'.sqlite';return{afterCommit:false,beforeCommit:false,originalPath};});
vi.mock('@/server/house-store',async original=>{const mod=await original<typeof import('@/server/house-store')>();return{...mod,commitAccountingDocuments:async(...args:Parameters<typeof mod.commitAccountingDocuments>)=>{if(fault.beforeCommit)throw Error('Synthetic network rejection');const result=await mod.commitAccountingDocuments(...args);if(fault.afterCommit)throw Error('Synthetic lost response');return result;}}});
import {getSharedDocument,saveSharedDocument as seed} from '@/server/house-db';
import {readBarPurchaseMonth} from '@/server/bar-replenishment';
import {ACCOUNTING_PROPERTY as property,changeAccounting,readAccounting,accountingOperation,reconcileAccounting} from '@/server/accounting-expenses';
import {validAccountingTransaction} from '@/server/accounting-transaction';
const scope=`accounting-expenses:${property}`,barScope=`bar-purchases:${property}:2026-11`,actor={id:'synthetic-money-user',name:'Synthetic Money User'};
const profile:AccessProfile={id:actor.id,mode:'USER',label:'Synthetic existing Money grant',permissions:['MONEY_CONTROL'],properties:[property]};
const values=(extra:Record<string,unknown>={})=>({expenseDate:'2026-11-12',description:'Synthetic corrected invoice',amount:125,currency:'MXN',category:expenseTaxonomy[16],treatment:'INVENTORY',paid:true,paymentDate:'2026-11-12',supplier:'',reference:'',paymentRequestId:null,barPurchaseId:'SYNTHETIC-PURCHASE',...extra});
const put=(s:string,state:unknown)=>seed(s,state,getSharedDocument(s)?.revision??0,'SYSTEM · isolated test');
const accounting=()=>getSharedDocument(scope)!.state as ExpenseLedger;
const purchases=()=>getSharedDocument(barScope)!.state as BarPurchaseLedger;
const view=(period='2026-11')=>readAccounting(period,'MXN',profile,actor.id);
const command=(extra:Record<string,unknown>={})=>({action:'SAVE',operationId:randomUUID(),propertyId:property,expectedRevision:getSharedDocument(scope)!.revision,purchasePeriod:'2026-11',expectedPurchaseRevision:getSharedDocument(barScope)!.revision,reason:'Synthetic correction reason',values:values(),...extra});
const remove=(extra:Record<string,unknown>={})=>command({action:'DELETE',values:undefined,barPurchaseId:'SYNTHETIC-PURCHASE',...extra});
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-13T18:00:00Z'));fault.afterCommit=false;fault.beforeCommit=false;
 expect(process.env.HOUSEOS_DB_PATH).toContain('expense-purchase-edit-delete-c-01');expect(process.env.SUPABASE_URL).toBeUndefined();
 put(scope,emptyExpenseLedger(property));put(barScope,{schemaVersion:1,period:'2026-11',currency:'MXN',purchases:[{id:'SYNTHETIC-PURCHASE',operationId:'synthetic-original',intent:'original',amount:100,currency:'MXN',purchaseDate:'2026-11-12',recordedAt:'2026-11-12T18:00:00Z',supplier:{uuid:null,name:null},invoiceReference:null,orderId:null,sourceAsOf:null,lines:[],recordingBasis:'MANUAL_TOTAL_ONLY',actor:{actorUserId:'synthetic-original',actorName:'Synthetic Original',actorUserCode:'94',actorRole:'Bar'}}]});
 put(`bar-purchases:${property}:2026-10`,{schemaVersion:1,period:'2026-10',currency:'MXN',purchases:[]});
});afterEach(()=>vi.useRealTimers());
afterAll(()=>{if(fault.originalPath===undefined)delete process.env.HOUSEOS_DB_PATH;else process.env.HOUSEOS_DB_PATH=fault.originalPath;});
it('edits the owning manual purchase and classification atomically, without double counting, including an already classified Paid entry',async()=>{
 await changeAccounting(command(),profile,actor);let row=(await view()).summary.rows[0];expect(row.amount).toBe(125);expect(row.paid).toBe(true);expect(purchases().purchases[0]).toMatchObject({id:'SYNTHETIC-PURCHASE',amount:125,description:'Synthetic corrected invoice'});
 await changeAccounting(command({expenseId:row.classificationId,expectedRecordRevision:row.revision,values:values({amount:150,description:'Synthetic final correction'})}),profile,actor);
 const second=await readAccounting('2026-11','MXN',{...profile,id:'synthetic-mafer-65'},'synthetic-mafer-65');expect(second.summary.rows).toHaveLength(1);expect(second.summary.recordedTotal).toBe(150);expect(second.summary.rows[0].description).toBe('Synthetic final correction');expect((await readBarPurchaseMonth(property,'2026-11')).purchaseFact.amount).toBe(150);expect(accounting().expenses[0].history).toHaveLength(2);expect(purchases().purchases[0].history?.[1]).toMatchObject({actor,reason:'Synthetic correction reason',before:{amount:125},after:{amount:150}});
});
it('moves the same purchase identity across months, retains its origin and leaves no duplicate active row',async()=>{
 await changeAccounting(command({values:values({expenseDate:'2026-10-31'})}),profile,actor);expect((await view()).summary.rows).toHaveLength(0);expect((await view('2026-10')).summary.rows[0]).toMatchObject({id:'SYNTHETIC-PURCHASE',expenseDate:'2026-10-31',amount:125});expect(purchases().removedPurchases?.[0].movedToPeriod).toBe('2026-10');expect((await readBarPurchaseMonth(property,'2026-11')).purchaseFact.amount).toBe(0);expect((await readBarPurchaseMonth(property,'2026-10')).purchaseFact.amount).toBe(125);
});
it('can correct a moved purchase back to its original month without deleting earlier move history',async()=>{
 await changeAccounting(command({values:values({expenseDate:'2026-10-31'})}),profile,actor);const row=(await view('2026-10')).summary.rows[0];
 await changeAccounting(command({purchasePeriod:'2026-10',expectedPurchaseRevision:getSharedDocument(`bar-purchases:${property}:2026-10`)!.revision,expenseId:row.classificationId,expectedRecordRevision:row.revision,values:values({amount:140})}),profile,actor);
 expect((await view('2026-10')).summary.rows).toHaveLength(0);expect((await view()).summary.rows).toHaveLength(1);expect(purchases().purchases[0].history).toHaveLength(2);expect(purchases().removedPurchases).toHaveLength(0);
});
it('keeps removal out of legacy active arrays, preserves saved report versions and flags provisional reports for regeneration',async()=>{
 await changeAccounting(command(),profile,actor);const report={id:'synthetic-report',version:1,status:'PROVISIONAL',sourceKey:'old-source',actor,reason:'Synthetic saved report'} as any,a=accounting();a.reports['2026-11']=[report];put(scope,a);
 const row=(await view()).summary.rows[0];await changeAccounting(remove({expenseId:row.classificationId,expectedRecordRevision:row.revision}),profile,actor);
 expect(accounting().expenses).toHaveLength(0);expect(purchases().purchases).toHaveLength(0);expect(accounting().removedExpenses).toHaveLength(1);expect(purchases().removedPurchases).toHaveLength(1);expect(accounting().reports['2026-11'][0]).toEqual(report);expect((await view()).reportOutdated).toBe(true);
});
it.each([false,true])('voids an unclassified/classified purchase (classified=%s), preserving original and attributable history',async classified=>{
 if(classified)await changeAccounting(command(),profile,actor);const row=(await view()).summary.rows[0],c=remove({expenseId:row.classificationId??undefined,expectedRecordRevision:row.revision});await changeAccounting(c,profile,actor);
 const saved=await view();expect(saved.summary.rows).toHaveLength(0);expect(saved.summary.recordedTotal).toBe(0);expect(saved.removedPurchases[0].voided).toMatchObject({actor,operationId:c.operationId});expect(purchases().purchases).toHaveLength(0);expect(purchases().removedPurchases).toHaveLength(1);expect((await readBarPurchaseMonth(property,'2026-11')).purchases).toHaveLength(0);expect(recordedBarPurchases(purchases()).amount).toBe(0);expect((await accountingOperation(profile,actor.id,c.operationId)).status).toBe('COMMITTED');if(classified)expect(accounting().removedExpenses?.[0].voided?.actor).toEqual(actor);
});
it('edits and voids an Accounting actual with preserved currency, stable identity and complete history',async()=>{
 const c=command({purchasePeriod:undefined,expectedPurchaseRevision:undefined,values:values({barPurchaseId:null,currency:'USD'})});await changeAccounting(c,profile,actor);const e=accounting().expenses[0];await changeAccounting(command({expenseId:e.id,expectedRecordRevision:1,purchasePeriod:undefined,expectedPurchaseRevision:undefined,values:values({barPurchaseId:null,currency:'USD',amount:190,expenseDate:'2026-10-01'})}),profile,actor);
 expect(accounting().expenses[0]).toMatchObject({id:e.id,amount:190,currency:'USD'});await changeAccounting(remove({barPurchaseId:undefined,purchasePeriod:undefined,expectedPurchaseRevision:undefined,expenseId:e.id,expectedRecordRevision:2}),profile,actor);expect(accounting().removedExpenses?.[0].history).toHaveLength(3);expect(accounting().removedExpenses?.[0].history.at(-1)?.action).toBe('VOID');expect((await readAccounting('2026-10','USD',profile,actor.id)).summary.recordedTotal).toBe(0);expect(purchases().purchases[0].amount).toBe(100);
});
it.each(['source','accounting','record'])('rejects a stale %s revision without partial state',async kind=>{
 const c=command(kind==='source'?{expectedPurchaseRevision:0}:kind==='accounting'?{expectedRevision:0}:{});if(kind==='record'){await changeAccounting(command(),profile,actor);const e=accounting().expenses[0];Object.assign(c,{expectedRevision:getSharedDocument(scope)!.revision,expenseId:e.id,expectedRecordRevision:0});}
 const before=[getSharedDocument(scope),getSharedDocument(barScope)];await expect(changeAccounting(c,profile,actor)).rejects.toThrow(/changed/);expect([getSharedDocument(scope),getSharedDocument(barScope)]).toEqual(before);
});
it('recovers a committed uncertain multi-document save without repeating it',async()=>{
 const c=command();fault.afterCommit=true;await expect(changeAccounting(c,profile,actor)).rejects.toThrow(/uncertain/);fault.afterCommit=false;const revisions=[getSharedDocument(scope)!.revision,getSharedDocument(barScope)!.revision];expect((await accountingOperation(profile,actor.id,c.operationId)).status).toBe('COMMITTED');expect((await changeAccounting(c,profile,actor)).replayed).toBe(true);expect([getSharedDocument(scope)!.revision,getSharedDocument(barScope)!.revision]).toEqual(revisions);expect((await view()).summary.recordedTotal).toBe(125);
});
it('fences a failed deletion so a late original request cannot void the purchase',async()=>{
 const c=remove();fault.beforeCommit=true;await expect(changeAccounting(c,profile,actor)).rejects.toThrow(/uncertain/);fault.beforeCommit=false;await reconcileAccounting(c,getSharedDocument(scope)!.revision,profile,actor);await expect(changeAccounting(c,profile,actor)).rejects.toThrow(/canonically cancelled/);expect((await view()).summary.recordedTotal).toBe(100);expect(purchases().purchases[0].voided).toBeUndefined();
});
it.each(['receipt','closed','payment','currency'])('protects %s backing with actionable failure and no changes',async kind=>{
 let c=remove();if(kind==='receipt'){const bar=purchases();bar.purchases[0].orderId='2026-11-17';put(barScope,bar);c=remove();}
 if(kind==='closed'){const a=accounting();a.reports['2026-11']=[{status:'CLOSED'} as any];put(scope,a);c=remove();}
 if(kind==='currency')c=command({values:values({currency:'USD'})});
 if(kind==='payment'){const a=accounting(),v=values({barPurchaseId:null,paymentRequestId:'SYNTHETIC-PAYMENT'});a.expenses.push({...v,id:'SYNTHETIC-EXPENSE',propertyId:property,revision:1,createdAt:'2026-11-12T18:00:00Z',history:[]} as any);put(scope,a);c=remove({barPurchaseId:undefined,expenseId:'SYNTHETIC-EXPENSE',expectedRecordRevision:1});}
 const before=[getSharedDocument(scope),getSharedDocument(barScope)];await expect(changeAccounting(c,profile,actor)).rejects.toThrow(kind==='receipt'?/receipt/:kind==='closed'?/closed/:kind==='payment'?/Payments/:/MXN/);expect([getSharedDocument(scope),getSharedDocument(barScope)]).toEqual(before);
});
it('requires the existing Money Control/property grant; no broad role is added',async()=>{
 await expect(changeAccounting(command(),{...profile,permissions:['FRONT_DESK_VIEW']},actor)).rejects.toThrow(/Money Control/);await expect(changeAccounting(command(),{...profile,properties:['other']},actor)).rejects.toThrow(/matching property/);await changeAccounting(command(),profile,actor);expect((await view()).incomeAllowed).toBe(false);
});
it('limits the atomic adapter to the owning Accounting and monthly Bar scopes',()=>{
 const audit={propertyId:property,entityType:'ACCOUNTING_EXPENSE'} as any;
 expect(validAccountingTransaction(property,[{scope,expectedRevision:0},{scope:barScope,expectedRevision:0}],audit)).toBe(true);
 for(const bad of ['house','tools','bar-order-index:'+property,'bar-purchases:other:2026-11'])expect(validAccountingTransaction(property,[{scope,expectedRevision:0},{scope:bad,expectedRevision:0}],audit)).toBe(false);
});
