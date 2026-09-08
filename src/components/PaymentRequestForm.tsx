"use client";
import {ExpenseCategoryFields} from "@/components/ExpenseCategoryFields";
import {useState,type FormEvent} from "react";
import {usePaymentActions,type PaymentDraft} from "@/lib/use-payment-actions";
export function PaymentRequestForm({save,busy,onCancel}:{save:(draft:PaymentDraft)=>Promise<boolean>;busy:boolean;onCancel:()=>void}){
 const [submitting,setSubmitting]=useState(false);
 const submit=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(submitting||busy)return;const f=new FormData(e.currentTarget);setSubmitting(true);try{if(await save({vendor:String(f.get("vendor")),purpose:String(f.get("purpose")),amount:Number(f.get("amount")),due:String(f.get("due")),category:{level1:String(f.get("expenseLevel1")),level2:String(f.get("expenseLevel2")),level3:String(f.get("expenseLevel3"))}}))onCancel()}finally{setSubmitting(false)}};
 return <form onSubmit={submit} aria-label="Payment request form"><div className="field"><label>Vendor / payee<input name="vendor" required maxLength={2000}/></label></div><div className="field"><label>Amount MXN<input name="amount" type="number" min="0.01" step="0.01" required/></label></div><div className="field"><label>Due date<input name="due" type="date" required/></label></div><div className="field"><label>Purpose<textarea name="purpose" required maxLength={2000}/></label></div><fieldset><legend>Expense category</legend><ExpenseCategoryFields/></fieldset><p>Creates a REQUESTED payment only. No payment is made or verified.</p><div className="actions"><button type="button" onClick={onCancel} disabled={busy||submitting}>Cancel</button><button className="btn primary" disabled={busy||submitting}>{busy||submitting?"Saving…":"Create request"}</button></div></form>;
}
export function QuickPaymentRequest({onSaved,onCancel}:{onSaved:(id:string)=>void;onCancel:()=>void}){
 const payments=usePaymentActions();
 return <>{payments.error&&<p role="alert">{payments.error}</p>}<PaymentRequestForm busy={payments.busy||!payments.data} onCancel={onCancel} save={async draft=>{return payments.create(draft,payment=>onSaved(payment.id))}}/></>;
}
