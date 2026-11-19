import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {incomeStatementMapping,statementCategoryKey,statementMappingFor} from '@/config/finance/income-statement-mapping';
import {incomeStatement,type IncomeStatementSource} from '@/domain/income-statement';
import {summarizeExpenses,expenseBusiness,type ExpenseRow} from '@/domain/accounting-expenses';
import {IncomeStatement} from '@/components/IncomeStatement';
const at='2026-11-19T16:00:00Z',now=()=>new Date(at),property='8335835769864192';
const dates=Array.from({length:19},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
const row=(name:string,amount:number,patch:Partial<ExpenseRow>={}):ExpenseRow=>({id:`SYN-${name}`,classificationId:`SYN-${name}`,revision:7,source:'ACCOUNTING',expenseDate:'2026-11-05',amount,currency:'MXN',category:{...expenseTaxonomy.find(c=>c.level3===name)!},description:`Original ${name}`,supplier:'Synthetic existing supplier',reference:'Original reference',paid:true,paidFromAccount:'BBVA',paymentDate:'2026-11-06',paymentRequestId:'SYN-PAY',barPurchaseId:null,treatment:'PNL_COST',...patch});
function fixture(rows:ExpenseRow[]=[row('Office Supplies',300),row('External Laundry Service Fees',200),row('Bar Staff Wages',1200),row('Beer',1000),row('Mortgage Interest Payment',50)]):IncomeStatementSource{
 const evidence=dates.map(date=>({date,hostel:{amount:1000,observedAmount:1000,confirmedAt:date===dates.at(-1)?at:'2026-11-19T12:00:00Z',state:date===dates.at(-1)?'INTRADAY':'CLOSED'},bar:{amount:500,observedAmount:500,confirmedAt:date===dates.at(-1)?at:'2026-11-19T12:00:00Z',state:date===dates.at(-1)?'INTRADAY':'CLOSED'}}));
 return{propertyId:property,period:'2026-11',currency:'MXN',incomeAllowed:true,summary:summarizeExpenses(rows,'2026-11','MXN',dates.map(date=>({date,amount:1500,revision:1,confirmedAt:at}))),incomeEvidence:{days:evidence,archiveReadFailed:false}};
}
function freeze<T>(v:T):T{if(v&&typeof v==='object'){Object.freeze(v);for(const child of Object.values(v))freeze(child);}return v;}
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(at);vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it('maps every exact existing taxonomy leaf once, with explicit pending allocation rather than name guesses',()=>{
 const expected=expenseTaxonomy.map(statementCategoryKey).sort(),actual=incomeStatementMapping.map(m=>statementCategoryKey(m.category)).sort();
 expect(actual).toEqual(expected);expect(new Set(actual).size).toBe(expected.length);expect(incomeStatementMapping.filter(m=>m.line==='PENDING').every(m=>!!m.review)).toBe(true);
});
it('reconciles original recorded totals and line/support groups without mutating rows, metadata, versions or history',()=>{
 const source=freeze(fixture()),before=JSON.stringify(source),m=incomeStatement(source,'',now());
 expect(m.recordedCosts).toBe(2750);expect(m.services+m.operating+m.interest+m.pendingAllocation).toBe(m.recordedCosts);expect(m.groups.reduce((n,g)=>n+g.amount,0)).toBe(m.recordedCosts);expect(m.reconciled).toBe(true);expect(JSON.stringify(source)).toBe(before);
 expect(m.mapped.find(m=>m.row.paidFromAccount==='BBVA')!.row).toBe(source.summary.rows[0]);
});
it('shows a useful provisional MTD recorded result without requiring month-end close or inventing GAAP profit',()=>{
 const m=incomeStatement(fixture(),'',now());expect(m).toMatchObject({revenue:28500,recordedCosts:2750,recordedResult:25750,complete:true,pendingAllocation:2200});expect(m.recordedMargin).toBe(90.35);
 const html=renderToStaticMarkup(<IncomeStatement source={fixture()} business="" actorId="synthetic-owner"/>);expect(html).toContain('25,750.00');expect(html).toContain('Recorded result · provisional');expect(html).toContain('Net income');expect(html).toContain('External financial-statement adjustments require Accounting review');expect(html).not.toContain('EBITDA margin');
});
it('keeps direct payroll versus overhead pending and counts each wage once',()=>{
 const m=incomeStatement(fixture([row('Bar Staff Wages',1200),row('Reception Staff Wages',800)]),'',now());expect(m.pendingAllocation).toBe(2000);expect(m.services).toBe(0);expect(m.operating).toBe(0);expect(m.recordedCosts).toBe(2000);expect(m.groups.reduce((n,g)=>n+g.amount,0)).toBe(2000);
});
it('honors explicit saved treatments even when category wording suggests assets, stock, principal or taxes',()=>{
 const rows=[row('Major Room Renovations',500),row('Mortgage Principal Payment',400),row('Beer',300,{treatment:'INVENTORY'}),row('Mortgage Interest Payment',200,{treatment:'CAPITAL'}),row('Tourist/Occupancy Taxes',100,{treatment:'TAX_LIABILITY'}),row('Monthly Rent Payment',50,{treatment:'UNCLASSIFIED'})],source=fixture(rows),before=JSON.stringify(rows),m=incomeStatement(source,'',now());
 expect(m).toMatchObject({recordedTotal:1550,recordedCosts:900,pendingAllocation:900,outside:600,unclassified:50,recordedResult:null});expect(m.line('INTEREST')).toHaveLength(0);expect(JSON.stringify(rows)).toBe(before);
});
it('retains an unknown or absent saved category as visible pending P&L cost',()=>{
 const r=row('Office Supplies',100,{category:{level1:'Existing legacy',level2:'Not in current taxonomy',level3:'Original leaf'}}),m=incomeStatement(fixture([r]),'',now());expect(m.pendingAllocation).toBe(100);expect(m.recordedCosts).toBe(100);expect(m.mapped[0].mapping.review).toContain('requires Accounting allocation');expect(statementMappingFor(null).line).toBe('PENDING');
});
it('leaves rent, tax and capital ambiguities pending instead of silently imposing an accounting policy',()=>{
 for(const category of ['Monthly Rent Payment','Municipal Property Tax','Tourist/Occupancy Taxes','Major Room Renovations','Mortgage Principal Payment'])expect(statementMappingFor(row(category,1).category).line).toBe('PENDING');
 expect(statementMappingFor(row('Mortgage Interest Payment',1).category).line).toBe('INTEREST');
});
it('preserves the original Hostel/Bar allocation, shared costs and global rollup independently of presentation mapping',()=>{
 const source=fixture([row('Electricity',600),row('Bar Staff Wages',400),row('Beer',300)]),global=incomeStatement(source,'',now()),hostel=incomeStatement(source,'HOSTEL',now()),bar=incomeStatement(source,'BAR',now());
 expect(hostel.recordedCosts).toBe(600);expect(bar.recordedCosts).toBe(700);expect(hostel.recordedCosts!+bar.recordedCosts!).toBe(global.recordedCosts);expect(hostel.revenue!+bar.revenue!).toBe(global.revenue);expect(hostel.recordedResult!+bar.recordedResult!).toBe(global.recordedResult);expect(expenseBusiness(source.summary.rows[0])).toBe('HOSTEL');
});
it('never treats BBVA, Little or Cash as statement categories or changes their saved labels',()=>{
 const source=fixture(['BBVA','LITTLE','CASH'].map((paidFromAccount,i)=>row('Office Supplies',100,{id:'SYN-'+i,paidFromAccount:paidFromAccount as any}))),before=JSON.stringify(source),m=incomeStatement(source,'',now());expect(m.operating).toBe(300);expect(m.line('ADMIN')).toHaveLength(3);expect(JSON.stringify(source)).toBe(before);
});
it('does not subtract 17 days of income from 19 days of expenses, or manufacture percent-of-revenue',()=>{
 const source=fixture([row('Office Supplies',300,{expenseDate:'2026-11-19'})]);source.incomeEvidence!.days=source.incomeEvidence!.days.slice(0,17);const m=incomeStatement(source,'',now());expect(m).toMatchObject({revenue:null,observedRevenue:25500,recordedCosts:300,recordedResult:null,availableDays:17,requiredDays:19});expect(m.percent(300)).toBeNull();expect(m.missingDates).toEqual(['2026-11-18','2026-11-19']);expect(m.blocked).toContain('no cutoff is silently changed');
});
it('supports an explicitly selected matching completed period while preserving later entries and original month definition',()=>{
 const source=freeze(fixture([row('Office Supplies',300),row('Electricity',600,{expenseDate:'2026-11-19'})])),before=JSON.stringify(source);const m=incomeStatement(source,'',now(),'2026-11-17');
 expect(m).toMatchObject({through:'2026-11-17',periodEnd:'2026-11-19',revenue:25500,recordedCosts:300,recordedResult:25200,excludedAmount:600,requiredDays:17});expect(m.excludedRows[0].expenseDate).toBe('2026-11-19');expect(JSON.stringify(source)).toBe(before);expect(incomeStatement(source,'',now()).recordedCosts).toBe(900);
});
it('never advances or shortens an explicit cutoff to hide a newly missing source date',()=>{
 const source=fixture();source.incomeEvidence!.days[16].bar.amount=null;const m=incomeStatement(source,'',now(),'2026-11-17');expect(m.recordedResult).toBeNull();expect(m.through).toBe('2026-11-17');expect(m.recommendedClosedThrough).toBe('2026-11-16');
});
it('keeps zero recorded amounts distinct from missing evidence and avoids division by zero',()=>{
 const source=fixture([row('Office Supplies',100)]);for(const d of source.incomeEvidence!.days){d.hostel.amount=0;d.bar.amount=0;}for(const d of source.summary.income.days)d.amount=0;source.summary.income.amount=0;source.summary.income.observedAmount=0;const zero=incomeStatement(source,'',now());expect(zero.revenue).toBe(0);expect(zero.recordedResult).toBe(-100);expect(zero.percent(100)).toBeNull();source.incomeEvidence!.days[0].bar.amount=null;expect(incomeStatement(source,'',now()).recordedResult).toBeNull();
});
it.each(['property','currency','income-permission','wrong-date','duplicate-date','future-clock','expired-clock','premature-close'])('fails closed for %s without new source reads',kind=>{
 const source=fixture();if(kind==='property')source.propertyId='other';if(kind==='currency')source.currency='USD';if(kind==='income-permission')source.incomeAllowed=false;if(kind==='wrong-date')source.incomeEvidence!.days[0].date='2026-10-01';if(kind==='duplicate-date')source.incomeEvidence!.days[0].date=source.incomeEvidence!.days[1].date;if(kind==='future-clock')source.incomeEvidence!.days.at(-1)!.bar.confirmedAt='2026-11-19T18:00:00Z';if(kind==='expired-clock')source.incomeEvidence!.days.at(-1)!.bar.confirmedAt='2026-11-19T15:50:00Z';if(kind==='premature-close')source.incomeEvidence!.days.at(-1)!.bar.state='CLOSED';
 vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Unexpected request');}));expect(incomeStatement(source,'',now()).recordedResult).toBeNull();expect(fetch).not.toHaveBeenCalled();
});
it('blocks result when original rows fail reconciliation instead of discarding a troublesome entry',()=>{
 const source=fixture();source.summary.rows[0].expenseDate='2026-10-31';const m=incomeStatement(source,'',now());expect(m.reconciled).toBe(false);expect(m.recordedResult).toBeNull();expect(m.rows).toHaveLength(source.summary.rows.length);
});
it('exposes read-only original rows and mapping decisions with no edit/removal controls or new requests',()=>{
 vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Unexpected request');}));const html=renderToStaticMarkup(<IncomeStatement source={fixture()} business="" actorId="synthetic-owner"/>);expect(html).toContain('SYN-Office Supplies');expect(html).toContain('revision 7');expect(html).toContain('BBVA');expect(html).toContain('Explicit saved treatment');expect(html).toContain('direct service versus overhead');expect(html).not.toContain('>Edit<');expect(html).not.toContain('>Delete<');expect(fetch).not.toHaveBeenCalled();
});
it('does not calculate a business result from partial rows or mismatched income summaries',()=>{const costs=fixture();costs.summary.pnlCosts=999;expect(incomeStatement(costs,'BAR',now()).recordedResult).toBeNull();const income=fixture();income.summary.income.days[0].amount=999;expect(incomeStatement(income,'',now()).recordedResult).toBeNull();expect(incomeStatement(income,'',now()).observedRevenue).toBeNull();const total=fixture();total.summary.income.amount=1;expect(incomeStatement(total,'',now()).recordedResult).toBeNull();});
it('switches the explicit window without writes, preserves saved data and resets to MTD on a different period',async()=>{
 let renderer:ReactTestRenderer|undefined;const source=fixture(),before=JSON.stringify(source);vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Unexpected request');}));
 try{await act(async()=>{renderer=create(<IncomeStatement source={source} business="" actorId="synthetic-owner"/>);});const select=()=>renderer!.root.findByProps({'aria-label':'Statement coverage window'});expect(select().props.value).toBe('');await act(async()=>select().props.onChange({target:{value:'2026-11-17'}}));expect(select().props.value).toBe('2026-11-17');expect(JSON.stringify(renderer!.toJSON())).toContain('Explicit completed-day view');await act(async()=>renderer!.update(<IncomeStatement source={{...source,period:'2026-10'}} business="" actorId="synthetic-owner"/>));expect(select().props.value).toBe('');expect(JSON.stringify(source)).toBe(before);expect(fetch).not.toHaveBeenCalled();}finally{if(renderer)await act(async()=>renderer!.unmount());}
});
