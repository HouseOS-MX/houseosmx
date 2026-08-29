"use client";

import {useEffect,useMemo,useState} from "react";
import {Card,PageHeader,Status} from "@/components/Primitives";
import {DailyBriefingWeather} from "@/components/DailyBriefingWeather";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import {workRisk,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";

type HousekeepingUnit={roomID:string;roomName:string;roomTypeName:string|null;roomOccupied:boolean;roomCondition:string;roomBlocked:boolean;doNotDisturb:boolean;refusedService:boolean;vacantPickup:boolean};
type LivePms={ok:true;counts:{arrivals:number;departures:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseReservations:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number;dirtyUnits:number;vacantDirtyUnits:number;housekeepingAvailable:boolean};housekeeping:HousekeepingUnit[]};
const roomLabel=(id:string)=>{const room=apapacho.rooms.find(x=>x.id===id);return room?`${id.replace("room-","Room ")} · ${room.name}`:id.replace("room-","Room ")};
const legend=[
 ["occupied","Occupied","At least one mapped Cloudbeds accommodation unit is occupied."],
 ["dirty","Vacant dirty","Cloudbeds reports vacant inventory needing cleaning."],
 ["cleaning","Cleaning / in progress","House OS turnover work is actively in progress."],
 ["inspection-due","Inspection due","Cleaning submitted; verification remains open."],
 ["ready","Verified / clean","No mapped housekeeping blocker remains."],
 ["at-risk","At risk","A real readiness deadline is near, overdue, or rejected."],
 ["blocked","Blocked / hold","Cloudbeds or a verified House OS control marks inventory unavailable."],
 ["unmapped","Unmapped","House OS cannot deterministically map this inventory."],
] as const;

export default function OverviewPage(){
 const {state}=useHouseRuntime();
 const [pms,setPms]=useState<LivePms|null>(null);
 const [pmsFailed,setPmsFailed]=useState(false);
 const [workQueue,setWorkQueue]=useState<CloudbedsWorkQueue|null>(null);
 const sharedDate=workQueue?.date||state.operatingDate;
 const {work:workState,sync:workSync}=useCloudbedsWorkState(sharedDate);

 useEffect(()=>{
  let active=true;
  const load=()=>{
   fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const j=await r.json() as LivePms|{ok:false};if(!r.ok||!j.ok)throw new Error("pms");return j as LivePms}).then(data=>{if(active){setPms(data);setPmsFailed(false)}}).catch(()=>{if(active)setPmsFailed(true)});
   fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error("work");return j as CloudbedsWorkQueue}).then(data=>{if(active)setWorkQueue(data)}).catch(()=>{});
  };
  load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
 },[]);

 const manualExceptions=Object.entries(state.roomControls).filter(([,control])=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(control.status));
 const occupancyLabel=pms?`${pms.counts.occupancyPct}%`:pmsFailed?NOT_AVAILABLE_YET:"Connecting";
 const rhythm=[["11:00","Check-out","Guest departure deadline"],["11:20","Cleaning list released","Reception → cleaning"],["13:50","Bed / room inspection","Verification"],["14:00","Check-in","Guest arrival window begins"],["23:00","Quiet hours","Noise-control handoff"]];
 const liveKpis:[string,string,string][]=[
  ["Occupancy",occupancyLabel,pms?`${pms.counts.bookedUnits} booked / ${pms.counts.availableUnits} available · Cloudbeds`:"Cloudbeds PMS"],
  ["Occupied now",pms?String(pms.counts.occupiedUnits):NOT_AVAILABLE_YET,pms?`${pms.counts.inHouseGuests} guests · Cloudbeds`:"Cloudbeds PMS"],
  ["Arrivals",pms?String(pms.counts.arrivals):NOT_AVAILABLE_YET,pms?`${pms.counts.pendingArrivalUnits} pending · Cloudbeds`:"Cloudbeds PMS"],
  ["Departures",pms?String(pms.counts.departures):NOT_AVAILABLE_YET,pms?`${pms.counts.pendingDepartureUnits} pending · Cloudbeds`:"Cloudbeds PMS"],
  ["Vacant dirty",pms?.counts.housekeepingAvailable?String(pms.counts.vacantDirtyUnits):NOT_AVAILABLE_YET,pms?.counts.housekeepingAvailable?"Cloudbeds housekeeping":"housekeeping source unavailable"],
 ];

 const mapRows=useMemo(()=>apapacho.rooms.map(room=>{
  const candidates=(pms?.housekeeping??[]).filter(unit=>mapCloudbedsUnit(unit.roomID,unit.roomName).houseRoomId===room.id);
  const work=(workQueue?.turnover??[]).filter(item=>item.houseRoomId===room.id&&item.kind==="TURNOVER");
  const states=work.map(item=>({item,status:workState[item.id]?.status??"OPEN"}));
  const verifiedUnitIDs=new Set(states.filter(x=>x.status==="VERIFIED"&&x.item.roomID).map(x=>x.item.roomID as string));
  const effectiveDirty=candidates.filter(x=>!x.roomOccupied&&x.roomCondition==="dirty"&&!verifiedUnitIDs.has(x.roomID));
  let status:string|null=null;
  if(candidates.some(x=>x.roomBlocked))status="BLOCKED";
  else if(states.some(x=>x.status==="REJECTED"||["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(x.item,x.status))))status="AT_RISK";
  else if(states.some(x=>x.status==="SUBMITTED"))status="INSPECTION_DUE";
  else if(states.some(x=>x.status==="IN_PROGRESS"))status="CLEANING";
  else if(effectiveDirty.length)status="DIRTY";
  else if(candidates.some(x=>x.roomOccupied))status="OCCUPIED";
  else if(candidates.length)status="READY";
  return{room,candidates,states,status,effectiveDirty:effectiveDirty.length};
 }),[pms,workQueue,workState]);

 const mappedUnits=new Set((pms?.housekeeping??[]).filter(unit=>mapCloudbedsUnit(unit.roomID,unit.roomName).confidence!=="UNMAPPED").map(unit=>unit.roomID)).size;
 const unmappedUnits=(pms?.housekeeping.length??0)-mappedUnits;
 const atRiskTurnovers=(workQueue?.turnover??[]).filter(item=>item.kind==="TURNOVER"&&(workState[item.id]?.status??"OPEN")!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workState[item.id]?.status??"OPEN"))).length;
 const inspectionDue=(workQueue?.turnover??[]).filter(item=>(workState[item.id]?.status??"OPEN")==="SUBMITTED").length;
 const recurring=Object.entries(state.guestCases.reduce<Record<string,number>>((acc,item)=>{acc[item.category]=(acc[item.category]||0)+1;return acc},{})).sort((a,b)=>b[1]-a[1]);
 const recordedEventRisks=Object.entries(state.eventPreflight).filter(([,value])=>value!=="READY");

 return <div className="page overview311"><PageHeader eyebrow="Live operations · Cloudbeds + House OS" title="House overview" right={<>production operating truth only<br/>live PMS + shared readiness · auto-refresh 60s · {workSync.status}</>}/><div className="grid">
  <section className="card dark house-state311"><div className="cardhead"><h3>House state</h3><span>{pms?`LIVE · CLOUDBEDS · ${workSync.status}`:pmsFailed?"PMS OFFLINE":"CONNECTING"}</span></div><div className="health311"><div className="dial311"/><div className="healthtext311"><h2>{pms?"Live house state":pmsFailed?"Cloudbeds unavailable":"Reading live house state"}</h2><p>{pms?`${pms.counts.bookedUnits} booked accommodation units across ${pms.counts.availableUnits} available units. ${pms.counts.arrivals} arrivals and ${pms.counts.departures} departures are driving today’s work.`:"House OS will not substitute simulated occupancy or guest movement."}</p></div></div><div className="state-grid311"><div className="state-cell311"><div className="label">Available inventory</div><b>{pms?.counts.availableUnits??NOT_AVAILABLE_YET}</b><span>Cloudbeds</span></div><div className="state-cell311"><div className="label">Booked</div><b>{pms?.counts.bookedUnits??NOT_AVAILABLE_YET}</b><span>{pms?`${occupancyLabel} · Cloudbeds`:"Cloudbeds required"}</span></div><div className="state-cell311"><div className="label">Readiness risk</div><b>{workQueue?atRiskTurnovers:NOT_AVAILABLE_YET}</b><span>{workQueue?`${inspectionDue} awaiting verification · ${unmappedUnits} unmapped`:"live work queue required"}</span></div></div></section>

  <Card title="Operating rhythm" meta="house standard · not live completion" className="rhythm311"><div className="rhythm-line311">{rhythm.map(([time,title,desc])=><div className="rhythm-item311" key={`${time}-${title}`}><span className="time311">{time}</span><div><b>{title}</b><p>{desc}</p></div></div>)}</div></Card>
  <section className="kpi-strip311 live-kpis311">{liveKpis.map(([label,value,sub])=><div className="kpi311" key={label}><span className="label">{label}</span><b>{value}</b><em>{sub}</em></div>)}</section>

  <Card title="Exceptions needing attention" meta="recorded House OS + live readiness" className="attention311"><div className="rows">{manualExceptions.map(([id,control])=><div className="row" key={id}><div><b>{roomLabel(id)}</b><p>{control.reason} · recorded by {control.actor}.</p></div><Status state={control.status}/></div>)}{workQueue&&<div className="row"><div><b>Live housekeeping deadlines</b><p>{atRiskTurnovers} turnover units at risk or overdue · {inspectionDue} awaiting verification.</p></div><Status state={atRiskTurnovers?"AT_RISK":inspectionDue?"INSPECTION_DUE":"READY"}/></div>}{recordedEventRisks.map(([id,value])=><div className="row" key={id}><div><b>Event preflight · {id.replaceAll("_"," ")}</b><p>Recorded event readiness requires attention.</p></div><Status state={value}/></div>)}{!manualExceptions.length&&!recordedEventRisks.length&&!atRiskTurnovers&&!inspectionDue&&<div className="row"><div><b>No recorded exception requiring attention.</b><p>This means no exception is currently recorded; it is not a substitute for missing source data.</p></div></div>}</div></Card>

  <Card title="Recurring problem memory" meta="derived only from recorded guest cases" className="recurrence311">{recurring.length?recurring.slice(0,5).map(([title,count],index)=><div className="problem311" key={title}><span className="rank311">{index+1}</span><div><b>{title}</b><div className="sub311">{count} recorded guest case{count===1?"":"s"}</div></div><span>RECORDED</span></div>):<p className="policy">{NOT_AVAILABLE_YET}. No production problem pattern is shown until House OS has recorded cases or a validated external signal source.</p>}</Card>

  <section className="map-shell311"><Card title="House map / live housekeeping + readiness" meta={pms?.counts.housekeepingAvailable?`${mappedUnits}/${pms.housekeeping.length} Cloudbeds units exactly mapped · ${unmappedUnits} unresolved`:"Cloudbeds housekeeping required"} className="floors311"><div className="floor-grid311">{[1,2,3].map(floor=><div className="floor311" key={floor}><div className="floor-head311"><b>Floor {floor}</b><span>{apapacho.rooms.filter(r=>r.floor===floor).length} rooms</span></div><div className="floor-rooms311">{mapRows.filter(x=>x.room.floor===floor).map(({room,candidates,states,status,effectiveDirty})=>{const occupied=candidates.filter(x=>x.roomOccupied).length;const cleaning=states.filter(x=>x.status==="IN_PROGRESS").length;const inspection=states.filter(x=>x.status==="SUBMITTED").length;const verified=states.filter(x=>x.status==="VERIFIED").length;const cls=status?status.toLowerCase().replaceAll("_","-"):"unmapped";return <div className={`floor-room311 ${cls}`} key={room.id}><b>{room.id.replace("room-","").padStart(2,"0")}</b><span>{room.name}</span><small>{status?`${status} · ${candidates.length} units${occupied?` · ${occupied} occupied`:""}${effectiveDirty?` · ${effectiveDirty} dirty`:""}${cleaning?` · ${cleaning} cleaning`:""}${inspection?` · ${inspection} inspect`:""}${verified?` · ${verified} verified`:""}`:"NOT AVAILABLE / UNMAPPED"}</small></div>})}</div></div>)}</div></Card><aside className="card map-legend311"><div className="cardhead"><h3>Map legend</h3><span>status meaning</span></div><div className="legend-list311">{legend.map(([cls,label,desc])=><div className="legend-item311" key={cls}><i className={`legend-swatch311 ${cls}`}/><div><b>{label}</b><span>{desc}</span></div></div>)}</div><div className="divider311"/><p className="policy">Cloudbeds supplies occupancy, housekeeping condition and assignment. House OS overlays recorded cleaning and verification. House OS never guesses a physical mapping or room state.</p></aside></section>

  <Card title="Daily briefing — what management needs to know" meta="live context → priorities → action" className="briefing311"><DailyBriefingWeather/><div className="brief-list311"><div className="brief-item311"><div className="label">01 · House pressure</div><b>{pms?`${pms.counts.departures} departures → ${pms.counts.arrivals} arrivals`:NOT_AVAILABLE_YET}</b><p>{pms?`${pms.counts.pendingDepartureUnits} departure units remain pending. ${pms.counts.vacantDirtyUnits} units are vacant + dirty.`:"Cloudbeds is required before presenting guest movement."}</p></div><div className="brief-item311"><div className="label">02 · Deadline risk</div><b>{workQueue?`${atRiskTurnovers} turnover units need intervention`:NOT_AVAILABLE_YET}</b><p>{workQueue?`${inspectionDue} units are waiting for inspection.`:"Cloudbeds work queue required."}</p></div><div className="brief-item311"><div className="label">03 · Birthday in the House</div><b>{NOT_AVAILABLE_YET}</b><p>Will populate only after Cloudbeds guest date-of-birth fields are validated against today&apos;s arriving / in-house guests.</p></div><div className="brief-item311"><div className="label">04 · Data integrity</div><b>{pms?`${mappedUnits}/${pms.housekeeping.length} units mapped`:NOT_AVAILABLE_YET}</b><p>{pms&&unmappedUnits?`${unmappedUnits} Cloudbeds units still require mapping reconciliation; House OS will not guess their location.`:pms?"All current housekeeping units map deterministically.":"Cloudbeds housekeeping inventory required."}</p></div></div></Card>

  <Card title="House OS ownership loop" meta="house standard · outcome ≠ activity" className="ownership-card311"><div className="ownerloop311">{[["OWNER","one accountable person"],["OUTCOME","what must be true"],["VERIFY","standard met?"],["RELEASE","ready for next function"],["LEARN","pattern → system"]].map(([a,b])=><div className="loop311" key={a}><b>{a}</b><span>{b}</span></div>)}</div><div className="divider311"/><p className="policy"><strong>Operating principle:</strong> dependencies, messages or partial completion do not close ownership until the required outcome is verified.</p></Card>
 </div></div>;
}
