import {expenseBusiness,monthDates,type ExpenseBusiness,type ExpenseRow,type ExpenseSummary,type MonthReport} from './accounting-expenses';
import {financialCalendarDate} from './payment-reporting';
import {incomeStatementMappingVersion,statementCategoryKey,statementMappingFor,type StatementCostLine} from '@/config/finance/income-statement-mapping';

type Part={amount:number|null;observedAmount:number|null;confirmedAt:string|null;state:string};
export type PartialRecordedResult={
 amount:number|null;income:number|null;costs:number|null;coveredDates:string[];missingDates:string[];
 unclassified:{count:number;amount:number|null};pendingAllocation:{count:number;amount:number|null};outsidePnl:{count:number;amount:number|null};
 confirmations:Array<{date:string;hostel:string|null;bar:string|null}>;blocked:string|null;
};
export type IncomeStatementSource={propertyId:string;period:string;currency:string;incomeAllowed:boolean;exportSnapshot?:string;canExport?:boolean;summary:ExpenseSummary;report?:Pick<MonthReport,'status'>&Partial<MonthReport>|null;reportOutdated?:boolean;incomeEvidence?:{days:Array<{date:string;hostel:Part;bar:Part}>;archiveReadFailed:boolean}|null};
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const sum=(rows:Array<{amount:number}>)=>rows.reduce((n,r)=>n+Math.round(r.amount*100),0)/100;
const stamp=(value:string|null)=>Date.parse(value??'');
/** Shared display rule for the main screen and its saved Excel snapshot. */
export const mainPartialRecordedResult=(scope:ReturnType<typeof incomeStatement>)=>scope.recordedResult===null&&scope.partialRecorded.missingDates.length>0&&scope.partialRecorded.blocked===null&&scope.partialRecorded.unclassified.count===0&&scope.partialRecorded.amount!==null?scope.partialRecorded:null;
/** Ephemeral reporting projection. Input rows, recognition, versions and history
 * are never modified. Natural expense presentation is not a GAAP adjustment. */
export function incomeStatement(source:IncomeStatementSource,business:ExpenseBusiness|''='',now=new Date(),through?:string){
 const today=financialCalendarDate(now.toISOString())!;
 let month:string[]=[];try{month=monthDates(source.period,today);}catch{/* Invalid context is unavailable, never an empty confirmed period. */}
 const context=source.propertyId==='8335835769864192'&&month.length>0&&(!through||month.includes(through))&&['MXN','USD','EUR','GBP','CAD'].includes(source.currency);
 const dates=through?month.filter(date=>date<=through):month;
 const currencyRows=context?source.summary.rows.filter(r=>r.currency===source.currency):[];
 const allRows=currencyRows.filter(r=>!business||expenseBusiness(r)===business);
 const rows=through?allRows.filter(r=>r.expenseDate<=through):allRows,excludedRows=through?allRows.filter(r=>r.expenseDate>through):[];
 const valuesValid=allRows.every(r=>finite(r.amount)&&r.amount>0&&Number.isSafeInteger(Math.round(r.amount*100))&&month.includes(r.expenseDate))&&new Set(allRows.map(r=>r.id)).size===allRows.length;
 const pnl=rows.filter(r=>r.treatment==='PNL_COST'),unclassified=rows.filter(r=>r.treatment==='UNCLASSIFIED'),outside=rows.filter(r=>!['PNL_COST','UNCLASSIFIED'].includes(r.treatment));
 const mapped=pnl.map(row=>({row,mapping:statementMappingFor(row.category)}));
 const line=(key:StatementCostLine)=>mapped.filter(r=>r.mapping.line===key);
 const amount=(key:StatementCostLine)=>sum(line(key).map(r=>r.row));
 const opexKeys:StatementCostLine[]=['ADMIN','MARKETING','TECHNOLOGY','UTILITIES','MAINTENANCE','INSURANCE_LICENSES','BAR_OPERATING'];
 const recordedCosts=sum(pnl),recordedTotal=sum(rows),pendingAllocation=amount('PENDING');
 const reconciled=context&&valuesValid&&Number.isSafeInteger(Math.round(recordedTotal*100))&&source.summary.recordedTotal===sum(currencyRows)&&source.summary.pnlCosts===sum(currencyRows.filter(r=>r.treatment==='PNL_COST'))&&source.summary.nonPnlTotal===sum(currencyRows.filter(r=>!['PNL_COST','UNCLASSIFIED'].includes(r.treatment)))&&source.summary.unclassifiedTotal===sum(currencyRows.filter(r=>r.treatment==='UNCLASSIFIED'));
 const evidence=source.incomeEvidence?.days??[],index=new Map(evidence.map(day=>[day.date,day]));
 const evidenceUnique=index.size===evidence.length;
 const accepted=(part:Part|undefined,date:string)=>{
  if(!part||!finite(part.amount)||!Number.isFinite(stamp(part.confirmedAt))||stamp(part.confirmedAt)>now.getTime())return false;
  return date<today?part.state==='CLOSED'&&stamp(part.confirmedAt)>=Date.parse(`${date}T00:00:00-06:00`)+86_400_000:date===today&&part.state==='INTRADAY'&&now.getTime()-stamp(part.confirmedAt)<=300_000;
 };
 const sourceDays=source.summary.income.days,sourceIndex=new Map(sourceDays.map(d=>[d.date,d]));
 const sourceDatesMatch=source.summary.income.requiredDays===month.length&&sourceDays.length===month.length&&sourceIndex.size===month.length&&month.every(date=>sourceIndex.has(date));
 // A page open across midnight may retain yesterday's saved response. Preserve
 // its compatible known dates as a subtotal; the newly missing day stays unknown.
 const sourceDatesCompatible=sourceDays.length>0&&source.summary.income.requiredDays===sourceDays.length&&sourceIndex.size===sourceDays.length&&sourceDays.every(day=>month.includes(day.date));
 const allowed=context&&source.currency==='MXN'&&source.incomeAllowed&&evidenceUnique&&sourceDatesCompatible;
 const allPoints=month.map(date=>{const day=index.get(date),hostel=allowed&&sourceIndex.has(date)&&accepted(day?.hostel,date)?day!.hostel.amount:null,bar=allowed&&sourceIndex.has(date)&&accepted(day?.bar,date)?day!.bar.amount:null;
  return{date,hostel,bar,amount:business==='HOSTEL'?hostel:business==='BAR'?bar:hostel!==null&&bar!==null?Math.round((hostel+bar)*100)/100:null};});
 const points=allPoints.filter(p=>dates.includes(p.date));
 const globalComplete=allPoints.length>0&&allPoints.every(p=>p.hostel!==null&&p.bar!==null);
 const globalAmount=globalComplete?sum(allPoints.map(p=>({amount:Math.round((p.hostel!+p.bar!)*100)/100}))):null;
 const incomeCoherent=allPoints.every(p=>p.hostel===null||p.bar===null||sourceIndex.get(p.date)?.amount===Math.round((p.hostel+p.bar)*100)/100)&&(!globalComplete||source.summary.income.amount===globalAmount);
 let recommendedClosedThrough:string|undefined;for(const point of allPoints){if(point.date>=today||point.amount===null)break;recommendedClosedThrough=point.date;}
 const available=points.filter((p):p is typeof p&{amount:number}=>p.amount!==null),full=allowed&&incomeCoherent&&points.length>0&&available.length===points.length;
 const observedRevenue=incomeCoherent&&available.length?sum(available):null,revenue=full?observedRevenue:null;
 const component=(key:'hostel'|'bar')=>{const values=(business?points:available).filter(p=>p[key]!==null).map(p=>({amount:p[key]!}));return values.length?sum(values):null;};
 const coverage=(key:'hostel'|'bar')=>{const known=points.filter(p=>p[key]!==null),unmatched=known.filter(p=>p.hostel===null||p.bar===null);return{amount:known.length?sum(known.map(p=>({amount:p[key]!}))):null,dates:known.map(p=>p.date),unmatchedAmount:unmatched.length?sum(unmatched.map(p=>({amount:p[key]!}))):null,unmatchedDates:unmatched.map(p=>p.date)};};
 const complete=full&&reconciled;
 const report=source.report,accountingClosed=context&&source.incomeAllowed&&!through&&source.period<today.slice(0,7)&&source.reportOutdated===false&&report?.status==='CLOSED'&&report.id===`ACCOUNTING-${source.propertyId}-${source.period}`&&report.summary?.period===source.period&&report.summary.currency===source.currency&&(!business||!!report.businessPnl?.[business])&&report.completeness?.income===true&&report.completeness.expenses===true&&report.completeness.inventoryAndOtherCosts===true&&Number.isFinite(stamp(report.generatedAt??null))&&stamp(report.generatedAt??null)>=Date.parse(`${month.at(-1)}T00:00:00-06:00`)+86_400_000&&stamp(report.generatedAt??null)<=now.getTime();
 const percent=(value:number|null)=>complete&&finite(revenue)&&revenue>0&&finite(value)?Math.round(value/revenue*10000)/100:null;
 const recordedResult=complete&&unclassified.length===0?Math.round((revenue!-recordedCosts)*100)/100:null;
 const missingDates=points.filter(p=>p.amount===null).map(p=>p.date);
 // A separate known-input measure: never fills missing days, changes the cost
 // window, or relaxes the complete recorded-result guard above.
 const partialIncome=allowed&&incomeCoherent&&finite(observedRevenue)&&Number.isSafeInteger(Math.round(observedRevenue*100))?observedRevenue:null;
 const partialCosts=reconciled&&Number.isSafeInteger(Math.round(recordedCosts*100))?recordedCosts:null;
 const partialAmount=partialIncome!==null&&partialCosts!==null?Math.round((partialIncome-partialCosts)*100)/100:null;
 const pending=mapped.filter(entry=>entry.mapping.line==='PENDING');
 const partialRecorded:PartialRecordedResult={
  amount:finite(partialAmount)&&Number.isSafeInteger(Math.round(partialAmount*100))?partialAmount:null,income:partialIncome,costs:partialCosts,
  coveredDates:available.map(p=>p.date),missingDates,
  unclassified:{count:unclassified.length,amount:reconciled?sum(unclassified):null},
  pendingAllocation:{count:pending.length,amount:reconciled?pendingAllocation:null},
  outsidePnl:{count:outside.length,amount:reconciled?sum(outside):null},
  confirmations:available.map(p=>({date:p.date,hostel:business==='BAR'?null:index.get(p.date)!.hostel.confirmedAt,bar:business==='HOSTEL'?null:index.get(p.date)!.bar.confirmedAt})),
  blocked:!allowed?'Accepted income is unavailable for this property, currency, period or permission.':!incomeCoherent?'Saved income does not reconcile.':!reconciled?'Recorded expenses do not reconcile; no partial result is calculated.':partialIncome===null?'No accepted dated income; missing values are not zero.':!finite(partialAmount)||!Number.isSafeInteger(Math.round(partialAmount*100))?'Known inputs exceed the supported calculation range.':null,
 };
 const groups=new Map<string,{name:string;amount:number;entries:typeof mapped}>();
 for(const entry of mapped){const key=entry.mapping.hospitality,g=groups.get(key)??{name:key,amount:0,entries:[]};g.entries.push(entry);groups.set(key,g);}
 for(const group of groups.values())group.amount=sum(group.entries.map(e=>e.row));
 return{mappingVersion:incomeStatementMappingVersion,context,accountingClosed,period:source.period,currency:source.currency,business,dates,periodEnd:month.at(-1),through,recommendedClosedThrough,allRows,excludedRows,excludedAmount:sum(excludedRows),rows,mapped,recordedTotal:context?recordedTotal:null,recordedCosts:context?recordedCosts:null,unclassified:sum(unclassified),outside:sum(outside),pendingAllocation,services:amount('SERVICES'),payroll:amount('PAYROLL'),rent:amount('RENT'),operating:opexKeys.reduce((n,key)=>n+Math.round(amount(key)*100),0)/100,interest:amount('INTEREST'),opexKeys,line,amount,groups:[...groups.values()],reconciled,
  revenue,observedRevenue,roomsRevenue:business==='BAR'?null:component('hostel'),barRevenue:business==='HOSTEL'?null:component('bar'),independentCoverage:{hostel:coverage('hostel'),bar:coverage('bar')},availableDays:available.length,requiredDays:dates.length,missingDates,complete,percent,recordedResult,recordedMargin:percent(recordedResult),partialRecorded,
  blocked:!context?'Property, period or currency context is unavailable.':!source.incomeAllowed?'Your existing financial-report permission is required for revenue and result.':source.currency!=='MXN'?'Revenue is unavailable in this currency; no FX conversion is applied.':!reconciled?'Recorded rows do not reconcile or contain an invalid date/amount. No result is calculated.':!sourceDatesMatch||!incomeCoherent?'Saved income components or period dates do not reconcile. Refresh saved records; no result is calculated.':missingDates.length?`Missing matching income evidence for ${missingDates.join(', ')}. Expenses retain the full selected period; no cutoff is silently changed.`:unclassified.length?'Existing entries still await explicit P&L treatment.':'Recorded result is provisional before unentered costs and Accounting adjustments.',
  categories:(entries:typeof mapped)=>{const categories=new Map<string,{key:string;category:ExpenseRow['category'];amount:number;entries:typeof mapped}>();for(const entry of entries){const key=statementCategoryKey(entry.row.category),g=categories.get(key)??{key,category:entry.row.category,amount:0,entries:[]};g.entries.push(entry);categories.set(key,g);}for(const g of categories.values())g.amount=sum(g.entries.map(e=>e.row));return [...categories.values()];},
 };
}
