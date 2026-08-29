"use client";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import type { SimulationScenario } from "@/domain/types";

const clock=(minute:number)=>`${String(Math.floor(minute/60)).padStart(2,"0")}:${String(minute%60).padStart(2,"0")}`;
const scenarios: Array<[SimulationScenario,string,string]> = [
  ["NORMAL","Normal Friday","Expected pressure + recurring failures"],
  ["STRESS","Stress test","Water pressure + staffing disruption + event risk"],
  ["RECOVERY","Strong execution","Earlier verification + faster recovery"],
];

export default function SimulationPage(){
  const {state,reset,advanceSimulation,setScenario,setSimulationPlaying}=useHouseRuntime();
  const sim=state.simulation;
  const open=state.tasks.filter(t=>t.status!=="VERIFIED").length;
  const exceptions=Object.values(state.rooms).filter(x=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(x)).length;
  const ready=Object.values(state.rooms).filter(x=>x==="READY").length;
  const health=Math.max(35,100-exceptions*9-state.eventItems.filter(x=>x.state!=="READY").length*8-(sim.scenario==="STRESS"?12:0));
  const nextTrigger=()=>{const triggers=[11*60,11*60+20,13*60+50,14*60,17*60+30,19*60,23*60];const next=triggers.find(x=>x>sim.minute);advanceSimulation(next?next-sim.minute:15)};
  return <div className="page"><PageHeader eyebrow="Level 3.11 / operational simulator" title="Simulation deck" right={<button className="btn" onClick={reset}>Reset simulation</button>}/>
    <div className="scenario-row">{scenarios.map(([key,title,desc])=><button key={key} className={`scenario ${sim.scenario===key?"active":""}`} onClick={()=>setScenario(key)}><b>{title}</b><span>{desc}</span></button>)}</div>
    <div className="grid">
      <Card title="Simulation clock" meta={sim.playing?"PLAYING":"PAUSED"} className="dark"><div style={{font:"54px/1 var(--mono)",letterSpacing:"-.07em",margin:"8px 0"}}>{clock(sim.minute)}</div><div className="buttonrow"><button className="btn" onClick={()=>advanceSimulation(15)}>+15 min</button><button className="btn" onClick={()=>advanceSimulation(60)}>+60 min</button><button className="btn" onClick={nextTrigger}>Next trigger</button><button className="btn primary" onClick={()=>setSimulationPlaying(!sim.playing)}>{sim.playing?"Pause":"Play"}</button></div></Card>
      <Card title="House vitals" meta="calculated state"><div className="statlist"><div className="stat"><b>{health}</b><span>house health</span></div><div className="stat"><b>{sim.occupiedBeds}</b><span>occupied beds · {Math.round(sim.occupiedBeds/122*100)}%</span></div><div className="stat"><b>{ready}</b><span>rooms ready</span></div><div className="stat"><b>{exceptions}</b><span>open exceptions</span></div></div></Card>
      <Card title="Operational flow" meta="dependency chain"><div className="rows">{[["11:00","CHECKOUT"],["11:20","CLEANING"],["13:50","VERIFY"],["14:00","CHECK-IN"],["19:00","EVENT"],["23:00","QUIET"]].map(([time,label])=><div className="row" key={label}><div><b>{label}</b><p>{time} checkpoint</p></div><Status state={sim.minute>=Number(time.split(":")[0])*60+Number(time.split(":")[1])?"READY":"OPEN"}/></div>)}</div></Card>
      <Card title="Live exception queue" meta="owner → outcome → consequence"><div className="rows">{exceptions===0?<div className="row"><div><b>No active room exceptions</b><p>The system is watching the next operating checkpoint.</p></div></div>:Object.entries(state.rooms).filter(([,x])=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(x)).slice(0,6).map(([id,status])=><div className="row" key={id}><div><b>{id.replace("room-","Room ")}</b><p>{status.replaceAll("_"," ")} · downstream readiness affected</p></div><Status state={status}/></div>)}</div></Card>
      <Card title="Event readiness" meta="propagated from simulation"><div className="rows">{state.eventItems.map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.mitigation||"No mitigation required"}</p></div><Status state={item.state}/></div>)}</div></Card>
      <Card title="Capacity" meta="workload vs available"><div className="statlist"><div className="stat"><b>{sim.cleaningRequiredHours.toFixed(1)}h</b><span>required</span></div><div className="stat"><b>{sim.cleaningAvailableHours.toFixed(1)}h</b><span>available</span></div><div className="stat"><b>{(sim.cleaningAvailableHours-sim.cleaningRequiredHours).toFixed(1)}h</b><span>buffer</span></div><div className="stat"><b>{open}</b><span>open outcomes</span></div></div></Card>
    </div></div>
}
