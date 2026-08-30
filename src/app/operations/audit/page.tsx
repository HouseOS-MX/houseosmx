"use client";
import {useEffect,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import type {SystemAuditEntry} from "@/server/audit-ledger";

type Ledger={ok:true;revision:number;updatedAt:string|null;entries:SystemAuditEntry[]};
export default function AuditPage(){
 const {state}=useHouseRuntime();const [ledger,setLedger]=useState<Ledger|null>(null);const [failed,setFailed]=useState(false);
 useEffect(()=>{let active=true;const load=()=>fetch("/api/audit/ledger?limit=300",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error();return j as Ledger}).then(j=>{if(active){setLedger(j);setFailed(false)}}).catch(()=>{if(active)setFailed(true)});void load();const timer=setInterval(()=>void load(),30000);return()=>{active=false;clearInterval(timer)}},[]);
 return <div className="page"><div className="pagehead"><div><div className="eyebrow">Traceability · APPEND-ONLY SYSTEM LEDGER</div><h1>Audit trail</h1></div><div className="right">who → what → when → scope → revision<br/>{ledger?`ledger revision ${ledger.revision}`:failed?"ledger unavailable":"connecting"}</div></div><div className="grid">
  <section className="card" style={{gridColumn:"span 12"}}><div className="cardhead"><h3>Canonical system audit</h3><span>{ledger?`${ledger.entries.length} RECENT ENTRIES`:failed?"UNAVAILABLE":"CONNECTING"}</span></div><div className="rows">{ledger?.entries.length?ledger.entries.map(r=><div className="row" key={r.id}><div><b>{new Date(r.occurredAt).toLocaleString()} · {r.action}</b><p>{r.scope} · {r.target}{r.changedKeys.length?` · changed ${r.changedKeys.join(", ")}`:""}</p><div className="eyebrow" style={{marginTop:4}}>ACTOR · {r.actor} · SOURCE · {r.source}{r.beforeRevision!==null||r.afterRevision!==null?` · REV ${r.beforeRevision??"—"} → ${r.afterRevision??"—"}`:""}</div>{r.note&&<p>{r.note}</p>}</div><span className="tag">{r.actor}</span></div>):<div className="empty-state">{failed?"Canonical audit ledger is unavailable. House OS will not substitute fictional history.":"No canonical audit mutations recorded yet."}</div>}</div></section>
  <section className="card" style={{gridColumn:"span 12"}}><div className="cardhead"><h3>Operational narrative history</h3><span>House runtime records</span></div><div className="rows">{state.auditTrail.length?state.auditTrail.slice(0,100).map(r=><div className="row" key={r.id}><div><b>{r.time} · {r.type}</b><p>{r.record}</p><div className="eyebrow" style={{marginTop:4}}>ACTOR · {r.actor}{r.source?` · SOURCE · ${r.source}`:""}</div></div><span className="tag">{r.actor}</span></div>):<div className="empty-state">No production operational narrative events have been recorded yet.</div>}</div></section>
 </div></div>;
}
