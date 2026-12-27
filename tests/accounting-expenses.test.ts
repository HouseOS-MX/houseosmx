import {POST as cashEntry} from '@/app/api/money/cash/entry/route';
import {canEnterDeskCash} from '@/domain/desk-cash';
import {collectionDocument} from './helpers/pnl-collections';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {rolePermissions,hasPermission,type AccessProfile} from '@/config/access/permissions';
import {expenseValues,previousAccountingMonth,monthDates,emptyExpenseLedger,incomeDay,summarizeExpenses,expenseBusiness,summarizeBusinessPnl,type ExpenseRow} from '@/domain/accounting-expenses';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),save:vi.fn(),conflict:false,uncertain:false,failRead:false,auth:null as any}));
// Existing transaction/lifecycle fixtures supply their separately retained
// closed Bar source; the new adapter is exercised directly in its own suite.
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:async(start:string,end:string)=>new Map([...f.docs].flatMap(([scope,doc])=>{
 const saved=doc.state,data=saved?.data,date=data?.date;
 return scope.startsWith('canonical:8335835769864192:financial-daily-')&&saved.propertyId==='8335835769864192'&&saved.serviceDate===date&&date>=start&&date<=end&&data?.sources?.parrot?.status==='LIVE'&&data.sources.parrot.basis==='CLOSED_DAY_ARCHIVE'&&typeof data.revenue?.barRevenue==='number'?[[date,{date,revenue:data.revenue.barRevenue,lastSyncAt:data.asOf}]]:[];
}))}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>{if(f.failRead)throw Error('Synthetic unavailable');return structuredClone(f.docs.get(scope)??null)},getSharedDocumentsRaw:async(scopes:string[])=>{if(f.failRead)throw Error('Synthetic unavailable');return new Map(scopes.filter(s=>f.docs.has(s)).map(s=>[s,structuredClone(f.docs.get(s))]));},readSharedDocumentFields:async()=>({state:{payments:[{id:'PAY-1',propertyId:'8335835769864192',amount:100,status:'PAID',vendor:'Synthetic supplier'}]}}),commitAccountingDocuments:async(_property:string,writes:any[])=>{for(const w of writes)if(f.conflict||(f.docs.get(w.scope)?.revision??0)!==w.expectedRevision)return{ok:false};for(const w of writes.filter(w=>!w.assertOnly)){f.save(w.scope,w.state,w.expectedRevision,'Synthetic Accounting');f.docs.set(w.scope,{scope:w.scope,state:structuredClone(w.state),revision:w.expectedRevision+1});}if(f.uncertain)throw Error('Synthetic lost response');return{ok:true}},saveSharedDocument:async(scope:string,state:any,expectedRevision:number,actor:string)=>{f.save(scope,state,expectedRevision,actor);if(f.conflict||(f.docs.get(scope)?.revision??0)!==expectedRevision)return{ok:false};const document={scope,state:structuredClone(state),revision:expectedRevision+1};f.docs.set(scope,document);if(f.uncertain)throw Error('Synthetic lost response');return{ok:true,document};}}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:async()=>f.auth??{response:Response.json({error:'Authentication required'},{status:401})}}));
import {ACCOUNTING_PROPERTY,ACCOUNTING_LEDGER_MAX_BYTES,accountingAccess,accountingOperation,reconcileAccounting,readAccounting,changeAccounting,generateEndedAccountingMonth} from '@/server/accounting-expenses';
import {GET,POST} from '@/app/api/money/expenses/route';
const scope='accounting-expenses:8335835769864192',actor={id:'synthetic-accountant',name:'Synthetic Accounting'},profile:AccessProfile={id:'synthetic-accounting',mode:'USER',label:'Accounting',properties:[ACCOUNTING_PROPERTY],permissions:['MONEY_CONTROL','FINANCIAL_HISTORY']};
const values=(extra:Record<string,unknown>={})=>({expenseDate:'2026-11-01',category:expenseTaxonomy[16],amount:100,currency:'MXN',description:'Synthetic electricity actual',supplier:'',reference:'',paid:false,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:'PNL_COST',...extra});
const save=(extra:Record<string,unknown>={})=>changeAccounting({action:'SAVE',operationId:'synthetic-operation-1',propertyId:ACCOUNTING_PROPERTY,expectedRevision:f.docs.get(scope)?.revision??0,values:values(),...extra},profile,actor);
const view=(period='2026-11',who=profile)=>readAccounting(period,'MXN',who,actor.id);
const closedIncome=()=>{for(const date of monthDates('2026-10')){const cash=collectionDocument(date,100,'2026-11-01T18:00:00Z');f.docs.set(cash.scope,cash);}for(const date of monthDates('2026-10'))f.docs.set(`canonical:${ACCOUNTING_PROPERTY}:financial-daily-${date}`,{revision:2,state:{propertyId:ACCOUNTING_PROPERTY,serviceDate:date,syncedAt:'2026-11-01T18:00:00Z',data:{property:{id:ACCOUNTING_PROPERTY},date,asOf:'2026-11-01T18:00:00Z',currency:'MXN',completeness:'COMPLETE',revenue:{roomRevenue:100,barRevenue:20,houseRevenue:120},sources:{cloudbeds:{status:'LIVE'},parrot:{status:'LIVE',basis:'CLOSED_DAY_ARCHIVE'}}}}});};
it('separates Bar wages and supplies, keeps shared costs under Hostel, and never changes global amounts',()=>{
 const row=(amount:number,category:ExpenseRow['category'],extra:Partial<ExpenseRow>={}):ExpenseRow=>({...values(),id:String(amount),revision:1,source:'ACCOUNTING',classificationId:null,amount,category,treatment:'PNL_COST',...extra} as ExpenseRow);
 const category=(name:string)=>expenseTaxonomy.find(c=>c.level3===name)!;
 const rows=[row(100,category('Electricity')),row(200,category('Reception Staff Wages')),row(300,category('Bar Staff Wages')),row(400,category('Beer'),{treatment:'INVENTORY'}),row(50,null,{source:'BAR_PURCHASE',barPurchaseId:'BAR-original',treatment:'UNCLASSIFIED'})];
 expect(rows.map(expenseBusiness)).toEqual(['HOSTEL','HOSTEL','BAR','BAR','BAR']);
 const split=summarizeBusinessPnl(rows,'MXN',[{date:'2026-10-01',hostel:1000,bar:700}]);
 expect(split.HOSTEL).toMatchObject({recordedTotal:300,pnlCosts:300,income:1000,provisionalResult:700});
 expect(split.BAR).toMatchObject({recordedTotal:750,pnlCosts:300,nonPnlTotal:400,unclassifiedTotal:50,income:700,provisionalResult:null});
 const global=summarizeExpenses(rows,'2026-10','MXN',[{date:'2026-10-01',amount:1700,revision:1,confirmedAt:null}]);
 expect(split.HOSTEL.recordedTotal+split.BAR.recordedTotal).toBe(global.recordedTotal);expect(split.HOSTEL.pnlCosts+split.BAR.pnlCosts).toBe(global.pnlCosts);expect(split.HOSTEL.income!+split.BAR.income!).toBe(global.income.amount);
 expect(summarizeBusinessPnl(rows,'USD',[{date:'2026-10-01',hostel:1000,bar:700}]).BAR.income).toBeNull();
 expect(summarizeBusinessPnl(rows,'MXN',[{date:'2026-10-01',hostel:null,bar:null}]).HOSTEL.provisionalResult).toBeNull();
});
it('saves a historical global report with reconciled Hostel/Bar income and preserves older report identities',async()=>{
 await save({values:values({expenseDate:'2026-10-01'})});closedIncome();
 const before=await view('2026-10');expect(before.businessPnl.HOSTEL.income).toBe(3100);expect(before.businessPnl.BAR.income).toBe(620);expect(before.summary.income.amount).toBe(3720);
 await generateEndedAccountingMonth();const report=structuredClone(f.docs.get(scope).state.reports['2026-10'][0]);expect(report.businessPnl.HOSTEL.provisionalResult).toBe(3000);expect(report.businessPnl.BAR.provisionalResult).toBe(620);expect(report.summary.provisionalResult).toBe(3620);expect((await view('2026-10')).reportOutdated).toBe(false);
 // An actual old report lacks the new optional breakdown and must not become stale solely for this UI upgrade.
 delete f.docs.get(scope).state.reports['2026-10'][0].businessPnl;delete f.docs.get(scope).state.reports['2026-10'][0].businessSourceKey;expect((await view('2026-10')).reportOutdated).toBe(false);
 expect(f.docs.get(scope).state.reports['2026-10'][0].id).toBe(report.id);expect(f.docs.get(scope).state.reports['2026-10'][0].sourceKey).toBe(report.sourceKey);
 const restricted=await view('2026-10',{...profile,permissions:['MONEY_CONTROL']});expect(restricted.businessPnl.HOSTEL.income).toBeNull();expect(restricted.businessPnl.BAR.observedIncome).toBeNull();
});
it('detects a changed Hostel/Bar revenue split even if the global income has not changed',async()=>{
 await save({values:values({expenseDate:'2026-10-01'})});closedIncome();await generateEndedAccountingMonth();const original=structuredClone(f.docs.get(scope).state.reports['2026-10'][0]);
 const source=f.docs.get(`canonical:${ACCOUNTING_PROPERTY}:financial-daily-2026-10-01`).state.data;const cash=collectionDocument('2026-10-01',90,'2026-11-01T18:00:00Z',3);f.docs.set(cash.scope,cash);source.revenue.barRevenue=30;
 const result=await view('2026-10');expect(result.summary.income.amount).toBe(original.summary.income.amount);expect(result.reportOutdated).toBe(true);expect(f.docs.get(scope).state.reports['2026-10'][0]).toEqual(original);
});
it.each(['BBVA','LITTLE','CASH'])('records historical paid manual expenses with explicit %s metadata without creating a payment',async paidFromAccount=>{
 await save({values:values({expenseDate:'2026-10-01',paid:true,paymentDate:'2026-10-02',paidFromAccount})});
 const result=await view('2026-10');expect(result.summary.rows[0]).toMatchObject({paidFromAccount,paid:true,expenseDate:'2026-10-01',paymentDate:'2026-10-02',amount:100,treatment:'PNL_COST'});expect(result.summary.recordedTotal).toBe(100);
 expect([...f.docs.keys()]).toEqual([scope]);expect(f.docs.get(scope).state.expenses).toHaveLength(1);expect(f.docs.get(scope).state.expenses[0].history[0].after.paidFromAccount).toBe(paidFromAccount);
});
it.each(['LITTLE','BBVA','CASH',null])('an account-only edit to %s preserves the complete financial report and its freshness while retaining CAS and history',async paidFromAccount=>{
 await save({values:values({expenseDate:'2026-10-01',paid:true,paidFromAccount:'BBVA'})});closedIncome();await generateEndedAccountingMonth();
 const before=await view('2026-10'),record=structuredClone(f.docs.get(scope).state.expenses[0]),savedReport=structuredClone(before.report);if(!savedReport||!('summary'in savedReport))throw Error('Authorized report fixture must include its financial summary');
 await save({operationId:'synthetic-account-change',expenseId:record.id,expectedRecordRevision:record.revision,reason:'Record verified source account',values:values({expenseDate:'2026-10-01',paid:true,paidFromAccount})});
 const after=await view('2026-10');expect(after.report).toEqual(savedReport);expect(after.reportOutdated).toBe(false);
 const financial=({rows,...summary}:typeof after.summary)=>summary;expect(financial(after.summary)).toEqual(financial(before.summary));
 const updated=f.docs.get(scope).state.expenses[0];expect(updated.id).toBe(record.id);expect(updated.createdAt).toBe(record.createdAt);expect(updated.revision).toBe(2);expect(updated.history.slice(0,1)).toEqual(record.history);expect(updated.history[1]).toMatchObject({before:{paidFromAccount:'BBVA'},after:{paidFromAccount},actor});expect(f.docs.get(scope).state.expenses).toHaveLength(1);
 if(paidFromAccount!=='BBVA'){await changeAccounting({action:'GENERATE',operationId:'synthetic-same-report',propertyId:ACCOUNTING_PROPERTY,expectedRevision:f.docs.get(scope).revision,period:'2026-10'},profile,actor);expect(f.docs.get(scope).state.reports['2026-10'][1].summary).toEqual(savedReport!.summary);}
});
it.each(['LITTLE','CASH'])('legacy paid records remain unassigned, classify with %s in one edit, and older clients cannot erase it',async paidFromAccount=>{
 await save({values:values({paid:true,treatment:'UNCLASSIFIED'})});const old=f.docs.get(scope).state.expenses[0];expect((await view()).summary.rows[0].paidFromAccount).toBeUndefined();
 await save({operationId:'synthetic-classify-account',expenseId:old.id,expectedRecordRevision:1,reason:'Classify existing paid actual',values:values({paid:true,treatment:'PNL_COST',category:expenseTaxonomy[0],paidFromAccount})});
 const classified=structuredClone(f.docs.get(scope).state.expenses[0]);expect(classified).toMatchObject({id:old.id,paid:true,amount:100,paidFromAccount,category:expenseTaxonomy[0],treatment:'PNL_COST'});
 await save({operationId:'synthetic-legacy-client-edit',expenseId:old.id,expectedRecordRevision:2,reason:'Correct description using older client',values:values({paid:true,description:'Reviewed receipt',category:expenseTaxonomy[0]})});expect((await view()).summary.rows[0].paidFromAccount).toBe(paidFromAccount);expect(f.docs.get(scope).state.expenses).toHaveLength(1);
});
it('repeated account edits and an older-client resave preserve report freshness, while a real financial change invalidates it',async()=>{
 await save({values:values({expenseDate:'2026-10-01',paid:true})});closedIncome();await generateEndedAccountingMonth();const report=structuredClone((await view('2026-10')).report),id=f.docs.get(scope).state.expenses[0].id;
 for(const [index,paidFromAccount] of ['BBVA','LITTLE'].entries()){
  await save({operationId:`synthetic-account-repeat-${index}`,expenseId:id,expectedRecordRevision:index+1,reason:'Verified account',values:values({expenseDate:'2026-10-01',paid:true,paidFromAccount})});
  expect((await view('2026-10')).reportOutdated).toBe(false);
 }
 await save({operationId:'synthetic-old-client-account-resave',expenseId:id,expectedRecordRevision:3,reason:'Old client resave',values:values({expenseDate:'2026-10-01',paid:true})});
 expect((await view('2026-10')).reportOutdated).toBe(false);expect(f.docs.get(scope).state.expenses[0].paidFromAccount).toBe('LITTLE');
 await save({operationId:'synthetic-real-amount-correction',expenseId:id,expectedRecordRevision:4,reason:'Correct actual receipt amount',values:values({expenseDate:'2026-10-01',paid:true,amount:150,paidFromAccount:'LITTLE'})});
 const after=await view('2026-10');expect(after.reportOutdated).toBe(true);expect(after.report).toEqual(report);expect(after.summary.recordedTotal).toBe(150);expect(f.docs.get(scope).state.expenses[0].history).toHaveLength(5);
});
it.each(['legacy insertion order','reordered nested category'])('preserves legacy and newly generated report fingerprints for account-only edits with %s',async ordering=>{
 await save({values:values({expenseDate:'2026-10-01',paid:true})});
 const stored=f.docs.get(scope).state.expenses[0];
 const reordered={...stored,...(ordering==='reordered nested category'?{category:Object.fromEntries(Object.entries(stored.category).reverse())}:{})};
 f.docs.get(scope).state.expenses[0]=Object.fromEntries(Object.entries(reordered).reverse());
 closedIncome();const before=await view('2026-10'),legacyKey=createHash('sha256').update(JSON.stringify(before.summary)).digest('hex');
 await generateEndedAccountingMonth();const originalReport=structuredClone(f.docs.get(scope).state.reports['2026-10'][0]);expect(originalReport.sourceKey).toBe(legacyKey);
 const command={action:'SAVE',operationId:'synthetic-legacy-order-account',propertyId:ACCOUNTING_PROPERTY,expectedRevision:f.docs.get(scope).revision,expenseId:stored.id,expectedRecordRevision:1,reason:'Verified account only',values:values({expenseDate:'2026-10-01',paid:true,paidFromAccount:'BBVA'})};
 await changeAccounting(command,profile,actor);expect((await view('2026-10')).reportOutdated).toBe(false);expect(f.docs.get(scope).state.reports['2026-10'][0]).toEqual(originalReport);
 expect((await changeAccounting(command,profile,actor)).replayed).toBe(true);expect(f.docs.get(scope).state.expenses[0].history).toHaveLength(2);
 await changeAccounting({action:'GENERATE',operationId:'synthetic-legacy-order-report',propertyId:ACCOUNTING_PROPERTY,expectedRevision:f.docs.get(scope).revision,period:'2026-10'},profile,actor);
 const nextReport=structuredClone(f.docs.get(scope).state.reports['2026-10'][1]);expect(nextReport.sourceKey).toBe(legacyKey);expect(JSON.stringify(nextReport.summary)).toBe(JSON.stringify(originalReport.summary));
 await save({operationId:'synthetic-legacy-order-second-account',expenseId:stored.id,expectedRecordRevision:2,reason:'Verified another account',values:values({expenseDate:'2026-10-01',paid:true,paidFromAccount:'LITTLE'})});expect((await view('2026-10')).reportOutdated).toBe(false);
 expect(f.docs.get(scope).state.reports['2026-10']).toEqual([originalReport,nextReport]);
 await save({operationId:'synthetic-legacy-order-financial-change',expenseId:stored.id,expectedRecordRevision:3,reason:'Correct actual amount',values:values({expenseDate:'2026-10-01',paid:true,paidFromAccount:'LITTLE',amount:150})});
 const changed=await view('2026-10');expect(changed.reportOutdated).toBe(true);expect(changed.summary.recordedTotal).toBe(150);expect(f.docs.get(scope).state.reports['2026-10']).toEqual([originalReport,nextReport]);expect(f.docs.get(scope).state.expenses[0].history).toHaveLength(4);
});
it.each([{paid:false,paidFromAccount:'BBVA'},{paid:null,paidFromAccount:'LITTLE'},{paid:true,paidFromAccount:'OTHER'},{paid:true,paidFromAccount:['BBVA']},{paid:true,paidFromAccount:'BBVA',barPurchaseId:'BAR-1'},{paid:false,paidFromAccount:'CASH'},{paid:null,paidFromAccount:'CASH'},{paid:true,paidFromAccount:'CASH',barPurchaseId:'BAR-1'}])('rejects invalid/non-manual paid-account input without saving: %j',async extra=>{await expect(save({values:values(extra)})).rejects.toThrow(/paid manual expense/);expect(f.save).not.toHaveBeenCalled();});
it('account selection preserves idempotent replay, conflict rejection and unknown-save recovery',async()=>{
 const command={action:'SAVE',operationId:'synthetic-paid-account-id',propertyId:ACCOUNTING_PROPERTY,expectedRevision:0,values:values({paid:true,paidFromAccount:'LITTLE'})};
 f.uncertain=true;await expect(changeAccounting(command,profile,actor)).rejects.toThrow(/uncertain/);f.uncertain=false;
 expect(await changeAccounting(command,profile,actor)).toMatchObject({replayed:true});const record=f.docs.get(scope).state.expenses[0];expect(record.history).toHaveLength(1);expect(record.paidFromAccount).toBe('LITTLE');
 await expect(changeAccounting({...command,values:values({paid:true,paidFromAccount:'BBVA'})},profile,actor)).rejects.toThrow(/another intent/);
 f.conflict=true;await expect(save({operationId:'synthetic-conflicting-account',expenseId:record.id,expectedRecordRevision:1,reason:'Verified source',values:values({paid:true,paidFromAccount:'BBVA'})})).rejects.toThrow();expect(f.docs.get(scope).state.expenses[0]).toEqual(record);
});
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-13T18:00:00Z'));f.docs=new Map();f.save.mockClear();f.conflict=false;f.uncertain=false;f.failRead=false;f.auth=null;});afterEach(()=>vi.useRealTimers());
it.each(['2026-02-30','2026-13-01','2026-11-14','invalid'])('denies invalid/future actual date %s',date=>expect(()=>expenseValues(values({expenseDate:date}))).toThrow());
it('validates canonical taxonomy and keeps expense/payment dates separate',()=>{expect(expenseValues(values({expenseDate:'2025-01-01',paid:true,paymentDate:'2026-11-12'})).expenseDate).toBe('2025-01-01');expect(()=>expenseValues(values({category:{level1:'fake',level2:'fake',level3:'fake'}}))).toThrow();expect(()=>expenseValues(values({amount:0}))).toThrow();expect(()=>expenseValues(values({amount:1.001}))).toThrow();expect(()=>expenseValues(values({currency:'FAKE'}))).toThrow();});
it('reconciles CDMX month rollover at midnight without the 07:00 House boundary',()=>{expect(previousAccountingMonth(new Date('2026-12-01T05:59:59Z'))).toBe('2026-10');expect(previousAccountingMonth(new Date('2026-12-01T06:00:00Z'))).toBe('2026-11');expect(monthDates('2026-02')).toHaveLength(28);});
it('persists, reopens and reads the same saved actual through a second authorized accountant',async()=>{await save();const first=await view(),second=await readAccounting('2026-11','MXN',{...profile,id:'synthetic-second'},'second');expect(first.summary.recordedTotal).toBe(100);expect(second.summary.rows).toEqual(first.summary.rows);expect(first.summary.income.amount).toBeNull();expect(first.summary.provisionalResult).toBeNull();expect(f.docs.get(scope).state.expenses[0].history[0].actor).toEqual(actor);});
it('does not count paid requests, estimates or transfers as actual expenses',async()=>{expect((await view()).summary.recordedTotal).toBe(0);expect(f.save).not.toHaveBeenCalled();});
it('keeps currencies separate and makes no exchange-rate assumption',async()=>{await save({values:values({currency:'USD'})});expect((await view()).summary.recordedTotal).toBe(0);const usd=await readAccounting('2026-11','USD',profile,actor.id);expect(usd.summary.recordedTotal).toBe(100);expect(usd.summary.income.amount).toBeNull();});
it('never labels observed MXN income or daily amounts as foreign currency',()=>{const report=summarizeExpenses([],'2026-10','USD',[{date:'2026-10-01',amount:120,revision:1,confirmedAt:'2026-11-01T18:00:00Z'}]);expect(report.income.amount).toBeNull();expect(report.income.observedAmount).toBeNull();expect(report.income.days[0].amount).toBeNull();expect(report.provisionalResult).toBeNull();});
it('links one payment to one actual across reporting months and never creates another payment',async()=>{await save({values:values({paymentRequestId:'PAY-1'})});await expect(save({operationId:'synthetic-second-op',values:values({expenseDate:'2026-10-01',paymentRequestId:'PAY-1'})})).rejects.toThrow(/already linked/);expect(f.save.mock.calls.every(c=>c[0]===scope)).toBe(true);});
it('includes canonical Bar purchases once and saves classification metadata without another purchase',async()=>{const purchase={id:'BAR-1',purchaseDate:'2026-11-01',amount:300,currency:'MXN',supplier:{name:null},invoiceReference:null};f.docs.set(`bar-purchases:${ACCOUNTING_PROPERTY}:2026-11`,{revision:5,state:{schemaVersion:1,period:'2026-11',currency:'MXN',purchases:[purchase]}});expect((await view()).summary.unclassifiedCount).toBe(1);await save({values:values({barPurchaseId:'BAR-1',amount:300,treatment:'INVENTORY'})});const saved=await view();expect(saved.summary.rows).toHaveLength(1);expect(saved.summary.recordedTotal).toBe(300);expect(saved.summary.pnlCosts).toBe(0);expect(f.docs.get(`bar-purchases:${ACCOUNTING_PROPERTY}:2026-11`).revision).toBe(5);await expect(save({operationId:'synthetic-duplicate-bar',values:values({barPurchaseId:'BAR-1',amount:300})})).rejects.toThrow(/already linked/);});
it('rejects invented links and mutated canonical Bar amounts',async()=>{await expect(save({values:values({paymentRequestId:'UNKNOWN'})})).rejects.toThrow(/unavailable/);await expect(save({values:values({barPurchaseId:'UNKNOWN'})})).rejects.toThrow(/must match/);expect(f.save).not.toHaveBeenCalled();});
it('edits an existing stable ID with immutable before/after history and an explicit reason',async()=>{await save();const old=f.docs.get(scope).state.expenses[0];await save({expenseId:old.id,expectedRecordRevision:1,operationId:'synthetic-edit-one',reason:'Correct actual date and amount',values:values({expenseDate:'2026-10-31',amount:150})});const updated=f.docs.get(scope).state.expenses[0];expect(updated.id).toBe(old.id);expect(updated.history).toHaveLength(2);expect(updated.history[1]).toMatchObject({before:{amount:100},after:{amount:150}});expect((await view()).summary.recordedTotal).toBe(0);expect((await view('2026-10')).summary.recordedTotal).toBe(150);});
it('rejects stale document/record revisions and a CAS conflict without replay',async()=>{await expect(save({expectedRevision:10})).rejects.toThrow(/changed elsewhere/);f.conflict=true;await expect(save()).rejects.toThrow(/Nothing saved/);expect(f.save).toHaveBeenCalledTimes(1);expect(f.docs.has(scope)).toBe(false);});
it('recovers an uncertain save through readback and a same-intent explicit retry, never a duplicate',async()=>{f.uncertain=true;await expect(save()).rejects.toThrow(/uncertain/);expect((await view()).summary.rows).toHaveLength(1);f.uncertain=false;expect((await save()).replayed).toBe(true);expect(f.save).toHaveBeenCalledTimes(1);await expect(save({values:values({amount:120})})).rejects.toThrow(/another intent/);});
it('recovers a committed receipt without another write and cannot cancel a committed expense',async()=>{
 const command={action:'SAVE',operationId:'synthetic-operation-1',propertyId:ACCOUNTING_PROPERTY,expectedRevision:0,values:values()};
 f.uncertain=true;await expect(changeAccounting(command,profile,actor)).rejects.toThrow(/uncertain/);f.uncertain=false;
 expect((await accountingOperation(profile,actor.id,command.operationId)).status).toBe('COMMITTED');
 expect((await reconcileAccounting(command,1,profile,actor)).status).toBe('COMMITTED');expect(f.save).toHaveBeenCalledTimes(1);expect((await view()).summary.rows).toHaveLength(1);
});
it('fences an unsaved original intent atomically so late completion or explicit retry cannot apply it',async()=>{
 const command={action:'SAVE',operationId:'synthetic-cancelled-op',propertyId:ACCOUNTING_PROPERTY,expectedRevision:0,values:values()};
 expect((await accountingOperation(profile,actor.id,command.operationId)).status).toBe('NOT_FOUND');expect(f.save).not.toHaveBeenCalled();
 expect((await reconcileAccounting(command,0,profile,actor)).status).toBe('CANCELLED');await expect(changeAccounting(command,profile,actor)).rejects.toThrow(/canonically cancelled/);
 expect((await view()).summary.rows).toHaveLength(0);expect(f.docs.get(scope).state.operations[0]).toMatchObject({actorId:actor.id,actorName:actor.name,outcome:'CANCELLED'});
});
it('keeps reconciliation revision checks and rejects another actor, property or changed intent',async()=>{
 const command={action:'SAVE',operationId:'synthetic-cancelled-op',propertyId:ACCOUNTING_PROPERTY,expectedRevision:0,values:values()};await save();
 await expect(reconcileAccounting(command,0,profile,actor)).rejects.toThrow(/changed during reconciliation/);
 await reconcileAccounting(command,1,profile,actor);
 await expect(accountingOperation(profile,'other-actor',command.operationId)).rejects.toThrow(/another actor/);
 await expect(reconcileAccounting({...command,values:values({amount:101})},2,profile,actor)).rejects.toThrow(/another actor or intent/);
 await expect(reconcileAccounting(command,2,{...profile,properties:['other']},actor)).rejects.toThrow(/matching property/);
 expect((await view()).summary.recordedTotal).toBe(100);
});
it('fails before a shared-store write at the explicit ledger capacity without deleting history',async()=>{
 const original={...emptyExpenseLedger(ACCOUNTING_PROPERTY),operations:[{id:'synthetic-old-history',intent:'x'.repeat(ACCOUNTING_LEDGER_MAX_BYTES),actorId:actor.id,recordId:'2026-10:old',at:'2026-11-01T18:00:00Z'}]};f.docs.set(scope,{revision:1,state:structuredClone(original)});
 await expect(save()).rejects.toThrow(/2 MiB safety bound/);expect(f.save).not.toHaveBeenCalled();expect(f.docs.get(scope).state).toEqual(original);
});
it('never leaks staged cancellation or expense mutations into a shared read object when CAS fails',async()=>{
 const state=emptyExpenseLedger(ACCOUNTING_PROPERTY);f.docs.set(scope,{revision:1,state});f.conflict=true;
 // Actual shared reads can deduplicate an object. Stage on a private copy only.
 const clone=vi.spyOn(globalThis,'structuredClone').mockImplementationOnce(v=>v);
 await expect(reconcileAccounting({action:'SAVE',operationId:'synthetic-isolated-cancel',propertyId:ACCOUNTING_PROPERTY,expectedRevision:1,values:values()},1,profile,actor)).rejects.toThrow(/Nothing saved/);
 clone.mockRestore();expect(state.operations).toHaveLength(0);expect(state.expenses).toHaveLength(0);
});
it('withholds saved totals on failed/malformed storage rather than manufacturing zero',async()=>{f.failRead=true;await expect(view()).rejects.toThrow();f.failRead=false;f.docs.set(scope,{revision:1,state:{...emptyExpenseLedger(ACCOUNTING_PROPERTY),expenses:'corrupt'}});await expect(view()).rejects.toThrow(/unreadable/);});
it.each(Object.keys(rolePermissions) as Array<keyof typeof rolePermissions>)('%s keeps existing Money Control/property boundaries',role=>{const p={...profile,permissions:rolePermissions[role]};if(hasPermission(p,'MONEY_CONTROL'))expect(()=>accountingAccess(p,ACCOUNTING_PROPERTY)).not.toThrow();else expect(()=>accountingAccess(p,ACCOUNTING_PROPERTY)).toThrow();expect(()=>accountingAccess({...p,properties:['other']},ACCOUNTING_PROPERTY)).toThrow();});
it('hides income from a Money-only profile without fetching the financial domains',async()=>{await save();const data=await view('2026-11',{...profile,permissions:['MONEY_CONTROL']});expect(data.incomeAllowed).toBe(false);expect(data.summary.income.amount).toBeNull();});
it('generates an idempotent provisional month-end report, without closing or touching House/Bar',async()=>{expect((await generateEndedAccountingMonth()).status).toBe('NOT_STARTED');await save();closedIncome();expect((await generateEndedAccountingMonth()).status).toBe('GENERATED_PROVISIONAL');const writes=f.save.mock.calls.length;expect((await generateEndedAccountingMonth()).status).toBe('ALREADY_GENERATED');expect(f.save).toHaveBeenCalledTimes(writes);expect(f.docs.get(scope).state.reports['2026-10'][0].status).toBe('PROVISIONAL');});
it('requires complete income and classified amounts before an explicit Accounting close',async()=>{await save({values:values({expenseDate:'2026-10-01',treatment:'UNCLASSIFIED'})});await generateEndedAccountingMonth();const close=()=>changeAccounting({action:'CLOSE',period:'2026-10',propertyId:ACCOUNTING_PROPERTY,operationId:'synthetic-close-op',expectedRevision:f.docs.get(scope).revision,reason:'Reviewed complete',completeness:{income:true,expenses:true,inventoryAndOtherCosts:true}},profile,actor);await expect(close()).rejects.toThrow(/prevents final close/);closedIncome();await expect(close()).rejects.toThrow(/prevents final close/);});
it('closes a reviewed report, protects it from edits, and reopens with preserved history for correction',async()=>{await save({values:values({expenseDate:'2026-10-01'})});closedIncome();await generateEndedAccountingMonth();const command=(action:string,operationId:string)=>changeAccounting({action,period:'2026-10',propertyId:ACCOUNTING_PROPERTY,operationId,expectedRevision:f.docs.get(scope).revision,reason:'Synthetic Accounting review',completeness:{income:true,expenses:true,inventoryAndOtherCosts:true}},profile,actor);await command('CLOSE','synthetic-close-op');const final=structuredClone(f.docs.get(scope).state.reports['2026-10'][1]);expect(final.summary.provisionalResult).toBe(3620);const record=f.docs.get(scope).state.expenses[0];await expect(save({operationId:'synthetic-closed-edit',expenseId:record.id,expectedRecordRevision:1,reason:'Correction',values:values({expenseDate:'2026-10-02'})})).rejects.toThrow(/closed/);await command('REOPEN','synthetic-reopen-op');expect(f.docs.get(scope).state.reports['2026-10'][1]).toEqual(final);expect(f.docs.get(scope).state.reports['2026-10'][2].status).toBe('PROVISIONAL');});
it('does not accept stale/wrong-property/partial/estimated income as complete',()=>{const fact={property:{id:'other'},date:'2026-10-01',currency:'MXN',completeness:'COMPLETE'} as any;expect(incomeDay(fact,'2026-10-01',ACCOUNTING_PROPERTY,1,'2026-11-01T18:00:00Z').amount).toBeNull();expect(incomeDay(null,'2026-10-01',ACCOUNTING_PROPERTY,null,null).amount).toBeNull();});
it('uses original financial evidence and matching live/archive basis rather than renewing it from saved metadata',()=>{
 closedIncome();const date='2026-10-01',fact=f.docs.get(`canonical:${ACCOUNTING_PROPERTY}:financial-daily-${date}`).state.data;
 expect(incomeDay(fact,date,ACCOUNTING_PROPERTY,2,'2026-11-01T18:00:00Z').amount).toBe(120);
 expect(incomeDay({...fact,asOf:'2026-10-01T18:00:00Z'},date,ACCOUNTING_PROPERTY,2,'2026-11-01T18:00:00Z').amount).toBeNull();
 expect(incomeDay({...fact,sources:{...fact.sources,parrot:{status:'LIVE',basis:'LAST_CONFIRMED',sourceState:'LAST_CONFIRMED'}}},date,ACCOUNTING_PROPERTY,2,'2026-11-01T18:00:00Z').amount).toBeNull();
 const today={...fact,date:'2026-11-13',asOf:'2026-11-13T17:50:00Z',sources:{...fact.sources,parrot:{status:'LIVE',basis:'LIVE_INTRADAY',sourceState:'LIVE'}}};
 expect(incomeDay(today,today.date,ACCOUNTING_PROPERTY,2,'2026-11-13T18:00:00Z').amount).toBeNull();
 expect(incomeDay({...today,asOf:'2026-11-13T17:59:00Z'},today.date,ACCOUNTING_PROPERTY,2,'2026-11-13T18:00:00Z').amount).toBe(120);
});
it('API denies signed-out, wrong-property and unprivileged readers before exposing expenses',async()=>{expect((await GET(new Request('https://synthetic.invalid/api/money/expenses'))).status).toBe(401);f.auth={profile:{...profile,properties:['other']},user:{id:actor.id,displayName:actor.name}};expect((await GET(new Request('https://synthetic.invalid/api/money/expenses'))).status).toBe(403);f.auth={profile,user:{id:actor.id,displayName:actor.name}};expect((await GET(new Request('https://synthetic.invalid/api/money/expenses?propertyId=other'))).status).toBe(403);expect((await POST(new Request('https://synthetic.invalid/api/money/expenses',{method:'POST',body:JSON.stringify({action:'SAVE',propertyId:ACCOUNTING_PROPERTY,operationId:'synthetic-route-create',expectedRevision:0,values:values()})}))).status).toBe(200);expect((await GET(new Request('https://synthetic.invalid/api/money/expenses'))).status).toBe(200);});


describe('Cash expenses use the Accounting ledger',()=>{
 const cash=(extra={})=>values({paid:true,paidFromAccount:'CASH',cashSource:'PETTY_CASH',paymentDate:'2026-11-01',amount:156.75,...extra});
 it('posts once into costs, replays the same operation and rejects duplicate new operations',async()=>{
  const first=await save({values:cash()});
  expect(await save({values:cash()})).toMatchObject({recordId:first.recordId,replayed:true});
  await expect(save({operationId:'different-cash-id',values:cash({description:'  Synthetic   electricity ACTUAL  '})})).rejects.toThrow(/duplicate/i);
  const a=await view();expect(a.summary.rows).toHaveLength(1);
  expect(a.summary.pnlCosts).toBe(156.75);expect(a.businessPnl.HOSTEL.pnlCosts).toBe(156.75);
  expect(a.summary.rows[0]).toMatchObject({cashSource:'PETTY_CASH',paidFromAccount:'CASH'});
  const row=a.summary.rows[0];
  await save({expenseId:row.id,expectedRecordRevision:row.revision,operationId:'cash-correction',reason:'Inventory',values:cash({treatment:'INVENTORY'})});
  const b=await view();expect(b.summary.rows).toHaveLength(1);expect(b.summary.pnlCosts).toBe(0);
  expect(b.summary.nonPnlTotal).toBe(156.75);
 });
 it('permits exactly MX$5,000',async()=>{
  await save({values:cash({amount:5000})});
  expect((await view()).summary.pnlCosts).toBe(5000);
 });
 it.each([{amount:5000.01},{amount:100000},{amount:-1},{amount:1.999},{cashSource:'BANK'},{paid:false},{paidFromAccount:'BBVA'},{treatment:'UNCLASSIFIED'},{receiptPath:'bad'}])('refuses invalid cash input %j before writing',async extra=>{
  await expect(save({values:cash(extra)})).rejects.toThrow();expect(f.docs.has(scope)).toBe(false);
 });
});

describe('Front Desk cash entry only',()=>{
 const user={id:'desk-a',displayName:'Synthetic desk',role:'Reception',active:true};
 const desk:AccessProfile={...profile,permissions:['FRONT_DESK_VIEW']};
 const expense=values({paid:true,paidFromAccount:'CASH',cashSource:'RECEPTION_DRAWER',paymentDate:'2026-11-01'});
 const body={action:'POST',operationId:'desk-test-operation',values:expense};
 const check={action:'CHECK',operationId:body.operationId};
 const send=(input:unknown)=>cashEntry(new Request('https://synthetic.invalid/api/money/cash/entry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}));
 beforeEach(()=>{f.auth={user,profile:desk}});
 it.each(['Reception','Front Desk Lead','Night Staff'])('accepts %s once with a private confirmation and no ledger access',async role=>{
  f.auth.user={...user,role};
  const first=await send(body);expect(first.status).toBe(200);
  const proof=await first.json();
  expect(proof).toEqual({confirmed:true,code:expect.stringMatching(/^EXP-[a-f0-9]{24}$/)});
  expect(await (await send(body)).json()).toEqual(proof);
  expect(await (await send(check)).json()).toEqual(proof);
  expect((await view()).summary.pnlCosts).toBe(100);
  expect((await GET(new Request('https://synthetic.invalid/api/money/expenses'))).status).toBe(403);
  expect((await POST(new Request('https://synthetic.invalid/api/money/expenses',{method:'POST',body:JSON.stringify({action:'SAVE',propertyId:ACCOUNTING_PROPERTY})}))).status).toBe(403);
  f.auth.user={...user,id:'other'};
  expect(await (await send(check)).json()).toEqual({confirmed:false});
  const duplicate=await send(body);
  expect(duplicate.status).toBe(409);expect(await duplicate.text()).not.toContain(proof.code);
  expect((await view()).summary.rows).toHaveLength(1);
 });
 it('denies restricted, inactive, wrong-property, volunteer and unrelated sessions before Accounting reads',async()=>{
  f.failRead=true;
  for(const role of ['Reception','Night Staff']){
   f.auth={user:{...user,role},profile:{...profile,permissions:['HOUSE_COVERAGE_VIEW']}};
   expect((await send(body)).status).toBe(403);
  }
  for(const candidate of [{...user,active:false},{...user,role:'Volunteer'},{...user,role:'Bar'}]){
   f.auth={user:candidate,profile:desk};expect((await send(check)).status).toBe(403);
  }
  f.auth={user,profile:{...desk,properties:['other']}};expect((await send(body)).status).toBe(403);
  expect(canEnterDeskCash(user,null)).toBe(false);
  f.auth=null;expect((await send(body)).status).toBe(401);expect(f.save).not.toHaveBeenCalled();
 });
 it('rejects spoofed commands, over-limit, bank, linked, unclassified and payroll entries',async()=>{
  for(const extra of [{action:'DELETE'},{action:'CLOSE'},{expenseId:'other'},{expectedRevision:0},{role:'Owner'},{propertyId:'other'}]){
   expect((await send({...body,...extra})).status).toBe(400);
  }
  for(const extra of [{amount:5000.01},{amount:100000},{amount:1000},{cashSource:undefined},{paidFromAccount:'BBVA'},{paid:false},{paymentRequestId:'PAY-1'},{barPurchaseId:'B-1'},{paymentDate:null},{currency:'USD'},{treatment:'UNCLASSIFIED'},{category:expenseTaxonomy[0]}]){
   expect((await send({...body,values:{...expense,...extra}})).status).toBe(400);
  }
  expect(f.save).not.toHaveBeenCalled();
  const max={...body,values:{...expense,amount:5000}};
  expect((await send({...max,confirmation:500})).status).toBe(400);
  expect((await send({...max,confirmation:5000})).status).toBe(200);
  expect((await view()).summary.pnlCosts).toBe(5000);
 });
 it('recovers a lost response using only the author’s operation and keeps inventory outside direct costs',async()=>{
  f.uncertain=true;
  expect((await send({...body,values:{...expense,treatment:'INVENTORY'}})).status).toBe(503);
  f.uncertain=false;
  expect((await (await send(check)).json()).confirmed).toBe(true);
  expect((await view()).summary.nonPnlTotal).toBe(100);
  expect((await view()).summary.pnlCosts).toBe(0);
 });
});
