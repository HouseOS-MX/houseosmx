import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {incomeStatement,type IncomeStatementSource} from '@/domain/income-statement';
import {summarizeExpenses,type ExpenseRow} from '@/domain/accounting-expenses';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {IncomeStatement} from '@/components/IncomeStatement';

const at='2026-11-26T18:00:00Z',now=()=>new Date(at);
const row=(id:string,amount:number,patch:Partial<ExpenseRow>={}):ExpenseRow=>({id,classificationId:id,revision:3,source:'ACCOUNTING',expenseDate:'2026-11-26',amount,currency:'MXN',category:expenseTaxonomy.find(c=>c.level3==='Electricity')!,description:'Synthetic recorded cost',supplier:'',reference:'',paid:null,paidFromAccount:null,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:'PNL_COST',...patch});
function fixture(rows=[row('HOSTEL',100),row('BAR',50,{barPurchaseId:'synthetic-purchase'})]):IncomeStatementSource{
 const days=Array.from({length:26},(_,i)=>{const date=`2026-11-${String(i+1).padStart(2,'0')}`;return{date,hostel:{amount:100,observedAmount:100,confirmedAt:at,state:i===25?'INTRADAY':'CLOSED'},bar:{amount:20,observedAmount:20,confirmedAt:at,state:i===25?'INTRADAY':'CLOSED'}};});
 return{propertyId:'8335835769864192',period:'2026-11',currency:'MXN',incomeAllowed:true,summary:summarizeExpenses(rows,'2026-11','MXN',days.map(d=>({date:d.date,amount:120,revision:1,confirmedAt:at}))),incomeEvidence:{days,archiveReadFailed:false}};
}
const model=(s:IncomeStatementSource,business:''|'HOSTEL'|'BAR'='')=>incomeStatement(s,business,now());
const render=(s:IncomeStatementSource,business:''|'HOSTEL'|'BAR'='')=>renderToStaticMarkup(<IncomeStatement source={s} business={business} actorId="synthetic-owner"/>);
const partial=(s:IncomeStatementSource,business:''|'HOSTEL'|'BAR'='')=>render(s,business).match(/<table aria-label="Partial recorded result">([\s\S]*?)<\/table>/)![1];
const main=(s:IncomeStatementSource,business:''|'HOSTEL'|'BAR'='')=>render(s,business).match(/<table aria-label="Recorded result">([\s\S]*?)<\/table>/)![1];
const mainCells=(s:IncomeStatementSource,business:''|'HOSTEL'|'BAR'='')=>[...main(s,business).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m=>m[1]);
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);vi.stubGlobal('React',React);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});

it('subtracts every selected recorded P&L cost even on missing income dates, without changing complete results or inputs',()=>{
 const s=fixture();s.incomeEvidence!.days[0].hostel.amount=null;s.incomeEvidence!.days[24].bar.amount=null;const before=JSON.stringify(s),m=model(s);
 expect(m.partialRecorded).toMatchObject({income:24*120,costs:150,amount:2730,coveredDates:expect.any(Array),missingDates:['2026-11-01','2026-11-25']});
 expect(m.partialRecorded.coveredDates).toHaveLength(24);expect(m.recordedResult).toBeNull();expect(m.revenue).toBeNull();expect(m.recordedCosts).toBe(150);expect(JSON.stringify(s)).toBe(before);
});
it('preserves Hostel/Bar allocations and deliberately does not add differently covered subtotals into consolidated income',()=>{
 const s=fixture();s.incomeEvidence!.days[0].hostel.amount=null;s.incomeEvidence!.days[1].bar.amount=null;
 const h=model(s,'HOSTEL'),b=model(s,'BAR'),g=model(s);
 expect([h.partialRecorded.income,b.partialRecorded.income,g.partialRecorded.income]).toEqual([2500,500,2880]);
 expect([h.partialRecorded.costs,b.partialRecorded.costs,g.partialRecorded.costs]).toEqual([100,50,150]);
 expect(h.partialRecorded.amount!+b.partialRecorded.amount!).not.toBe(g.partialRecorded.amount);
 expect(h.partialRecorded.confirmations.every(c=>c.bar===null&&c.hostel===at)).toBe(true);expect(b.partialRecorded.confirmations.every(c=>c.hostel===null&&c.bar===at)).toBe(true);
});
it('includes explicitly treated but unmapped P&L costs once, excludes unclassified and outside-P&L items with their counts and known amounts visible',()=>{
 const s=fixture([row('PNL',100,{category:null}),row('UNCLASSIFIED',70,{treatment:'UNCLASSIFIED'}),row('INVENTORY',30,{treatment:'INVENTORY'})]),m=model(s);
 expect(m.partialRecorded).toMatchObject({amount:3020,costs:100,unclassified:{count:1,amount:70},pendingAllocation:{count:1,amount:100},outsidePnl:{count:1,amount:30}});
 expect(m.recordedResult).toBeNull();const html=partial(s);for(const text of ['Unclassified treatment: 1 entries','Pending statement allocation: 1 entries','Outside P&amp;L under saved treatment: 1 entries','excluded; effect unresolved','already included in P&amp;L costs'])expect(html).toContain(text);
});
it('keeps genuine accepted zero distinct from no accepted income and never estimates missing days',()=>{
 const s=fixture();for(const d of s.incomeEvidence!.days){d.hostel.amount=null;d.bar.amount=null;}s.incomeEvidence!.days[0].hostel.amount=0;s.incomeEvidence!.days[0].bar.amount=0;s.summary.income.days[0].amount=0;
 expect(model(s).partialRecorded).toMatchObject({income:0,costs:150,amount:-150});expect(partial(s)).toContain('(150.00)');
 s.incomeEvidence!.days[0].bar.amount=null;expect(model(s).partialRecorded.amount).toBeNull();expect(model(s).partialRecorded.income).toBeNull();expect(partial(s)).toContain('No accepted dated income');
});
it.each(['property','currency','permission','future period','income summary','expense summary','expense date','nonfinite income','nonfinite expense'] as const)('fails closed for %s without relaxing the existing complete result',reason=>{
 const s=fixture();
 if(reason==='property')s.propertyId='wrong-property';if(reason==='currency')s.currency='USD';if(reason==='permission')s.incomeAllowed=false;if(reason==='future period')s.period='2026-12';
 if(reason==='income summary')s.summary.income.days[0].amount=1;if(reason==='expense summary')s.summary.pnlCosts=1;if(reason==='expense date')s.summary.rows[0].expenseDate='2026-10-31';
 if(reason==='nonfinite income'){for(const d of s.incomeEvidence!.days)d.hostel.amount=NaN;}
 if(reason==='nonfinite expense')s.summary.rows[0].amount=Infinity;
 expect(model(s).partialRecorded.amount).toBeNull();expect(model(s).recordedResult).toBeNull();
});
it('rejects mismatched dated, duplicate and future-confirmed evidence while retaining only other independently accepted dates',()=>{
 const s=fixture();s.incomeEvidence!.days[0].date='2026-10-31';s.incomeEvidence!.days[1].hostel.confirmedAt='2026-11-27T12:00:00Z';
 expect(model(s).partialRecorded.missingDates).toEqual(['2026-11-01','2026-11-02']);expect(model(s).partialRecorded.amount).toBe(2730);
 s.incomeEvidence!.days[0].date='2026-11-02';expect(model(s).partialRecorded.amount).toBeNull();
});
it('expires intraday evidence on original clocks, keeps closed days, and never waits for a 07:00 House rollover',()=>{
 const s=fixture(),late=new Date('2026-11-26T18:05:00.001Z'),m=incomeStatement(s,'',late);
 expect(m.partialRecorded.missingDates).toEqual(['2026-11-26']);expect(m.partialRecorded.income).toBe(3000);expect(m.recordedResult).toBeNull();
 const midnight=incomeStatement(s,'',new Date('2026-11-27T06:00:00Z'));
 expect(midnight.requiredDays).toBe(27);expect(midnight.partialRecorded.missingDates).toEqual(['2026-11-26','2026-11-27']);expect(midnight.partialRecorded.income).toBe(3000);
 const beforeSeven=incomeStatement(s,'',new Date('2026-11-27T12:59:59Z')),afterSeven=incomeStatement(s,'',new Date('2026-11-27T13:00:00Z'));
 expect(beforeSeven.partialRecorded).toEqual(afterSeven.partialRecorded);
});
it('preserves a complete provisional result and its margin exactly, alongside the separate known-input measure',()=>{
 const s=fixture(),m=model(s);expect(m.recordedResult).toBe(2970);expect(m.partialRecorded.amount).toBe(2970);expect(m.recordedMargin).toBe(95.19);expect(m.complete).toBe(true);
});
it('keeps an empty recorded expense ledger distinct from proof of zero actual costs',()=>{
 const s=fixture([]);expect(model(s).partialRecorded).toMatchObject({costs:0,amount:3120});expect(render(s)).toContain('Unrecorded costs remain unknown');
});
it('changes the cost window only on the existing explicit cutoff, retaining later original rows',()=>{
 const s=fixture(),before=JSON.stringify(s),m=incomeStatement(s,'',now(),'2026-11-25');
 expect(m.partialRecorded).toMatchObject({income:3000,costs:0,amount:3000});expect(m.excludedRows).toHaveLength(2);expect(model(s).partialRecorded.costs).toBe(150);expect(JSON.stringify(s)).toBe(before);
});
it('does not silently choose a shorter window and discloses exact scope-specific missing dates and original source clocks without requests',()=>{
 const fetch=vi.fn(()=>{throw Error('Unexpected source read or write');});vi.stubGlobal('fetch',fetch);const s=fixture();s.incomeEvidence!.days[0].hostel.amount=null;const html=partial(s);
 expect(html).toContain('Missing income dates: 2026-11-01');expect(html).toContain('Missing income dates: None');expect(html).toContain('2026-11-01 → 2026-11-26');expect(html).toContain(at);expect(partial(s,'BAR')).toContain('No partial-result margin');
 expect(render(s)).toContain('not complete profit, net income or an estimate');expect(fetch).not.toHaveBeenCalled();
});

it('places each scope’s canonical known-input amount in the main row only where dated income is missing, leaving the complete Bar column normal',()=>{
 const s=fixture(),before=JSON.stringify(s);s.incomeEvidence!.days[0].hostel.amount=null;
 const cells=mainCells(s),models=(['HOSTEL','BAR',''] as const).map(b=>model(s,b));
 expect(models.map(m=>m.recordedResult)).toEqual([null,470,null]);expect(models.map(m=>m.partialRecorded.amount)).toEqual([2400,470,2850]);
 for(const [i,amount]of ['2,400.00','470.00','2,850.00'].entries())expect(cells[i]).toContain(amount);
 expect(cells[0]).toContain('<strong>Partial</strong>');expect(cells[2]).toContain('<strong>Partial</strong>');expect(cells[1]).not.toContain('Partial');
 for(const i of [0,2]){expect(cells[i]).toContain('Income missing: 2026-11-01');expect(cells[i]).toContain('Includes all recorded P&amp;L costs for 2026-11-01 → 2026-11-26');expect(cells[i]).not.toMatch(/[0-9]+\.[0-9]+%/);}
 for(const b of ['HOSTEL','BAR'] as const){const cell=mainCells(s,b)[0],m=model(s,b);expect(cell).toContain(new Intl.NumberFormat('en-US',{minimumFractionDigits:2}).format(m.recordedResult??m.partialRecorded.amount!));expect(cell.includes('<strong>Partial</strong>')).toBe(b==='HOSTEL');}
 expect(s.summary.rows).toEqual(JSON.parse(before).summary.rows);
});
it('keeps Consolidated on matching dates rather than adding independent Hostel and Bar partial results',()=>{
 const s=fixture();s.incomeEvidence!.days[0].hostel.amount=null;s.incomeEvidence!.days[1].bar.amount=null;
 const h=model(s,'HOSTEL'),b=model(s,'BAR'),g=model(s),cells=mainCells(s);
 expect(h.partialRecorded.amount!+b.partialRecorded.amount!).not.toBe(g.partialRecorded.amount);
 expect(cells[2]).toContain('2,730.00');expect(cells[2]).toContain('2026-11-01, 2026-11-02');expect(cells[2]).not.toMatch(/[0-9]+\.[0-9]+%/);
});
it('renders a supported zero partial amount as zero and preserves a truly unknown amount as unavailable',()=>{
 const s=fixture([]);for(const d of s.incomeEvidence!.days){d.hostel.amount=null;d.bar.amount=null;}const d=s.incomeEvidence!.days[0];d.hostel.amount=0;d.bar.amount=0;s.summary.income.days[0].amount=0;
 expect(mainCells(s)[2]).toContain('0.00');expect(mainCells(s)[2]).toContain('<strong>Partial</strong>');
 d.bar.amount=null;expect(mainCells(s)[2]).toContain('Unavailable');expect(mainCells(s)[2]).not.toContain('<strong>Partial</strong>');
});
it.each(['permission','reconciliation','unclassified'] as const)('does not promote a missing-income partial past the %s restriction',reason=>{
 const s=fixture(reason==='unclassified'?[row('PNL',100),row('WAIT',70,{treatment:'UNCLASSIFIED'})]:undefined);s.incomeEvidence!.days[0].hostel.amount=null;
 if(reason==='permission')s.incomeAllowed=false;if(reason==='reconciliation')s.summary.pnlCosts++;
 if(reason==='unclassified')expect(model(s).partialRecorded.amount).not.toBeNull();
 expect(mainCells(s)[2]).toContain('Unavailable');expect(mainCells(s)[2]).not.toContain('<strong>Partial</strong>');
});
