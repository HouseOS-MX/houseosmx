"use client";
import { useHouseRuntime } from "@/components/HouseRuntime";

export default function AuditPage(){
 const {state}=useHouseRuntime();
 return <div className="page"><div className="pagehead"><div><div className="eyebrow">Traceability</div><h1>Audit trail</h1></div><div className="right">Who changed what, when, why<br/>prototype entries</div></div><div className="grid"><section className="card" style={{gridColumn:"span 12"}}><div className="cardhead"><h3>Recent operational events</h3><span>immutable in production</span></div><div className="rows">{state.auditTrail.length?state.auditTrail.map(r=><div className="row" key={r.id}><div><b>{r.time} · {r.type}</b><p>{r.record}</p><div className="eyebrow" style={{marginTop:4}}>ACTOR · {r.actor}</div></div><span className="tag">{r.actor}</span></div>):<div className="empty-state">No operational events recorded yet.</div>}</div></section></div></div>
}
