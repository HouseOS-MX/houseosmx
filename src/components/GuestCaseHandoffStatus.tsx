'use client';
import {useEffect,useState} from 'react';
import type {GuestCase} from '@/domain/types';
const stamp=(value:string)=>new Date(value).toLocaleString('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
export default function GuestCaseHandoffStatus({row,scope,paused,busy,onFinish}:{row:GuestCase;scope:string;paused:boolean;busy:boolean;onFinish?:()=>void}){
 const h=row.operationalHandoff,key=JSON.stringify([scope,row.id,h?.operationId,paused]);
 const [saved,setSaved]=useState<{key:string;handoff:{confirmed:boolean;taskStatus:string|null;acceptancePending:boolean;acceptanceUnconfirmed:boolean;acceptedAt:string|null;acceptedBy:string|null}}|null>(null);
 useEffect(()=>{
  if(!h||paused)return;let active=true;const controller=new AbortController();
  const load=()=>void fetch('/api/guest-care/handoff?caseId='+encodeURIComponent(row.id),{cache:'no-store',signal:controller.signal}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok||body.handoff?.requirementId!==h.requirementId)throw Error();if(active)setSaved({key,handoff:body.handoff});}).catch(()=>{if(active)setSaved(null);});
  load();const timer=window.setInterval(load,30_000);return()=>{active=false;controller.abort();window.clearInterval(timer);};
 },[key]);
 if(!h)return null;const proof=saved?.key===key?saved.handoff:null;
 return <div className="policy" aria-live="polite"><b>Operational handoff · {h.recipientName}</b><br/>
  Requested {stamp(h.requestedAt)} · Mexico City time<br/>
  {!proof?.confirmed?<><span>Task / handoff confirmation unavailable. Do not send a new assignment.</span>{onFinish&&<button type="button" className="btn" disabled={paused||busy} onClick={onFinish}>Check and finish original handoff</button>}</>:proof.acceptanceUnconfirmed?<span>Acceptance is saved but its audit confirmation is unavailable.</span>:proof.acceptedAt?<span>Accepted by {proof.acceptedBy} · {stamp(proof.acceptedAt)} · Mexico City time</span>:proof.acceptancePending?<span>Sent · acceptance pending</span>:<span>Handoff task · {proof.taskStatus?.replaceAll('_',' ')}</span>}
  <br/>Guest follow-up · {row.guestOwner}. Acceptance does not confirm restoration or close this case.
 </div>;
}
