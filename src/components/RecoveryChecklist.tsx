"use client";
import {useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";

export function RecoveryChecklist({requirementId}:{requirementId:string}){
 const {state,sync,verifyTask,transitionTask,attachTaskEvidence}=useHouseRuntime();
 const [evidence,setEvidence]=useState<Record<string,string>>({});
 const tasks=state.tasks.filter(task=>task.source==="REQUIREMENT"&&task.requirementId===requirementId);
 const pending=sync.status!=="SYNCED"||sync.pendingOffline;
 return <section className="card"><div className="cardhead"><h3>Recovery checklist</h3><span>{tasks.filter(task=>task.status==="VERIFIED").length}/{tasks.length} VERIFIED</span></div><p className="policy">Checklist verification requires independent recovery authority. It does not close the guest case.</p>{tasks.map(task=><div className="row" key={task.id}><div><b>{task.title}</b><p>{task.status} · {task.verifier||task.owner}</p><p>{task.evidence?.join(" · ")||"No evidence attached."}</p>{task.status!=="VERIFIED"&&task.status!=="SUBMITTED"&&<><label>Recovery evidence<input value={evidence[task.id]||""} onChange={event=>setEvidence({...evidence,[task.id]:event.target.value})}/></label><button className="btn" disabled={pending||!evidence[task.id]?.trim()} onClick={()=>attachTaskEvidence(task.id,evidence[task.id])}>Attach evidence</button></>}</div><div>{(task.status==="OPEN"||task.status==="REJECTED")&&<button className="btn" disabled={pending} onClick={()=>transitionTask(task.id,"IN_PROGRESS")}>Start recovery work</button>}{task.status==="IN_PROGRESS"&&<button className="btn" disabled={pending} onClick={()=>transitionTask(task.id,"SUBMITTED")}>Submit recovery work</button>}{task.status==="SUBMITTED"&&<button className="btn primary" disabled={pending} onClick={()=>verifyTask(task.id)}>Verify recovery checklist</button>}</div></div>)}{!tasks.length&&<p>No canonical recovery checklist work is available.</p>}</section>;
}
