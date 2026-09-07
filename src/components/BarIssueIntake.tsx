"use client";
import {useState,type FormEvent} from "react";

export type BarIssueKind="GUEST"|"MAINTENANCE"|"STOCK"|"SAFETY";
const labels={GUEST:"Guest issue",MAINTENANCE:"Maintenance",STOCK:"Stock issue",SAFETY:"Intoxication / safety"};
export function BarIssueIntake({kind,onClose,onSaved}:{kind:BarIssueKind;onClose:()=>void;onSaved:()=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[receipt,setReceipt]=useState("");
 const submit=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(busy)return;const form=event.currentTarget,fields=Object.fromEntries(new FormData(form));setBusy(true);setError("");
  try{const response=await fetch("/api/bar/issues",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...fields,kind})}),body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Issue was not saved.");setReceipt(`${body.message} Reference ${body.id}.${body.projectionWarning?` ${body.projectionWarning}`:""}`);onSaved();}
  catch(error){setError(error instanceof Error?error.message:"Issue was not saved.");}finally{setBusy(false);}
 };
 return <section className="card" aria-label={`${labels[kind]} intake`} style={{gridColumn:"1 / -1"}}>
  <div className="cardhead"><h3>{labels[kind]}</h3><button className="btn" disabled={busy} onClick={onClose}>Close form</button></div>
  {error&&<p role="alert">{error}</p>}{receipt?<p role="status">{receipt}</p>:<form onSubmit={event=>void submit(event)}><fieldset disabled={busy} style={{border:0,padding:0,minWidth:0,display:"grid",gap:10}}>
   <label>Issue title<input name="title" required minLength={3} maxLength={200}/></label>
   <label>Location<input name="location" defaultValue="Bar" required/></label>
   <label>Severity<select name="severity" defaultValue={kind==="SAFETY"?"HIGH":"MEDIUM"}><option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option></select></label>
   <label>Observable facts<textarea name="detail" minLength={8} maxLength={4000} required placeholder="What happened and what condition did you observe?"/></label>
   {kind==="GUEST"&&<><label>Guest name<input name="guest" required minLength={2}/></label><label>Reservation ID from Front Desk<input name="reservationID" required/></label><label>Immediate action taken<input name="immediateAction"/></label><p className="policy">This creates a Guest Care case for Front Desk follow-up. No message or compensation is sent.</p></>}
   {(kind==="STOCK"||kind==="SAFETY")&&<><label>Required follow-up outcome<textarea name="outcome" required minLength={8}/></label><label>Follow-up due · Mexico City<input name="deadline" type="datetime-local" required/></label><p className="policy">{kind==="SAFETY"?"Management owns the safety follow-up.":"The stock discrepancy is recorded for Bar follow-up. This form does not adjust inventory or place an order."}</p></>}
   <button className="btn primary" type="submit">{busy?"Saving…":`Save ${labels[kind].toLowerCase()}`}</button>
  </fieldset></form>}
 </section>;
}
