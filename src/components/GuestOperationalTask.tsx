'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {clientSecurityIdentity,getClientSecuritySnapshot,isClientSecurityCurrent} from '@/lib/client-security-context';
type Work={confirmed:boolean;requirementId:string;instruction:string;recipientName:string;acceptedAt:string|null;acceptedBy:string|null;acceptedByUserId:string|null;requestedAt:string;canAccept:boolean;status:string;operationalOutcome:string};
const stamp=(value:string)=>new Date(value).toLocaleString('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
export default function GuestOperationalTask({id}:{id:string}){
 const {user,profile,verification}=useAccessSession(),scope=JSON.stringify([id,clientSecurityIdentity(user,profile),verification]),currentScope=useRef(scope),flight=useRef(false),generation=useRef(0);
 currentScope.current=scope;
 const [state,setState]=useState<{scope:string;work:Work|null;notice:string;busy:boolean}|null>(null);
 const read=async()=>{const response=await fetch('/api/guest-care/handoff?taskId='+encodeURIComponent(id),{cache:'no-store'}),body=await response.json();if(!response.ok||!body.ok||body.handoff?.requirementId!==id)throw Error('Assigned work unavailable.');return body.handoff as Work;};
 useEffect(()=>{const run=++generation.current;let active=true;flight.current=false;
  if(verification==='AUTHENTICATED')void read().then(work=>{if(active&&currentScope.current===scope&&run===generation.current)setState({scope,work,notice:'',busy:false});}).catch(()=>{if(active&&run===generation.current)setState({scope,work:null,notice:'Assigned work unavailable. No action was sent.',busy:false});});
  return()=>{active=false;generation.current++;};
 },[scope]);
 const shown=state?.scope===scope?state:null;
 const check=async()=>{if(flight.current||verification!=='AUTHENTICATED')return;flight.current=true;const run=generation.current,captured=getClientSecuritySnapshot(),valid=()=>currentScope.current===scope&&run===generation.current&&isClientSecurityCurrent(captured);
  try{const work=await read();if(valid())setState({scope,work,notice:work.acceptedAt?'Saved acceptance confirmed. Restoration and guest recovery remain separate.':'Saved handoff is still awaiting acceptance.',busy:false});}catch{if(valid())setState({scope,work:null,notice:'Saved acceptance unavailable. Do not assume it succeeded.',busy:false});}finally{if(run===generation.current)flight.current=false;}};
 const accept=async()=>{if(flight.current||!shown?.work?.confirmed||!shown.work.canAccept||verification!=='AUTHENTICATED'||getClientSecuritySnapshot().phase!=='VERIFIED')return;
  flight.current=true;const captured=getClientSecuritySnapshot(),run=generation.current,valid=()=>currentScope.current===scope&&run===generation.current&&isClientSecurityCurrent(captured);
  setState({...shown,busy:true,notice:'Saving acceptance…'});
  try{
   let ok=false;try{const response=await fetch('/api/requirements/'+encodeURIComponent(id),{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({type:'ACCEPT_TRANSFER',note:'Accepted operational handoff'})});const body=await response.json();ok=response.ok&&body.ok===true;}catch{/* A lost response is checked, never replayed. */}
   if(!valid())return;setState({...shown,busy:true,notice:'Checking saved acceptance…'});
   const work=await read();if(!valid())return;
   const confirmed=Boolean(work.confirmed&&work.acceptedAt&&work.acceptedByUserId===user.id);
   setState({scope,work,notice:confirmed?'Acceptance confirmed. This does not mark the issue restored or close the complaint.':ok?'Acceptance receipt is unconfirmed. Check the saved work.':'Acceptance is unconfirmed. Check the saved work; no automatic retry was sent.',busy:false});
  }catch{if(valid())setState({...shown,busy:false,notice:'Acceptance is unconfirmed. Check the saved work; no automatic retry was sent.'});}
  finally{if(run===generation.current)flight.current=false;}
 };
 const work=shown?.work;
 return <div className="page"><div className="pagehead"><div><div className="eyebrow">Assigned operational work</div><h1>Guest case handoff</h1></div><Link className="btn" href="/operations/staff-overview/handover">Your tasks and handover</Link></div><section className="card">
  {shown?.notice&&<p role="status" aria-live="polite">{shown.notice}</p>}
  {!work?<p>{shown?'Work details unavailable.':'Opening assigned work…'}</p>:<><h2>Operational work · {work.recipientName}</h2><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{work.instruction}</p><p>Requested {stamp(work.requestedAt)} · Mexico City time</p><p>{!work.confirmed?'Task confirmation unavailable.':work.acceptedAt?`Accepted by ${work.acceptedBy} · ${stamp(work.acceptedAt)} · Mexico City time`:'Awaiting your explicit acceptance.'}</p><p className="policy">Acceptance means you have received this work. It does not record restoration, guest recovery or closure. Reception keeps guest follow-up.</p>{work.canAccept&&<button className="btn primary" disabled={shown?.busy} onClick={()=>void accept()}>{shown?.busy?(shown.notice.startsWith('Saving')?'Saving acceptance…':'Checking acceptance…'):'Accept handoff'}</button>}</>}
  <button className="btn" disabled={shown?.busy} onClick={()=>void check()}>Check saved work</button>
 </section></div>;
}
