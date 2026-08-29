"use client";
import { Card, Metric, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { fridayParty } from "@/config/properties/apapacho";
import { eventReadiness } from "@/domain/rules";

export default function EventsPage(){ const {state}=useHouseRuntime(); const readiness=eventReadiness(state.eventItems); return <div className="page">
  <PageHeader eyebrow="Event Engine / Friday" title="Event Command" right={`${fridayParty.start} · Rooftop`} />
  <div className="grid"><div className="kpis"><Metric label="Event state" value={readiness}/><Metric label="Phase" value="PREFLIGHT"/><Metric label="Occupancy" value="88%"/><Metric label="Noise limit" value="95 dB"/><Metric label="Lead" value="MOD"/></div>
  <Card title={fridayParty.name} meta={<Status state={readiness}/>}><p style={{fontSize:11,lineHeight:1.6}}>{fridayParty.objective}</p><div className="rows">{state.eventItems.map(i=><div className="row" key={i.id}><div><b>{i.title}</b><p>{i.ownerRole}{i.mitigation?` · ${i.mitigation}`:""}</p></div><Status state={i.state}/></div>)}</div></Card>
  <Card title="Operating Phases" meta="ENGINE"><div className="rows">{fridayParty.phases.map((p,i)=><div className="row" key={p}><div><b>{String(i+1).padStart(2,"0")} · {p}</b><p>Event work is generated from the event, not manually copied into role checklists.</p></div></div>)}</div></Card></div>
  </div> }
