'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {barCalendarDate,shiftBarDate} from '@/domain/bar-replenishment';
import type {BarPurchase} from '@/domain/bar-purchases';
import type {PurchasingFact} from '@/domain/bar-alcohol-purchasing';

type Intent={operationId:string;purchaseDate:string;amount:number};
type View={propertyId:string;purchaseMonth:string;purchaseRevision:number;purchases:BarPurchase[];purchaseFact:PurchasingFact;permissions:{manage:boolean}};
const money=(n:number)=>new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n);
export function BarManualPurchase({propertyId='8335835769864192',onSaved,onRead,sourceAsOf,render}:{propertyId?:string;onSaved:(fact:PurchasingFact)=>void;onRead?:(fact:PurchasingFact|null)=>void;sourceAsOf?:string;render?:(action:ReactNode,form:ReactNode)=>ReactNode}){
 const {user}=useAccessSession(),key=`houseos:bar-manual-total:${propertyId}:${user.id}`;
 const [open,setOpen]=useState(false),[amount,setAmount]=useState(''),[date,setDate]=useState(barCalendarDate),[loaded,setLoaded]=useState<{key:string;view:View}|null>(null),[pending,setPending]=useState<Intent|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failed,setFailed]=useState(false);
 const view=loaded?.key===key?loaded.view:null,setView=(v:View|null)=>setLoaded(v?{key,view:v}:null);
 const generation=useRef(0),saving=useRef(false),owner=useRef(key);owner.current=key;
 const lastSource=useRef(sourceAsOf);
 useEffect(()=>{if(!view)onRead?.(null);else if(view.purchaseFact.period===barCalendarDate().slice(0,7))onRead?.(view.purchaseFact)},[view?.purchaseFact,onRead]);
 const endpoint=(month:string)=>`/api/bar/replenishment?view=purchases&propertyId=${encodeURIComponent(propertyId)}&purchaseMonth=${month}`;
 const confirm=(v:View,intent:Intent)=>{
  const p=v.purchases.find(p=>p.operationId===intent.operationId&&p.recordingBasis==='MANUAL_TOTAL_ONLY'&&p.purchaseDate===intent.purchaseDate&&p.amount===intent.amount&&p.actor.actorUserId===user.id);
  if(!p)return false;
  sessionStorage.removeItem(key);setPending(null);setAmount('');setDate(barCalendarDate());setFailed(false);setNotice(`Saved and confirmed: ${money(p.amount)} · ${p.purchaseDate} · recorded purchases only.`);onSaved(v.purchaseFact);return true;
 };
 const read=async(month:string)=>{const response=await fetch(endpoint(month),{cache:'no-store',signal:AbortSignal.timeout(30000)}),v=await response.json() as View&{error?:string};if(!response.ok){if((response.status===401||response.status===403)&&owner.current===key)setView(null);throw Error(v.error||'Saved purchases are unavailable.');}if(v.propertyId!==propertyId||v.purchaseMonth!==month)throw Error('Saved purchase context does not match.');return v;};
 useEffect(()=>{
  const token=++generation.current;saving.current=false;setBusy(false);setView(null);setPending(null);setAmount('');setDate(barCalendarDate());setNotice('');setOpen(false);setFailed(false);
  let restored:Intent|null=null;
  try{const raw=sessionStorage.getItem(key);if(raw){const v=JSON.parse(raw);if(typeof v.operationId==='string'&&typeof v.amount==='number'&&/^\d{4}-\d{2}-\d{2}$/.test(v.purchaseDate)){restored=v;setPending(v);setAmount(String(v.amount));setDate(v.purchaseDate);setOpen(true);}}}catch{setNotice('Retry storage is unavailable. No purchase will be submitted until it can be retained.');setFailed(true);}
  void read((restored?.purchaseDate||barCalendarDate()).slice(0,7)).then(v=>{if(token!==generation.current)return;setView(v);if(restored&&!confirm(v,restored)){setNotice('An unconfirmed purchase is retained. Review saved purchases before retrying the same entry.');setFailed(true);}}).catch(e=>{if(token===generation.current){setView(null);setNotice(e.message);setFailed(true);}});
  return()=>{generation.current++;};
 // A new user/property never inherits another person's draft or response.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key]);
 useEffect(()=>{if(lastSource.current===sourceAsOf)return;lastSource.current=sourceAsOf;if(saving.current)return;const context=key,token=++generation.current;void read(barCalendarDate().slice(0,7)).then(v=>{if(owner.current===context&&token===generation.current)setView(v)}).catch(e=>{if(owner.current===context&&token===generation.current){onRead?.(null);setNotice(e.message);setFailed(true)}})},[sourceAsOf,key]);
 const save=async()=>{
  if(saving.current||!view?.permissions.manage)return;
  const intent=pending||{operationId:crypto.randomUUID(),purchaseDate:date,amount:Number(amount)};
  if(!Number.isFinite(intent.amount)||intent.amount<=0||!Number.isSafeInteger(Math.round(intent.amount*100))||Math.abs(intent.amount*100-Math.round(intent.amount*100))>0.000001){setFailed(true);setNotice('Enter a positive MXN amount with at most two decimals.');return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(intent.purchaseDate)||!Number.isFinite(Date.parse(`${intent.purchaseDate}T12:00:00Z`))||shiftBarDate(intent.purchaseDate,0)!==intent.purchaseDate||intent.purchaseDate>barCalendarDate()){setFailed(true);setNotice('Enter the actual purchase date, not a future date.');return;}
  try{sessionStorage.setItem(key,JSON.stringify(intent));}catch{setFailed(true);setNotice('Could not retain the retry intent. Nothing was submitted.');return;}
  setPending(intent);saving.current=true;setBusy(true);setFailed(false);setNotice('Saving to House OS…');const context=key,token=++generation.current;
  try{
   const current=await read(intent.purchaseDate.slice(0,7));if(owner.current!==context||token!==generation.current)return;
   if(!current.permissions.manage)throw Error('Purchase recording access is unavailable.');
   setView(current);if(confirm(current,intent))return;
   const response=await fetch(endpoint(current.purchaseMonth),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'PURCHASE_TOTAL',...intent,expectedPurchaseRevision:current.purchaseRevision}),signal:AbortSignal.timeout(30000)}),saved=await response.json();
   if(owner.current!==context||token!==generation.current)return;
   if(!response.ok)throw Error(saved.error||'Purchase save is unconfirmed.');
   if(saved.propertyId!==propertyId||saved.purchaseMonth!==intent.purchaseDate.slice(0,7)||!confirm(saved,intent))throw Error('Canonical purchase confirmation is unavailable.');
   setView(saved);
  }catch(e){
   if(owner.current!==context||token!==generation.current)return;
   try{const canonical=await read(intent.purchaseDate.slice(0,7));if(owner.current!==context||token!==generation.current)return;setView(canonical);if(confirm(canonical,intent))return;}catch{/* Retain exact intent and input; no automatic second POST. */}
   setFailed(true);setNotice(`${e instanceof Error?e.message:'Save is unconfirmed.'} Your entry is retained. Review saved purchases, then retry the same entry.`);
  }finally{if(owner.current===context){saving.current=false;setBusy(false);}}
 };
 const action=view?.permissions.manage?<button className="btn" onClick={()=>setOpen(v=>!v)} aria-expanded={open}>Add alcohol purchase</button>:null;
 const form=<div>
  {notice&&<p role={failed?'alert':'status'}>{notice}</p>}
  {open&&view?.permissions.manage&&<div role="group" aria-label="Add alcohol purchase">
   <p>Record only the amount actually purchased. Supplier and item details are not provided. This does not make a payment or change stock.</p>
   <div className="actions"><label>Total · MXN<input aria-label="Alcohol purchase total MXN" type="number" min="0.01" step="0.01" value={amount} disabled={busy||!!pending} onChange={e=>setAmount(e.target.value)}/></label><button className="btn primary" disabled={busy||!amount} onClick={()=>void save()}>{busy?'Saving…':pending?'Review and retry same purchase':'Save purchase'}</button></div>
   <small>Purchase date: {date} · CDMX calendar day</small>
   <details><summary>Change date for a past purchase</summary><label>Purchase date<input aria-label="Manual purchase date" type="date" max={barCalendarDate()} value={date} disabled={busy||!!pending} onChange={e=>setDate(e.target.value)}/></label></details>
   <details><summary>Saved purchases · {view.purchaseMonth}</summary>{view.purchases.map(p=><p key={p.id}>{p.purchaseDate} · {money(p.amount)} · {p.recordingBasis==='MANUAL_TOTAL_ONLY'?'Manual total only · supplier not provided':p.supplier.name||'Supplier not provided'} · {p.actor.actorName}</p>)}</details>
  </div>}
 </div>;
 return render?render(action,form):<div>{action}{form}</div>;
}
