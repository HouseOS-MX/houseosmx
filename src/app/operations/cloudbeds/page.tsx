"use client";

import Link from "next/link";
import {useCallback,useEffect,useState} from "react";
import {Card,PageHeader,Status} from "@/components/Primitives";

type Stay={reservationID:string;guestName:string;roomID:string|null;roomName:string|null;status:string;checkIn:string|null;checkOut:string|null;estimatedArrivalTime:string|null};
type Room={roomID:string;roomName:string;roomTypeID:string|null;roomTypeName:string|null;isVirtual:boolean;dormRoomName:string|null};
type Snapshot={ok:true;property:{id:string;name:string};date:string;asOf:string;counts:{arrivals:number;departures:number;inHouseGuests:number;configuredBedCapacity:number;liveRoomUnits:number;occupancyPct:number};arrivals:Stay[];departures:Stay[];inHouse:Stay[];rooms:Room[]};

const roomLabel=(s:Stay)=>s.roomName||s.roomID||"Unassigned";
const statusState=(status:string)=>status==="checked_in"?"READY":status==="confirmed"?"WATCH":status==="checked_out"?"DONE":"OPEN";

export default function CloudbedsPage(){
  const [data,setData]=useState<Snapshot|null>(null);const [error,setError]=useState("");const [loading,setLoading]=useState(true);
  const load=useCallback(async()=>{setLoading(true);setError("");try{const r=await fetch("/api/integrations/cloudbeds/today",{cache:"no-store"});const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||`Cloudbeds request failed (${r.status})`);setData(j)}catch(e){setError(e instanceof Error?e.message:"Cloudbeds request failed")}finally{setLoading(false)}},[]);
  useEffect(()=>{void load()},[load]);
  return <div className="page"><PageHeader eyebrow="Live PMS / read-only operational truth" title="Cloudbeds live" right={<>Apapacho · production connection<br/>arrivals + departures + in-house + inventory</>}/>
    {loading&&<section className="card"><div className="cardhead"><h3>Loading Cloudbeds</h3><span>live</span></div><p className="policy">Reading today’s property state from Cloudbeds.</p></section>}
    {error&&<section className="card"><div className="cardhead"><h3>Cloudbeds unavailable</h3><span>live error</span></div><p className="policy">{error}</p><button className="btn" onClick={()=>void load()}>Retry</button></section>}
    {data&&<div className="grid">
      <section className="card dark"><div className="cardhead"><h3>{data.property.name}</h3><span>as of {new Date(data.asOf).toLocaleTimeString()}</span></div><div className="state-grid311"><div className="state-cell311"><div className="label">Occupancy</div><b>{data.counts.occupancyPct}%</b><span>{data.counts.inHouseGuests} guests / {data.counts.configuredBedCapacity} beds</span></div><div className="state-cell311"><div className="label">Arrivals today</div><b>{data.counts.arrivals}</b><span>Cloudbeds reservations</span></div><div className="state-cell311"><div className="label">Departures today</div><b>{data.counts.departures}</b><span>Cloudbeds reservations</span></div></div></section>
      <section className="kpi-strip311"><div className="kpi311"><span className="label">In house</span><b>{data.counts.inHouseGuests}</b><em>LIVE</em></div><div className="kpi311"><span className="label">Inventory mapped</span><b>{data.counts.liveRoomUnits}</b><em>Cloudbeds physical units</em></div><div className="kpi311"><span className="label">Configured beds</span><b>{data.counts.configuredBedCapacity}</b><em>House OS capacity</em></div><div className="kpi311"><span className="label">PMS date</span><b>{data.date.slice(5)}</b><em>CDMX</em></div></section>
      <Card title="Today’s arrivals" meta={`${data.arrivals.length} reservations · live`}><div className="rows">{data.arrivals.length?data.arrivals.map(s=><div className="row" key={`a-${s.reservationID}`}><div><b>{s.guestName}</b><p>{roomLabel(s)} · {s.checkIn||data.date}{s.estimatedArrivalTime?` · ETA ${s.estimatedArrivalTime}`:""}</p></div><Status state={statusState(s.status)}/></div>):<div className="row"><div><b>No arrivals returned</b><p>Cloudbeds has no matching arrival reservations for today.</p></div><Status state="READY"/></div>}</div></Card>
      <Card title="Today’s departures" meta={`${data.departures.length} reservations · live`}><div className="rows">{data.departures.length?data.departures.map(s=><div className="row" key={`d-${s.reservationID}`}><div><b>{s.guestName}</b><p>{roomLabel(s)} · checkout {s.checkOut||data.date}</p></div><Status state={statusState(s.status)}/></div>):<div className="row"><div><b>No departures returned</b><p>Cloudbeds has no matching departure reservations for today.</p></div><Status state="READY"/></div>}</div></Card>
      <Card title="Currently in house" meta={`${data.inHouse.length} guests · live`}><div className="rows">{data.inHouse.length?data.inHouse.slice(0,30).map((s,i)=><div className="row" key={`i-${s.reservationID}-${i}`}><div><b>{s.guestName}</b><p>{roomLabel(s)} · {s.checkIn||"stay active"} → {s.checkOut||"departure pending"}</p></div><Status state="READY"/></div>):<div className="row"><div><b>No in-house guests returned</b><p>Check Cloudbeds status mapping if this is unexpected.</p></div><Status state="WATCH"/></div>}</div></Card>
      <Card title="Cloudbeds inventory mapping" meta={`${data.rooms.length} physical units returned`}><div className="rows">{data.rooms.slice(0,30).map(r=><div className="row" key={r.roomID}><div><b>{r.roomName}</b><p>{r.roomTypeName||"Room type"} · ID {r.roomID}</p></div><Status state="READY"/></div>)}</div>{data.rooms.length>30&&<p className="policy">Showing first 30 of {data.rooms.length} physical room/bed units.</p>}</Card>
      <section className="card"><div className="cardhead"><h3>Integration boundary</h3><span>read-only foundation</span></div><p className="policy"><b>Cloudbeds is the PMS source of truth for guest movement and occupancy.</b> House OS remains the source of truth for operational ownership, exceptions, verification, standards and handovers. This integration currently reads Cloudbeds; it does not change reservations or guest records.</p><div className="actions"><button className="btn primary" onClick={()=>void load()}>Refresh live data</button><Link className="btn" href="/operations/overview">Back to House overview</Link></div></section>
    </div>}
  </div>;
}
