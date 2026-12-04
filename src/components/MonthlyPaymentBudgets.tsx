'use client';
import {type FormEvent} from 'react';
import {useStaffDraft,staffDraftField} from '@/lib/use-staff-draft';
import type {PaymentRecord} from '@/domain/types';
import {monthlyBudgetPosition,budgetBucketLabels,validBudgetPeriod,type FixedBudgetBucket,type PaymentBudget} from '@/domain/payment-budget';
import type {paymentAuthority} from '@/domain/payment-authority';
import type {usePaymentActions} from '@/lib/use-payment-actions';
import styles from './PaymentBudgetReview.module.css';
const fixedBuckets:FixedBudgetBucket[]=['HOSTEL_OPERATING','BAR_FIXED'];
const money=(value:number|null)=>value===null?'Unavailable':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(value);
const currentMonth=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
export function MonthlyPaymentBudgets({payments,budgets,budgetError,propertyId,authority,actions}:{budgetError?:string;payments:PaymentRecord[];budgets:PaymentBudget[];propertyId:string;authority:ReturnType<typeof paymentAuthority>;actions:Pick<ReturnType<typeof usePaymentActions>,'setBudget'|'busy'>}){
 const selection=useStaffDraft('payment-budget-month:'+propertyId);
 const [period,setPeriod]=staffDraftField(selection,'month',currentMonth());
 if(!authority.classify&&!authority.approve&&!authority.pay)return null;
 if(budgetError)return <section className="card" aria-label="Monthly budgets"><h3>Monthly budgets</h3><p role="alert">{budgetError}</p><p>Payment approval remains independent of budget comparison.</p></section>;
 return <section className={`card ${styles.review}`} aria-label="Monthly budgets"><div className="cardhead"><h3>Monthly budgets</h3><span>Two monthly budgets · categories remain underneath</span></div><label>Budget month<input type="month" value={period} onChange={e=>setPeriod(e.target.value)} required disabled={actions.busy}/></label>
 {validBudgetPeriod(period)&&fixedBuckets.map(bucket=>{let position;try{position=monthlyBudgetPosition(payments,budgets,propertyId,period,bucket)}catch(error){return <p key={bucket} role="alert">{error instanceof Error?error.message:'Budget unavailable'}</p>}return <section key={bucket}><h4>{budgetBucketLabels[bucket]}</h4><dl><dt>Monthly budget</dt><dd>{position.budget===null?'BUDGET COMPARISON UNAVAILABLE · NO BUDGET DEFINED':money(position.budget)}</dd><dt>Actual paid</dt><dd>{money(position.actual)}</dd><dt>Approved / unpaid</dt><dd>{money(position.committed)}</dd><dt>Projected approved spend</dt><dd>{money(position.projected)}</dd><dt>Remaining</dt><dd>{money(position.remainingAfter)}</dd><dt>Budget variance / overage</dt><dd>{money(position.overage)}</dd></dl>{position.incompletePaymentIds.length>0&&<p>Unconfirmed legacy allocations excluded: {position.incompletePaymentIds.join(', ')}.</p>}{authority.manageBudget&&<BudgetEditor propertyId={propertyId} period={period} bucket={bucket} amount={position.budget} revision={position.budgetRevision??0} actions={actions}/>} </section>})}
 {!authority.manageBudget&&<p>Budget changes require Owner authority or an explicit budget-management grant with payment approval authority. Permitted payment actions remain available during review.</p>}<p>Alcohol purchasing is dynamic and excluded from Bar Fixed. No historical spending is used to invent a budget.</p></section>;
}

function BudgetEditor({propertyId,period,bucket,amount,revision,actions}:{propertyId:string;period:string;bucket:FixedBudgetBucket;amount:number|null;revision:number;actions:Pick<ReturnType<typeof usePaymentActions>,'setBudget'|'busy'>}){
 const draft=useStaffDraft('monthly-budget:'+propertyId+':'+period+':'+bucket);
 const original=Number(draft.fields.revision??revision),changed=original!==revision;
 function edit(field:string,value:string){draft.update({[field]:value,revision:String(original)});}
 async function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const values=new FormData(event.currentTarget);
  if(await actions.setBudget(period,bucket,Number(values.get('amount')),String(values.get('reason')),{requestId:draft.operationId(),expectedBudgetRevision:original}))draft.clear();
 }
 return <form onSubmit={event=>void save(event)} aria-label={'Set '+budgetBucketLabels[bucket]}>
  <label>Budget amount (MXN)<input name="amount" type="number" min="0" step="0.01" value={draft.fields.amount??amount??''} onChange={event=>edit('amount',event.target.value)} required/></label>
  <label>Change reason<input name="reason" required maxLength={2000} value={draft.fields.reason??''} onChange={event=>edit('reason',event.target.value)}/></label>
  {draft.error&&<p role="status">{draft.error}</p>}
  {changed&&<p role="status">Saved budget changed. Current amount {amount===null?'unavailable':money(amount)}. <button type="button" disabled={actions.busy} onClick={()=>{const entered=draft.read();draft.clear();draft.update({...entered,revision:String(revision)});}}>Use reviewed budget</button></p>}
  <button disabled={actions.busy}>Save monthly budget</button>
 </form>;
}
