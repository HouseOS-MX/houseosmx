import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {incomeStatementMapping,statementCategoryKey,statementMappingFor} from '@/config/finance/income-statement-mapping';
import {incomeStatement,type IncomeStatementSource} from '@/domain/income-statement';
import {summarizeExpenses,summarizeBusinessPnl,expenseBusiness,type ExpenseRow} from '@/domain/accounting-expenses';
import {IncomeStatement} from '@/components/IncomeStatement';
const at='2026-11-19T16:00:00Z',now=()=>new Date(at),property='8335835769864192';
const dates=Array.from({length:19},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
const row=(name:string,amount:number,patch:Partial<ExpenseRow>={}):ExpenseRow=>({id:`SYN-${name}`,classificationId:`SYN-${name}`,revision:7,source:'ACCOUNTING',expenseDate:'2026-11-05',amount,currency:'MXN',category:{...expenseTaxonomy.find(c=>c.level3===name)!},description:`Original ${name}`,supplier:'Synthetic existing supplier',reference:'Original reference',paid:true,paidFromAccount:'BBVA',paymentDate:'2026-11-06',paymentRequestId:'SYN-PAY',barPurchaseId:null,treatment:'PNL_COST',...patch});
function fixture(rows:ExpenseRow[]=[row('Office Supplies',300),row('External Laundry Service Fees',200),row('Bar Staff Wages',1200),row('Beer',1000),row('Mortgage Interest Payment',50)]):IncomeStatementSource{
 const evidence=dates.map(date=>({date,hostel:{amount:1000,observedAmount:1000,confirmedAt:date===dates.at(-1)?at:'2026-11-19T12:00:00Z',state:date===dates.at(-1)?'INTRADAY':'CLOSED'},bar:{amount:500,observedAmount:500,confirmedAt:date===dates.at(-1)?at:'2026-11-19T12:00:00Z',state:date===dates.at(-1)?'INTRADAY':'CLOSED'}}));
 return{propertyId:property,period:'2026-11',currency:'MXN',incomeAllowed:true,summary:summarizeExpenses(rows,'2026-11','MXN',dates.map(date=>({date,amount:1500,revision:1,confirmedAt:at}))),incomeEvidence:{days:evidence,archiveReadFailed:false}};
}
function freeze<T>(v:T):T{if(v&&typeof v==='object'){Object.freeze(v);for(const child of Object.values(v))freeze(child);}return v;}
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it('maps every exact existing taxonomy leaf once, with explicit pending allocation rather than name guesses',()=>{
 const expected=expenseTaxonomy.map(statementCategoryKey).sort(),actual=incomeStatementMapping.map(m=>statementCategoryKey(m.category)).sort();
 expect(actual).toEqual(expected);expect(new Set(actual).size).toBe(expected.length);expect(incomeStatementMapping.filter(m=>m.line==='PENDING').every(m=>!!m.review)).toBe(true);
});
it('reconciles original recorded totals and line/support groups without mutating rows, metadata, versions or history',()=>{
 const source=freeze(fixture()),before=JSON.stringify(source),m=incomeStatement(source,'',now());
 expect(m.recordedCosts).toBe(2750);expect(m.services+m.operating+m.payroll+m.rent+m.interest+m.pendingAllocation).toBe(m.recordedCosts);expect(m.groups.reduce((n,g)=>n+g.amount,0)).toBe(m.recordedCosts);expect(m.reconciled).toBe(true);expect(JSON.stringify(source)).toBe(before);
 expect(m.mapped.find(m=>m.row.paidFromAccount==='BBVA')!.row).toBe(source.summary.rows[0]);
});
it('shows a useful provisional MTD recorded result without requiring month-end close or inventing GAAP profit',()=>{
 const m=incomeStatement(fixture(),'',now());expect(m).toMatchObject({revenue:28500,recordedCosts:2750,recordedResult:25750,complete:true,pendingAllocation:1000,payroll:1200});expect(m.recordedMargin).toBe(90.35);
 const html=renderToStaticMarkup(<IncomeStatement source={fixture()} business="" actorId="synthetic-owner"/>);expect(html).toContain('25,750.00');expect(html).toContain('Recorded result · provisional');expect(html).toContain('Net income');expect(html).toContain('External financial-statement adjustments require Accounting review');expect(html).not.toContain('EBITDA margin');
});
it('shows recorded payroll and rent distinctly without choosing direct allocation or lease policy, and counts each once',()=>{
 const source=fixture([row('Bar Staff Wages',1200),row('Reception Staff Wages',800),row('Monthly Rent Payment',500)]),m=incomeStatement(source,'',now());expect(m.pendingAllocation).toBe(0);expect(m.payroll).toBe(2000);expect(m.rent).toBe(500);expect(m.services).toBe(0);expect(m.operating).toBe(0);expect(m.recordedCosts).toBe(2500);expect(m.groups.reduce((n,g)=>n+g.amount,0)).toBe(2500);const html=renderToStaticMarkup(<IncomeStatement source={source} business="" actorId="owner"/>);expect(html).toContain('Payroll &amp; benefits · recorded');expect(html).toContain('Rent · recorded');expect(html).toContain('2,000.00');expect(html).toContain('lease recognition');
});
it('honors explicit saved treatments even when category wording suggests assets, stock, principal or taxes',()=>{
 const rows=[row('Major Room Renovations',500),row('Mortgage Principal Payment',400),row('Beer',300,{treatment:'INVENTORY'}),row('Mortgage Interest Payment',200,{treatment:'CAPITAL'}),row('Tourist/Occupancy Taxes',100,{treatment:'TAX_LIABILITY'}),row('Monthly Rent Payment',50,{treatment:'UNCLASSIFIED'})],source=fixture(rows),before=JSON.stringify(rows),m=incomeStatement(source,'',now());
 expect(m).toMatchObject({recordedTotal:1550,recordedCosts:900,pendingAllocation:900,outside:600,unclassified:50,recordedResult:null});expect(m.line('INTEREST')).toHaveLength(0);expect(JSON.stringify(rows)).toBe(before);
});
it('retains an unknown or absent saved category as visible pending P&L cost',()=>{
 const r=row('Office Supplies',100,{category:{level1:'Existing legacy',level2:'Not in current taxonomy',level3:'Original leaf'}}),m=incomeStatement(fixture([r]),'',now());expect(m.pendingAllocation).toBe(100);expect(m.recordedCosts).toBe(100);expect(m.mapped[0].mapping.review).toContain('requires Accounting allocation');expect(statementMappingFor(null).line).toBe('PENDING');
});
it('leaves rent, tax and capital ambiguities pending instead of silently imposing an accounting policy',()=>{
 for(const category of ['Municipal Property Tax','Tourist/Occupancy Taxes','Major Room Renovations','Mortgage Principal Payment'])expect(statementMappingFor(row(category,1).category).line).toBe('PENDING');
 expect(statementMappingFor(row('Monthly Rent Payment',1).category).line).toBe('RENT');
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
function closedFixture():IncomeStatementSource{
 const source=fixture(),historyDates=Array.from({length:31},(_,i)=>`2026-10-${String(i+1).padStart(2,'0')}`),rows=[row('Office Supplies',100,{expenseDate:'2026-10-05'})];
 source.period='2026-10';source.summary=summarizeExpenses(rows,source.period,'MXN',historyDates.map(date=>({date,amount:1500,revision:1,confirmedAt:'2026-11-01T06:00:00Z'})));
 source.incomeEvidence={archiveReadFailed:false,days:historyDates.map(date=>({date,hostel:{amount:1000,observedAmount:1000,state:'CLOSED',confirmedAt:'2026-11-01T06:00:00Z'},bar:{amount:500,observedAmount:500,state:'CLOSED',confirmedAt:'2026-11-01T06:00:00Z'}}))};
 source.reportOutdated=false;source.report={id:`ACCOUNTING-${property}-2026-10`,status:'CLOSED',version:2,generatedAt:'2026-11-01T06:05:00Z',summary:structuredClone(source.summary),completeness:{income:true,expenses:true,inventoryAndOtherCosts:true},businessPnl:summarizeBusinessPnl(rows,'MXN',historyDates.map(date=>({date,hostel:1000,bar:500})))};return source;
}
it('shows the existing full-period Accounting close, without inventing GAAP adjustments or changing saved report history',()=>{
 const source=freeze(closedFixture()),before=JSON.stringify(source);expect(incomeStatement(source,'',now()).accountingClosed).toBe(true);expect(incomeStatement(source,'HOSTEL',now()).accountingClosed).toBe(true);const html=renderToStaticMarkup(<IncomeStatement source={source} business="" actorId="owner"/>);expect(html).toContain('FINAL · ACCOUNTING CLOSED · RECORDED BASIS');expect(html).toContain('Recorded result · Accounting closed');expect(html).toContain('No supported D&amp;A schedule');expect(html).toContain('External financial-statement adjustments require Accounting review');expect(JSON.stringify(source)).toBe(before);
});
it.each(['outdated','permission','current-month','currency','redacted','wrong-period','wrong-identity','no-business-history','cutoff','premature-close','future-close'])('does not claim final for %s',kind=>{
 const source=closedFixture();let business:''|'BAR'='',through:string|undefined;
 if(kind==='outdated')source.reportOutdated=true;if(kind==='permission')source.incomeAllowed=false;if(kind==='current-month')source.period='2026-11';if(kind==='currency')source.currency='USD';if(kind==='redacted')source.report={status:'CLOSED'};if(kind==='wrong-period')source.report!.summary!.period='2026-09';if(kind==='wrong-identity')source.report!.id='ACCOUNTING-other-2026-10';if(kind==='no-business-history'){business='BAR';delete source.report!.businessPnl;}if(kind==='cutoff')through='2026-10-17';if(kind==='premature-close')source.report!.generatedAt='2026-10-31T06:00:00Z';if(kind==='future-close')source.report!.generatedAt='2026-12-01T06:00:00Z';expect(incomeStatement(source,business,now(),through).accountingClosed).toBe(false);
});
it('expires rendered live result and percentages at the original source deadline without network reads or renewing evidence',async()=>{
 const source=fixture(),before=JSON.stringify(source),request=vi.fn(()=>{throw Error('No network');});vi.stubGlobal('fetch',request);let renderer:ReactTestRenderer|undefined;
 try{await act(async()=>{renderer=create(<IncomeStatement source={source} business="" actorId="owner"/>)});expect(JSON.stringify(renderer!.toJSON())).toContain('25,750.00');expect(JSON.stringify(renderer!.toJSON())).toContain('90.35%');await act(async()=>{vi.advanceTimersByTime(300_001)});const text=JSON.stringify(renderer!.toJSON());expect(text).not.toContain('25,750.00');expect(text).not.toContain('90.35%');expect(text).toContain('Unavailable');expect(text).toContain('2026-11-19');expect(text).toContain('Office Supplies');expect(JSON.stringify(source)).toBe(before);expect(request).not.toHaveBeenCalled();}finally{if(renderer)await act(async()=>renderer!.unmount());}
});
it('invalidates an open MTD result at CDMX midnight instead of silently retaining yesterday as the current full period',async()=>{
 vi.setSystemTime('2026-11-20T05:59:00Z');const source=fixture();for(const part of [source.incomeEvidence!.days.at(-1)!.hostel,source.incomeEvidence!.days.at(-1)!.bar])part.confirmedAt=new Date().toISOString();let renderer:ReactTestRenderer|undefined;
 try{await act(async()=>{renderer=create(<IncomeStatement source={source} business="" actorId="owner"/>)});expect(JSON.stringify(renderer!.toJSON())).toContain('25,750.00');await act(async()=>{vi.advanceTimersByTime(60_001)});expect(JSON.stringify(renderer!.toJSON())).not.toContain('25,750.00');expect(JSON.stringify(renderer!.toJSON())).toContain('2026-11-20');expect(JSON.stringify(renderer!.toJSON())).toContain('period dates do not reconcile');expect(JSON.stringify(renderer!.toJSON())).toContain('27,000.00');}finally{if(renderer)await act(async()=>renderer!.unmount());}
});
it('keeps valid closed historical evidence and Accounting-closed presentation across local expiry and midnight timers',async()=>{
 const source=closedFixture(),before=JSON.stringify(source);let renderer:ReactTestRenderer|undefined;
 try{await act(async()=>{renderer=create(<IncomeStatement source={source} business="" actorId="owner"/>)});await act(async()=>{vi.advanceTimersByTime(86_400_001)});const text=JSON.stringify(renderer!.toJSON());expect(text).toContain('FINAL · ACCOUNTING CLOSED');expect(text).toContain('46,400.00');expect(JSON.stringify(source)).toBe(before);}finally{if(renderer)await act(async()=>renderer!.unmount());}
});
it.each(['hostel','bar'] as const)('keeps Global lines additive when %s has an extra independently confirmed day',extra=>{
 const source=fixture(),missing=extra==='bar'?'hostel':'bar';source.incomeEvidence!.days.at(-1)![missing].amount=null;source.summary.income.days.at(-1)!.amount=null;source.summary.income.amount=null;source.summary.income.availableDays=18;source.summary.income.observedAmount=27000;const before=JSON.stringify(source),global=incomeStatement(source,'',now()),individual=incomeStatement(source,extra==='bar'?'BAR':'HOSTEL',now());
 expect(global.roomsRevenue).toBe(18000);expect(global.barRevenue).toBe(9000);expect(global.roomsRevenue!+global.barRevenue!).toBe(global.observedRevenue);expect(global.recordedResult).toBeNull();expect(global.percent(100)).toBeNull();expect(global.independentCoverage[extra]).toMatchObject({amount:extra==='bar'?9500:19000,unmatchedAmount:extra==='bar'?500:1000,unmatchedDates:['2026-11-19']});expect(individual.revenue).toBe(extra==='bar'?9500:19000);expect(individual.availableDays).toBe(19);expect(individual.complete).toBe(true);expect(JSON.stringify(source)).toBe(before);
 const html=renderToStaticMarkup(<IncomeStatement source={source} business="" actorId="owner"/>);expect(html).toContain('Same 18 matching dates as Global net revenue');expect(html).toContain('Independent revenue source coverage');expect(html).toContain('Retained, not included in the Global subtotal');expect(html).toContain('2026-11-19');
});
it('distinguishes an additional confirmed zero from unavailable independent evidence',()=>{
 const source=fixture();source.incomeEvidence!.days.at(-1)!.hostel.amount=null;source.incomeEvidence!.days.at(-1)!.bar.amount=0;source.summary.income.days.at(-1)!.amount=null;source.summary.income.amount=null;const zero=incomeStatement(source,'',now());expect(zero.independentCoverage.bar.unmatchedAmount).toBe(0);expect(zero.independentCoverage.bar.unmatchedDates).toEqual(['2026-11-19']);expect(zero.barRevenue).toBe(9000);source.incomeEvidence!.days.at(-1)!.bar.amount=null;const missing=incomeStatement(source,'',now());expect(missing.independentCoverage.bar.unmatchedAmount).toBeNull();expect(missing.independentCoverage.bar.unmatchedDates).toEqual([]);
});
it('preserves all component amounts for a complete compatible reporting period',()=>{
 const source=freeze(fixture()),before=JSON.stringify(source),m=incomeStatement(source,'',now());expect(m).toMatchObject({roomsRevenue:19000,barRevenue:9500,revenue:28500,recordedResult:25750});expect(m.roomsRevenue!+m.barRevenue!).toBe(m.revenue);expect(m.independentCoverage.bar.unmatchedAmount).toBeNull();expect(m.independentCoverage.hostel.unmatchedAmount).toBeNull();expect(JSON.stringify(source)).toBe(before);
});
