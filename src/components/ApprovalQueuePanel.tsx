"use client";
import {useStaffNotePrompt} from "./StaffNotePrompt";

import {useCallback,useEffect,useMemo,useState} from "react";
import type {Approval,ApprovalAuthorityStep} from "@/domain/approval";

type ApprovalView=Approval&{canAct:boolean;isRequester:boolean;currentAuthority:ApprovalAuthorityStep|null};
type ApprovalResponse={ok:true;approvals:ApprovalView[]}|{ok:false;error:string};

const terminal=new Set(["APPROVED","DECLINED"]);
const statusTone=(status:Approval["status"])=>status==="APPROVED"?"blue":status==="DECLINED"?"bad":status==="ESCALATED"?"warn":"warn";
const timeLabel=(dueAt:string|null)=>{
  if(!dueAt)return"NO APPROVED DEADLINE";
  const diff=Date.parse(dueAt)-Date.now();if(!Number.isFinite(diff))return"DEADLINE INVALID";
  const minutes=Math.round(Math.abs(diff)/60_000);
  return diff<0?`${minutes} MIN OVERDUE`:minutes<60?`${minutes} MIN REMAINING`:`${Math.round(minutes/60)} H REMAINING`;
};

export function ApprovalQueuePanel({limit=8}:{limit?:number}){
  const notes=useStaffNotePrompt("approval-decision");
  const [rows,setRows]=useState<ApprovalView[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState("");
  const load=useCallback(async()=>{try{const response=await fetch("/api/approvals",{cache:"no-store"});const body=await response.json() as ApprovalResponse;if(!response.ok||!body.ok)throw new Error("error" in body?body.error:"Approval queue unavailable");setRows(body.approvals);setError("")}catch(err){setError(err instanceof Error?err.message:"Approval queue unavailable")}},[]);
  useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),30_000);return()=>window.clearInterval(timer)},[load]);
  const ordered=useMemo(()=>[...rows].sort((a,b)=>{
    const aOpen=terminal.has(a.status)?1:0,bOpen=terminal.has(b.status)?1:0;if(aOpen!==bOpen)return aOpen-bOpen;
    const aDue=a.dueAt?Date.parse(a.dueAt):Number.MAX_SAFE_INTEGER,bDue=b.dueAt?Date.parse(b.dueAt):Number.MAX_SAFE_INTEGER;if(aDue!==bDue)return aDue-bDue;
    return Date.parse(b.requestedAt)-Date.parse(a.requestedAt);
  }),[rows]);
  const openCount=rows.filter(row=>!terminal.has(row.status)).length;
  const act=async(row:ApprovalView,action:"APPROVE"|"DECLINE")=>{const group=row.id+":"+action;const note=await notes.ask(group,action==="APPROVE"?"Approval note (optional)":"Why is this declined?","");if(note===null)return;setBusy(row.id);try{const response=await fetch("/api/approvals",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({id:row.id,action,note})});const body=await response.json();if(!response.ok||!body?.ok)throw new Error(body?.error||"Approval decision failed.");notes.clear(group);await load()}catch(err){setError(err instanceof Error?err.message:"Approval decision failed.")}finally{setBusy("")}};
  return <section className="card ops-exceptions">{notes.element}<div className="cardhead"><h3>Approval queue</h3><span>{openCount} OPEN · AUTHORITY CONTROL</span></div><p className="policy">A consequential action remains blocked until the authorized decision exists. Silence never counts as approval.</p>{error&&<p className="policy">{error}</p>}<div className="rows">{ordered.slice(0,limit).map(row=>{const open=!terminal.has(row.status);return <div className="row" key={row.id}><div><b>{row.requiredDecision}</b><p>{row.impact}</p><small>REQUESTED BY · {row.requestedBy.name} · AUTHORITY · {row.currentAuthority?.label||"NOT CONFIGURED"}<br/>RECOMMENDATION · {row.recommendedAction}<br/>NO DECISION · {row.noDecisionConsequence}{open?` · ${timeLabel(row.dueAt)}`:""}{row.policyGap?` · OPERATING RULE UNDEFINED: ${row.policyGap.replaceAll("_"," ")}`:""}</small></div><div className="actions" style={{margin:0}}><span className={`tag ${statusTone(row.status)}`}>{row.status.replaceAll("_"," ")}</span>{open&&row.canAct&&<><button className="btn" disabled={busy===row.id} onClick={()=>void act(row,"DECLINE")}>Decline</button><button className="btn primary" disabled={busy===row.id} onClick={()=>void act(row,"APPROVE")}>{busy===row.id?"…":"Approve"}</button></>}</div></div>})}{!ordered.length&&!error&&<div className="row"><div><b>No approval is currently waiting.</b><p>House OS will show a decision here only when an approved workflow creates one.</p></div></div>}</div></section>;
}
