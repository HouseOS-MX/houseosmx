"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {PaymentRecord,ExpenseCategory} from "@/domain/types";
import type {PaymentBudget,PaymentBucket,FixedBudgetBucket} from '@/domain/payment-budget';
import type {paymentAuthority} from '@/domain/payment-authority';
export type PaymentDraft={vendor:string;purpose:string;amount:number;due:string};
type Snapshot={revision:number;payments:PaymentRecord[];budgets:PaymentBudget[];propertyId:string;actorId:string;authority:ReturnType<typeof paymentAuthority>};
export type PaymentSettlement={paidAmount:number;paidDate:string;reference:string;note:string};
export function usePaymentActions(refreshToken=""){
 const [data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const inFlight=useRef(false);
 const read=useCallback(async()=>{const r=await fetch("/api/money/payments",{cache:"no-store",signal:AbortSignal.timeout(30000)});const b=await r.json();if(!r.ok||!b.ok)throw new Error(b.error||"Canonical payments are unavailable.");return b as Snapshot},[]);
 useEffect(()=>{let active=true;read().then(s=>{if(active)setData(s)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[read,refreshToken]);
 const act=async(body:Record<string,unknown>,onSaved?:(payment:PaymentRecord)=>void)=>{
  if(inFlight.current)return false;
  inFlight.current=true;setBusy(true);setError("");setNotice("");
  try{
   if(!data)throw new Error("Load canonical payments before saving.");
   const r=await fetch("/api/money/payments",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...body,expectedRevision:data.revision}),signal:AbortSignal.timeout(30000)}),b=await r.json();
   if(!r.ok||!b.ok)throw new Error(b.error||"Payment was not saved.");
   setData(b);setNotice(body.action==='SET_BUDGET'?`${b.budget.period} · budget saved.`:body.action==='CLASSIFY'?`${b.payment.id} · expense classification saved to shared payments.`:body.action==='ADD_EVIDENCE'?`${b.payment.id} · supporting reference saved to shared payments.`:`${b.payment.id} · ${b.payment.status} saved to shared payments.`);if(b.payment)onSaved?.(b.payment);return true;
  }catch(e){
   // No optimistic payment is ever stored or queued. Hide stale values until the
   // required canonical reload succeeds; failure must not look like a saved status.
   setData(null);let message=e instanceof Error?e.message:"Payment was not saved.";
   try{setData(await read())}catch{message+=" Canonical refresh is unavailable; payments are hidden until reloaded."}
   setError(message);return false;
  }finally{inFlight.current=false;setBusy(false)}
 };
 return {data,error,notice,busy,classify:(p:PaymentRecord,category:ExpenseCategory,review?:{bucket:PaymentBucket;period:string})=>act({action:"CLASSIFY",paymentId:p.id,expectedStatus:p.status,category,...review}),create:(draft:PaymentDraft,onSaved?:(payment:PaymentRecord)=>void)=>act({action:"CREATE",...draft},onSaved),approve:(p:PaymentRecord,period:string,exceptionReason?:string,legacy?:{bucket:PaymentBucket;category:ExpenseCategory;legacyAllocationReason:string})=>act({action:'APPROVE',paymentId:p.id,expectedStatus:p.status,period,...legacy,...(exceptionReason!==undefined?{exceptionConfirmed:true,exceptionReason}:{})}),schedule:(p:PaymentRecord,scheduledPaymentDate:string)=>act({action:'SCHEDULE',paymentId:p.id,expectedStatus:p.status,scheduledPaymentDate}),recordPayment:(p:PaymentRecord,settlement:PaymentSettlement)=>act({action:'RECORD_PAYMENT',paymentId:p.id,expectedStatus:p.status,...settlement}),setBudget:(period:string,bucket:FixedBudgetBucket,amount:number,reason:string)=>act({action:'SET_BUDGET',period,bucket,amount,reason}),addEvidence:(p:PaymentRecord,evidence:{kind:string;reference:string;note:string})=>act({action:"ADD_EVIDENCE",paymentId:p.id,expectedStatus:p.status,...evidence})};
}
