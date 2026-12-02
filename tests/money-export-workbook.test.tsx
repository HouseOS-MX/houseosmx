import React from 'react';
import Excel from 'exceljs';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {moneyWorkbook,moneyExportSelection,type MoneyExportSelection} from '@/server/money-export';
import {summarizeExpenses,type ExpenseRow} from '@/domain/accounting-expenses';
import {incomeStatement,mainPartialRecordedResult} from '@/domain/income-statement';
import {IncomeStatement} from '@/components/IncomeStatement';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
const now=new Date('2026-12-01T22:00:00Z'),propertyId='8335835769864192',snapshot='a'.repeat(64);
const selection=(patch:Partial<MoneyExportSelection>={}):MoneyExportSelection=>({kind:'pnl',period:'2026-11',currency:'MXN',business:'',category:'',pendingOnly:false,propertyId,snapshot,...patch});
const entry=(id='SYN-1',amount=100,leaf='Electricity',patch:Partial<ExpenseRow>={}):ExpenseRow=>({id,amount,expenseDate:'2026-11-20',revision:1,classificationId:null,source:'ACCOUNTING',category:expenseTaxonomy.find(c=>c.level3===leaf)!,currency:'MXN',description:'Synthetic expense',supplier:'Synthetic supplier',reference:'',paid:null,paidFromAccount:null,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:'PNL_COST',...patch});
function fixture(rows=[entry(),entry('SYN-2',50,'Bar Staff Wages')]){
 const days=Array.from({length:30},(_,i)=>({date:`2026-11-${String(i+1).padStart(2,'0')}`,hostel:{amount:100,observedAmount:100,confirmedAt:'2026-12-01T06:10:00Z',state:'CLOSED'},bar:{amount:20,observedAmount:20,confirmedAt:'2026-12-01T13:15:00Z',state:'CLOSED'}}));
 return{propertyId,period:'2026-11',currency:'MXN',incomeAllowed:true,exportSnapshot:snapshot,summary:summarizeExpenses(rows,'2026-11','MXN',days.map(d=>({date:d.date,amount:120,revision:1,confirmedAt:d.hostel.confirmedAt}))),incomeEvidence:{days,archiveReadFailed:false},report:null,reportOutdated:false} as unknown as Parameters<typeof moneyWorkbook>[0];
}
async function opened(view=fixture(),s=selection()){const file=await moneyWorkbook(view,s,now),book=new Excel.Workbook();await book.xlsx.load(file.bytes as any);return{...file,book,sheet:book.worksheets[0]};}
const find=(sheet:Excel.Worksheet,label:string)=>{let found:Excel.Row|undefined;sheet.eachRow(row=>{if(row.getCell(1).value===label)found=row;});if(!found)throw Error('Missing row '+label);return found;};
const values=(s:Excel.Worksheet)=>s.getSheetValues().flatMap(r=>Array.isArray(r)?r:[]).filter(v=>v!==undefined&&v!==null);
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);vi.stubGlobal('React',React);});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
it('opens a genuine XLSX and reproduces all three existing screen/model columns and original dated qualifications',async()=>{
 const source=fixture(),before=JSON.stringify(source),{book,sheet,fileName}=await opened(source),html=renderToStaticMarkup(<IncomeStatement source={source} business="" actorId="synthetic"/>);
 expect(book.worksheets.map(s=>s.name)).toEqual(['P&L','Source coverage']);expect(fileName).toBe('house-os-pnl-apapacho-2026-11-global-MXN.xlsx');
 const r=find(sheet,'Recorded result · provisional');expect([2,3,4].map(c=>r.getCell(c).value)).toEqual([2900,550,3450]);expect(r.getCell(4).type).toBe(Excel.ValueType.Number);expect(html).toContain('3,450.00');expect(find(sheet,'Total recorded P&L costs').getCell(4).value).toBe(-150);
 expect(values(sheet).join(' ')).toContain('not net income');expect(values(sheet).join(' ')).toContain('30/30');expect(book.worksheets[1].getCell('D7').value).toBe('2026-12-01T06:10:00Z');expect(book.worksheets[1].getCell('A7').value).toBeInstanceOf(Date);expect(sheet.pageSetup.fitToWidth).toBe(1);expect(sheet.views[0]).toMatchObject({state:'frozen',ySplit:6});expect(JSON.stringify(source)).toBe(before);
});
it.each(['HOSTEL','BAR'] as const)('exports only the selected %s statement and source fields with the exact existing allocation',async business=>{
 const source=fixture(),{book,sheet}=await opened(source,selection({business})),m=incomeStatement(source,business,now),r=find(sheet,'Recorded result · provisional');expect(r.getCell(2).value).toBe(m.recordedResult);expect(sheet.columnCount).toBe(3);expect(book.worksheets[1].columnCount).toBe(4);expect(values(sheet).join(' ')).toContain(expenseTaxonomy[0].level1);
});
it('keeps partial/mismatched-date columns independent, uses the same accepted subtotal, and never exports a partial margin',async()=>{
 const source=fixture();source.incomeEvidence!.days[0].hostel.amount=null as any;source.summary=summarizeExpenses(source.summary.rows,'2026-11','MXN',source.summary.income.days.map((d,i)=>i===0?{...d,amount:null}:d));
 const {sheet}=await opened(source),m=incomeStatement(source,'',now),r=find(sheet,'Recorded result · provisional');expect(r.getCell(4).value).toBe(mainPartialRecordedResult(m)?.amount);expect(r.getCell(5).value).toBe('Unavailable');expect(find(sheet,'Known-input recorded result').getCell(5).value).toBe('n.a.');expect(values(sheet).join(' ')).toContain('PARTIAL · income missing: 2026-11-01');expect(find(sheet,'Net revenue · reported sources').getCell(4).value).toBe(3480);
});
it('keeps zero, unavailable and negative results distinct; an empty expense ledger is not proof of zero actual cost',async()=>{
 const source=fixture();for(const d of source.incomeEvidence!.days){d.hostel.amount=0;d.bar.amount=0;}source.summary=summarizeExpenses(source.summary.rows,'2026-11','MXN',source.summary.income.days.map(d=>({...d,amount:0})));
 const {sheet}=await opened(source);expect(find(sheet,'Net revenue · reported sources').getCell(4).value).toBe(0);expect(find(sheet,'Recorded result · provisional').getCell(4).value).toBe(-150);expect(find(sheet,'Recorded result · provisional').getCell(5).value).toBe('Unavailable');
 const empty=await opened(fixture([]));expect(values(empty.sheet).join(' ')).toContain('does not certify zero actual costs');
});
it.each(['denied','unclassified','reconciliation','non-MXN'] as const)('preserves %s restrictions instead of producing a complete recorded result',async kind=>{
 const source=fixture();if(kind==='denied')source.incomeAllowed=false;if(kind==='unclassified')source.summary=summarizeExpenses([entry('unknown',50,'Electricity',{treatment:'UNCLASSIFIED'})],'2026-11','MXN',source.summary.income.days);if(kind==='reconciliation')source.summary.pnlCosts+=1;if(kind==='non-MXN')source.currency='USD';
 const {sheet,book}=await opened(source,selection({currency:source.currency}));expect(find(sheet,'Recorded result · provisional').getCell(4).value).toBe('Unavailable');if(kind==='denied'||kind==='non-MXN')expect(book.worksheets[1].getCell('B7').value).toBe('Unavailable');
});
it('applies the explicit statement cutoff to both income and costs, without changing any source records',async()=>{
 const source=fixture([entry('earlier',100,'Electricity',{expenseDate:'2026-11-01'}),entry('later',500)]),before=JSON.stringify(source),{sheet,fileName}=await opened(source,selection({through:'2026-11-10'}));expect(find(sheet,'Total recorded P&L costs').getCell(4).value).toBe(-100);expect(find(sheet,'Recorded result · provisional').getCell(4).value).toBe(1100);expect(fileName).toContain('through-2026-11-10');expect(values(sheet).join(' ')).toContain('1 later expense entries');expect(JSON.stringify(source)).toBe(before);
 await expect(opened(source,selection({through:'2026-10-30'}))).rejects.toThrow('outside this period');
});
it('exports every matching expense beyond a screen-sized list and reconciles the recorded total, including non-P&L entries',async()=>{
 const rows=Array.from({length:250},(_,i)=>entry('SYN-'+i,i+1,i%2?'Bar Staff Wages':'Electricity',{treatment:i%3?'PNL_COST':'INVENTORY'})),source=fixture(rows),{sheet}=await opened(source,selection({kind:'expenses'}));
 expect(sheet.rowCount-7).toBe(250);expect(sheet.getCell('B5').value).toBe(31375);expect(sheet.getCell('D5').value).toBe(250);expect(values(sheet).join(' ')).toContain('P&L uses only explicit P&L costs');expect(sheet.views[0]).toMatchObject({state:'frozen',ySplit:7});
});
it('combines business, category, currency and unclassified filters over canonical rows exactly once',async()=>{
 const a=entry('keep',25,'Bar Staff Wages',{treatment:'UNCLASSIFIED'}),source=fixture([a,entry('other-business',50,'Electricity',{treatment:'UNCLASSIFIED'}),entry('other-treatment',70,'Bar Staff Wages'),entry('other-currency',90,'Bar Staff Wages',{currency:'USD',treatment:'UNCLASSIFIED'})]);
 const {sheet,fileName}=await opened(source,selection({kind:'expenses',business:'BAR',category:JSON.stringify(a.category),pendingOnly:true}));expect(sheet.rowCount-7).toBe(1);expect(sheet.getCell('D8').value).toBe(25);expect(sheet.getCell('M8').value).toBe('keep');expect(sheet.getCell('B5').value).toBe(25);expect(fileName).toContain('-filtered.xlsx');
});
it('opens empty matching expenses as zero recorded entries with an explicit incomplete-actuals qualification',async()=>{
 const {sheet}=await opened(fixture([]),selection({kind:'expenses'}));expect(sheet.getCell('B5').value).toBe(0);expect(sheet.getCell('D5').value).toBe(0);expect(values(sheet).join(' ')).toContain('does not certify zero actual expenses');
});
it('keeps an entirely missing income period unavailable, never a zero revenue/result',async()=>{
 const source=fixture([]);for(const d of source.incomeEvidence!.days){d.hostel.amount=null as any;d.bar.amount=null as any;}source.summary=summarizeExpenses([],'2026-11','MXN',source.summary.income.days.map(d=>({...d,amount:null})));
 const {sheet,book}=await opened(source);expect(find(sheet,'Net revenue · reported sources').getCell(4).value).toBe('Unavailable');expect(find(sheet,'Recorded result · provisional').getCell(4).value).toBe('Unavailable');expect(values(sheet).join(' ')).toContain('0/30');expect(book.worksheets[1].getCell('B7').value).toBe('Unavailable');
});
it('revalidates intraday expiry at generation and retains the original clock without exporting the expired amount as accepted',async()=>{
 const source=fixture([]);source.period='2026-12';source.incomeEvidence!.days=[{date:'2026-12-01',hostel:{amount:100,observedAmount:100,confirmedAt:'2026-12-01T21:54:59Z',state:'INTRADAY'},bar:{amount:20,observedAmount:20,confirmedAt:'2026-12-01T21:54:59Z',state:'INTRADAY'}}];source.summary=summarizeExpenses([],'2026-12','MXN',[{date:'2026-12-01',amount:120,revision:1,confirmedAt:'2026-12-01T21:54:59Z'}]);
 const {sheet,book}=await opened(source,selection({period:'2026-12'}));expect(find(sheet,'Recorded result · provisional').getCell(4).value).toBe('Unavailable');const coverage=book.worksheets[1];expect(coverage.getCell('B7').value).toBe('Unavailable');expect(coverage.getCell('C7').value).toBe('Unavailable at export · original INTRADAY');expect(coverage.getCell('D7').value).toBe('2026-12-01T21:54:59Z');
});
it.each(['=HYPERLINK("https://invalid.example")','+SUM(1,2)','-1+1','@SUM(A1)','\t=1+1'])('stores source text literally, never as an executable formula or external link: %s',async description=>{
 const {sheet}=await opened(fixture([entry('literal',10,'Electricity',{description,supplier:description,reference:description})]),selection({kind:'expenses'}));for(const c of ['C8','K8','L8']){expect(sheet.getCell(c).type).toBe(Excel.ValueType.String);expect(sheet.getCell(c).value).toBe(description);expect(sheet.getCell(c).formula).toBeUndefined();expect(sheet.getCell(c).hyperlink).toBeUndefined();}
});
it('rejects duplicate, unknown, mismatched and malformed filter contexts',()=>{
 const base=new URLSearchParams(selection() as any);for(const edit of [(q:URLSearchParams)=>q.append('kind','expenses'),(q:URLSearchParams)=>q.set('other','1'),(q:URLSearchParams)=>q.set('business','other'),(q:URLSearchParams)=>q.set('category','{}'),(q:URLSearchParams)=>q.set('pendingOnly','1'),(q:URLSearchParams)=>q.set('snapshot','-'.repeat(64))]){const q=new URLSearchParams(base);edit(q);expect(()=>moneyExportSelection(q)).toThrow();}
});
