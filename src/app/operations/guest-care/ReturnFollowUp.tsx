'use client';
import {useEffect,useRef,useState} from 'react';
import {supportsReturn,type ReturnPanel} from '@/domain/guest-return';
import type {GuestCase} from '@/domain/types';
import styles from './return.module.css';

export default function ReturnFollowUp({row,paused,initial}:{row:GuestCase;paused:boolean;initial:boolean}){
 const [open,setOpen]=useState(initial);
 const [data,setData]=useState<ReturnPanel|null>(null);
 const [due,setDue]=useState(''),[owner,setOwner]=useState(''),[seen,setSeen]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const url='/api/guest-care/return?caseId='+encodeURIComponent(row.id);
 const serial=useRef(0);
 async function request(action?:'schedule'|'confirm'){
  const n=++serial.current;
  setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(30000),...(action?{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,token:data?.token,due,recipientId:owner,seen})
   }:{})});
   const result=await response.json();
   if(n!==serial.current)return;
   if(!response.ok||result.caseId!==row.id||!result.token||!Array.isArray(result.recipients)||action&&!result.summary)
    throw Error(result.error||'Return follow-up unconfirmed. Refresh to check.');
   setData(result);
   if(action)setNotice(action==='schedule'?'Saved in Handover.':'Return confirmed. Complete the follow-up in Guest Care.');
  }catch(e){
   if(n!==serial.current)return;
   setData(null);
   setError(e instanceof Error&&e.name==='Error'?e.message:'Unable to check the return. Refresh before retrying.');
  }finally{if(n===serial.current)setBusy(false)}
 }
 useEffect(()=>{
  if(!open||paused||!supportsReturn(row))return;
  void request();
  return ()=>{++serial.current};
 },[open,paused,row.id,row.lifecycleVersion]);
 if(!supportsReturn(row)||paused)return null;
 const saved=data?.summary;
 return <div className={styles.box}>
  <button type="button" className="iconbtn" aria-expanded={open} onClick={()=>setOpen(!open)} disabled={busy}>Return follow-up</button>
  {open&&<section aria-label="Guest return follow-up">
   {busy&&<p role="status">Checking return follow-up…</p>}
   {error&&<p role="alert">{error}</p>}
   {notice&&<p role="status">{notice}</p>}
   {saved?<><b>{saved.status} · {saved.owner}</b>
    <p>Backup review {new Date(saved.due).toLocaleString('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'})} CDMX</p>
    {saved.confirmed?<p>Return confirmed by {saved.confirmed}. Record the guest outcome through the original case.</p>:
     <><p>{!saved.automatic?'No verified individual ID. Confirm the return here in person.':data?.sourceIssue?'Cloudbeds unavailable. Confirm the return in person.':'A later confirmed stay with the same Cloudbeds guest ID will alert the owner. For this same stay, confirm in person.'}</p>
      {data?.canConfirm&&<><label><input type="checkbox" checked={seen} onChange={e=>setSeen(e.target.checked)}/> I verified this guest is back in person</label>
       <button className="btn primary" type="button" disabled={busy||!seen} onClick={()=>void request('confirm')}>Confirm guest returned</button></>}
     </>}
    <p>Earlier deadlines still apply. The original case stays open.</p></>:
    data?.canAssign?<><p>Assign a reminder in Handover. Review by this time even if the guest has not returned.</p>
     <label>Follow-up owner<select value={owner} onChange={e=>setOwner(e.target.value)}>
      <option value="">Choose staff</option>{data.recipients.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
     </select></label>
     <label>Backup review time (CDMX)<input type="datetime-local" value={due} onChange={e=>setDue(e.target.value)}/></label>
     <button className="btn primary" type="button" disabled={busy||!owner||!due} onClick={()=>void request('schedule')}>Assign return follow-up</button>
    </>:data&&<p>No reminder assigned. Ask a manager to assign one.</p>}
   {!busy&&<button type="button" className="iconbtn" onClick={()=>void request()}>Refresh return</button>}
  </section>}
 </div>;
}
