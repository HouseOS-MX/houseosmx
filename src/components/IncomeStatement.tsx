'use client';
import {Fragment,useEffect,useState} from 'react';
import {incomeStatement,type IncomeStatementSource} from '@/domain/income-statement';
import {expenseBusiness,expenseBusinesses,accountingTreatments,paidFromAccounts,type ExpenseBusiness,type ExpenseRow} from '@/domain/accounting-expenses';
import {financialCalendarDate} from '@/domain/payment-reporting';
import {incomeStatementMapping,statementCategoryKey,type StatementCostLine} from '@/config/finance/income-statement-mapping';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import styles from './IncomeStatement.module.css';

const labels:Record<StatementCostLine,string>={SERVICES:'Guest and external laundry / entertainment services',PAYROLL:'Payroll & benefits · recorded',RENT:'Rent · recorded',ADMIN:'Administrative & general',MARKETING:'Sales & marketing',TECHNOLOGY:'Information & communications',UTILITIES:'Utilities',MAINTENANCE:'Repairs & maintenance',INSURANCE_LICENSES:'Insurance & operating licenses',BAR_OPERATING:'Bar operating expenses',INTEREST:'Interest expense',PENDING:'P&L costs awaiting statement allocation'};
const format=(value:number|null,expense=false)=>value===null||!Number.isFinite(value)?'Unavailable':`${value<0||expense&&value!==0?'(':''}${new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Math.abs(value))}${value<0||expense&&value!==0?')':''}`;
const category=(row:ExpenseRow)=>row.category?`${row.category.level1} → ${row.category.level2} → ${row.category.level3}`:'Saved category unavailable';
function OriginalEntries({rows,currency}:{rows:ExpenseRow[];currency:string}){return <ul className={styles.entries}>{rows.map(row=><li key={row.id}><details><summary>{row.expenseDate} · {row.description} · {format(row.amount)} {currency}</summary><dl><dt>Original identity / revision</dt><dd>{row.id} · revision {row.revision} · {row.source}</dd><dt>Saved category</dt><dd>{category(row)}</dd><dt>Explicit saved treatment</dt><dd>{accountingTreatments[row.treatment]}</dd><dt>Internal business allocation</dt><dd>{expenseBusinesses[expenseBusiness(row)]}</dd><dt>Payment metadata</dt><dd>{row.paid===true?'Paid':row.paid===false?'Unpaid':'Not recorded'}{row.paidFromAccount?` · ${paidFromAccounts[row.paidFromAccount]}`:''}{row.paymentDate?` · ${row.paymentDate}`:''}{row.paymentRequestId?` · ${row.paymentRequestId}`:''}</dd><dt>Reference</dt><dd>{row.reference||'Not recorded'}</dd></dl><p>Read-only original entry. This presentation does not edit its category, treatment, amount or history.</p></details></li>)}</ul>;}
export function IncomeStatement({source,business,actorId}:{source:IncomeStatementSource;business:ExpenseBusiness|'';actorId:string}){
 const [cutoff,setCutoff]=useState('');
 const [,recheckClock]=useState(0);
 useEffect(()=>setCutoff(''),[source.period,source.currency,source.propertyId,actorId]);
 // Local expiry only: no source refresh or polling. Recheck original clocks when
 // evidence expires, the CDMX date changes, or a suspended tab becomes visible.
 useEffect(()=>{
  let timer:ReturnType<typeof setTimeout>,disposed=false;
  const schedule=()=>{const now=Date.now(),today=financialCalendarDate(new Date(now).toISOString())!,midnight=Date.parse(`${today}T00:00:00-06:00`)+86_400_000;
   const expiries=(source.incomeEvidence?.days??[]).filter(d=>d.date===today).flatMap(d=>[d.hostel,d.bar]).filter(p=>p.state==='INTRADAY').map(p=>Date.parse(p.confirmedAt??'')+300_001).filter(t=>Number.isFinite(t)&&t>now);
   timer=setTimeout(check,Math.max(1,Math.min(midnight,...expiries)-now));};
  const check=()=>{if(disposed)return;clearTimeout(timer);recheckClock(n=>n+1);schedule();};
  schedule();if(typeof window!=='undefined')window.addEventListener?.('focus',check);if(typeof document!=='undefined')document.addEventListener?.('visibilitychange',check);
  return()=>{disposed=true;clearTimeout(timer);if(typeof window!=='undefined')window.removeEventListener?.('focus',check);if(typeof document!=='undefined')document.removeEventListener?.('visibilitychange',check);};
 },[source.incomeEvidence,source.period,source.propertyId,source.currency,actorId]);
 const selectedCutoff=cutoff.startsWith(source.period+'-')?cutoff:undefined;
 const now=new Date();
 const model=incomeStatement(source,business,now,selectedCutoff),full=selectedCutoff?incomeStatement(source,business,now):model;
 if(!model.context)return <p role="status">Statement unavailable for this property, period or currency.</p>;
 const pct=(amount:number|null)=>{const ratio=model.percent(amount);return ratio===null?<span aria-label="Unavailable: matching period revenue required">—</span>:`${ratio.toFixed(2)}%`;};
 const grouped=(entries:typeof model.mapped)=>entries.length?<ul className={styles.groups}>{model.categories(entries).map(group=><li key={group.key}><details><summary>{group.category?.level3||'Unmapped saved category'} · {format(group.amount)} {source.currency} · {group.entries.length} entries</summary>{[...new Set(group.entries.map(e=>e.mapping.review).filter(Boolean))].map(reason=><p key={reason!}>{reason}</p>)}<OriginalEntries rows={group.entries.map(e=>e.row)} currency={source.currency}/></details></li>)}</ul>:<p>No recorded items in this line. This does not confirm that the full cost is zero.</p>;
 const recorded=(value:number)=>model.reconciled?value:null;
 const row=(id:string,label:string,value:number|null,note?:string,expense=false,strong=false)=><tr key={id} className={strong?styles.total:undefined}><th scope="row">{label}{note&&<small>{note}</small>}</th><td>{format(value,expense)}</td><td>{pct(value)}</td></tr>;
 // Each column is the existing scope projection at the same instant/window.
 // Consolidated evidence is never reconstructed by adding independent subtotals.
 const columns=business?[{key:business,label:expenseBusinesses[business],model}]:[
  {key:'HOSTEL',label:'Hostel',model:incomeStatement(source,'HOSTEL',now,selectedCutoff)},
  {key:'BAR',label:'Bar',model:incomeStatement(source,'BAR',now,selectedCutoff)},
  {key:'',label:'Consolidated',model},
 ];
 type Model=typeof model;
 const summaryCells=(value:(scope:Model)=>number|null,expense=false,observed=false)=>columns.map(column=>{
  const amount=value(column.model);
  return <td key={column.key}>{format(amount,expense)}{!business&&column.key===''&&<small>{pct(amount)}</small>}{observed&&column.model.revenue===null&&amount!==null&&<small>Observed subtotal</small>}</td>;
 });
 const summaryRow=(id:string,label:string,value:(scope:Model)=>number|null,note?:string,expense=false,strong=false,observed=false)=><tr key={id} className={strong?styles.total:undefined}><th scope="row">{label}{note&&<small>{note}</small>}</th>{summaryCells(value,expense,observed)}{business&&<td>{pct(value(model))}</td>}</tr>;
 const summaryHead=()=><thead><tr><th scope="col">Description</th>{columns.map(column=><th key={column.key} scope="col">{business?`Amount ${source.currency}`:column.label}{!business&&column.key===''&&<small>{source.currency} · % of revenue</small>}<small>{column.model.availableDays}/{column.model.requiredDays} source dates</small></th>)}{business&&<th scope="col">% of revenue</th>}</tr></thead>;
 const summaryClass=`${styles.tableWrap} ${styles.summaryTable} ${!business?styles.comparison:''}`;
 const taxonomyOrder=new Map(expenseTaxonomy.map((category,index)=>[statementCategoryKey(category),index]));
 const expenseCategories=model.categories(model.mapped).sort((a,b)=>(taxonomyOrder.get(a.key)??expenseTaxonomy.length)-(taxonomyOrder.get(b.key)??expenseTaxonomy.length)||a.key.localeCompare(b.key));
 const parentLabel=(category:ExpenseRow['category'])=>category?`${category.level1} · ${category.level2}`:'Saved category unavailable';
 return <div className={styles.statement} aria-label="U.S. lender-style income statement">
  <header className={styles.header}><div><h2>Recorded P&L summary</h2><p>Apapacho · {source.period} · {business?expenseBusinesses[business]:'Global'} · {model.dates[0]} → {model.dates.at(-1)}</p></div><span>{model.accountingClosed?'FINAL · ACCOUNTING CLOSED · RECORDED BASIS':'PROVISIONAL · RECORDED BASIS'}</span></header>
  <div className={styles.window}><label>Coverage window <select aria-label="Statement coverage window" value={selectedCutoff??''} onChange={e=>setCutoff(e.target.value)}><option value="">Selected month{source.period===model.periodEnd?.slice(0,7)?` through ${model.periodEnd}`:''}</option>{full.recommendedClosedThrough&&full.recommendedClosedThrough!==full.periodEnd&&<option value={full.recommendedClosedThrough}>Matching completed days through {full.recommendedClosedThrough}</option>}{selectedCutoff&&selectedCutoff!==full.recommendedClosedThrough&&<option value={selectedCutoff}>Selected through {selectedCutoff} · recheck coverage</option>}</select></label><small>{model.availableDays}/{model.requiredDays} matching source dates · original confirmations in Details</small></div>
  {selectedCutoff&&<p role="status">Explicit completed-day view through {selectedCutoff}. {model.excludedRows.length} later expense entries ({format(model.excludedAmount)} {source.currency}) remain in the full selected month and are outside this display only. Details and report/close controls retain the full selected month. This is not a final month-end statement.</p>}
  {!model.complete&&<p className={styles.coverage} role="status">{model.blocked}</p>}
  <section aria-label="Recorded P&L summary">
   <p className={styles.note}>{business?'Selected business · existing saved allocation.':'Hostel · Bar · Consolidated · '+source.currency+'. Each column retains its own accepted source dates; incomplete subtotals may not add across columns.'} Shared costs remain under Hostel. Parent subtotals below include their saved categories once.</p>
   {!business&&<p className={styles.scrollHint}>On a narrow screen, scroll each statement table sideways to compare all three columns.</p>}
   <h3 className={styles.sectionTitle}>Income</h3>
   <div className={summaryClass} role="region" aria-label="Recorded income table · scroll to compare businesses" tabIndex={0}><table aria-label="Recorded income">{summaryHead()}<tbody>
    {business!=='BAR'&&<tr><th scope="row">Rooms revenue</th>{columns.map(column=><td key={column.key}>{column.key==='BAR'?<span aria-label="Not applicable to Bar">—</span>:format(column.model.roomsRevenue)}{!business&&column.key===''&&<small>{pct(model.roomsRevenue)}</small>}</td>)}{business&&<td>{pct(model.roomsRevenue)}</td>}</tr>}
    {business!=='HOSTEL'&&<tr><th scope="row">Bar net sales</th>{columns.map(column=><td key={column.key}>{column.key==='HOSTEL'?<span aria-label="Not applicable to Hostel">—</span>:format(column.model.barRevenue)}{!business&&column.key===''&&<small>{pct(model.barRevenue)}</small>}</td>)}{business&&<td>{pct(model.barRevenue)}</td>}</tr>}
    {summaryRow('summary-revenue','Net revenue · reported sources',scope=>scope.revenue??scope.observedRevenue,columns.some(c=>c.model.revenue===null)?'Observed subtotals are not complete selected-period income. See source coverage in Details.':undefined,false,true,true)}
   </tbody></table></div>
   <h3 className={styles.sectionTitle}>Expenses · recorded P&L costs</h3>
   <div className={summaryClass} role="region" aria-label="Recorded expense table · scroll to compare businesses" tabIndex={0}><table aria-label="Recorded expenses by saved category">{summaryHead()}<tbody>
    {expenseCategories.map((group,index)=>{
     const parent=parentLabel(group.category),lastInParent=index===expenseCategories.length-1||parent!==parentLabel(expenseCategories[index+1].category);
     const categoryAmount=(scope:Model)=>scope.reconciled?scope.categories(scope.mapped).find(c=>c.key===group.key)?.amount??0:null;
     const parentAmount=(scope:Model)=>scope.reconciled?scope.categories(scope.mapped).filter(c=>parentLabel(c.category)===parent).reduce((total,c)=>total+Math.round(c.amount*100),0)/100:null;
     return <Fragment key={group.key}>{(index===0||parent!==parentLabel(expenseCategories[index-1].category))&&<tr className={styles.expenseGroup}><th colSpan={business?3:4} scope="row">{parent}</th></tr>}<tr><th scope="row"><details><summary>{group.category?.level3||'Saved category unavailable'}</summary><p>{group.category?`${group.category.level1} → ${group.category.level2} → ${group.category.level3}`:'Original saved category is unavailable; Accounting allocation is required.'}</p>{[...new Set(group.entries.map(entry=>entry.mapping.review).filter(Boolean))].map(reason=><p key={reason!}>{reason}</p>)}<OriginalEntries rows={group.entries.map(entry=>entry.row)} currency={source.currency}/></details>{group.entries.some(entry=>entry.mapping.line==='PENDING')&&<small>Awaiting statement allocation · included in recorded costs.</small>}</th>{summaryCells(categoryAmount,true)}{business&&<td>{pct(categoryAmount(model))}</td>}</tr>{lastInParent&&summaryRow('parent-'+parent,'Subtotal · '+parent,parentAmount,undefined,true,true)}</Fragment>;
    })}
    {!expenseCategories.length&&<tr><td colSpan={business?3:4}>No recorded P&L expenses in this view. This does not certify zero actual costs.</td></tr>}
    {summaryRow('summary-costs','Total recorded P&L costs',scope=>scope.reconciled?scope.recordedCosts:null,undefined,true,true)}
   </tbody></table></div>
   <h3 className={styles.sectionTitle}>Recorded result</h3>
   <div className={`${summaryClass} ${styles.resultTable}`} role="region" aria-label="Recorded result table · scroll to compare businesses" tabIndex={0}><table aria-label="Recorded result">{summaryHead()}<tbody>
    {summaryRow('summary-result',model.accountingClosed?'Recorded result · Accounting closed':'Recorded result · provisional',scope=>scope.recordedResult,model.recordedResult===null?model.blocked:'Revenue less recorded P&L costs for the same dates. Unentered costs and Accounting adjustments can change this result; this is not net income.',false,true)}
   </tbody></table></div>
  </section>
  <p className={styles.note}>Only explicit P&L costs are included, once, under their saved expense categories. Source dates and original confirmations are retained in Details. Current-day revenue is intraday. Percentages use matching-period revenue only; no recorded entries does not certify zero actual cost.</p>
  <details className={styles.fullStatement}><summary>Full income statement · accounting gaps and recorded subtotals</summary><p>Full cost of sales, gross profit, operating income and net income remain unavailable where supporting Accounting evidence is missing.</p>
  <div className={styles.tableWrap}><table aria-label="Income statement actuals"><thead><tr><th scope="col">{selectedCutoff?'Explicit matched period':'Selected month'} · recorded actuals</th><th scope="col">Actual {source.currency}</th><th scope="col">% of revenue</th></tr></thead><tbody>
   {business!=='BAR'&&row('rooms','Rooms revenue',model.roomsRevenue,business?`Saved Cloudbeds daily room revenue · ${model.independentCoverage.hostel.dates.length}/${model.requiredDays} accepted source dates`:`Same ${model.availableDays} matching dates as Global net revenue · saved room revenue`)}
   {business!=='HOSTEL'&&row('bar','Bar net sales',model.barRevenue,business?`Saved Parrot net sales · ${model.independentCoverage.bar.dates.length}/${model.requiredDays} accepted source dates; no new tax adjustment`:`Same ${model.availableDays} matching dates as Global net revenue · saved Parrot net sales`)}
   {row('revenue','Net revenue · reported sources',model.revenue??model.observedRevenue,model.revenue===null?'Observed subtotal only; full selected-period income remains unknown.':'Same-period recorded source coverage; current-day values are intraday.',false,true)}
   <tr><th scope="row"><details><summary>Cost of sales and services</summary><p>Recorded services subtotal: {format(recorded(model.services))} {source.currency}. Full cost of sales, measured inventory use and payroll allocation are not established.</p>{grouped(model.line('SERVICES'))}</details></th><td>Unavailable</td><td>{pct(null)}</td></tr>
   {row('gross','Gross profit',null,'Complete cost of sales/services is missing; not replaced with zero.',false,true)}
   <tr><th scope="row"><details><summary>Operating expenses · recorded</summary><small>Mapped recorded subtotal; completeness is not certified.</small>{model.opexKeys.map(key=><details className={styles.subgroup} key={key}><summary>{labels[key]} · {format(recorded(model.amount(key)))} {source.currency}</summary>{grouped(model.line(key))}</details>)}</details><small>Mapped recorded subtotal only; pending allocation is retained separately below.</small></th><td>{format(recorded(model.operating),true)}</td><td>{pct(recorded(model.operating))}</td></tr>
   {(['PAYROLL','RENT'] as const).map(key=><tr key={key}><th scope="row"><details><summary>{labels[key]}</summary><p>{key==='PAYROLL'?'Recorded payroll and benefits; direct service versus overhead allocation is not inferred.':'Recorded rent; lease recognition and Accounting adjustments are not inferred.'}</p>{grouped(model.line(key))}</details></th><td>{format(recorded(key==='PAYROLL'?model.payroll:model.rent),true)}</td><td>{pct(recorded(key==='PAYROLL'?model.payroll:model.rent))}</td></tr>)}
   {row('da','Depreciation & amortization',null,'No supported D&A schedule or adjustment is supplied.')}
   {row('operating','Operating income',null,'Gross profit and required adjustments are not established.',false,true)}
   <tr><th scope="row"><details><summary>Interest expense · recorded</summary><small>Explicit P&L costs only; no accrual or capitalization adjustment inferred.</small>{grouped(model.line('INTEREST'))}</details><small>Recorded entries only; interest completeness is not certified.</small></th><td>{format(recorded(model.interest),true)}</td><td>{pct(recorded(model.interest))}</td></tr>
   {row('other','Other income / expense adjustments',null,'No supported additional income or adjustment source; not assumed zero.')}
   {row('pretax','Income before taxes',null,'Operating income and other adjustments require Accounting evidence.',false,true)}
   {row('tax','Income tax expense',null,'Tax-liability payments, property and occupancy taxes are not an income-tax calculation.')}
   {row('net','Net income',null,'External financial-statement adjustments require Accounting review.',false,true)}
   {model.pendingAllocation!==0&&<tr><th scope="row"><details><summary>P&L costs awaiting statement allocation</summary><small>Included once in total recorded P&L costs below; no expense is discarded.</small>{grouped(model.line('PENDING'))}</details></th><td>{format(recorded(model.pendingAllocation),true)}</td><td>{pct(recorded(model.pendingAllocation))}</td></tr>}
   {row('costs','Total recorded P&L costs',model.reconciled?model.recordedCosts:null,'All explicit PNL_COST entries: mapped lines plus pending allocation, counted once.',true,true)}
   {row('recorded',model.accountingClosed?'Recorded result · Accounting closed':'Recorded result · provisional',model.recordedResult,model.recordedResult===null?model.blocked:'Reported-source revenue less explicit P&L costs for the same dates, before unentered costs and Accounting adjustments. This is not net income.',false,true)}
  </tbody></table></div>
  </details>
  <p className={styles.note}>{model.accountingClosed?'Existing Accounting close confirmed for this full selected period. Closed status does not supply unsupported financial-statement adjustments or certify GAAP net income.':'Month-to-date is useful before close. Final reporting requires month-end and the existing Accounting close/reconciliation; calendar rollover alone does not make this final.'} Zero entries awaiting treatment does not prove expense completeness.</p>
  <details><summary>Hospitality supporting groups · same recorded costs</summary><p>USALI-informed management grouping; these are the same expenses, not additional costs or departmental profit. Shared expenses retain their existing Hostel allocation.</p>{model.groups.map(group=><details className={styles.subgroup} key={group.name}><summary>{group.name} · {format(group.amount)} {source.currency}</summary>{grouped(group.entries)}</details>)}</details>
  <details><summary>Recorded-total reconciliation & presentation mapping</summary><p>Mapping {model.mappingVersion} · {incomeStatementMapping.length} existing taxonomy leaves. Category allocation is independent of explicit treatment and Hostel/Bar allocation. BBVA, Little and Cash remain payment metadata.</p><p>Recorded actuals {format(model.recordedTotal)} = P&L costs {format(model.recordedCosts)} + outside-P&L treatments {format(model.outside)} + awaiting treatment {format(model.unclassified)} {source.currency}. {model.reconciled?'Rows reconcile.':'Source reconciliation is unavailable.'}</p>{model.unclassified!==0&&<p role="status">{format(model.unclassified)} {source.currency} still awaits explicit saved P&L treatment; no result is manufactured.</p>}<OriginalEntries rows={model.rows.filter(r=>r.treatment!=='PNL_COST')} currency={source.currency}/>{!!model.excludedRows.length&&<details><summary>Later entries retained outside this explicit display window · {model.excludedRows.length}</summary><OriginalEntries rows={model.excludedRows} currency={source.currency}/></details>}
   <details><summary>Independent revenue source coverage</summary><p>Global Room and Bar lines use only the same confirmed dates as the combined subtotal. Additional independently confirmed amounts remain retained below and in the individual business view; they are not included in the Global matched-date subtotal. No source amount, expense date or reporting period is changed.</p>{(['hostel','bar'] as const).map(key=>{const c=model.independentCoverage[key];return <div key={key}><p>{key==='hostel'?'Rooms':'Bar'} · independent accepted subtotal {format(c.amount)} {source.currency} · {c.dates.length}/{model.requiredDays} dates: {c.dates.join(', ')||'No accepted dates'}</p>{c.unmatchedDates.length>0&&<p>Additional {key==='hostel'?'Rooms':'Bar'} evidence outside Global matched dates: {format(c.unmatchedAmount)} {source.currency} · {c.unmatchedDates.join(', ')}. Retained, not included in the Global subtotal.</p>}</div>;})}</details>
   <details><summary>All category mappings · version {model.mappingVersion}</summary><ul className={styles.mapping}>{incomeStatementMapping.map(m=><li key={JSON.stringify(m.category)}>{m.category.level1} → {m.category.level2} → {m.category.level3} · {labels[m.line]} · {m.hospitality}{m.review?` · REVIEW: ${m.review}`:''}</li>)}</ul></details>
   <p>U.S. lender-style presentation with hospitality supporting groups. This is not a U.S. GAAP or USALI compliance certificate. GOP and EBITDA are not substituted for gross profit, operating income or net income.</p>
   <p><a href="https://www.hftp.org/downloads/documents/usali/usali12_presentation.pdf" target="_blank" rel="noreferrer">HFTP public USALI guidance</a> · <a href="https://fasb.org/page/PageContent?pageId=/projects/recently-completed-projects/disaggregation-income-statement-expenses.html" target="_blank" rel="noreferrer">FASB expense-disaggregation guidance</a></p>
  </details>
 </div>;
}
