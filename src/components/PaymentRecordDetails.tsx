'use client';
import {useState,type FormEvent} from 'react';
import type {PaymentRecord} from '@/domain/types';
import {paymentPolicy} from '@/domain/payment-governance';
export function PaymentRecordDetails({payment:p,busy,advance,addEvidence}:{payment:PaymentRecord;busy:boolean;advance:(p:PaymentRecord,confirmed?:boolean)=>Promise<boolean>;addEvidence:(p:PaymentRecord,e:{kind:string;reference:string;note:string})=>Promise<boolean>}){
 const [verifyOpen,setVerifyOpen]=useState(false),[confirmed,setConfirmed]=useState(false);
 const evidence=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();const form=event.currentTarget,f=new FormData(form);if(await addEvidence(p,{kind:String(f.get('kind')),reference:String(f.get('reference')),note:String(f.get('note'))}))form.reset()};
 return <details><summary>Payment history and supporting references</summary><p>Created: {p.createdAt||'Unknown historical date'} · Requester: {p.requester?.name||p.owner}<br/>Recorded PAID: {p.paidAt||'Not recorded'} · Verifier: {p.verification?`${p.verification.actor.name} · ${p.verification.at}`:'Not recorded'}</p>
 {p.status==='VERIFIED'&&<p>{p.verification?'Authorized record check; not bank reconciliation.':'Legacy VERIFIED status; verification metadata unavailable.'}</p>}
 <h4>Supporting references</h4><p>Operator-supplied references; external documents are not automatically retrieved or authenticated.</p>
 {p.evidence?.length?p.evidence.map(e=><p key={e.id}>{e.kind} · {e.reference} · {e.note}<br/>{e.actor.name} · {e.recordedAt}{p.verification&&!p.verification.evidenceIds.includes(e.id)?' · added after verification; not covered by that check':''}</p>):<p>No structured supporting references recorded.</p>}
 {p.proof?.map((ref,i)=><p key={i}>Legacy reference: {ref} · provenance unavailable</p>)}
 <form aria-label={`Evidence for ${p.id}`} onSubmit={e=>void evidence(e)}><label>Evidence type<select name="kind"><option value="INVOICE">Invoice</option><option value="RECEIPT">Receipt</option><option value="PAYMENT_PROOF">Payment proof</option><option value="OTHER">Other reference</option></select></label><label>Supporting reference<input name="reference" required maxLength={2000}/></label><label>Reference note<input name="note" maxLength={2000}/></label><button disabled={busy}>{busy?'Saving…':'Add supporting reference'}</button><p>Adding references requires Money Control authority.</p></form>
 <h4>Permanent payment history</h4>{p.history?.length?<ol>{p.history.map(h=><li key={h.id}>{h.at} · {h.actor.name} · {h.action==='ADD_EVIDENCE'?'Reference added':`${h.from?`${h.from} → `:''}${h.to}`} · rule {h.policyVersion}</li>)}</ol>:<p>Earlier transition history is not available on this legacy record.</p>}
 {p.status==='PAID'&&<><button disabled={busy} onClick={()=>{setVerifyOpen(true);setConfirmed(false)}}>Review verification</button>{verifyOpen&&<section aria-label="Payment verification confirmation"><p>{p.vendor} · MXN {p.amount} · PAID</p><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{paymentPolicy.verificationStatement}</label><p>This is not bank reconciliation. An independent second person is not required by the current rule.</p><button disabled={busy||!confirmed} onClick={async()=>{if(await advance(p,true))setVerifyOpen(false)}}>{busy?'Saving…':'Confirm verification'}</button></section>}</>}
 </details>;
}
