"use client";

import Link from "next/link";
import {useCallback,useEffect,useMemo,useState} from "react";
import {Card,PageHeader,Status} from "@/components/Primitives";

type QueueItem={id:string;kind:"TURNOVER"|"ARRIVAL_READY"|"RECONCILE";reservationID:string;guestName:string;roomID:string|null;roomName:string|null;units:number;priority:"SAME_DAY_ARRIVAL"|"STANDARD"|"UNASSIGNED";ownerFunction:"Cleaning"|"Front Desk";dueAt:string;outcome:string;evidence:string;nextGuest?:string;nextArrivalTime?:string|null};
type Queue={ok:true;property:{id:string;name:string};date:string;asOf:string;counts:{departures:number;arrivals:number;turnoverItems:number;arrivalReadinessItems:number;sameDayTurnarounds:number;unassignedDepartures:number;unassignedArrivals:number};turnover:QueueItem[];arrivalReadiness:QueueItem[];policy:{cloudbeds:string;houseOS:string;writeBoundary:string;inventoryBoundary:string}};

const label=(x:QueueItem)=>x.roomName||x.roomID||"Unassigned inventory";
const state=(x:QueueItem)=>x.priority==="UNASSIGNED"?"AT_RISK":x.priority==="SAME_DAY_ARRIVAL"?"WATCH":"READY";

export default function CloudbedsOperationsPage(){
  const [data,setData]=useState<Queue|null>(null);const [error,setError]=useState("");const [loading,setLoading]=useState(true);
  const load=useCallback(async()=>{setLoading(true);setError("");try{const r=await fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"});const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||`Cloudbeds operations failed (${r.status})`);setData(j)}catch(e){setError(e instanceof Error?e.message:"Cloudbeds operations failed")}finally{setLoading(false)}},[]);
  useEffect(()=>{void load()},[load]);
  const urgent=useMemo(()=>data?.turnover.filter(x=>x.priority!=="STANDARD")??[],[data]);
  return <div className="page"><PageHeader eyebrow="Cloudbeds → House OS / generated operating demand" title="Turnover + arrival readiness" right={<>read-only PMS integration<br/>departure → clean → inspect → release</>}/>
    {loading&&<section className="card"><div className="cardhead"><h3>Generating today’s operating queue</h3><span>live PMS</span></div><p className="policy">Reading departures, arrivals and assignments from Cloudbeds.</p></section>}
    {error&&<section className="card"><div className="cardhead"><h3>Queue unavailable</h3><span>live error</span></div><p className="policy">{error}</p><button className="btn" onClick={()=>void load()}>Retry</button></section>}
    {data&&<div className="grid">
      <section className="card dark"><div className="cardhead"><h3>Today’s generated demand</h3><span>{data.date} · as of {new Date(data.asOf).toLocaleTimeString()}</span></div><div className="state-grid311"><div className="state-cell311"><div className="label">Turnovers</div><b>{data.counts.turnoverItems}</b><span>from {data.counts.departures} departures</span></div><div className="state-cell311"><div className="label">Same-day turns</div><b>{data.counts.sameDayTurnarounds}</b><span>departure + arrival on same assigned unit</span></div><div className="state-cell311"><div className="label">Arrival checks</div><b>{data.counts.arrivalReadinessItems}</b><span>before Reception releases inventory</span></div></div></section>
      <section className="kpi-strip311"><div className="kpi311"><span className="label">Unassigned departures</span><b>{data.counts.unassignedDepartures}</b><em>reconcile before cleaning release</em></div><div className="kpi311"><span className="label">Unassigned arrivals</span><b>{data.counts.unassignedArrivals}</b><em>reconcile before promise</em></div><div className="kpi311"><span className="label">PMS source</span><b>LIVE</b><em>Cloudbeds</em></div></section>
      <Card title="Priority turnover queue" meta={`${urgent.length} same-day / reconciliation priorities`}><div className="rows">{urgent.length?urgent.map(x=><div className="row" key={x.id}><div><b>{label(x)} · {x.units} unit{x.units===1?"":"s"}</b><p>{x.guestName} departing · owner {x.ownerFunction} · due {x.dueAt}{x.nextGuest?` · next: ${x.nextGuest}${x.nextArrivalTime?` ${x.nextArrivalTime}`:""}`:""}</p><small>{x.outcome}</small></div><Status state={state(x)}/></div>):<div className="row"><div><b>No exceptional turnover priority</b><p>No unassigned or same-unit arrival pressure is visible in the current Cloudbeds snapshot.</p></div><Status state="READY"/></div>}</div></Card>
      <Card title="All departures → turnover" meta={`${data.turnover.length} generated outcomes`}><div className="rows">{data.turnover.map(x=><div className="row" key={x.id}><div><b>{label(x)} · {x.guestName}</b><p>{x.units} unit{x.units===1?"":"s"} · {x.ownerFunction} · due {x.dueAt} · evidence: {x.evidence}</p></div><Status state={state(x)}/></div>)}</div></Card>
      <Card title="All arrivals → readiness verification" meta={`${data.arrivalReadiness.length} generated outcomes`}><div className="rows">{data.arrivalReadiness.map(x=><div className="row" key={x.id}><div><b>{label(x)} · {x.guestName}</b><p>{x.units} unit{x.units===1?"":"s"} · {x.ownerFunction} · {x.dueAt} · {x.evidence}</p></div><Status state={state(x)}/></div>)}</div></Card>
      <section className="card"><div className="cardhead"><h3>Control boundary</h3><span>safe first automation layer</span></div><p className="policy"><b>{data.policy.cloudbeds}.</b> {data.policy.houseOS}. {data.policy.writeBoundary}</p><p className="policy">{data.policy.inventoryBoundary}</p><div className="actions"><button className="btn primary" onClick={()=>void load()}>Refresh queue</button><Link className="btn" href="/operations/cloudbeds">Cloudbeds live</Link><Link className="btn" href="/operations/overview">House overview</Link></div></section>
    </div>}
  </div>;
}
