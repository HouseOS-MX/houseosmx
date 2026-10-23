"use client";
import {workTitle,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {turnoverGovernanceReason} from "@/domain/turnover-governance";
export function TurnoverGovernanceNotice({queue}:{queue:CloudbedsWorkQueue|null}){
 const governance=queue?.turnoverGovernance;if(!governance)return null;
 return <section className="card" role="status" aria-label="Turnover governance readiness">
  <div className="cardhead"><h3>Turnover readiness incomplete</h3><span>READINESS UNKNOWN</span></div>
  <p>Cloudbeds work is visible. Governed readiness is unconfirmed for {governance.issues.length} of {governance.eligibleTurnovers} eligible units. Other linked work can continue. Physical inspection and approved Requirement linkage are both required before VERIFIED READY.</p>
  <ul>{governance.issues.map(issue=>{const item=queue.turnover.find(row=>row.id===issue.workId);return <li key={issue.sourceRef}><b>{item?workTitle(item):"Turnover unit"}</b> · {turnoverGovernanceReason(issue)}</li>})}</ul>
 </section>;
}

