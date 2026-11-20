import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,expect,it,vi} from 'vitest';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {emptyExpenseLedger,type ExpenseRecord} from '@/domain/accounting-expenses';
import {emptyBarPurchaseLedger,recordedBarPurchases,type BarPurchase} from '@/domain/bar-purchases';
import {purchaseExpenseCoverage} from '@/domain/bar-purchase-expense-coverage';
import {BarAlcoholDynamicCost} from '@/components/BarAlcoholDynamicCost';
const f=vi.hoisted(()=>({document:null as any,read:vi.fn(),fail:false}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>{f.read(scope);if(f.fail)throw Error('private storage failure');return structuredClone(f.document);}}));
import {withPurchaseExpenseCoverage} from '@/server/accounting-expenses';
const property='8335835769864192',period='2026-11';
const category=expenseTaxonomy.find(c=>c.level1==='Operations'&&c.level2==='Bar'&&c.level3==='Liquor')!;
const expense=(id='synthetic-expense',patch:Partial<ExpenseRecord>={}):ExpenseRecord=>({id,propertyId:property,revision:1,createdAt:'2026-11-19T12:00:00Z',expenseDate:'2026-11-10',category,amount:100,currency:'MXN',description:'Synthetic mixed invoice',supplier:'Private synthetic supplier',reference:'Private synthetic reference',paid:true,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:'PNL_COST',history:[],...patch});
const purchase=(id='synthetic-purchase',patch:Partial<BarPurchase>={}):BarPurchase=>({id,operationId:'synthetic-original',intent:'synthetic',recordedAt:'2026-11-19T12:00:00Z',purchaseDate:'2026-11-10',currency:'MXN',supplier:{uuid:null,name:null},invoiceReference:null,orderId:null,sourceAsOf:null,lines:[],amount:100,actor:{actorUserId:'synthetic-owner',actorName:'Synthetic Owner',actorRole:'Owner',actorUserCode:'XX'},...patch});
const fact=(purchases:BarPurchase[]=[])=>recordedBarPurchases({...emptyBarPurchaseLedger(period),purchases,removedPurchases:[purchase('voided',{voided:{at:'2026-11-18T12:00:00Z',actor:{id:'synthetic',name:'Synthetic'},reason:'Synthetic void',operationId:'synthetic-void'}})]});
const profile=(permissions=['BAR_STOCK_VIEW','MONEY_CONTROL'],properties=[property])=>({id:'synthetic-owner',label:'Synthetic',mode:'USER' as const,permissions:permissions as any,properties});
const view=(purchases:BarPurchase[]=[])=>({propertyId:property,purchaseMonth:period,purchaseRevision:6,purchases,purchaseFact:fact(purchases)});
beforeEach(()=>{f.read.mockClear();f.fail=false;f.document={revision:399,state:{...emptyExpenseLedger(property),expenses:[expense()]}};vi.stubGlobal('React',React);});

it('reproduces the false ledger zero and shows saved category costs without inventing purchase dates or resurrecting voids',()=>{
 const amounts=[5000,1030,3759.34,14830.93,3300,368,905,1160,1330,5000,260,430,19,6794.28,37452.95,520,1685,1716,1020,453,3300,10172.60,31189.63,6908,340];
 const rows=amounts.map((amount,i)=>expense(`synthetic-${i}`,{amount})),before=JSON.stringify(rows),result=purchaseExpenseCoverage(fact(),[],rows);
 expect(fact().amount).toBe(0);expect(result).toMatchObject({amount:null,status:'UNAVAILABLE',expenseCoverage:{state:'AVAILABLE',amount:138943.73,count:25,linkedCount:0}});expect(JSON.stringify(rows)).toBe(before);
});
it('reconciles only explicit active purchase IDs once; does not deduplicate distinct same-date/same-amount expenses',()=>{
 const p=purchase(),rows=[expense('linked-1',{barPurchaseId:p.id}),expense('linked-2',{barPurchaseId:p.id}),expense('unlinked-1'),expense('unlinked-2')];
 expect(purchaseExpenseCoverage(fact([p]),[p],rows)).toMatchObject({amount:100,expenseCoverage:{amount:200,count:2,linkedCount:2,unresolvedLinks:0}});
});
it('never adds voided, missing or moved purchase links as new purchases',()=>{
 const rows=[expense('missing',{barPurchaseId:'missing'}),expense('voided',{barPurchaseId:'voided'}),expense('moved',{barPurchaseId:'other-month'})];
 expect(purchaseExpenseCoverage(fact(),[],rows)).toMatchObject({amount:null,expenseCoverage:{amount:0,count:0,unresolvedLinks:3}});
});
it('uses exact classifications and expense month/MXN, excluding unpaid/unknown costs and voids without text guesses',()=>{
 const other=expenseTaxonomy.find(c=>c.level2==='Bar'&&c.level3!=='Beer'&&c.level3!=='Liquor')!;
 const rows=[expense('cake',{description:'Synthetic cake as classified',amount:19}),expense('mixed',{description:'Synthetic liquor and mixers',amount:21}),expense('other',{category:other,description:'alcohol',amount:999}),expense('last-month',{expenseDate:'2026-10-31'}),expense('next-month',{expenseDate:'2026-12-01'}),expense('usd',{currency:'USD'}),expense('unpaid',{paid:false}),expense('unknown',{paid:null}),expense('voided',{voided:{at:'2026-11-19',actor:{id:'synthetic',name:'Synthetic'},reason:'Synthetic',operationId:'synthetic-void'}})];
 expect(purchaseExpenseCoverage(fact(),[],rows)).toMatchObject({amount:null,expenseCoverage:{amount:40,count:2,pendingCount:2,otherCurrencies:1}});
});
it('distinguishes a saved empty source from absent/failed/restricted coverage, retaining a known positive purchase subtotal',()=>{
 expect(purchaseExpenseCoverage(fact(),[],[])).toMatchObject({amount:0,expenseCoverage:{state:'AVAILABLE',amount:0,count:0}});
 for(const state of ['UNAVAILABLE','RESTRICTED'] as const){expect(purchaseExpenseCoverage(fact(),[],null,state).amount).toBeNull();expect(purchaseExpenseCoverage(fact([purchase()]),[purchase()],null,state).amount).toBe(100);}
});
it('withholds malformed duplicate identities and inconsistent purchase dates/currencies',()=>{
 expect(purchaseExpenseCoverage(fact(),[],[expense(),expense()])).toMatchObject({amount:null,expenseCoverage:{state:'UNAVAILABLE'}});
 for(const purchases of [[purchase(),purchase()],[purchase('p',{purchaseDate:'2026-12-01'})],[purchase('p',{currency:'USD' as any})]])expect(purchaseExpenseCoverage(fact(purchases),purchases,[]).amount).toBeNull();
});
it('reads only the existing authorized saved ledger once, returns compact metadata and preserves the source and acknowledgement',async()=>{
 const before=JSON.stringify(f.document),p=purchase();const result=await withPurchaseExpenseCoverage(view([p]),profile());
 expect(f.read.mock.calls).toEqual([[`accounting-expenses:${property}`]]);expect(JSON.stringify(f.document)).toBe(before);expect(result.purchases).toEqual([p]);expect(result.purchaseRevision).toBe(6);expect(result.purchaseFact.expenseCoverage).toMatchObject({amount:100,count:1});
 const payload=JSON.stringify(result.purchaseFact);for(const privateValue of ['Private synthetic','Synthetic mixed','synthetic-expense','"history":','"supplier":','"reference":','"paymentRequestId":'])expect(payload).not.toContain(privateValue);
});
it.each([profile(['BAR_STOCK_VIEW']),profile(['MONEY_CONTROL'],['other-property'])])('does not read or disclose Expenses without the existing permission and property access',async reader=>{
 const result=await withPurchaseExpenseCoverage(view(),reader);expect(f.read).not.toHaveBeenCalled();expect(result.purchaseFact).toMatchObject({amount:null,expenseCoverage:{state:'RESTRICTED',amount:null,count:null}});
});
it('missing/corrupt/failed supporting reads cannot invalidate a durable purchase confirmation or expose diagnostics',async()=>{
 for(const doc of [null,{revision:1,state:{}},{revision:1,state:{...emptyExpenseLedger(property),expenses:[expense(),expense()]}}]){f.document=doc;expect((await withPurchaseExpenseCoverage(view([purchase()]),profile())).purchaseFact).toMatchObject({amount:100,expenseCoverage:{state:'UNAVAILABLE'}});}
 f.fail=true;const result=await withPurchaseExpenseCoverage(view([purchase()]),profile());expect(result.purchases[0].operationId).toBe('synthetic-original');expect(result.purchaseFact.amount).toBe(100);expect(JSON.stringify(result)).not.toContain('private storage');
});
it('projects selected/current month separately with one saved read and no stale-month bleed',async()=>{
 const old=purchase('old',{purchaseDate:'2026-10-31',amount:77}),oldFact={...fact([old]),period:'2026-10'};
 const result=await withPurchaseExpenseCoverage({...view([old]),purchaseMonth:'2026-10',purchaseFact:oldFact,currentPurchaseFact:fact(),currentPurchaseState:{purchaseMonth:period,purchases:[],purchaseFact:fact()}},profile());
 expect(f.read).toHaveBeenCalledTimes(1);expect(result.purchaseFact).toMatchObject({amount:77,period:'2026-10',expenseCoverage:{amount:0,count:0}});expect(result.currentPurchaseFact).toMatchObject({amount:null,period,expenseCoverage:{amount:100,count:1}});expect(result.currentPurchaseState?.purchaseFact).toEqual(result.currentPurchaseFact);
});
it('shows the expense amount and caveats beside the purchase metric in both existing views, not hidden in Details',()=>{
 vi.useFakeTimers();vi.setSystemTime('2026-11-20T18:00:00Z');try{for(const compact of [true,false]){
  const result=purchaseExpenseCoverage(fact(),[],[expense('synthetic',{amount:138943.73})]);
  const html=renderToStaticMarkup(<BarAlcoholDynamicCost items={[]} thresholds={[]} freshness="UNAVAILABLE" truncated={false} purchases={result} compact={compact} canReadSales={false}/>),visible=html.split('<details>')[0];
  for(const label of ['Unavailable','$138,943.73','expense-date basis','alcohol-only contents unconfirmed','no re-entry needed'])expect(visible).toContain(label);
  expect(html).not.toContain('<b>$0.00</b>');expect(html).not.toContain('Private synthetic');
 }}finally{vi.useRealTimers();}
});
