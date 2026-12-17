"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {approvalIsOpen,type Approval, type ApprovalAuthorityStep} from "@/domain/approval";
import {pastBirthdayRequest} from "@/domain/deeper-house-review";
import {operatingDateFor} from "@/domain/operating-day";
import {pollVisibleSource} from "@/lib/poll-visible-source";
import {useStaffNotePrompt} from "./StaffNotePrompt";
import styles from "./ManagementActions.module.css";

type ApprovalView=Approval&{canAct:boolean;isRequester:boolean;currentAuthority:ApprovalAuthorityStep|null};
const date=(value:string)=>new Date(value).toLocaleString("en-US",{timeZone:"America/Mexico_City",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
const due=(a:Approval)=>a.dueAt?Date.parse(a.dueAt):Infinity;
const order=(a:Approval,b:Approval)=>due(a)-due(b)||Date.parse(b.requestedAt)-Date.parse(a.requestedAt);

export function ApprovalQueuePanel(){
 const notes=useStaffNotePrompt("approval-decision");
 const [rows,setRows]=useState<ApprovalView[]|null>(null);
 const [error,setError]=useState(""),[feedback,setFeedback]=useState(""),[busy,setBusy]=useState("");
 const seq=useRef(0);
 const load=useCallback(async(signal?:AbortSignal)=>{
  const request=++seq.current;
  try{
   const response=await fetch("/api/approvals",{cache:"no-store",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});
   if(request!==seq.current||signal?.aborted)return;
   if(response.status===401||response.status===403){setRows(null);setFeedback("");throw Error("Approval access could not be verified.");}
   const body=await response.json();
   if(request!==seq.current||signal?.aborted)return;
   if(!response.ok||!body.ok||!Array.isArray(body.approvals))throw Error(body.error||"Approvals unavailable.");
   setRows(body.approvals);setError("");
  }catch(err){
   if(request===seq.current&&!signal?.aborted)setError(err instanceof Error?err.message:"Approvals unavailable.");
  }
 },[]);
 useEffect(()=>pollVisibleSource(30000,load),[load]);
 const day=operatingDateFor();
 const openRequests=rows?.filter(approvalIsOpen).sort(order)??[];
 const pending=openRequests.filter(row=>!pastBirthdayRequest(row,day));
 const earlier=openRequests.filter(row=>pastBirthdayRequest(row,day));
 const history=rows?.filter(row=>!approvalIsOpen(row)).sort((a,b)=>Date.parse(b.decidedAt||b.requestedAt)-Date.parse(a.decidedAt||a.requestedAt))??[];
 const act=async(row:ApprovalView,action:"APPROVE"|"DECLINE")=>{
  const group=row.id+":"+action;
  const note=await notes.ask(group,action==="APPROVE"?"Approval note (optional)":"Why is this declined?","");
  if(note===null)return;
  setBusy(row.id);setFeedback("");
  try{
   const response=await fetch("/api/approvals",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:row.id,action,note})});
   const body=await response.json();
   if(!response.ok||!body.ok||body.approval?.id!==row.id||approvalIsOpen(body.approval))throw Error(body.error||"Decision unconfirmed. Check the request before retrying.");
   if(body.approval.status!==(action==="APPROVE"?"APPROVED":"DECLINED"))throw Error("A different decision is already recorded. Check decision history.");
   notes.clear(group);
   setFeedback(row.requiredDecision+" · "+(body.approval.status==="APPROVED"?"Approved":"Declined")+" · See decision history.");
  }catch(err){setFeedback(err instanceof Error?err.message:"Decision unconfirmed. Check the request before retrying.");}
  finally{await load();setBusy("");}
 };
 const render=(row:ApprovalView)=>{
  const open=approvalIsOpen(row);
  return <article className={styles.item} key={row.id}>
   <div className={styles.line}><strong>{row.requiredDecision}</strong><b>{row.status.toLowerCase()}</b></div>
   <p>{row.impact}</p>
   <p>Requested by {row.requestedBy.name} · {date(row.requestedAt)}</p>
   {open?<p><b>Decision by {row.currentAuthority?.label||"unassigned authority"}</b> · {row.dueAt?(due(row)<Date.now()?"Overdue · ":"Due ")+date(row.dueAt):"No deadline set"}</p>:
   <p>{row.decidedBy?.name}{row.decidedAt&&" · "+date(row.decidedAt)}{row.decisionNote&&" · "+row.decisionNote}</p>}
   <details><summary>Recommendation and request history</summary>
    <p>{row.recommendedAction}</p><p>If left undecided · {row.noDecisionConsequence}</p>
    {row.policyGap&&<p>Policy gap · {row.policyGap.replaceAll("_"," ").toLowerCase()}</p>}
    {row.events.map(e=><p key={e.id}>{date(e.at)} · {e.actorName} · {e.type.toLowerCase()}{e.note&&" · "+e.note}</p>)}
   </details>
   {open&&row.canAct&&<div className={styles.buttons}>
    <button className="btn" disabled={!!busy||!!error} onClick={()=>void act(row,"DECLINE")}>Decline</button>
    <button className="btn primary" disabled={!!busy||!!error} onClick={()=>void act(row,"APPROVE")}>{busy===row.id?"Saving…":"Approve"}</button>
   </div>}
  </article>;
 };
 return <section className={styles.panel} id="approvals" aria-label="Approvals">
  {notes.element}
  <div className={styles.line}><h2>Approvals</h2><b>{error?"Unconfirmed":rows?pending.length+" waiting":"Loading…"}</b></div>
  {error&&<p role="alert">{rows?"Last confirmed. ":""}{error} <button className="btn" onClick={()=>void load()}>Retry</button></p>}
  {feedback&&<p role="status">{feedback}</p>}
  {pending.map(render)}
  {!!earlier.length&&<details><summary>Past birthday requests · {earlier.length} undecided</summary>
   <p>The celebration date has passed. Check what happened before recording a decision. No spending was approved by moving these requests here.</p>
   {earlier.map(render)}
  </details>}
  {!!history.length&&<details><summary>Decision history ({history.length})</summary>{history.map(render)}</details>}
 </section>;
}
