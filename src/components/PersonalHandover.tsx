'use client';
import HandoverWork from './HandoverWork';
import styles from './HandoverWork.module.css';
import {GuestScreeningLink} from '@/components/GuestScreeningSlots';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {useHandoverRead} from '@/lib/use-handover-read';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {isHandoverSummary,type HandoverSummary,type PersonalHandoverItem} from '@/domain/handover-context';

type PersonalResponse={ok:true;context:'personal';summary:HandoverSummary;items:PersonalHandoverItem[]};
const validResponse=(value:unknown):value is PersonalResponse=>{
 if(!value||typeof value!=='object')return false;const body=value as PersonalResponse;
 return body.ok===true&&body.context==='personal'&&isHandoverSummary(body.summary)&&body.summary.context==='personal'&&Array.isArray(body.items)&&body.items.every(row=>typeof row.id==='string'&&typeof row.status==='string'&&['CRITICAL','HIGH','NORMAL','LOW'].includes(row.priority)&&['INCOMING','OUTGOING','OWNED'].includes(row.relation)&&typeof row.canAcceptTransfer==='boolean'&&(row.operationalWorkHref===undefined||row.operationalWorkHref===`/operations/staff-overview/handoff/${encodeURIComponent(row.id)}`)&&typeof row.createdAt==='string'&&(row.canonicalHref===null||row.canonicalHref===`/operations/requirements/${encodeURIComponent(row.id)}`));
};
const stamp=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—';

export default function PersonalHandover({backToDesk=false}:{backToDesk?:boolean}){
 const {user,profile,verification}=useAccessSession(),{data,error,allowed,refresh}=useHandoverRead('personal',false,validResponse);
 const [action,setAction]=useState<{key:string;generation:number;busy:boolean;notice:string}|null>(null);
 const key=JSON.stringify([clientSecurityIdentity(user,profile),verification]),boundary=useRef({key,generation:0}),inFlight=useRef(false);
 if(boundary.current.key!==key){boundary.current={key,generation:boundary.current.generation+1};inFlight.current=false;}
 useEffect(()=>()=>{boundary.current.generation++;inFlight.current=false;},[]);
 useEffect(()=>{if(!allowed)return;const timer=window.setInterval(refresh,30_000);return()=>window.clearInterval(timer);},[allowed,refresh]);
 const accept=async(row:PersonalHandoverItem)=>{
  if(!allowed||!row.canAcceptTransfer||!data?.items.some(item=>item.id===row.id&&item.canAcceptTransfer)||inFlight.current)return;
  const captured=boundary.current.generation,current=()=>boundary.current.key===key&&boundary.current.generation===captured;inFlight.current=true;setAction({key,generation:captured,busy:true,notice:''});
  try{
   const response=await fetch(`/api/requirements/${encodeURIComponent(row.id)}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({type:'ACCEPT_TRANSFER',note:'Accepted from Handover'})});
   const result=await response.json().catch(()=>null);if(!current())return;
   if(!response.ok||!result?.ok)throw Error('Acceptance could not be confirmed. Refresh the saved view before trying again.');
   setAction({key,generation:captured,busy:false,notice:'Ownership accepted. The same Requirement keeps its history and original clocks.'});window.dispatchEvent?.(new Event('handover-changed'));refresh();
  }catch{if(current()){setAction({key,generation:captured,busy:false,notice:'Acceptance could not be confirmed. Refresh the saved view before trying again.'});refresh();}}finally{if(current())inFlight.current=false;}
 };
 const currentAction=action?.key===key&&action.generation===boundary.current.generation?action:null;
 const confirmation=useRef<HTMLParagraphElement>(null);
 useEffect(()=>{if(currentAction?.notice)confirmation.current?.scrollIntoView({block:'center'});},[currentAction]);
 return <div className={`page ${styles.personal}`}>
  {backToDesk&&<Link className={styles.back} href="/app">← Back to Front Desk</Link>}
  {!allowed&&<h1>Your handover</h1>}
  <GuestScreeningLink place="handover"/>
  {allowed&&<HandoverWork personalTransfers onAccepted={refresh}/>}
  <details key={key} id="personal-transfers" className="card" open={Boolean(data?.summary.incoming||currentAction?.notice)}>
   <summary>Transfer details{data?.summary.incoming?' · '+data.summary.incoming+' incoming':error?' · Check availability':''}</summary>
  <section className="card"><p className="policy">The outgoing owner stays accountable until the receiver explicitly accepts. This personal view shows status and original clocks, without private task text or evidence.</p>{data?.summary.incoming? <p role="status">{data.summary.incoming} {data.summary.incoming===1?'handover':'handovers'} awaiting your acceptance.</p>:null}{data?.summary.readiness==='INCOMPLETE'&&<p role="status">Partial coverage · {data.summary.coverage}</p>}{!data&&<p role="status">{!allowed?'Personal Handover is unavailable under the current access profile.':error||'Reading saved personal coverage. Unknown is not zero.'}</p>}{currentAction?.notice&&<p ref={confirmation} role="status">{currentAction.notice}</p>}</section>
  {(['INCOMING','OUTGOING','OWNED'] as const).map(relation=>{const items=data?.items.filter(row=>row.relation===relation)||[];return <section className="card" key={relation}><div className="cardhead"><h3>{relation==='INCOMING'?'Incoming to you':relation==='OUTGOING'?'Awaiting receiver acceptance':'Your open ownership'}</h3><span>{data?items.length:'—'}</span></div>{items.map(row=><div className="carry" key={row.id}><div className="carryhead"><b>{row.operationalWorkHref?'Guest case operational handoff':relation==='INCOMING'?'Requirement awaiting your acceptance':'Assigned Requirement'}</b><span className="tag">{row.priority}</span></div><div className="carrymeta"><span>STATE · {row.status.replaceAll('_',' ')}</span><span>DUE · {stamp(row.deadline)}</span><span>OPEN SINCE · {stamp(row.createdAt)}</span><span>RECEIVED · {stamp(row.receivedAt)}</span><span>ACCEPTED · {stamp(row.acceptedAt)}</span>{row.requestedAt&&<span>TRANSFER REQUESTED · {stamp(row.requestedAt)}</span>}</div><div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:8}}>{row.operationalWorkHref?<a className="btn" href={row.operationalWorkHref} style={{display:"inline-flex",alignItems:"center",minHeight:44}}>Open assigned work</a>:row.canonicalHref?<Link className="btn" href={row.canonicalHref}>Open canonical Requirement</Link>:<p className="policy">Ask your manager for the operational context. Detailed Requirement access remains restricted.</p>}{row.canAcceptTransfer&&!row.operationalWorkHref&&<button className="btn primary" disabled={Boolean(currentAction?.busy)} onClick={()=>void accept(row)}>{currentAction?.busy?'Saving…':'Accept ownership'}</button>}</div></div>)}{data&&!items.length&&<p className="policy">No retained current work in this part of your personal projection. {data.summary.readiness==='INCOMPLETE'?'Coverage remains incomplete.':''}</p>}</section>;})}
 </details></div>;
}
