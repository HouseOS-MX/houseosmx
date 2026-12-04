"use client";
import {useStaffDraft} from "@/lib/use-staff-draft";
import {useState,type FormEvent} from "react";
import {usePaymentActions,type PaymentDraft} from "@/lib/use-payment-actions";
export function PaymentRequestForm({save,busy,onCancel,autoFocus=false}:{save:(draft:PaymentDraft)=>Promise<boolean>;busy:boolean;onCancel:()=>void;autoFocus?:boolean}){
 const draft=useStaffDraft("payment-request-create");
 const [submitting,setSubmitting]=useState(false);
 const submit=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(submitting||busy)return;const f=new FormData(e.currentTarget);setSubmitting(true);try{if(await save({requestId:draft.operationId(),vendor:String(f.get("vendor")),purpose:String(f.get("purpose")),amount:Number(f.get("amount")),due:String(f.get("due"))})){draft.clear();onCancel()}}finally{setSubmitting(false)}};
 return <form onSubmit={submit} aria-label="Payment request form"><div className="field"><label>Vendor / payee<input autoFocus={autoFocus} name="vendor" value={draft.fields.vendor??""} onChange={e=>draft.change("vendor",e.target.value)} required maxLength={2000}/></label></div><div className="field"><label>Amount MXN<input name="amount" value={draft.fields.amount??""} onChange={e=>draft.change("amount",e.target.value)} type="number" min="0.01" step="0.01" required/></label></div><div className="field"><label>Due date<input name="due" value={draft.fields.due??""} onChange={e=>draft.change("due",e.target.value)} type="date" required/></label></div><div className="field"><label>Purpose<textarea name="purpose" value={draft.fields.purpose??""} onChange={e=>draft.change("purpose",e.target.value)} required maxLength={2000}/></label></div>{draft.error&&<p role="alert">{draft.error}</p>}<p>Money Control assigns the expense category during review. Requesters provide the purpose and amount.</p><p>Creates a REQUESTED payment only. No payment is made or verified.</p><div className="actions"><button type="button" onClick={onCancel} disabled={busy||submitting}>Cancel</button><button className="btn primary" disabled={busy||submitting}>{busy||submitting?"Saving…":"Create request"}</button></div></form>;
}
export function QuickPaymentRequest({onSaved,onCancel}:{onSaved:(id:string)=>void;onCancel:()=>void}){
 const payments=usePaymentActions();
 return <>{payments.error&&<p role="alert">{payments.error}</p>}<PaymentRequestForm busy={payments.busy||!payments.data} onCancel={onCancel} save={async draft=>{return payments.create(draft,payment=>onSaved(payment.id))}}/></>;
}
