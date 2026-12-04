import type {Worksheet} from 'exceljs';
import type {readAccounting} from './accounting-expenses';
import {ExpenseError,expenseBusiness,expenseBusinesses,accountingTreatments,type ExpenseBusiness} from '@/domain/accounting-expenses';
import {incomeStatement,mainPartialRecordedResult} from '@/domain/income-statement';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {statementCategoryKey} from '@/config/finance/income-statement-mapping';

export const MONEY_EXCEL_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
type View=Awaited<ReturnType<typeof readAccounting>>;
export type MoneyExportSelection={kind:'pnl'|'expenses';propertyId:string;period:string;currency:string;business:ExpenseBusiness|'';category:string;pendingOnly:boolean;through?:string;snapshot:string};
export function moneyExportSelection(q:URLSearchParams):MoneyExportSelection{
 const allowed=['kind','propertyId','period','currency','business','category','pendingOnly','through','snapshot'],keys=[...q.keys()];
 if(keys.some(k=>!allowed.includes(k))||new Set(keys).size!==keys.length)throw new ExpenseError('Unsupported export filters.');
 const kind=q.get('kind'),propertyId=q.get('propertyId')??'',period=q.get('period')??'',currency=q.get('currency')??'',business=q.get('business')??'',category=q.get('category')??'',pending=q.get('pendingOnly')??'',through=q.get('through')||undefined,snapshot=q.get('snapshot')??'';
 if(!['pnl','expenses'].includes(kind??'')||!/^\d{4}-\d{2}$/.test(period)||!['MXN','USD','EUR','GBP','CAD'].includes(currency)||!['','HOSTEL','BAR'].includes(business)||!['','0','1'].includes(pending)||!(/^[a-f0-9]{64}$/).test(snapshot)||category.length>1000)throw new ExpenseError('Refresh saved records and choose a valid export scope.');
 if(category){try{const c=JSON.parse(category);if(c!==null&&(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).sort().join(',')!=='level1,level2,level3'||Object.values(c).some(v=>typeof v!=='string'||v.length>200)))throw Error();}catch{throw new ExpenseError('Choose a valid saved expense category.');}}
 if(kind==='pnl'&&(category||pending==='1')||kind==='expenses'&&through)throw new ExpenseError('The export filters do not match this screen.');
 if(through&&!/^\d{4}-\d{2}-\d{2}$/.test(through))throw new ExpenseError('Choose a valid statement coverage date.');
 return{kind:kind as 'pnl'|'expenses',propertyId,period,currency,business:business as ExpenseBusiness|'',category,pendingOnly:pending==='1',through,snapshot};
}
// Strings remain literal XLSX cells: never formulas, hyperlinks or external links.
const text=(v:unknown)=>String(v??'Not recorded').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
const amount=(n:number|null)=>n===null||!Number.isFinite(n)?'Unavailable':n;
const sum=(values:number[])=>{const cents=values.reduce((n,v)=>n+Math.round(v*100),0);if(!Number.isSafeInteger(cents))throw new ExpenseError('Export total exceeds the supported range.',409);return cents/100;};
const moneyFormat='#,##0.00;[Red](#,##0.00);0.00';
function prepare(sheet:Worksheet,widths:number[]){
 sheet.columns=widths.map(width=>({width}));sheet.views=[{state:'frozen',ySplit:6,showGridLines:false}];
 sheet.pageSetup={paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'1:6',margins:{left:.3,right:.3,top:.4,bottom:.4,header:.15,footer:.15}};
}
function note(sheet:Worksheet,value:string,height=30){const r=sheet.addRow([text(value)]);sheet.mergeCells(r.number,1,r.number,Math.min(sheet.columns.length,7));r.height=Math.max(height,Math.ceil(value.length/110)*15);return r;}
function heading(sheet:Worksheet,values:string[]){const r=sheet.addRow(values.map(text));r.height=32;r.eachCell(c=>{c.font={name:'Calibri',size:11,bold:true,color:{argb:'FFF6F3EA'}};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF171715'}};});return r;}
function total(sheet:Worksheet,values:Array<string|number>){const r=sheet.addRow(values);r.height=30;r.eachCell(c=>{c.font={name:'Calibri',size:11,bold:true};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF6E7DF'}};c.border={top:{style:'thin',color:{argb:'FFB5AFA3'}}};});return r;}
function finish(sheet:Worksheet){sheet.eachRow(row=>{row.height=row.height??30;row.eachCell(c=>{c.font={name:'Calibri',size:11,...c.font};c.alignment={vertical:'middle',wrapText:true,...(typeof c.value==='number'?{horizontal:'right' as const}:{})};if(typeof c.value==='number'&&!c.numFmt)c.numFmt=moneyFormat;});});sheet.pageSetup.printArea=`A1:${sheet.getColumn(sheet.columns.length).letter}${sheet.rowCount}`;}
function scopeNote(view:View,s:MoneyExportSelection,now:Date){return`Apapacho · ${view.period} · ${s.business?expenseBusinesses[s.business]:'Global'} · ${view.currency} · saved snapshot ${now.toISOString()}. Values do not refresh automatically.`;}
/** Values are the same canonical view/model as the screen, never client-supplied amounts. */
export async function moneyWorkbook(view:View,s:MoneyExportSelection,now=new Date()){
 const {default:Excel}=await import('exceljs'),book=new Excel.Workbook();book.creator='House OS';book.created=now;
 if(s.kind==='expenses'){
  const rows=view.summary.rows.filter(r=>(!s.business||expenseBusiness(r)===s.business)&&(!s.category||JSON.stringify(r.category)===s.category)&&(!s.pendingOnly||r.treatment==='UNCLASSIFIED'));
  const sheet=book.addWorksheet('Expenses');prepare(sheet,[14,17,72,18,12,24,60,18,20,16,30,30,30,12]);
  sheet.pageSetup.fitToWidth=0;sheet.pageSetup.printTitlesColumn='A:B';
  note(sheet,'HOUSE OS · EXPENSES',32);note(sheet,scopeNote(view,s,now));
  const category=s.category?JSON.parse(s.category):undefined;
  note(sheet,`Expense-date basis: ${view.period}-01 through ${view.period}-${new Date(Date.UTC(Number(view.period.slice(0,4)),Number(view.period.slice(5,7)),0)).getUTCDate()}. Category: ${category?[category.level1,category.level2,category.level3].join(' / '):s.category?'Awaiting category':'All'}. Treatment: ${s.pendingOnly?'Unclassified only':'All'}. All matching entries, not only visible rows.`);
  note(sheet,'Recorded totals include non-P&L and unclassified entries. P&L uses only explicit P&L costs and matching income dates; payment status does not change treatment. Unsaved edits are excluded. Full text remains in cells; long entries can be read in the formula bar.');
  total(sheet,['Matching recorded amount',sum(rows.map(r=>r.amount)),'Entries',rows.length]);
  note(sheet,rows.length?'One row per canonical active matching entry. Original classifications and allocations retained.':'No matching recorded entries. This does not certify zero actual expenses.');
  const header=heading(sheet,['Expense date','Business','Description',`Amount ${view.currency}`,'Currency','P&L treatment','Saved category (all levels)','Paid','Paid from','Payment date','Supplier','Reference','Entry ID','Revision']);
  sheet.views=[{state:'frozen',ySplit:header.number,showGridLines:false}];sheet.getCell('D5').numFmt='0';
  for(const r of rows){const row=sheet.addRow([new Date(r.expenseDate+'T00:00:00Z'),expenseBusinesses[expenseBusiness(r)],text(r.description),r.amount,r.currency,text(accountingTreatments[r.treatment]),r.category?text([r.category.level1,r.category.level2,r.category.level3].join(' / ')):'Awaiting Accounting',r.paid===true?'Paid':r.paid===false?'Unpaid':'Not recorded',text(r.paidFromAccount||null),r.paymentDate?new Date(r.paymentDate+'T00:00:00Z'):'Not recorded',text(r.supplier||null),text(r.reference||null),text(r.id),r.revision]);row.getCell(1).numFmt='yyyy-mm-dd';row.getCell(10).numFmt='yyyy-mm-dd';row.getCell(14).numFmt='0';row.height=Math.min(409,Math.max(32,Math.ceil(r.description.length/70)*15,Math.ceil(r.supplier.length/30)*15,Math.ceil(r.reference.length/30)*15));}
  sheet.autoFilter={from:{row:header.number,column:1},to:{row:sheet.rowCount,column:14}};finish(sheet);
 }else{
  const model=incomeStatement(view,s.business,now,s.through);if(!model.context)throw new ExpenseError('The statement coverage date is outside this period.');
  const columns=s.business?[{label:expenseBusinesses[s.business],business:s.business,model}]:[{label:'Hostel',business:'HOSTEL',model:incomeStatement(view,'HOSTEL',now,s.through)},{label:'Bar',business:'BAR',model:incomeStatement(view,'BAR',now,s.through)},{label:'Consolidated',business:'',model}];
  type Model=typeof model;
  const sheet=book.addWorksheet('P&L');prepare(sheet,s.business?[53,24,20]:[53,21,21,25,20]);
  note(sheet,'HOUSE OS · RECORDED P&L',32);note(sheet,scopeNote(view,s,now));
  note(sheet,`Coverage: ${model.dates[0]} through ${model.dates.at(-1)}. ${model.accountingClosed?'Accounting closed · recorded basis':'PROVISIONAL · recorded basis'}. Shared costs remain under Hostel.`);
  note(sheet,'Revenue less recorded P&L costs. Unentered costs and Accounting adjustments can change this result. This is not net income. Missing amounts are unavailable, never zero.');
  note(sheet,s.through?`Explicit coverage cutoff. ${model.excludedRows.length} later expense entries remain outside this export (${model.excludedAmount} ${view.currency}); full-month history is unchanged.`:'Full selected month. Consolidated requires both Room and Bar evidence for the same date; incomplete independent subtotals may not add.');
  heading(sheet,['Description',...columns.map(c=>`${c.label} ${view.currency}`),'% of matching revenue']);
  const row=(label:string,value:(m:Model,business:string)=>number|null|string,expense=false,strong=false,withPercent=true)=>{
   const values=columns.map(c=>value(c.model,c.business)),last=value(model,s.business),ratio=withPercent&&typeof last==='number'?model.percent(last):null;
   const data=[text(label),...values.map(v=>typeof v==='string'?text(v):amount(v===null?null:expense?-v:v)),!withPercent?'n.a.':ratio===null?'Unavailable':ratio/100];
   const r=strong?total(sheet,data):sheet.addRow(data);r.getCell(data.length).numFmt='0.00%;[Red](0.00%);0.00%';return r;
  };
  heading(sheet,['INCOME']);
  if(s.business!=='BAR')row('Rooms revenue',(m,b)=>b==='BAR'?'n.a.':m.roomsRevenue);
  if(s.business!=='HOSTEL')row('Bar net sales',(m,b)=>b==='HOSTEL'?'n.a.':m.barRevenue);
  row('Net revenue · reported sources',m=>m.revenue??m.observedRevenue,false,true);
  for(const c of columns)if(c.model.revenue===null&&c.model.observedRevenue!==null)note(sheet,`${c.label}: observed income subtotal only. ${c.model.availableDays}/${c.model.requiredDays} accepted dates.`);
  heading(sheet,['EXPENSES · RECORDED P&L COSTS']);
  const order=new Map(expenseTaxonomy.map((c,i)=>[statementCategoryKey(c),i]));
  const categories=model.categories(model.mapped).sort((a,b)=>(order.get(a.key)??expenseTaxonomy.length)-(order.get(b.key)??expenseTaxonomy.length)||a.key.localeCompare(b.key));
  const parent=(c:typeof categories[number])=>c.category?`${c.category.level1} · ${c.category.level2}`:'Saved category unavailable';
  for(let i=0;i<categories.length;i++){
   const c=categories[i],p=parent(c);if(i===0||parent(categories[i-1])!==p)heading(sheet,[p]);
   row(c.category?.level3??'Saved category unavailable',m=>m.reconciled?m.categories(m.mapped).find(g=>g.key===c.key)?.amount??0:null,true);
   if(i===categories.length-1||parent(categories[i+1])!==p)row('Subtotal · '+p,m=>m.reconciled?sum(m.categories(m.mapped).filter(g=>parent(g)===p).map(g=>g.amount)):null,true,true);
  }
  if(!categories.length)note(sheet,'No recorded P&L costs in this view. This does not certify zero actual costs.');
  row('Total recorded P&L costs',m=>m.reconciled?m.recordedCosts:null,true,true);
  row('Recorded result · '+(model.accountingClosed?'Accounting closed':'provisional'),m=>m.recordedResult??mainPartialRecordedResult(m)?.amount??null,false,true);
  for(const c of columns){const m=c.model,p=mainPartialRecordedResult(m);note(sheet,`${c.label}: ${m.availableDays}/${m.requiredDays} accepted income dates. ${p?'PARTIAL · income missing: '+p.missingDates.join(', ')+'. Includes every recorded P&L cost in this window.':m.recordedResult===null?m.blocked:'Recorded result remains subject to unentered costs and Accounting adjustments.'}`);}
  heading(sheet,['KNOWN INPUTS AND UNRESOLVED ITEMS']);
  row('Known-input recorded result',m=>m.partialRecorded.amount,false,false,false);
  row('Unclassified treatment · excluded, unresolved',m=>m.partialRecorded.unclassified.amount,false,false,false);
  row('Pending statement allocation · already included',m=>m.partialRecorded.pendingAllocation.amount,false,false,false);
  row('Outside P&L under saved treatment · excluded',m=>m.partialRecorded.outsidePnl.amount,false,false,false);
  for(const c of columns)if(c.model.partialRecorded.blocked)note(sheet,c.label+': '+c.model.partialRecorded.blocked);
  note(sheet,view.summary.basis);for(const q of view.summary.qualifications)note(sheet,q);finish(sheet);
  const coverage=book.addWorksheet('Source coverage');prepare(coverage,s.business?[14,22,22,38]:[14,22,22,38,22,22,38]);
  note(coverage,'HOUSE OS · ORIGINAL INCOME CONFIRMATIONS',32);note(coverage,scopeNote(view,s,now));
  note(coverage,'Rooms revenue uses Cloudbeds payments less refunds on the collection date in Mexico City. Bar uses verified Parrot net sales. Original confirmation strings are retained with their UTC offsets.');
  note(coverage,'Closed dates require confirmation after CDMX financial midnight. Today is intraday and expires under the existing five-minute rule. Missing values are unavailable, never zero.');
  note(coverage,view.incomeAllowed?'Only the selected statement dates and business are included.':'Financial source access is unavailable for this account; no income values or confirmations exported.');
  heading(coverage,['Service date',...(s.business==='BAR'?[]:[`Accepted rooms ${view.currency}`,'Room state','Room original confirmation']),...(s.business==='HOSTEL'?[]:[`Accepted Bar ${view.currency}`,'Bar state','Bar original confirmation'])]);
  const accepted={hostel:new Set(model.independentCoverage.hostel.dates),bar:new Set(model.independentCoverage.bar.dates)};
  for(const day of model.dates){const evidence=view.incomeEvidence?.days.find(d=>d.date===day);const values=(key:'hostel'|'bar')=>{const part=view.incomeAllowed&&view.currency==='MXN'?evidence?.[key]:null,valid=accepted[key].has(day);return[amount(valid?part?.amount??null:null),text(part?valid?part.state:`Unavailable at export · original ${part.state}`:'UNAVAILABLE'),text(part?.confirmedAt??'Unavailable')];};const r=coverage.addRow([new Date(day+'T00:00:00Z'),...(s.business==='BAR'?[]:values('hostel')),...(s.business==='HOSTEL'?[]:values('bar'))]);r.getCell(1).numFmt='yyyy-mm-dd';}
  finish(coverage);
 }
 const filtered=s.category||s.pendingOnly?'-filtered':'',fileName=`house-os-${s.kind==='pnl'?'pnl':'expenses'}-apapacho-${s.period}-${s.business||'global'}-${s.currency}${s.through?'-through-'+s.through:''}${filtered}.xlsx`;
 return{bytes:new Uint8Array(await book.xlsx.writeBuffer()),mime:MONEY_EXCEL_MIME,fileName};
}
