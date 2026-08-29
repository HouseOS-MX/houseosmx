"use client";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import type { HouseRole, UiRole } from "@/domain/types";

const roleMap: Record<UiRole,HouseRole[]> = {
  "General Manager":["MANAGER"], Owner:["OWNER"], Reception:["RECEPTION","RECEPTION_MANAGER"], Cleaning:["CLEANING","CLEANING_MANAGER"], Bar:["BARTENDER"], "Bar Manager":["BAR_MANAGER"], "Night Staff":["NIGHT_GUARD"], Maintenance:["MAINTENANCE"], Volunteer:["VOLUNTEER","VOLUNTEER_MANAGER"]
};
const generated: Record<UiRole,string[]> = {
  "General Manager":["Review house exceptions and capacity","Confirm event blockers have owners","Verify unresolved cash and guest recovery exposure"],
  Owner:["Review financial health and material exceptions","Check unresolved high-risk ownership","Review recurring failure patterns"],
  Reception:["Opening cash + prior handover","Release cleaning list at 11:20","Receive room verification before check-in","Own guest recovery and inbox exceptions"],
  Cleaning:["Common areas reset","Bathroom verification rounds","Receive turnover scope at 11:20","Room + bed turnover","Evening event-sensitive bathroom recovery"],
  Bar:["Product + POS readiness","Clean service stations","Confirm event dependencies","Return bar to baseline at close"],
  "Bar Manager":["Verify event preflight","Protect payment and sound path","Monitor revenue and house pressure","Complete close + custody handover"],
  "Night Staff":["Receive prior-shift handover","Monitor incidents and cameras","00:00 and 04:00 bathroom rounds","Prepare morning readiness + financial handoff"],
  Maintenance:["Resolve speaker path end-to-end","Check Wi-Fi access point","Protect payment terminal path","Review low-water-pressure recurrence"],
  Volunteer:["Receive turnover verification scope","Inspect cleaned dorm beds and private rooms","Return failed items to Cleaning","Confirm ready/not-ready handoff to Reception"],
};

export default function StaffApp(){
  const { state, transitionTask, verifyTask, rejectTask } = useHouseRuntime(); const allowed=roleMap[state.role]; const tasks=state.tasks.filter(t=>allowed.includes(t.role)||state.role==="General Manager"||state.role==="Owner");
  return <div className="page"><PageHeader eyebrow={`${state.role} / Shift execution`} title="Shift Execution" right="Outcome-based completion · evidence · verification" />
    <div className="grid">
      {state.simulation.populatedChecklists&&<Card title={`${state.role} · generated checklist`} meta="Living House"><div className="rows">{generated[state.role].map((x,i)=><div className="row" key={x}><div><b>{String(i+1).padStart(2,"0")} · {x}</b><p>Generated from current house state. Remains open until its outcome is true.</p></div><Status state="OPEN"/></div>)}</div></Card>}
      {tasks.map(task=><Card key={task.id} title={task.title} meta={<Status state={task.status}/>}><div className="eyebrow">Desired outcome</div><p style={{fontSize:11,lineHeight:1.6}}>{task.desiredOutcome}</p><div className="eyebrow">Acceptance criteria</div><div className="rows">{task.acceptanceCriteria.map(c=><div className="row" key={c}><div><b>{c}</b></div></div>)}</div><p style={{fontSize:9,color:"var(--muted)"}}>Owner: {task.owner} · Due {task.dueAt} · Evidence: {task.evidencePolicy} · Verify: {task.verificationPolicy}</p><div className="buttonrow">{task.status==="OPEN" && <button className="btn dark" onClick={()=>transitionTask(task.id,"IN_PROGRESS")}>Start</button>}{task.status==="IN_PROGRESS" && <button className="btn orange" onClick={()=>transitionTask(task.id,"SUBMITTED")}>Submit for verification</button>}{task.status==="SUBMITTED" && <><button className="btn dark" onClick={()=>verifyTask(task.id)}>Verify outcome</button><button className="btn" onClick={()=>rejectTask(task.id,"Acceptance criterion not achieved")}>Reject / reopen</button></>}{task.status==="REJECTED" && <button className="btn dark" onClick={()=>transitionTask(task.id,"IN_PROGRESS")}>Resume work</button>}</div>{task.rejectionReason && <div className="callout" style={{marginTop:10}}>Rejected: {task.rejectionReason}</div>}</Card>)}
      {!tasks.length&&!state.simulation.populatedChecklists&&<Card title="No role work populated" meta="Living House"><p className="policy">Open Living House and choose “Populate role checklists.” House OS will generate the role view from the current operating state.</p></Card>}
    </div>
  </div>
}
