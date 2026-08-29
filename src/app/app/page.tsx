"use client";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function StaffApp(){
  const { state, transitionTask, verifyTask, rejectTask } = useHouseRuntime();
  return <div className="page"><PageHeader eyebrow="Staff App" title="Shift Execution" right="Outcome-based completion" />
    <div className="grid">{state.tasks.map(task=><Card key={task.id} title={task.title} meta={<Status state={task.status}/>} className="" >
      <div className="eyebrow">Desired outcome</div><p style={{fontSize:11,lineHeight:1.6}}>{task.desiredOutcome}</p>
      <div className="eyebrow">Acceptance criteria</div><div className="rows">{task.acceptanceCriteria.map(c=><div className="row" key={c}><div><b>{c}</b></div></div>)}</div>
      <p style={{fontSize:9,color:"var(--muted)"}}>Owner: {task.owner} · Due {task.dueAt} · Evidence: {task.evidencePolicy} · Verify: {task.verificationPolicy}</p>
      <div className="buttonrow">
        {task.status==="OPEN" && <button className="btn dark" onClick={()=>transitionTask(task.id,"IN_PROGRESS")}>Start</button>}
        {task.status==="IN_PROGRESS" && <button className="btn orange" onClick={()=>transitionTask(task.id,"SUBMITTED")}>Submit for verification</button>}
        {task.status==="SUBMITTED" && <><button className="btn dark" onClick={()=>verifyTask(task.id)}>Verify outcome</button><button className="btn" onClick={()=>rejectTask(task.id,"Acceptance criterion not achieved")}>Reject / reopen</button></>}
        {task.status==="REJECTED" && <button className="btn dark" onClick={()=>transitionTask(task.id,"IN_PROGRESS")}>Resume work</button>}
      </div>
      {task.rejectionReason && <div className="callout" style={{marginTop:10}}>Rejected: {task.rejectionReason}</div>}
    </Card>)}</div>
  </div>
}
