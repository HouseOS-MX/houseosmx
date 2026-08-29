"use client";

import {ChangeEvent,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {apapachoShiftTemplates,shiftTemplateForAssignment} from "@/config/operations/apapacho-shifts";
import type {TaskInstance} from "@/domain/types";

const statusLabel=(task:TaskInstance)=>task.status.replaceAll("_"," ");
const needsEvidence=(task:TaskInstance)=>task.evidencePolicy!=="NONE";

export default function StaffApp(){
  const {state,generatePlan,transitionTask,attachTaskEvidence,verifyTask,rejectTask,addAudit}=useHouseRuntime();
  const todayAssignments=useMemo(()=>state.publishedRoster?.assignments.filter(a=>a.date===state.operatingDate)??[],[state.publishedRoster,state.operatingDate]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const activeSelectedId=selectedId&&todayAssignments.some(a=>a.id===selectedId)?selectedId:todayAssignments[0]?.id??null;
  const assignment=todayAssignments.find(a=>a.id===activeSelectedId);

  const tasks=useMemo(()=>{
    if(!assignment)return [];
    const shift=state.tasks.filter(t=>t.source==="PUBLISHED_ROSTER"&&t.sourceRef===assignment.id);
    const routed=state.tasks.filter(t=>t.source!=="PUBLISHED_ROSTER"&&t.scheduledDate===state.operatingDate&&(t.owner===assignment.person||t.function===assignment.function));
    const seen=new Set<string>();
    return [...shift,...routed].filter(t=>{if(seen.has(t.id))return false;seen.add(t.id);return true});
  },[state.tasks,state.operatingDate,assignment]);

  const verified=tasks.filter(t=>t.status==="VERIFIED").length;
  const waiting=tasks.filter(t=>t.status==="SUBMITTED").length;
  const exceptions=tasks.filter(t=>t.status==="REJECTED").length;
  const consequenceCount=tasks.filter(t=>!["PUBLISHED_ROSTER","GENERATED_PLAN"].includes(t.source||"")).length;
  const evidenceDue=tasks.filter(t=>needsEvidence(t)&&!(t.evidence?.length)).length;
  const completion=tasks.length?Math.round(verified/tasks.length*100):0;
  const templateKey=assignment?shiftTemplateForAssignment(assignment.function,assignment.start):null;
  const template=templateKey?apapachoShiftTemplates[templateKey]:null;

  const uploadEvidence=(task:TaskInstance,e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];if(!file)return;
    attachTaskEvidence(task.id,file.name);
    e.target.value="";
  };

  const act=(task:TaskInstance)=>{
    if(task.status==="OPEN"){transitionTask(task.id,"IN_PROGRESS");return;}
    if(task.status==="IN_PROGRESS"){
      if(needsEvidence(task)&&!(task.evidence?.length))return;
      transitionTask(task.id,"SUBMITTED");return;
    }
    if(task.status==="REJECTED"){transitionTask(task.id,"IN_PROGRESS");return;}
  };

  return <div className="page">
    <div className="pagehead"><div><div className="eyebrow">Operating spine / shared execution</div><h1>Shift execution</h1></div><div className="right">Published roster → shared work → consequences → verification<br/>{state.operatingDate} · one task state across House OS</div></div>

    {!state.publishedRoster&&<section className="card"><div className="cardhead"><h3>No authoritative roster published</h3><span>Tools → Schedule</span></div><p className="policy">Publish a roster first. Shift Execution no longer maintains a private checklist state because roster and execution must share one operating truth.</p></section>}

    {state.publishedRoster&&<div className="shift-shell">
      <div className="shift-main">
        <div className="shift-tabs">{todayAssignments.map(a=><button key={a.id} className={`shift-tab ${a.id===activeSelectedId?"active":""}`} onClick={()=>setSelectedId(a.id)}><b>{a.person}</b><span>{a.position} · {a.start}–{a.end}</span></button>)}</div>

        {assignment?<section className="card">
          <div className="shift-summary"><div><div className="eyebrow">{assignment.function} / {assignment.location}</div><h2>{assignment.person} · {assignment.position}</h2><p>{assignment.start}–{assignment.end} · roster work plus any room, event, guest or recovery consequences routed to this person/function.</p></div><div className="shift-count"><b>{verified} verified · {waiting} waiting / {tasks.length}</b><br/><span className="sim">{completion}% verified · {consequenceCount} consequence work</span></div></div>
          <div className="progress" style={{margin:"12px 0"}}><i style={{width:`${completion}%`}}/></div>

          {!tasks.length&&<div className="callout"><b>No shared outcomes generated for this assignment.</b><p>Republish the roster to generate shift outcomes. Daily generated work can also be populated from Living House.</p></div>}

          <div className="task-list">{tasks.map(task=>{
            const evidenceMissing=needsEvidence(task)&&!(task.evidence?.length);
            const isConsequence=!["PUBLISHED_ROSTER","GENERATED_PLAN"].includes(task.source||"");
            return <div className={`task ${task.status==="VERIFIED"?"done":task.status==="SUBMITTED"?"submitted":task.status==="REJECTED"?"rejected":""}`} key={task.id}>
              <button className="check" disabled={task.status==="SUBMITTED"||task.status==="VERIFIED"||(task.status==="IN_PROGRESS"&&evidenceMissing)} onClick={()=>act(task)} title={statusLabel(task)}>{task.status==="VERIFIED"?"✓":task.status==="SUBMITTED"?"↗":task.status==="REJECTED"?"!":task.status==="IN_PROGRESS"?"→":""}</button>
              <div><b>{task.dueAt} · {task.title}</b><p>{task.desiredOutcome}</p><div className="taskmeta"><span>{isConsequence?"CONSEQUENCE":task.source?.replaceAll("_"," ")||"WORK"}</span><span>OWNER · {task.owner}</span><span>{task.verificationPolicy.replaceAll("_"," ")}</span>{needsEvidence(task)&&<span className="evidence-needed">{task.evidence?.length?`${task.evidence.length} EVIDENCE ATTACHED`:"EVIDENCE REQUIRED"}</span>}<span>{statusLabel(task)}</span></div>{task.rejectionReason&&<p className="policy" style={{marginTop:6}}>Rejected: {task.rejectionReason}</p>}</div>
              <div className="tasktools">
                {needsEvidence(task)&&task.status!=="VERIFIED"&&<label className="iconbtn">Evidence<input type="file" accept="image/*,video/*" onChange={e=>uploadEvidence(task,e)} style={{display:"none"}}/></label>}
                {task.status==="SUBMITTED"&&<><button className="iconbtn" onClick={()=>verifyTask(task.id)}>Verify</button><button className="iconbtn" onClick={()=>rejectTask(task.id,"Acceptance criterion not achieved")}>Reject</button></>}
                {task.status!=="VERIFIED"&&<button className="iconbtn" onClick={()=>addAudit("EXCEPTION",`${assignment.person} · ${task.title} · outcome not at standard · ${task.desiredOutcome}`)}>Exception</button>}
              </div>
            </div>
          })}</div>
        </section>:<section className="card"><p className="policy">The published roster has no assignments for the current operating date.</p></section>}
      </div>

      <div className="shift-side">
        <section className="card dark"><div className="cardhead"><h3>Shared shift state</h3><span>operating spine</span></div><div className="statlist"><div className="stat"><b>{verified}</b><span>verified</span></div><div className="stat"><b>{waiting}</b><span>waiting</span></div><div className="stat"><b>{evidenceDue}</b><span>evidence due</span></div><div className="stat"><b>{consequenceCount}</b><span>consequences</span></div></div></section>
        <section className="card"><div className="cardhead"><h3>Current standard</h3><span>{template?.label||assignment?.function||"House OS"}</span></div><p className="policy">{template?.standard||"The shift remains open until its required operating outcomes are verified."}</p></section>
        <section className="card"><div className="cardhead"><h3>Dynamic work</h3><span>consequence engine</span></div><p className="policy">Published roster work is the baseline. Room changes, guest issues, event failures, standard failures and rejected outcomes can add work to the same shift automatically.</p><button className="btn dark" style={{width:"100%",marginTop:10}} onClick={()=>generatePlan(true)}>Populate shared daily work</button></section>
        <section className="card"><div className="cardhead"><h3>Source of truth</h3><span>published roster</span></div><p className="policy">{state.publishedRoster?`${state.publishedRoster.assignments.length} published assignments · published ${new Date(state.publishedRoster.publishedAt).toLocaleString()}`:"No roster published"}</p></section>
      </div>
    </div>}
  </div>;
}
