"use client";

import {ChangeEvent,useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {apapachoShiftTemplates,shiftTemplateForAssignment} from "@/config/operations/apapacho-shifts";
import {defaultCloudbedsWorkState,evidenceUrl,workLocation,workTitle,type CloudbedsWorkItem,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {uploadCloudbedsEvidence,useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import type {TaskInstance} from "@/domain/types";

const statusLabel=(task:TaskInstance)=>task.status.replaceAll("_"," ");
const needsEvidence=(task:TaskInstance)=>task.evidencePolicy!=="NONE";

export default function StaffApp(){
  const {state,generatePlan,transitionTask,attachTaskEvidence,verifyTask,rejectTask,addAudit}=useHouseRuntime();
  const todayAssignments=useMemo(()=>state.publishedRoster?.assignments.filter(a=>a.date===state.operatingDate)??[],[state.publishedRoster,state.operatingDate]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [liveQueue,setLiveQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [liveError,setLiveError]=useState("");const [uploading,setUploading]=useState<string|null>(null);const [evidenceError,setEvidenceError]=useState("");
  const sharedDate=liveQueue?.date||state.operatingDate;const {work:liveState,patchWork:patchLive,updateWork:updateLive,sync:liveSync}=useCloudbedsWorkState(sharedDate);
  const activeSelectedId=selectedId&&todayAssignments.some(a=>a.id===selectedId)?selectedId:todayAssignments[0]?.id??null;
  const assignment=todayAssignments.find(a=>a.id===activeSelectedId);

  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds work unavailable");return j as CloudbedsWorkQueue}).then(j=>{if(active){setLiveQueue(j);setLiveError("")}}).catch(e=>{if(active)setLiveError(e instanceof Error?e.message:"Cloudbeds work unavailable")});
    load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
  },[]);

  const tasks=useMemo(()=>{
    if(!assignment)return [];
    const shift=state.tasks.filter(t=>t.source==="PUBLISHED_ROSTER"&&t.sourceRef===assignment.id);
    const routed=state.tasks.filter(t=>t.source!=="PUBLISHED_ROSTER"&&t.scheduledDate===state.operatingDate&&(t.owner===assignment.person||t.function===assignment.function));
    const seen=new Set<string>();return [...shift,...routed].filter(t=>{if(seen.has(t.id))return false;seen.add(t.id);return true});
  },[state.tasks,state.operatingDate,assignment]);

  const allLive=useMemo(()=>liveQueue?[...liveQueue.turnover,...liveQueue.arrivalReadiness]:[],[liveQueue]);
  const liveForAssignment=useMemo(()=>{
    if(!assignment)return [];
    return allLive.filter(item=>{
      const s=liveState[item.id]?.status??"OPEN";
      if(item.kind==="TURNOVER"&&s==="SUBMITTED"&&["Management","Activities"].includes(assignment.function))return true;
      return item.ownerFunction===assignment.function;
    });
  },[allLive,assignment,liveState]);

  const verified=tasks.filter(t=>t.status==="VERIFIED").length;
  const waiting=tasks.filter(t=>t.status==="SUBMITTED").length;
  const consequenceCount=tasks.filter(t=>!["PUBLISHED_ROSTER","GENERATED_PLAN"].includes(t.source||"")).length;
  const evidenceDue=tasks.filter(t=>needsEvidence(t)&&!(t.evidence?.length)).length;
  const completion=tasks.length?Math.round(verified/tasks.length*100):0;
  const templateKey=assignment?shiftTemplateForAssignment(assignment.function,assignment.start):null;
  const template=templateKey?apapachoShiftTemplates[templateKey]:null;

  const uploadEvidence=(task:TaskInstance,e:ChangeEvent<HTMLInputElement>)=>{const file=e.target.files?.[0];if(!file)return;attachTaskEvidence(task.id,file.name);e.target.value=""};
  const act=(task:TaskInstance)=>{if(task.status==="OPEN"){transitionTask(task.id,"IN_PROGRESS");return}if(task.status==="IN_PROGRESS"){if(needsEvidence(task)&&!(task.evidence?.length))return;transitionTask(task.id,"SUBMITTED");return}if(task.status==="REJECTED")transitionTask(task.id,"IN_PROGRESS")};

  const liveEvidence=async(item:CloudbedsWorkItem,e:ChangeEvent<HTMLInputElement>)=>{const file=e.target.files?.[0];e.target.value="";if(!file)return;setUploading(item.id);setEvidenceError("");try{const evidence=await uploadCloudbedsEvidence(sharedDate,item.id,file);updateLive(item.id,current=>({...current,evidence:[...current.evidence,evidence]}));addAudit("CLOUDBEDS_EVIDENCE",`${assignment?.person||"Operator"} · ${item.id} · stored ${file.name}`)}catch(err){setEvidenceError(err instanceof Error?err.message:"Evidence upload failed.")}finally{setUploading(null)}};
  const relatedTurnoverVerified=(item:CloudbedsWorkItem)=>{if(item.kind!=="ARRIVAL_READY"||item.priority!=="SAME_DAY_ARRIVAL"||!item.roomID)return true;const match=liveQueue?.turnover.find(t=>t.roomID===item.roomID&&t.kind==="TURNOVER");return !match||(liveState[match.id]?.status??"OPEN")==="VERIFIED"};
  const actLive=(item:CloudbedsWorkItem)=>{
    const current=liveState[item.id]??defaultCloudbedsWorkState();
    if(current.status==="OPEN"){patchLive(item.id,{status:"IN_PROGRESS"});addAudit("CLOUDBEDS_WORK",`${assignment?.person||"Operator"} started ${item.kind} · ${workTitle(item)}`);return}
    if(current.status==="REJECTED"){patchLive(item.id,{status:"IN_PROGRESS",rejectionReason:undefined});return}
    if(current.status==="IN_PROGRESS"){
      if(item.kind==="TURNOVER"&&!current.evidence.some(x=>Boolean(x.path)))return;
      if(item.kind==="ARRIVAL_READY"&&!relatedTurnoverVerified(item))return;
      if(item.kind==="TURNOVER"){patchLive(item.id,{status:"SUBMITTED"});addAudit("CLOUDBEDS_WORK",`${assignment?.person||"Cleaning"} submitted turnover · ${workTitle(item)} · stored evidence ${current.evidence.filter(x=>x.path).length}`)}
      else {patchLive(item.id,{status:"VERIFIED",verifier:assignment?.person});addAudit("CLOUDBEDS_READY",`${workTitle(item)} VERIFIED READY · ${assignment?.person||"Front Desk"} · reservation ${item.reservationID}`)}
    }
  };
  const verifyLive=(item:CloudbedsWorkItem)=>{patchLive(item.id,{status:"VERIFIED",verifier:assignment?.person,rejectionReason:undefined});addAudit("CLOUDBEDS_VERIFY",`${workTitle(item)} turnover VERIFIED READY · verifier ${assignment?.person||"Operator"} · reservation ${item.reservationID}`)};
  const rejectLive=(item:CloudbedsWorkItem)=>{patchLive(item.id,{status:"REJECTED",verifier:assignment?.person,rejectionReason:"Acceptance criterion not achieved"});addAudit("CLOUDBEDS_REJECT",`${workTitle(item)} turnover rejected · verifier ${assignment?.person||"Operator"}`)};

  const liveOpen=allLive.filter(x=>(liveState[x.id]?.status??"OPEN")!=="VERIFIED").length;
  const liveWaiting=allLive.filter(x=>(liveState[x.id]?.status??"OPEN")==="SUBMITTED").length;
  const liveVerified=allLive.filter(x=>(liveState[x.id]?.status??"OPEN")==="VERIFIED").length;

  return <div className="page">
    <div className="pagehead"><div><div className="eyebrow">Operating spine / live execution</div><h1>Shift execution</h1></div><div className="right">Cloudbeds demand + published roster → owner → stored evidence → verification<br/>{state.operatingDate} · live work · {liveSync.status}</div></div>
    {!state.publishedRoster&&<section className="card"><div className="cardhead"><h3>No authoritative roster published</h3><span>Tools → Schedule</span></div><p className="policy">Publish a roster first so live Cloudbeds work can be routed to a named person rather than only a function.</p></section>}
    {state.publishedRoster&&<div className="shift-shell"><div className="shift-main">
      <div className="shift-tabs">{todayAssignments.map(a=><button key={a.id} className={`shift-tab ${a.id===activeSelectedId?"active":""}`} onClick={()=>setSelectedId(a.id)}><b>{a.person}</b><span>{a.position} · {a.start}–{a.end}</span></button>)}</div>
      {assignment?<>
      <section className="card"><div className="cardhead"><h3>Cloudbeds live work</h3><span>{liveQueue?`${new Date(liveQueue.asOf).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})} · work state ${liveSync.status}`:liveError?"PMS unavailable":"connecting"}</span></div>
        {liveError&&<div className="callout"><b>Cloudbeds work unavailable</b><p>{liveError}</p></div>}{evidenceError&&<div className="callout"><b>Evidence was not saved</b><p>{evidenceError}</p></div>}
        {!liveError&&!liveForAssignment.length&&<div className="callout"><b>No live PMS work routed to this assignment.</b><p>Cloudbeds demand is only shown to the responsible function. Submitted turnovers also appear to Management / Activities for independent verification.</p></div>}
        <div className="task-list">{liveForAssignment.map(item=>{const s=liveState[item.id]??defaultCloudbedsWorkState();const stored=s.evidence.filter(x=>Boolean(x.path));const evidenceMissing=item.kind==="TURNOVER"&&!stored.length;const blockedArrival=item.kind==="ARRIVAL_READY"&&!relatedTurnoverVerified(item);const canVerify=item.kind==="TURNOVER"&&s.status==="SUBMITTED"&&assignment.function!=="Cleaning";return <div className={`task ${s.status==="VERIFIED"?"done":s.status==="SUBMITTED"?"submitted":s.status==="REJECTED"?"rejected":""}`} key={item.id}>
          <button className="check" disabled={s.status==="SUBMITTED"||s.status==="VERIFIED"||(s.status==="IN_PROGRESS"&&(evidenceMissing||blockedArrival))} onClick={()=>actLive(item)} title={s.status.replaceAll("_"," ")}>{s.status==="VERIFIED"?"✓":s.status==="SUBMITTED"?"↗":s.status==="REJECTED"?"!":s.status==="IN_PROGRESS"?"→":""}</button>
          <div><b>{item.dueAt} · {item.kind==="TURNOVER"?"TURNOVER":item.kind==="ARRIVAL_READY"?"ARRIVAL READY":"RECONCILE"} · {workTitle(item)}</b><p>{workLocation(item)} · {item.outcome}</p><div className="taskmeta"><span>CLOUDBEDS LIVE</span><span>{item.priority.replaceAll("_"," ")}</span><span>OWNER · {item.ownerFunction}</span>{item.nextGuest&&<span>NEXT · {item.nextGuest}</span>}<span>{s.status.replaceAll("_"," ")}</span>{item.kind==="TURNOVER"&&<span className="evidence-needed">{stored.length?`${stored.length} STORED EVIDENCE`:"STORED EVIDENCE REQUIRED"}</span>}{s.updatedBy&&<span>UPDATED · {s.updatedBy}</span>}</div>{s.evidence.length>0&&<div className="taskmeta">{s.evidence.map(ev=>{const href=evidenceUrl(ev);return href?<a className="iconbtn" href={href} target="_blank" rel="noreferrer" key={ev.id}>View evidence</a>:<span key={ev.id}>{ev.name} · legacy</span>})}</div>}{blockedArrival&&<p className="policy" style={{marginTop:6}}>Blocked: same-day turnover must be VERIFIED READY before Reception releases this arrival.</p>}{s.rejectionReason&&<p className="policy" style={{marginTop:6}}>Rejected: {s.rejectionReason}</p>}</div>
          <div className="tasktools">{item.kind==="TURNOVER"&&s.status!=="VERIFIED"&&<label className="iconbtn">{uploading===item.id?"Uploading…":"Evidence"}<input type="file" accept="image/*,video/*" disabled={uploading===item.id} onChange={e=>void liveEvidence(item,e)} style={{display:"none"}}/></label>}{canVerify&&<><button className="iconbtn" onClick={()=>verifyLive(item)}>Verify</button><button className="iconbtn" onClick={()=>rejectLive(item)}>Reject</button></>}{s.status!=="VERIFIED"&&<button className="iconbtn" onClick={()=>addAudit("EXCEPTION",`${assignment.person} · ${item.kind} · ${workTitle(item)} · ${item.outcome}`)}>Exception</button>}</div>
        </div>})}</div>
      </section>
      <section className="card"><div className="shift-summary"><div><div className="eyebrow">{assignment.function} / {assignment.location}</div><h2>{assignment.person} · {assignment.position}</h2><p>{assignment.start}–{assignment.end} · baseline roster work plus House OS consequence work.</p></div><div className="shift-count"><b>{verified} verified · {waiting} waiting / {tasks.length}</b><br/><span>{completion}% verified · {consequenceCount} consequence work</span></div></div><div className="progress" style={{margin:"12px 0"}}><i style={{width:`${completion}%`}}/></div>
        <div className="task-list">{tasks.map(task=>{const evidenceMissing=needsEvidence(task)&&!(task.evidence?.length);const isConsequence=!["PUBLISHED_ROSTER","GENERATED_PLAN"].includes(task.source||"");return <div className={`task ${task.status==="VERIFIED"?"done":task.status==="SUBMITTED"?"submitted":task.status==="REJECTED"?"rejected":""}`} key={task.id}><button className="check" disabled={task.status==="SUBMITTED"||task.status==="VERIFIED"||(task.status==="IN_PROGRESS"&&evidenceMissing)} onClick={()=>act(task)} title={statusLabel(task)}>{task.status==="VERIFIED"?"✓":task.status==="SUBMITTED"?"↗":task.status==="REJECTED"?"!":task.status==="IN_PROGRESS"?"→":""}</button><div><b>{task.dueAt} · {task.title}</b><p>{task.desiredOutcome}</p><div className="taskmeta"><span>{isConsequence?"CONSEQUENCE":task.source?.replaceAll("_"," ")||"WORK"}</span><span>OWNER · {task.owner}</span><span>{task.verificationPolicy.replaceAll("_"," ")}</span>{needsEvidence(task)&&<span className="evidence-needed">{task.evidence?.length?`${task.evidence.length} EVIDENCE ATTACHED`:"EVIDENCE REQUIRED"}</span>}<span>{statusLabel(task)}</span></div>{task.rejectionReason&&<p className="policy" style={{marginTop:6}}>Rejected: {task.rejectionReason}</p>}</div><div className="tasktools">{needsEvidence(task)&&task.status!=="VERIFIED"&&<label className="iconbtn">Evidence<input type="file" accept="image/*,video/*" onChange={e=>uploadEvidence(task,e)} style={{display:"none"}}/></label>}{task.status==="SUBMITTED"&&<><button className="iconbtn" onClick={()=>verifyTask(task.id)}>Verify</button><button className="iconbtn" onClick={()=>rejectTask(task.id,"Acceptance criterion not achieved")}>Reject</button></>}{task.status!=="VERIFIED"&&<button className="iconbtn" onClick={()=>addAudit("EXCEPTION",`${assignment.person} · ${task.title} · outcome not at standard · ${task.desiredOutcome}`)}>Exception</button>}</div></div>})}</div>
      </section></>:<section className="card"><p className="policy">The published roster has no assignments for the current operating date.</p></section>}
    </div><div className="shift-side">
      <section className="card dark"><div className="cardhead"><h3>Live PMS state</h3><span>Cloudbeds + shared work</span></div><div className="statlist"><div className="stat"><b>{liveOpen}</b><span>open live work</span></div><div className="stat"><b>{liveWaiting}</b><span>awaiting verification</span></div><div className="stat"><b>{liveVerified}</b><span>verified ready</span></div><div className="stat"><b>{liveQueue?.counts.sameDayTurnarounds??"—"}</b><span>same-day turns</span></div></div></section>
      <section className="card"><div className="cardhead"><h3>Current standard</h3><span>{template?.label||assignment?.function||"House OS"}</span></div><p className="policy">{template?.standard||"The shift remains open until its required operating outcomes are verified."}</p></section>
      <section className="card"><div className="cardhead"><h3>Verification rule</h3><span>activity ≠ outcome</span></div><p className="policy">Cleaning can submit turnover work but cannot release a same-day arrival. Turnover requires stored evidence and independent verification; Reception readiness remains blocked until that outcome is VERIFIED READY.</p></section>
      <section className="card"><div className="cardhead"><h3>Dynamic work</h3><span>House OS</span></div><p className="policy">Roster work remains the baseline. Cloudbeds arrivals, departures and inventory reconciliation enter Shift Execution as live operating demand.</p><button className="btn dark" style={{width:"100%",marginTop:10}} onClick={()=>generatePlan(true)}>Populate baseline daily work</button></section>
      <section className="card"><div className="cardhead"><h3>Source of truth</h3><span>live</span></div><p className="policy">Cloudbeds = reservation and guest movement truth. House OS = shared ownership, stored evidence, verification and readiness release.</p></section>
      <section className="card"><div className="cardhead"><h3>Evidence due</h3><span>baseline work</span></div><p className="policy">{evidenceDue} baseline House OS tasks still require their configured evidence. Cloudbeds turnover evidence is stored separately in the shared housekeeping workflow.</p></section>
    </div></div>}
  </div>;
}
