"use client";
import {pollVisibleJson} from '@/lib/poll-visible-source';
import {useEffect,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import type {IntegrationHealthRow} from "@/server/integration-health";

type Health={ok:true;asOf:string;rows:IntegrationHealthRow[];summary:{live:number;partial:number;unavailable:number}};
const age=(iso:string|null)=>iso?new Date(iso).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"}):"—";
export default function IntegrationsPage(){
 const [health,setHealth]=useState<Health|null>(null);
 const [error,setError]=useState("");
 useEffect(()=>pollVisibleJson<Health>(
   '/api/integrations/health',60_000,'Integration health unavailable',setHealth,setError
 ),[]);
 return <div className="page"><PageHeader eyebrow="System memory · integration health" title="Integration health" right={<>source → freshness → latency → last success<br/>technical truth only · refresh 60s</>}/><div className="grid">{error&&<section className="card"><div className="cardhead"><h3>Health check unavailable</h3><span>NO SUBSTITUTE STATUS</span></div><p className="policy">{error}</p></section>}<section className="card ops-hero"><div><div className="label">Live</div><div className="metric">{health?.summary.live??"—"}</div></div><div><div className="label">Partial / stale</div><div className="metric">{health?.summary.partial??"—"}</div></div><div><div className="label">Unavailable</div><div className="metric">{health?.summary.unavailable??"—"}</div></div><div><div className="label">Last full check</div><div className="metric" style={{fontSize:18}}>{health?age(health.asOf):"—"}</div></div></section><section className="card"><div className="cardhead"><h3>Connected systems</h3><span>{health?.rows.length??0} SOURCES</span></div><div className="rows">{health?.rows.map(row=><div className="row" key={row.key}><div><b>{row.label}</b><p>{row.message}</p><small>LAST SUCCESS · {age(row.lastSuccess)} · SERVICE DATE · {row.serviceDate||"N/A"} · LATENCY · {row.latencyMs==null?"N/A":`${row.latencyMs} ms`}</small></div><span className={`tag ${row.status==="LIVE"?"":row.status==="UNAVAILABLE"?"bad":"warn"}`}>{row.status}</span></div>)||<div className="empty-state">Reading integrations…</div>}</div></section><section className="card"><div className="cardhead"><h3>Health policy</h3><span>HOUSE OS TRUTH STANDARD</span></div><p className="policy">LIVE means the source responded within its expected freshness window. STALE means the last successful value is older than the source freshness policy. PARTIAL means the source responded but some required capability is missing. UNAVAILABLE means House OS cannot currently establish truth from that source.</p></section></div></div>}
