import {statementMappingFor} from '@/config/finance/income-statement-mapping';
import {accountingTreatments,monthDates,summarizeExpenses,expenseBusiness,type ExpenseLedger,type MonthReport} from '@/domain/accounting-expenses';
import {BAR_REPORT_PROPERTY as property} from '@/domain/bar-performance-access';
import {mxn,ownerMonthPattern,type EomMetric,type EomSection} from '@/domain/owner-eom';
import {readSharedDocumentFields} from './house-store';

type CloseIndex=Map<string,MonthReport>;
const scope='accounting-expenses:'+property;
const invalid=()=>new Error('Accounting close could not be verified.');

// Reopening appends a PROVISIONAL version. Searching history for any CLOSED
// version would silently publish the superseded figures.
export async function closedMonths(today:string):Promise<CloseIndex>{
  const record=await readSharedDocumentFields(scope,['schemaVersion','propertyId','reports']);
  const result:CloseIndex=new Map();
  if(!record)return result;
  const state=record.state as Pick<ExpenseLedger,'schemaVersion'|'propertyId'|'reports'>;
  if(record.scope!==scope||state?.schemaVersion!==1||state.propertyId!==property||
      !state.reports||typeof state.reports!=='object'||Array.isArray(state.reports))throw invalid();
  for(const [period,versions] of Object.entries(state.reports)){
    if(!ownerMonthPattern.test(period)||period>=today.slice(0,7))continue;
    if(!Array.isArray(versions)||versions.some((v,i)=>v?.version!==i+1))throw invalid();
    const last=versions.at(-1);
    if(!last||last.status==='PROVISIONAL')continue;
    if(last.status!=='CLOSED'||last.id!=='ACCOUNTING-'+property+'-'+period||last.summary?.period!==period||
       last.summary?.currency!=='MXN'||last.completeness?.income!==true||last.completeness.expenses!==true||
       last.completeness.inventoryAndOtherCosts!==true)throw invalid();
    result.set(period,last);
  }
  return result;
}

const money=(n:number)=>Number.isFinite(n)&&Number.isSafeInteger(Math.round(n*100))&&Math.round(n*100)/100===n;
const amount=(label:string,value:number,note?:string):EomMetric=>({label,value:mxn(value),note});

// Reconcile the saved close itself. Never recompute that result with today's
// expense ledger, stay revenue, purchases, cash requests or event totals.
export function closedProfit(report:MonthReport,period:string,now:Date):EomSection{
  const {summary:s,businessPnl:split}=report;
  const dates=monthDates(period,new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(now));
  const generated=Date.parse(report.generatedAt);
  const close=Date.parse(dates.at(-1)+'T00:00:00-06:00')+86400000;
  if(!Number.isFinite(generated)||generated<close||generated>now.getTime()||
      !Array.isArray(s.rows)||!Array.isArray(s.income?.days)||s.income.days.length!==dates.length||
      s.income.availableDays!==dates.length||s.income.requiredDays!==dates.length||
      new Set(s.income.days.map(row=>row.date)).size!==dates.length||
      s.income.days.some(row=>{
        const at=Date.parse(row.confirmedAt??'');
        return !dates.includes(row.date)||row.amount===null||!money(row.amount)||
          !Number.isFinite(at)||at>generated||at<Date.parse(row.date+'T00:00:00-06:00')+86400000;
      })||
      new Set(s.rows.map(row=>row.id)).size!==s.rows.length||
      s.rows.some(row=>!row.id||row.currency!=='MXN'||!dates.includes(row.expenseDate)||!money(row.amount)||row.amount<=0||
        (row.source==='BAR_PURCHASE'?row.barPurchaseId!==row.id:row.source!=='ACCOUNTING'||!!row.barPurchaseId)||
        !Object.hasOwn(accountingTreatments,row.treatment)||row.treatment==='UNCLASSIFIED'))throw invalid();
  const checked=summarizeExpenses(s.rows,period,'MXN',s.income.days);
  const income=checked.income.amount,result=checked.provisionalResult;
  if(income===null||result===null||income!==s.income.amount||s.pnlCosts!==checked.pnlCosts||
      s.recordedTotal!==checked.recordedTotal||s.nonPnlTotal!==checked.nonPnlTotal||
      s.unclassifiedCount!==0||s.unclassifiedTotal!==0||s.provisionalResult!==result)throw invalid();

  const costs=s.rows.filter(row=>row.treatment==='PNL_COST');
  const line=(key:string)=>costs.filter(r=>statementMappingFor(r.category).line===key)
    .reduce((n,r)=>n+Math.round(r.amount*100),0)/100;
  const margin=income>0?(100*result/income).toFixed(1)+'%':'Unavailable';
  const metrics:EomMetric[]=[
    amount('P&L income',income,'Room payments less refunds by collection date, plus net bar sales.'),
    amount('P&L costs',s.pnlCosts,'Each cost counts once on its expense date.'),
    {label:'Recorded margin',value:margin,note:income>0?'Recorded result divided by P&L income.':'Requires positive income.'},
    amount('Payroll',line('PAYROLL')),amount('Rent',line('RENT')),amount('Maintenance',line('MAINTENANCE')),
    amount('Outside the P&L',s.nonPnlTotal,'Excluded from the result, including inventory and capital purchases.'),
  ];
  if(split){
    for(const key of ['HOSTEL','BAR'] as const){
      const b=split[key];
      const cents=costs.filter(row=>expenseBusiness(row)===key).reduce((n,r)=>n+Math.round(r.amount*100),0);
      if(!b||b.income===null||!money(b.income)||b.availableDays!==dates.length||b.requiredDays!==dates.length||
          b.unclassifiedCount!==0||cents/100!==b.pnlCosts||
          b.provisionalResult!==(Math.round(b.income*100)-cents)/100)throw invalid();
      metrics.push(amount(key==='BAR'?'Bar result':'Hostel result',b.provisionalResult,key==='HOSTEL'?'Includes shared costs.':undefined));
    }
    if(Math.round(split.HOSTEL.income!*100)+Math.round(split.BAR.income!*100)!==Math.round(income*100))throw invalid();
  }
  const pending=line('PENDING');
  if(pending>0)metrics.push(amount('Costs awaiting allocation',pending,'Already counted in P&L costs.'));
  return {
    id:'profit',title:'Recorded profitability',
    headline:amount('Recorded result',result,'P&L income less recorded costs. Cash flow and final net profit require separate reconciliation.'),
    metrics,source:'Money Control · Accounting close v'+report.version+' · MXN. Collections can differ from revenue by stay date.',
    recommendations:pending>0?[{
      finding:'Some costs still need a category review.',
      evidence:mxn(pending)+' of '+mxn(s.pnlCosts)+' in recorded costs had no final cost allocation.',
      impact:'These costs count in the result. The breakdown by cost type remains incomplete.',
      action:'Check those classifications against the invoices before relying on the cost breakdown.',
    }]:result<0?[{
      finding:'Recorded costs exceeded P&L income.',
      evidence:mxn(s.pnlCosts)+' in costs against '+mxn(income)+' in income.',
      impact:'The recorded shortfall was '+mxn(-result)+'.',
      action:'Reconcile collection dates and the largest recorded costs against supporting records.',
    }]:[],
  };
}
