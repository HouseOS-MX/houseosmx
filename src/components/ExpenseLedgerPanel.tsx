"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import {expenseCategories,expenseCategoryLabels,type buildExpenseReport} from "@/domain/expense-ledger";
import styles from "./ExpenseLedgerPanel.module.css";

type Report=ReturnType<typeof buildExpenseReport>&{revision:number;mode:string};
const money=(value:number|null|undefined)=>value==null?"Unavailable":new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(value);
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export default function ExpenseLedgerPanel(){
 const [period,setPeriod]=useState(()=>({start:today(),end:today()})),[report,setReport]=useState<Report|null>(null),[canEdit,setCanEdit]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false),[voidId,setVoidId]=useState<string|null>(null);
 const pending=useRef<{payload:string;commandId:string}|null>(null),request=useRef(0);
 const load=useCallback(async()=>{
  const ticket=++request.current;
  const response=await fetch(`/api/expenses?startDate=${period.start}&endDate=${period.end}`,{cache:"no-store"}),body=await response.json();
  if(ticket!==request.current)return;
  if(!response.ok||!body.ok)throw new Error(body.error||"Expense report unavailable.");
  setReport(body.report);setCanEdit(body.canEdit);
 },[period]);
 useEffect(()=>{setReport(null);setCanEdit(false);setError("");void load().catch(e=>setError(e.message));return()=>{request.current++};},[load]);
 async function submit(payload:Record<string,unknown>,form:HTMLFormElement){
  if(!report||busy)return;setBusy(true);setError("");setNotice("");
  const fingerprint=JSON.stringify(payload);
  if(pending.current?.payload!==fingerprint)pending.current={payload:fingerprint,commandId:crypto.randomUUID()};
  try{
   const response=await fetch("/api/expenses",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...payload,commandId:pending.current.commandId,expectedRevision:report.revision})}),body=await response.json();
   if(!response.ok||!body.ok)throw new Error(body.error||"Expense was not confirmed. Refresh and retry the same draft.");
   pending.current=null;form.reset();setVoidId(null);setNotice("Saved. The ledger and its history were recorded together.");
   await load();
  }catch(e){setError(e instanceof Error?e.message:"Save not confirmed. Keep your draft and retry.");}finally{setBusy(false);}
 }
 function record(event:FormEvent<HTMLFormElement>){event.preventDefault();const form=event.currentTarget,data=new FormData(form);void submit({action:"RECORD",serviceDate:data.get("serviceDate"),category:data.get("category"),amount:data.get("amount"),currency:"MXN",description:data.get("description"),reference:data.get("reference")},form);}
 return <section className="card fin-pl311" aria-label="Expenses and operating result">
  <div className="cardhead"><h3>Expenses and operating result</h3><span>{report?`${report.mode} · ${report.status}`:"LOADING"}</span></div>
  <p>House room revenue + Bar revenue − recorded costs, for the same dates. Payment requests do not count as expenses.</p>
  <form className={styles.form} onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);setNotice("");setPeriod({start:String(data.get("start")),end:String(data.get("end"))});}}>
   <label>From<input name="start" type="date" required defaultValue={period.start} max={today()} disabled={busy}/></label><label>Through<input name="end" type="date" required defaultValue={period.end} max={today()} disabled={busy}/></label><button className="btn" disabled={busy}>Show period</button>
  </form>
  {error&&<p role="alert">{error} <button type="button" className="btn" disabled={busy} onClick={()=>void load().then(()=>setError("")).catch(e=>setError(e.message))}>Refresh saved ledger</button></p>}
  {notice&&<p role="status">{notice}</p>}
  {report&&<>
   {report.revenue.rehearsal&&<p className="policy">SYNTHETIC TEST · {report.revenue.rehearsal.runTag}. These are fictional revenues for this rehearsal.</p>}
   <p>{report.startDate} through {report.endDate} · MXN · Room source: {report.revenue.sources.cloudbeds.status} · Parrot sales source: {report.revenue.sources.parrot.status}</p>
   <div className="pl-table311">
    <div className="pl-row311"><span>Room revenue</span><b>{money(report.revenue.revenue.roomRevenue)}</b><em>Cloudbeds room facts</em></div>
    <div className="pl-row311"><span>Bar revenue</span><b>{money(report.revenue.revenue.barRevenue)}</b><em>Parrot finished sales</em></div>
    <div className="pl-row311 total"><span>House revenue</span><b>{money(report.revenue.revenue.houseRevenue)}</b><em>Room + Bar; no double counting</em></div>
    {expenseCategories.map(category=><div className="pl-row311" key={category}><span>{expenseCategoryLabels[category]}</span><b>{money(report.categoryTotals?.[category])}</b><em>{report.review?"Reviewed costs":"Recorded so far"}</em></div>)}
    <div className="pl-row311 total"><span>Recorded costs</span><b>{money(report.recordedCosts)}</b><em>Active entries only</em></div>
    <div className="pl-row311 gop"><span>Operating {report.operatingResult!==null&&report.operatingResult<0?"loss":"profit"}</span><b>{money(report.operatingResult)}</b><em>Revenue − reviewed costs</em></div>
   </div><p className="owner-note311">{report.reason}</p>
   {report.review&&<p>Costs reviewed by {report.review.reviewedBy.name}: {report.review.note}</p>}
   {canEdit&&<details><summary>Record an expense</summary><form className={styles.form} onSubmit={record}>
    <label>Expense date<input name="serviceDate" type="date" defaultValue={period.end} max={today()} required disabled={busy}/></label>
    <label>Category<select name="category" disabled={busy}>{expenseCategories.map(category=><option key={category} value={category}>{expenseCategoryLabels[category]}</option>)}</select></label>
    <label>Amount · MXN<input name="amount" inputMode="decimal" required pattern="[0-9]+(\.[0-9]{1,2})?" placeholder="0.00" disabled={busy}/></label>
    <label>Description<input name="description" required maxLength={300} disabled={busy}/></label>
    <label>Unique receipt or ledger reference<input name="reference" required maxLength={100} disabled={busy}/></label>
    <button className="btn primary" disabled={busy}>{busy?"Saving…":"Save expense"}</button>
   </form></details>}
   {canEdit&&<details><summary>Review costs for this period</summary><form className={styles.form} onSubmit={e=>{e.preventDefault();const form=e.currentTarget,data=new FormData(form);void submit({action:"REVIEW_PERIOD",startDate:period.start,endDate:period.end,currency:"MXN",allCostsRecorded:data.get("confirmed")==="on",note:data.get("note")},form);}}>
    <label className={styles.confirm}><input type="checkbox" name="confirmed" required disabled={busy}/>All costs for these dates are recorded, including categories with zero costs.</label>
    <label>Review note<input name="note" required maxLength={300} disabled={busy}/></label><button className="btn primary" disabled={busy}>Confirm cost review</button>
   </form></details>}
   <h4>Expense history</h4>
   {!report.entries.length?<p>No expenses recorded in this period.</p>:<div className={styles.history}>{report.entries.map(entry=><article key={entry.id}>
    <b>{entry.reference} · {money(entry.amountMinor/100)} · {entry.voidedAt?"VOIDED":expenseCategoryLabels[entry.category]}</b><p>{entry.serviceDate} · {entry.description} · Recorded by {entry.createdBy.name}</p>
    {entry.voidedAt?<p>Voided by {entry.voidedBy?.name}: {entry.voidReason}</p>:canEdit&&<button type="button" className="btn" disabled={busy} onClick={()=>setVoidId(entry.id)}>Void {entry.reference}</button>}
    {voidId===entry.id&&<form className={styles.form} onSubmit={e=>{e.preventDefault();const form=e.currentTarget;void submit({action:"VOID",entryId:entry.id,reason:new FormData(form).get("reason")},form);}}><label>Correction reason<input name="reason" required maxLength={300} disabled={busy}/></label><button className="btn" disabled={busy}>Confirm void</button><button type="button" className="btn" disabled={busy} onClick={()=>setVoidId(null)}>Cancel</button></form>}
   </article>)}</div>}
  </>}
 </section>;
}
