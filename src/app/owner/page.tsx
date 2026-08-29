"use client";
import { Card, Metric, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { calculateCashReconciliation } from "@/domain/rules";

export default function OwnerPage(){
  const {state}=useHouseRuntime(); const sim=state.simulation;
  const exceptions=Object.values(state.rooms).filter(x=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(x)).length;
  const health=Math.max(35,100-exceptions*9-state.eventItems.filter(x=>x.state!=="READY").length*8-(sim.scenario==="STRESS"?12:0));
  const occupancy=Math.round(sim.occupiedBeds/122*100); const adr=536; const revpar=Math.round(adr*occupancy/100);
  const req=state.cashRequests[0]; const rec=calculateCashReconciliation(req.cashReleased,req.receipts,req.cashReturned);
  const inHouse=Object.values(state.cashSources).reduce((a,b)=>a+b,0); const unpaid=state.payments.filter(p=>p.status!=="PAID"&&p.status!=="VERIFIED");
  return <div className="page"><PageHeader eyebrow="Owner / Financial Health" title="Owner View" right="SIM · operations + money + risk in one view"/>
    <div className="grid"><div className="kpis"><Metric label="House health" value={String(health)}/><Metric label="Occupancy" value={`${occupancy}%`}/><Metric label="ADR" value={`$${adr}`}/><Metric label="RevPAR" value={`$${revpar}`}/><Metric label="GOP margin" value="31%"/></div>
      <Card title="Simplified P&L" meta="MONTH TO DATE · SIM"><table className="table"><tbody><tr><td>Total Revenue</td><td>$1,284,000</td></tr><tr><td>Direct Department Expenses</td><td>-$462,000</td></tr><tr><td>Departmental Profit</td><td>$822,000</td></tr><tr><td>Undistributed Operating Expenses</td><td>-$424,000</td></tr><tr><td><b>GOP</b></td><td><b>$398,000</b></td></tr><tr><td>GOP Margin</td><td>31.0%</td></tr></tbody></table></Card>
      <Card title="Why" meta="OPERATION → FINANCIAL EFFECT"><div className="rows"><div className="row"><div><b>{exceptions} rooms / conditions at risk</b><p>Potential lost inventory, delayed check-in and recovery exposure.</p></div><span className="money">-${(exceptions*4200).toLocaleString()}</span></div><div className="row"><div><b>{state.guestCases.filter(x=>x.status!=="RESOLVED").length} active guest cases</b><p>Refund, discount and loyalty risk remains until recovery is verified.</p></div><Status state={state.guestCases.some(x=>x.severity==="critical"||x.containment)?"AT_RISK":"READY"}/></div><div className="row"><div><b>Friday event</b><p>Revenue opportunity; operational readiness changes with simulation.</p></div><Status state={state.eventItems.some(x=>x.state==="BLOCKER")?"BLOCKED":state.eventItems.some(x=>x.state==="AT_RISK")?"AT_RISK":"READY"}/></div></div></Card>
      <Card title="Cash Control" meta="TODAY"><table className="table"><tbody><tr><td>Cash still in house</td><td>${inHouse.toLocaleString()}</td></tr><tr><td>Open advances</td><td>${state.cashRequests.filter(x=>x.status!=="CLOSED").reduce((s,x)=>s+x.cashReleased,0).toLocaleString()}</td></tr><tr><td>Unaccounted cash</td><td><b>${rec.variance.toLocaleString()}</b></td></tr><tr><td>Unpaid commitments</td><td>${unpaid.reduce((s,p)=>s+p.amount,0).toLocaleString()}</td></tr><tr><td>Payments awaiting approval</td><td>{state.payments.filter(p=>p.status==="REQUESTED"||p.status==="REVIEWED").length}</td></tr></tbody></table></Card>
      <Card title="Owner attention" meta="live operating exposure"><div className="rows">{state.tasks.filter(t=>t.status!=="VERIFIED").slice(0,5).map(t=><div className="row" key={t.id}><div><b>{t.title}</b><p>{t.owner} · due {t.dueAt}</p></div><Status state={t.status}/></div>)}</div></Card>
    </div></div>
}
