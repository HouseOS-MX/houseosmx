"use client";
import { useEffect, useState } from "react";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";

type ActionRecord={id:string;type:string;time:string;role:string;title:string;detail:string;meta?:Record<string,string>};
export default function GuestCarePage(){
  const {state}=useHouseRuntime(); const [actions,setActions]=useState<ActionRecord[]>([]);
  useEffect(()=>{try{setActions(JSON.parse(window.localStorage.getItem("houseos-3.11-actions")||"[]"))}catch{}},[]);
  const guest=actions.filter(x=>x.type==="guest"||x.type==="request"); const bedbug=guest.some(x=>x.meta?.category==="Bed Bugs");
  return <div className="page"><PageHeader eyebrow="Guest care" title="Recover the experience without losing control" right="Issue → facts → action → authority → response → learning"/>
    <div className="grid">
      <Card title="Open guest cases" meta={`${guest.length} logged from quick actions`}><div className="rows">{guest.length?guest.map(x=><div className="row" key={x.id}><div><b>{x.meta?.category||x.title} · {x.meta?.guest||"Guest"}</b><p>{x.detail} · logged {x.time} by {x.role}</p></div><Status state={x.meta?.category==="Bed Bugs"?"BLOCKED":x.meta?.severity==="critical"||x.meta?.severity==="high"?"AT_RISK":"OPEN"}/></div>):<div className="row"><div><b>No newly logged guest cases</b><p>Use + Guest issue or + Request in the top bar.</p></div><Status state="READY"/></div>}</div></Card>
      <Card title="Operationally linked risks" meta="shared runtime"><div className="rows"><div className="row"><div><b>Wi-Fi / maintenance</b><p>Guest-facing recovery belongs to Reception; root-cause resolution belongs to Maintenance.</p></div><Status state={state.tasks.some(x=>x.role==="MAINTENANCE"&&x.status!=="VERIFIED")?"AT_RISK":"READY"}/></div><div className="row"><div><b>Event / bathroom pressure</b><p>Guest-care workload increases if event pressure creates an operational exception.</p></div><Status state={state.rooms["room-24"]==="AT_RISK"?"AT_RISK":"READY"}/></div><div className="row"><div><b>Bed bug containment</b><p>Affected inventory stays unavailable until evidence is reviewed and management clears it.</p></div><Status state={bedbug?"BLOCKED":"READY"}/></div></div></Card>
      <Card title="Recovery framework" meta="No naked problems"><div className="rows">{[["Observe","Capture facts, guest impact and urgency."],["Think","Separate symptom, cause, authority and risk."],["Act","Choose recovery action and assign owner."],["Verify","Confirm the guest experience and operational condition."],["Learn","Turn recurring problems into standards or system changes."]].map(([a,b])=><div className="row" key={a}><div><b>{a}</b><p>{b}</p></div></div>)}</div></Card>
      <Card title="Decision rights" meta="3.11"><table className="table"><thead><tr><th>Action</th><th>Authority</th></tr></thead><tbody><tr><td>Immediate service recovery</td><td>Reception</td></tr><tr><td>Small compensation</td><td>Manager</td></tr><tr><td>Refund / major concession</td><td>GM</td></tr><tr><td>Safety / room closure</td><td>GM + Ops</td></tr></tbody></table></Card>
    </div></div>
}
