'use client';
import {type FormEvent} from 'react';
import {paymentRequesterId,validPaymentEvidence,paymentReviewError,paymentStatusLabel} from '@/domain/payment-governance';
import type {PaymentRecord} from '@/domain/types';
import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {ExpenseCategoryFields} from './ExpenseCategoryFields';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {validBudgetPeriod,validPaymentBucket,paymentBuckets,budgetBucketLabels,defaultAllocationMonth,sameExpenseCategory,type PaymentBucket,type PaymentBudget} from '@/domain/payment-budget';
import type {paymentAuthority} from '@/domain/payment-authority';
import type {usePaymentActions} from '@/lib/use-payment-actions';
import styles from './PaymentBudgetReview.module.css';

const money=(amount:number)=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(amount);
type Props={payment:PaymentRecord;payments:PaymentRecord[];budgets:PaymentBudget[];propertyId:string;authority:ReturnType<typeof paymentAuthority>;actorId?:string;actions:Pick<ReturnType<typeof usePaymentActions>,'classify'|'approve'|'schedule'|'recordPayment'|'busy'>};
export function PaymentBudgetReview({payment,authority,actorId,actions}:Props){
 const recovery=useStaffDraft('payment-review:'+payment.id+':'+payment.status);
 const [period,setPeriod]=staffDraftField(recovery,'period',defaultAllocationMonth(payment));
 const [bucket,setBucket]=staffDraftField<PaymentBucket|''>(recovery,'bucket',payment.budgetBucket||payment.approval?.allocation?.bucket||payment.approval?.position?.bucket||'');
 const [category,setCategory]=staffDraftField(recovery,'category',payment.category??expenseTaxonomy[0]);
 const pending=['REQUESTED','REVIEWED'].includes(payment.status),unpaid=['APPROVED','SCHEDULED'].includes(payment.status);
 const requesterId=paymentRequesterId(payment),selfApproval=Boolean(actorId&&requesterId===actorId);
 const changed=payment.status==='REQUESTED'||!sameExpenseCategory(payment.category,category)||payment.budgetBucket!==bucket||payment.allocationMonth!==period;
 const reviewError=paymentReviewError({...payment,category,budgetBucket:validPaymentBucket(bucket)?bucket:undefined,allocationMonth:period});
 const approve=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  if(!validPaymentBucket(bucket)||reviewError)return;
  if(await actions.approve(payment,changed?{category,bucket,period}:undefined))recovery.clear();
 };
 const schedule=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(await actions.schedule(payment,String(new FormData(event.currentTarget).get('scheduledPaymentDate'))))recovery.forget(['scheduledPaymentDate']);
 };
 const pay=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();const fields=new FormData(event.currentTarget);
  if(await actions.recordPayment(payment,{paidAmount:Number(fields.get('paidAmount')),paidDate:String(fields.get('paidDate')),reference:String(fields.get('reference')),note:String(fields.get('note'))}))recovery.clear();
 };
 const hasEvidence=Boolean(payment.evidence?.some(validPaymentEvidence));
 return <section className={styles.review} aria-label={`Review and payment for ${payment.id}`}>
 {recovery.error&&<p role="status">{recovery.error}</p>}
 {pending&&authority.approve&&<form onSubmit={e=>void approve(e)} aria-label={`Review and approve ${payment.id}`}>
  <h4>Review &amp; approve</h4>
  <p>{payment.vendor} · {money(payment.amount)} · {payment.purpose} · due {payment.due}</p>
  <p>Requester: {payment.requester?.name||payment.owner}. Approval requires a different authenticated user.</p>
  {authority.classify?<><ExpenseCategoryFields key={JSON.stringify(category)} initial={category} onCategoryChange={setCategory}/>
   <label>Expense reporting bucket<select required value={bucket} onChange={e=>setBucket(e.target.value as PaymentBucket|'')} disabled={actions.busy}><option value="">Choose bucket</option>{paymentBuckets.map(value=><option key={value} value={value}>{budgetBucketLabels[value]}</option>)}</select></label>
   <label>Allocation month<input type="month" required value={validBudgetPeriod(period)?period:''} onChange={e=>setPeriod(e.target.value)} disabled={actions.busy}/></label>
  </>:<p>Recorded classification: {payment.category?[payment.category.level1,payment.category.level2,payment.category.level3].join(' → '):'Not recorded'} · {payment.budgetBucket?budgetBucketLabels[payment.budgetBucket]:'Bucket not recorded'} · {payment.allocationMonth||'Month not recorded'}</p>}
  {reviewError&&<p>{reviewError}</p>}
  {!requesterId&&<p>Original requester identity is unavailable or conflicting. Approval is blocked; historical facts are preserved.</p>}
  {selfApproval&&<p>The requester cannot approve their own payment, even in another role.</p>}
  {changed&&!authority.classify&&<p>Review classification requires existing payment-edit authority. No additional permission is granted.</p>}
  <p>Budget comparison is separate. A missing or exceeded monthly budget does not block payment approval.</p>
  <button className="btn primary" disabled={actions.busy||!requesterId||selfApproval||Boolean(reviewError)||(changed&&!authority.classify)}>{actions.busy?'Saving…':'Review & approve'}</button>
 </form>}
 {(unpaid||['PAID','VERIFIED'].includes(payment.status))&&<p>Requester: {payment.requester?.name||payment.owner} · Approver: {payment.approval?.actor?.name||'Not recorded in legacy approval'} · Approval date: {payment.approval?.at||'Not recorded historically'} · Approved amount: {money(payment.amount)}</p>}
 {payment.approval?.position&&<details><summary>Historical budget decision at approval</summary>
  <p>{payment.approval.actor.name} · {payment.approval.at} · {payment.approval.position.period}<br/>{budgetBucketLabels[payment.approval.position.bucket]}<br/>Budget {payment.approval.position.budget===null?'Unavailable':money(payment.approval.position.budget)} · Actual paid {money(payment.approval.position.actual)} · Committed {money(payment.approval.position.committed)} · Projected {money(payment.approval.position.projected)} · Overage {payment.approval.position.overage===null?'Unavailable':money(payment.approval.position.overage)}</p>
  {payment.approval.exception&&<p>Recorded Owner exception: {payment.approval.exception.reason}</p>}
  {payment.approval.legacyAllocationReason&&<p>Legacy allocation evidence: {payment.approval.legacyAllocationReason}</p>}
  <p>This historical decision snapshot is preserved unchanged.</p>
 </details>}
 {unpaid&&<><h4>Payment pending</h4><p>Approved for payment. No additional approval or scheduling action is required.</p>
  <p>Intended payment date: {payment.scheduledPaymentDate||'Not set'}{payment.scheduledBy&&` · ${payment.scheduledBy.name} · ${payment.scheduledAt}`}</p>
  {authority.schedule&&<details><summary>Set or update intended payment date (optional)</summary><form onSubmit={e=>void schedule(e)} aria-label={`Intended payment date ${payment.id}`}><label>Intended payment date<input name="scheduledPaymentDate" type="date" required value={recovery.fields.scheduledPaymentDate??payment.scheduledPaymentDate??""} onChange={event=>recovery.change("scheduledPaymentDate",event.target.value)}/></label><p>The original due date remains {payment.due}.</p><button disabled={actions.busy}>Save intended date</button></form></details>}
  {authority.pay&&<form onSubmit={e=>void pay(e)} aria-label={`Record payment ${payment.id}`}><h4>Record paid</h4>
   <label>Amount paid (MXN)<input name="paidAmount" type="number" min={payment.amount} max={payment.amount} step="0.01" value={recovery.fields.paidAmount??payment.amount} onChange={event=>recovery.change("paidAmount",event.target.value)} required/></label>
   <label>Actual payment date<input name="paidDate" value={recovery.fields.paidDate??""} onChange={event=>recovery.change("paidDate",event.target.value)} type="date" required/></label>
   <label>Supporting payment reference<input name="reference" value={recovery.fields.reference??""} onChange={event=>recovery.change("reference",event.target.value)} maxLength={2000} required={!hasEvidence}/></label>
   <label>Payment note<input name="note" value={recovery.fields.note??""} onChange={event=>recovery.change("note",event.target.value)} maxLength={2000}/></label>
   <p>Record the full approved amount to close the obligation. Partial settlement cannot be marked paid and closed. This records a completed payment; it does not initiate a bank transfer.</p>
   {hasEvidence&&<p>An existing valid supporting reference may be used, or add the payment reference here.</p>}
   <button disabled={actions.busy}>Record paid</button>
  </form>}
 </>}
 {['PAID','VERIFIED'].includes(payment.status)&&<p>{paymentStatusLabel(payment)} · Payment recorded: {money(payment.paidAmount??payment.amount)} · {payment.paidAt||'Unknown historical date'} · {payment.paymentRecordedBy?.name||'Historical recorder unavailable'}. No additional verification stage is required.</p>}
 </section>;
}
