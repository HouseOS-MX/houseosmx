import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {IncomeStatement} from '@/components/IncomeStatement';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {summarizeExpenses,type ExpenseRow} from '@/domain/accounting-expenses';
import {incomeStatement,type IncomeStatementSource} from '@/domain/income-statement';

const at='2026-11-23T13:00:00Z';
const row=(leaf:string,amount:number,patch:Partial<ExpenseRow>={}):ExpenseRow=>({id:'SYN-'+leaf,classificationId:null,revision:1,source:'ACCOUNTING',expenseDate:'2026-10-05',amount,currency:'MXN',category:expenseTaxonomy.find(c=>c.level3===leaf)!,description:'Synthetic '+leaf,supplier:'',reference:'',paid:null,paidFromAccount:null,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:'PNL_COST',...patch});
function fixture(rows:ExpenseRow[]=[row('External Laundry Service Fees',200),row('Bar Staff Wages',1200),row('Monthly Rent Payment',500),row('Electricity',300),row('Mortgage Interest Payment',50),row('Beer',100)]):IncomeStatementSource{
 const days=Array.from({length:31},(_,i)=>({date:`2026-10-${String(i+1).padStart(2,'0')}`,amount:1500,revision:1,confirmedAt:at}));
 return{propertyId:'8335835769864192',period:'2026-10',currency:'MXN',incomeAllowed:true,summary:summarizeExpenses(rows,'2026-10','MXN',days),incomeEvidence:{archiveReadFailed:false,days:days.map(d=>({date:d.date,hostel:{amount:1000,observedAmount:1000,confirmedAt:at,state:'CLOSED'},bar:{amount:500,observedAmount:500,confirmedAt:at,state:'CLOSED'}}))}};
}
const render=(source=fixture(),business:''|'HOSTEL'|'BAR'='')=>renderToStaticMarkup(<IncomeStatement source={source} business={business} actorId="synthetic-owner"/>);
const summary=(html:string)=>html.match(/<section aria-label="Recorded P&amp;L summary">([\s\S]*?)<\/section>/)![1];
const result=(html:string)=>summary(html).match(/<tr[^>]*><th[^>]*>Recorded result[\s\S]*?<\/tr>/)![0];
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);vi.stubGlobal('React',React);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

it('puts income, visible saved taxonomy leaves, expense total and result before the unchanged full statement disclosure',()=>{
 const source=fixture(),before=JSON.stringify(source),html=render(source),main=summary(html),model=incomeStatement(source,'',new Date(at));
 const labels=['Income','Rooms revenue','Bar net sales','Net revenue · reported sources','Expenses · recorded P&amp;L costs','Bar Staff Wages','Electricity','External Laundry Service Fees','Beer','Monthly Rent Payment','Mortgage Interest Payment','Total recorded P&amp;L costs','Recorded result · provisional'];
 expect(labels.map(label=>main.indexOf(label))).toEqual([...labels.map(label=>main.indexOf(label))].sort((a,b)=>a-b));
 expect(labels.every(label=>main.includes(label))).toBe(true);
 expect(model.services+model.payroll+model.rent+model.operating+model.interest+model.pendingAllocation).toBe(model.recordedCosts);
 expect(result(html)).toContain('44,150.00');expect(result(html)).toContain('94.95%');
 expect(main).not.toContain('Gross profit');expect(main).not.toContain('Depreciation &amp; amortization');
 expect(main).not.toContain('Operating expenses · recorded');expect(main).toContain('Operations · Staff Costs');expect(main).toContain('Awaiting statement allocation · included in recorded costs.');
 expect(html.indexOf('Recorded result · provisional')).toBeLessThan(html.indexOf('Full income statement · accounting gaps and recorded subtotals'));
 expect(JSON.stringify(source)).toBe(before);
});

it('keeps unsupported accounting subtotals and their exact unavailable qualifications accessible under a closed native disclosure',()=>{
 const html=render(),full=html.slice(html.indexOf('Full income statement · accounting gaps and recorded subtotals'));
 for(const label of ['Cost of sales and services','Gross profit','Operating income','Income before taxes','Income tax expense','Net income'])expect(full).toContain(label);
 expect(full).toContain('Complete cost of sales/services is missing; not replaced with zero.');
 expect(full).toContain('External financial-statement adjustments require Accounting review.');
 expect(html).toMatch(/<details[^>]*><summary>Full income statement/);expect(html).not.toMatch(/<details[^>]*open[^>]*><summary>Full income statement/);
});

it.each(['','HOSTEL','BAR'] as const)('keeps %s business amounts, matching-date percentages and original entries on the same model',business=>{
 const source=fixture(),model=incomeStatement(source,business,new Date(at)),html=render(source,business),main=summary(html);
 expect(main).toContain(new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(model.recordedCosts!));
 expect(result(html)).toContain(new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(model.recordedResult!));
 expect(main.includes('Rooms revenue')).toBe(business!=='BAR');expect(main.includes('Bar net sales')).toBe(business!=='HOSTEL');
 expect(main).toContain('Read-only original entry');expect(html).toContain('Recorded-total reconciliation &amp; presentation mapping');
});

it.each(['unclassified treatment','reconciliation mismatch','denied income'] as const)('keeps %s blocking the recorded result, without manufacturing a percentage',reason=>{
 const source=fixture();
 if(reason==='unclassified treatment')source.summary=summarizeExpenses([...source.summary.rows,row('Office Supplies',20,{treatment:'UNCLASSIFIED'})],'2026-10','MXN',source.summary.income.days);
 if(reason==='reconciliation mismatch')source.summary.rows[0].expenseDate='2026-09-30';
 if(reason==='denied income')source.incomeAllowed=false;
 const html=render(source);expect(result(html)).toContain('Unavailable');expect(result(html)).toContain('matching period revenue required');
 expect(result(html)).not.toMatch(/[0-9]+\.[0-9]+%/);
});

it('preserves zero versus unavailable, negative results and the existing percent denominator',()=>{
 const source=fixture([row('Office Supplies',100)]);for(const d of source.incomeEvidence!.days){d.hostel.amount=0;d.bar.amount=0;}source.summary=summarizeExpenses(source.summary.rows,'2026-10','MXN',source.summary.income.days.map(d=>({...d,amount:0})));
 const html=render(source);expect(summary(html)).toContain('>0.00</td>');expect(result(html)).toContain('(100.00)');expect(result(html)).toContain('matching period revenue required');
 source.incomeEvidence!.days[0].bar.amount=null;expect(result(render(source))).toContain('(100.00)');expect(result(render(source))).toContain('Partial');expect(result(render(source))).not.toMatch(/[0-9]+\.[0-9]+%/);
});

it('does not display converted revenue, result or percentages for a non-MXN view',()=>{
 const source=fixture();source.currency='USD';source.summary=summarizeExpenses(source.summary.rows.map(r=>({...r,currency:'USD'})),'2026-10','USD',source.summary.income.days);
 const html=render(source);expect(result(html)).toContain('Unavailable');expect(result(html)).not.toMatch(/[0-9]+\.[0-9]+%/);expect(summary(html)).toContain('USD · % of revenue');
});

it('keeps summary and full statement equivalent after an explicit date cutoff without dropping later records',async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const source=fixture([row('Office Supplies',200),row('Electricity',300,{expenseDate:'2026-10-31'})]);source.incomeEvidence!.days[30].bar.amount=null;
 let tree:ReactTestRenderer;await act(async()=>{tree=create(<IncomeStatement source={source} business="" actorId="synthetic-owner"/>);});
 await act(async()=>tree!.root.findByType('select').props.onChange({target:{value:'2026-10-30'}}));
 const tables=tree!.root.findAllByType('table'),main=tables.find(t=>t.props['aria-label']==='Recorded result')!,full=tables.find(t=>t.props['aria-label']==='Income statement actuals')!;
 const findResult=(table:typeof main)=>table.findAllByType('tr').find(r=>r.findAllByType('th').some(c=>c.children.some(child=>typeof child==='string'&&child.includes('Recorded result · provisional'))))!.findAllByType('td').map(c=>c.children.join(''));
 const mainCells=main.findAllByType('tr').find(r=>r.findAllByType('th').some(c=>c.children.some(child=>typeof child==='string'&&child.includes('Recorded result · provisional'))))!.findAllByType('td');
 const displayedAmount=mainCells[2].findByType('span').children.join('');
 expect(displayedAmount).toBe(findResult(full)[0]);expect(mainCells[2].findByType('small').children.join('')).toBe(findResult(full)[1]);expect(displayedAmount).toBe('44,800.00');expect(tree!.root.findAllByType('p').some(p=>p.children.filter(c=>typeof c!=='object').join('').includes('1 later expense entries'))).toBe(true);expect(source.summary.rows).toHaveLength(2);
 await act(async()=>tree!.unmount());
});

it('keeps context, date window, coverage warnings, source clocks, close qualification and original attribution available without requests',()=>{
 const source=fixture(),before=JSON.stringify(source),fetch=vi.fn(()=>{throw Error('Unexpected provider or reader request');});vi.stubGlobal('fetch',fetch);
 const html=render(source);for(const text of ['Apapacho','2026-10-01','2026-10-31','PROVISIONAL · RECORDED BASIS','31/31 matching source dates','Statement coverage window','Recorded-total reconciliation','Original identity / revision','FINAL reporting']){
  if(text==='FINAL reporting')expect(html).toContain('Final reporting requires month-end');else expect(html).toContain(text);
 }
 expect(fetch).not.toHaveBeenCalled();expect(JSON.stringify(source)).toBe(before);
});

it('shows each saved P&L leaf once with its existing aggregate and additive parent subtotals, excluding outside-P&L purchases',()=>{
 const source=fixture([row('Electricity',200,{id:'SYN-A'}),row('Electricity',100,{id:'SYN-B'}),row('Beer',400),row('Liquor',500,{treatment:'INVENTORY'})]);
 const main=summary(render(source)),expenses=main.match(/<table aria-label="Recorded expenses by saved category">([\s\S]*?)<\/table>/)![1];
 expect(expenses.match(/<summary>Electricity<\/summary>/g)).toHaveLength(1);expect(expenses).toContain('(300.00)');expect(expenses).toContain('(400.00)');expect(expenses).toContain('(700.00)');expect(expenses).not.toContain('<summary>Liquor</summary>');expect(expenses).not.toContain('Operating expenses · recorded');
 expect(incomeStatement(source,'',new Date(at)).recordedCosts).toBe(700);expect(source.summary.rows).toHaveLength(4);
});

it('retains an unmapped saved leaf visibly with pending qualification instead of guessing or dropping its cost',()=>{
 const source=fixture([row('Office Supplies',100,{category:{level1:'Saved legacy',level2:'Existing original parent',level3:'Existing original leaf'}})]),main=summary(render(source));
 expect(main).toContain('<summary>Existing original leaf</summary>');expect(main).toContain('Saved legacy · Existing original parent');expect(main).toContain('Awaiting statement allocation · included in recorded costs.');expect(main).toContain('(100.00)');expect(incomeStatement(source,'',new Date(at)).pendingAllocation).toBe(100);
});

const tableCells=(html:string,table:string,label:string)=>{
 const body=html.match(new RegExp(`<table aria-label="${table}">([\\s\\S]*?)<\\/table>`))![1];
 const selected=[...body.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(m=>m[0]).find(r=>r.includes(`>${label}<`))!;
 return [...selected.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m=>m[1].split(/<small(?:\s[^>]*)?>/)[0].replace(/<[^>]*>/g,''));
};
const number=(n:number|null,expense=false)=>n===null?'Unavailable':`${n<0||expense&&n!==0?'(':''}${new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.abs(n))}${n<0||expense&&n!==0?')':''}`;

it('compares the three canonical scopes without redistributing shared costs or counting inventory, capital and pending treatment as expenses',()=>{
 const source=fixture([row('Electricity',600),row('Bar Staff Wages',400),row('Beer',300,{treatment:'INVENTORY'}),row('Major Room Renovations',500,{treatment:'CAPITAL'}),row('Soft Drinks',25,{treatment:'UNCLASSIFIED'})]),before=JSON.stringify(source),html=render(source);
 const models=(['HOSTEL','BAR',''] as const).map(scope=>incomeStatement(source,scope,new Date(at)));
 expect(tableCells(html,'Recorded expenses by saved category','Total recorded P&amp;L costs')).toEqual(models.map(m=>number(m.recordedCosts,true)));
 expect(tableCells(html,'Recorded result','Recorded result · provisional')).toEqual(models.map(m=>number(m.recordedResult)));
 expect(tableCells(html,'Recorded expenses by saved category','Subtotal · Operations · Utilities and Services')).toEqual(['(600.00)','0.00','(600.00)']);
 expect(models.map(m=>m.recordedCosts)).toEqual([600,400,1000]);expect(models.map(m=>m.recordedResult)).toEqual([30400,null,null]);
 expect(summary(html)).not.toContain('<summary>Beer</summary>');expect(html).toContain('Shared costs remain under Hostel');expect(JSON.stringify(source)).toBe(before);
});

it('retains independent source coverage without summing unequal observed business subtotals into consolidated revenue or a result',()=>{
 const source=fixture();source.incomeEvidence!.days[0].bar.amount=null;const html=render(source),models=(['HOSTEL','BAR',''] as const).map(scope=>incomeStatement(source,scope,new Date(at)));
 expect(tableCells(html,'Recorded income','Net revenue · reported sources')).toEqual(models.map(m=>number(m.revenue??m.observedRevenue)));
 expect(models.map(m=>m.revenue??m.observedRevenue)).toEqual([31000,15000,45000]);
 expect(tableCells(html,'Recorded result','Recorded result · provisional')).toEqual(models.map(m=>number(m.recordedResult??m.partialRecorded.amount)));
 expect(summary(html)).toContain('incomplete subtotals may not add across columns');expect(summary(html).match(/Observed subtotal<\/small>/g)).toHaveLength(2);
 expect(summary(html)).toContain('31/31 source dates');expect(summary(html)).toContain('30/31 source dates');
});

it('keeps the existing individual-business totals and percentage columns available without another saved read',()=>{
 const source=fixture(),fetch=vi.fn(()=>{throw Error('Unexpected source read');});vi.stubGlobal('fetch',fetch);
 for(const scope of ['HOSTEL','BAR'] as const){const m=incomeStatement(source,scope,new Date(at)),html=render(source,scope);
  expect(tableCells(html,'Recorded expenses by saved category','Total recorded P&amp;L costs')).toEqual([number(m.recordedCosts,true),`${m.percent(m.recordedCosts)!.toFixed(2)}%`]);
  expect(tableCells(html,'Recorded result','Recorded result · provisional')).toEqual([number(m.recordedResult),`${m.percent(m.recordedResult)!.toFixed(2)}%`]);
 }
 expect(fetch).not.toHaveBeenCalled();
});

it('exposes named keyboard-scrollable comparison regions, column headings and not-applicable cells instead of false zero revenue',()=>{
 const main=summary(render());expect(main).toContain('role="region"');expect(main.match(/tabindex="0"/g)).toHaveLength(4);expect(main).toContain('aria-label="Partial recorded result and unresolved items · scroll to compare businesses"');
 for(const heading of ['Hostel','Bar','Consolidated'])expect(main).toContain(`scope="col">${heading}`);
 expect(main).toContain('Not applicable to Bar');expect(main).toContain('Not applicable to Hostel');
 expect(main).not.toContain('Shared</th>');expect(main).not.toContain('Unassigned</th>');expect(main).toContain('scroll each statement table sideways');
});
