"use client";
import {useStaffDraft} from './use-staff-draft';
import {useCallback,useEffect,useRef,useState} from "react";
import type {PaymentRecord,ExpenseCategory} from "@/domain/types";
import {paymentStatusLabel} from '@/domain/payment-governance';
import type {PaymentBudget,PaymentBucket,FixedBudgetBucket} from '@/domain/payment-budget';
import type {paymentAuthority} from '@/domain/payment-authority';
export type PaymentDraft={requestId?:string;vendor:string;purpose:string;amount:number;due:string};
type Snapshot={revision:number;payments:PaymentRecord[];budgets:PaymentBudget[];budgetError?:string;propertyId:string;actorId:string;authority:ReturnType<typeof paymentAuthority>};
export type PaymentSettlement={paidAmount:number;paidDate:string;reference:string;note:string};
export type PaymentReview={category:ExpenseCategory;bucket:PaymentBucket;period:string};
export function usePaymentActions(refreshToken="",enabled=true){
 const [data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const pending=useStaffDraft('payment-actions');
 const inFlight=useRef(false);
 const latestSnapshot=useRef<Pick<Snapshot,'revision'|'propertyId'|'actorId'>|null>(null);
 const acceptSnapshot=useCallback((snapshot:Snapshot)=>{
  const latest=latestSnapshot.current;
  // A delayed read must not undo a newer server-confirmed save. Revisions are
  // comparable only within the same actor/property projection, not by status.
  if(latest&&latest.propertyId===snapshot.propertyId&&latest.actorId===snapshot.actorId&&snapshot.revision<latest.revision)return;
  latestSnapshot.current={revision:snapshot.revision,propertyId:snapshot.propertyId,actorId:snapshot.actorId};
  setData(snapshot);
 },[]);
 const read=useCallback(async()=>{const r=await fetch("/api/money/payments",{cache:"no-store",signal:AbortSignal.timeout(30000)});const b=await r.json();if(!r.ok||!b.ok)throw new Error(b.error||"Canonical payments are unavailable.");return b as Snapshot},[]);
 useEffect(()=>{if(!enabled)return;let active=true;read().then(s=>{if(active)acceptSnapshot(s)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[read,acceptSnapshot,refreshToken,enabled]);
 const act=async(body:Record<string,unknown>,onSaved?:(payment:PaymentRecord)=>void)=>{
  if(inFlight.current)return false;
  inFlight.current=true;setBusy(true);setError("");setNotice("");
  try{
   if(!data)throw new Error("Load canonical payments before saving.");
   const slot=typeof body.paymentId==='string'?JSON.stringify([body.paymentId,body.action]):'';
   if(slot){
    const intent=JSON.stringify({...body,expectedStatus:undefined}),saved=pending.read();
    const requestId=saved[slot]===intent&&saved[slot+':id']?saved[slot+':id']:crypto.randomUUID();
    pending.update({[slot]:intent,[slot+':id']:requestId});
    body={...body,requestId};
   }
   const r=await fetch("/api/money/payments",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...body,expectedRevision:data.revision}),signal:AbortSignal.timeout(30000)}),b=await r.json();
   if(!r.ok||!b.ok)throw new Error(b.error||"Payment was not saved.");
   if(slot)pending.forget([slot,slot+':id']);
   acceptSnapshot(b);setNotice(body.action==='SET_BUDGET'?`${b.budget.period} · budget saved.`:body.action==='CLASSIFY'?`${b.payment.id} · expense classification saved to shared payments.`:body.action==='ADD_EVIDENCE'?`${b.payment.id} · supporting reference saved to shared payments.`:`${b.payment.id} · ${paymentStatusLabel(b.payment)} saved to shared payments.`);if(b.payment)onSaved?.(b.payment);return true;
  }catch(e){
   // Keep the mounted form while reloading so a rejected write does not erase
   // safe unsaved values. Never invent an optimistic status or queued write.
   let message=e instanceof Error?e.message:"Payment was not saved.";
   try{acceptSnapshot(await read())}catch{setData(null);message+=" Canonical refresh is unavailable; payments are hidden until reloaded."}
   setError(message);return false;
  }finally{inFlight.current=false;setBusy(false)}
 };
 return {data,error,notice,busy,classify:(p:PaymentRecord,category:ExpenseCategory,review?:{bucket:PaymentBucket;period:string})=>act({action:"CLASSIFY",paymentId:p.id,expectedStatus:p.status,category,...review}),create:(draft:PaymentDraft,onSaved?:(payment:PaymentRecord)=>void)=>act({action:"CREATE",...draft},onSaved),approve:(p:PaymentRecord,review?:PaymentReview)=>act({action:'APPROVE',paymentId:p.id,expectedStatus:p.status,...review}),schedule:(p:PaymentRecord,scheduledPaymentDate:string)=>act({action:'SCHEDULE',paymentId:p.id,expectedStatus:p.status,scheduledPaymentDate}),recordPayment:(p:PaymentRecord,settlement:PaymentSettlement)=>act({action:'RECORD_PAYMENT',paymentId:p.id,expectedStatus:p.status,...settlement}),setBudget:(period:string,bucket:FixedBudgetBucket,amount:number,reason:string,submission?:{requestId:string;expectedBudgetRevision:number})=>act({action:'SET_BUDGET',period,bucket,amount,reason,...submission}),addEvidence:(p:PaymentRecord,evidence:{kind:string;reference:string;note:string})=>act({action:"ADD_EVIDENCE",paymentId:p.id,expectedStatus:p.status,...evidence})};
}
