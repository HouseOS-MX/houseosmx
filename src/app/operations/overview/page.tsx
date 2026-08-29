"use client";

import { useEffect, useState } from "react";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { DailyBriefingWeather } from "@/components/DailyBriefingWeather";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { apapacho } from "@/config/properties/apapacho";

type LivePms={ok:true;counts:{arrivals:number;departures:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseReservations:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number;dirtyUnits:number;vacantDirtyUnits:number;housekeepingAvailable:boolean}};

const roomLabel=(id:string)=>{const room=apapacho.rooms.find(x=>x.id===id);return room?`${id.replace("room-","Room ")} · ${room.name}`:id.replace("room-","Room ")};

export default function OverviewPage(){
 const {state}=useHouseRuntime();
 const sim=state.simulation;
 const [pms,setPms]=useState<LivePms|null>(null);
 const [pmsFailed,setPmsFailed]=useState(false);

 useEffect(()=>{
  const controller=new AbortController();
  fetch("/api/integrations/cloudbeds/today",{cache:"no-store",signal:controller.signal})
   .then(async r=>{const j=await r.json() as LivePms|{ok:false};if(!r.ok||!j.ok)throw new Error("pms");return j as LivePms})
   .then(data=>setPms(data))
   .catch((e:unknown)=>{if(e instanceof DOMException&&e.name==="AbortError")return;setPmsFailed(true)});
  return()=>controller.abort();
 },[]);

 const exceptions=Object.entries(state.rooms).filter(([,s])=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(s));
 const openIssues=exceptions.length;
 const sound=state.eventItems.find(x=>x.id==="sound")?.state||"AT_RISK";
 const currentClock=`${String(Math.floor(sim.minute/60)).padStart(2,"0")}:${String(sim.minute%60).padStart(2,"0")}`;
 const occupancyLabel=pms?`${pms.counts.occupancyPct}%`:pmsFailed?"PMS OFFLINE":"…";
 const healthLabel=pms?"Live house state":pmsFailed?"PMS connection unavailable":"Reading live house state";
 const healthText=pms?`${pms.counts.bookedUnits} booked accommodation units across ${pms.counts.availableUnits} available units. ${pms.counts.arrivals} arrivals and ${pms.counts.departures} departures are driving today’s operating demand.`:pmsFailed?"Cloudbeds could not be read. Live occupancy and guest movement are intentionally not replaced by simulated values.":"Connecting to Cloudbeds before presenting occupancy and guest movement.";
 const rhythm=[["11:00","Check-out","Guest departure deadline"],["11:20","Cleaning list released","Reception → cleaning"],["13:50","Bed / room inspection","Volunteer verification"],["14:00","Check-in + weekday bar","Guest arrival window begins"],[currentClock,"Evening operating window","Friday rooftop event active"],["23:00","Quiet hours","Noise-control handoff"]];
 const liveKpis:[string,string,string][]=[
  ["Occupancy",occupancyLabel,pms?`${pms.counts.bookedUnits} booked / ${pms.counts.availableUnits} available · LIVE`:"Cloudbeds"],
  ["Occupied now",pms?String(pms.counts.occupiedUnits):"…",pms?`${pms.counts.inHouseGuests} guests · LIVE`:"Cloudbeds"],
  ["Arrivals",pms?String(pms.counts.arrivals):"…",pms?`${pms.counts.pendingArrivalUnits} pending · LIVE`:"Cloudbeds"],
  ["Departures",pms?String(pms.counts.departures):"…",pms?`${pms.counts.pendingDepartureUnits} pending · LIVE`:"Cloudbeds"],
  ["Vacant dirty",pms?.counts.housekeepingAvailable?String(pms.counts.vacantDirtyUnits):"—",pms?.counts.housekeepingAvailable?"housekeeping · LIVE":"housekeeping unavailable"],
 ];

 return <div className="page overview311"><PageHeader eyebrow={`Saturday · live operations · simulation clock ${currentClock}`} title="House overview" right={<>Level 3.11 / live PMS truth + House OS execution<br/>simulation is isolated to training signals and never substitutes live occupancy</>}/><div className="grid">
 <section className="card dark house-state311"><div className="cardhead"><h3>House state</h3><span>{pms?"LIVE · CLOUDBEDS":pmsFailed?"PMS OFFLINE":"CONNECTING"}</span></div><div className="health311"><div className="dial311"/><div className="healthtext311"><h2>{healthLabel}</h2><p>{healthText}</p></div></div><div className="state-grid311"><div className="state-cell311"><div className="label">Available inventory</div><b>{pms?.counts.availableUnits??"—"}</b><span>{pms?"Cloudbeds accommodation units":"live PMS required"}</span></div><div className="state-cell311"><div className="label">Booked</div><b>{pms?.counts.bookedUnits??"—"}</b><span>{pms?`${occupancyLabel} · LIVE`:"not simulated"}</span></div><div className="state-cell311"><div className="label">Open House OS issues</div><b>{openIssues}</b><span>{openIssues?`${openIssues} active exceptions`:"no open exceptions"}</span></div></div></section>
 <Card title="Operating rhythm" meta="actual intake times" className="rhythm311"><div className="rhythm-line311">{rhythm.map(([time,title,desc],i)=><div className={`rhythm-item311 ${i===4?"active":""}`} key={`${time}-${title}`}><span className="time311">{time}</span><div><b>{title}</b><p>{desc}</p></div></div>)}</div></Card>
 <section className="kpi-strip311 live-kpis311">{liveKpis.map(([label,value,sub])=><div className="kpi311" key={label}><span className="label">{label}</span><b>{value}</b><em>{sub}</em></div>)}</section>
 <section className="card orange event311"><div className="eventday311">Friday / social rhythm</div><h2>Party with DJ / Band</h2><p>The intake identifies Friday as the management-led rooftop party. House OS treats the event as an operational state spanning bar, reception, cleaning, noise control and night handover.</p><div className="eventmeta311"><div><b>Location</b><span>4F rooftop</span></div><div><b>Owner</b><span>Management</span></div><div><b>Risk</b><span>Noise + bathrooms</span></div><div><b>Quiet</b><span>23:00</span></div></div></section>
 <Card title="Exceptions needing attention" meta="House OS operating truth" className="attention311"><div className="rows">{exceptions.length?exceptions.slice(0,6).map(([id,status])=><div className="row" key={id}><div><b>{roomLabel(id)}</b><p>{status.replaceAll("_"," ")} · downstream readiness affected.</p></div><Status state={status}/></div>):<div className="row"><div><b>No active exceptions</b><p>The house is operating inside standard.</p></div><Status state="READY"/></div>}<div className="row"><div><b>Friday Party sound path</b><p>Event readiness is shared with Event Command and Bar Dashboard.</p></div><Status state={sound}/></div></div></Card>
 <Card title="Recurring problem memory" meta="ranked in intake" className="recurrence311">{[["1","Wi‑Fi issues","Frequent guest complaint + repeated review theme","ACTIVE"],["2","Payment terminals","Front desk / revenue interruption risk","WATCH"],["3","Bar neon lights","Known high-maintenance point","OPEN"],["4","Instructions not followed","Reception + bar compliance problem","PATTERN"],["5","Bathroom cleanliness","Higher risk during parties / heavy rain","ACTIVE"]].map(([rank,title,sub,stateLabel])=><div className="problem311" key={rank}><span className="rank311">{rank}</span><div><b>{title}</b><div className="sub311">{sub}</div></div><span>{stateLabel}</span></div>)}</Card>
 <Card title="House map / rooms + high-maintenance areas" meta="House OS room state" className="floors311"><div className="floor-grid311">{[1,2,3].map(floor=><div className="floor311" key={floor}><div className="floor-head311"><b>Floor {floor}</b><span>{apapacho.rooms.filter(r=>r.floor===floor).length} rooms</span></div><div className="floor-rooms311">{apapacho.rooms.filter(r=>r.floor===floor).map(room=>{const status=state.rooms[room.id];return <div className={`floor-room311 ${String(status).toLowerCase().replaceAll("_","-")}`} key={room.id}><b>{room.id.replace("room-","").padStart(2,"0")}</b><span>{room.name}</span><small>{String(status).replaceAll("_"," ")}</small></div>})}</div></div>)}</div></Card>
 <Card title="Daily briefing — generated from house state" meta="live context + operating state" className="briefing311"><DailyBriefingWeather/><div className="brief-list311"><div className="brief-item311"><div className="label">Protect tonight</div><b>Quiet-hour transition</b><p>Party noise is a known recurring problem. Night guard must own the 23:00 transition, not merely observe it.</p></div><div className="brief-item311"><div className="label">Verify</div><b>3F bathroom cleanliness</b><p>Cleaning action is not enough. Evidence and post-clean verification are required after the failed check.</p></div><div className="brief-item311"><div className="label">Revenue continuity</div><b>Payment terminal backup</b><p>Terminal issues are the #2 recurring problem. Reception needs a confirmed alternative before peak check-ins.</p></div><div className="brief-item311"><div className="label">Guest experience</div><b>Wi‑Fi recovery communication</b><p>Wi‑Fi is both the #1 recurring issue and the most common recorded complaint.</p></div></div></Card>
 <Card title="House OS ownership loop" meta="outcome ≠ activity" className="ownership-card311"><div className="ownerloop311">{[["OWNER","one accountable person"],["OUTCOME","what must be true"],["EVIDENCE","proof, not assertion"],["VERIFY","standard met?"],["LEARN","pattern → system"]].map(([a,b])=><div className="loop311" key={a}><b>{a}</b><span>{b}</span></div>)}</div><div className="divider311"/><p className="policy"><strong>Prototype principle:</strong> a task can be physically attempted and still remain open. Dependencies, photos, visits, messages or partial completion do not close ownership until the required outcome is verified.</p></Card>
 </div></div>
}
