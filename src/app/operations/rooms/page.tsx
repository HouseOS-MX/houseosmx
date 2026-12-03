"use client";
import {commissioningUnconfirmedUnitIds} from "@/domain/commissioning-room-move";
import {scheduleTouchesDate,scheduleActiveAt,scheduleHoursOnDate,scheduleTimeLabel} from "@/domain/schedule-roster";

import Link from "next/link";
import {Fragment,useEffect,useMemo,useState} from "react";
import {Card,PageHeader,Status} from "@/components/Primitives";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {physicalOccupancyState,physicalUnitAxes} from "@/domain/room-physical-state";
import {mexicoCityMinuteNow,workLocation,workRisk,workTitle,type CloudbedsWorkItem,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {useTurnoverTrainingClock} from '@/lib/use-turnover-training-clock';
import {trainingContextForQueue,trainingTurnoverLabel} from '@/domain/turnover-training';
import {overviewRoomMap} from '@/domain/overview-room-map';
import {turnoverUnitReadiness} from '@/domain/turnover-unit-map';

type HousekeepingUnit={roomID:string;roomName:string;roomTypeID:string|null;roomTypeName:string|null;roomOccupied:boolean;roomCondition:string;roomBlocked:boolean;doNotDisturb:boolean;refusedService:boolean;vacantPickup:boolean;occupancyState?:"OCCUPIED"|"VACANT"|"INCOMPLETE"};
type LivePms={ok:true;property:{id:string;name:string};date:string;asOf:string;counts:{arrivals:number;departures:number;arrivalUnits:number;pendingArrivalUnits:number;departureUnits:number;pendingDepartureUnits:number;inHouseReservations:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number;housekeepingAvailable:boolean;dirtyUnits:number;vacantDirtyUnits:number};housekeeping:HousekeepingUnit[]};
type LiveRoomStatus="READY"|"OCCUPIED"|"DIRTY"|"CLEANING"|"INSPECTION_DUE"|"AT_RISK"|"BLOCKED"|"N_A"|"UNCONFIRMED";

const timeToMinute=(value:string)=>{const m=value.match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])*60+Number(m[2]):null};
const formatClock=(minute:number)=>`${String(Math.floor(minute/60)).padStart(2,"0")}:${String(minute%60).padStart(2,"0")}`;
const bedClass=(status:LiveRoomStatus)=>status==="READY"?"ready":status==="CLEANING"?"clean":status==="INSPECTION_DUE"?"turn":status==="OCCUPIED"?"stay":status==="N_A"?"":"risk";
const statusLabel=(status:LiveRoomStatus)=>status==="N_A"?"N/A":status.replaceAll("_"," ");

export default function RoomsPage(){
  const {state}=useHouseRuntime();
  const trainingNow=useTurnoverTrainingClock();
  const [pms,setPms]=useState<LivePms|null>(null);
  const [workQueue,setWorkQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [pmsFailed,setPmsFailed]=useState(false);
  const [workFailed,setWorkFailed]=useState(false);
  const [filter,setFilter]=useState<"all"|"turnover"|"risk"|"ready">("all");

  useEffect(()=>{
    let active=true;
    const load=()=>{
      fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const j=await r.json() as LivePms|{ok:false};if(!r.ok||!j.ok)throw new Error("Cloudbeds PMS unavailable");return j as LivePms}).then(data=>{if(active){setPms(data);setPmsFailed(false)}}).catch(()=>{if(active){setPms(null);setPmsFailed(true)}});
      fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async r=>{const j=await r.json() as CloudbedsWorkQueue|{ok:false};if(!r.ok||!j.ok)throw new Error("Cloudbeds work feed unavailable");return j as CloudbedsWorkQueue}).then(data=>{if(active){setWorkQueue(data);setWorkFailed(false)}}).catch(()=>{if(active){setWorkQueue(null);setWorkFailed(true)}});
    };
    load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
  },[]);

  const sharedDate=workQueue?.date||pms?.date||state.operatingDate;
  const {work:workState,sync:workSync}=useCloudbedsWorkState(sharedDate);
  const blockedUnitIDs=useMemo(()=>new Set([...openBedBlockUnitIds(state.guestCases),...(workQueue?.physicalBlocks?.status==='CURRENT'?workQueue.physicalBlocks.unitIds:workQueue?.physicalBlocks?.status==='UNAVAILABLE'?workQueue.turnover.flatMap(item=>item.roomID?[item.roomID]:[]):[])]),[state.guestCases,workQueue]);
  const unconfirmed=commissioningUnconfirmedUnitIds(state.guestCases,workQueue?.turnover||[],workState,sharedDate);
  const nowMinute=mexicoCityMinuteNow();
  const rosterDate=pms?.date||workQueue?.date||state.operatingDate;
  const todayRoster=state.publishedRoster?.assignments.filter(a=>scheduleTouchesDate(a,rosterDate))??[];
  const activeNow=(a:(typeof todayRoster)[number])=>scheduleActiveAt(a,rosterDate,nowMinute);
  const activeBy=(fn:string)=>todayRoster.filter(a=>a.function===fn&&activeNow(a)).length;
  const scheduledHours=(fn:string)=>todayRoster.filter(a=>a.function===fn).reduce((sum,a)=>sum+scheduleHoursOnDate(a,rosterDate),0);

  const turnoverItems=workQueue?.turnover??[];
  const arrivalItems=workQueue?.arrivalReadiness??[];
  const workStatus=(item:CloudbedsWorkItem)=>workState[item.id]?.status??"OPEN";
  const pendingTurnovers=turnoverItems.filter(item=>workStatus(item)!=="VERIFIED");
  const inspectionDue=turnoverItems.filter(item=>workStatus(item)==="SUBMITTED"&&trainingTurnoverLabel(item,workState[item.id],trainingContextForQueue(workQueue),new Date(trainingNow),Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)))!=='TURNOVER'||trainingTurnoverLabel(item,workState[item.id]||{status:'OPEN',evidence:[]},trainingContextForQueue(workQueue),new Date(trainingNow),Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)))==='AWAITING_INSPECTION').length;
  const cleaningNow=turnoverItems.filter(item=>workStatus(item)==="IN_PROGRESS").length;
  const verifiedTurnovers=turnoverItems.filter(item=>workStatus(item)==="VERIFIED"&&(!item.roomID||!blockedUnitIDs.has(item.roomID))).length;
  const atRiskTurnovers=turnoverItems.filter(item=>workStatus(item)!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workStatus(item)))).length;

  const readinessQueue=workSync.status==='SYNCED'&&workQueue?.date===state.operatingDate&&workQueue?.date===pms?.date?workQueue:null;
  const mapRows=overviewRoomMap(pms,turnoverItems,workState,state.roomControls,blockedUnitIDs,{houseHoldsUnavailable:workQueue?.physicalBlocks?.status==='UNAVAILABLE',verifiedOnly:true,readinessAvailable:Boolean(readinessQueue),unconfirmedUnitIds:unconfirmed,training:trainingContextForQueue(readinessQueue),trainingUnavailableWorkIds:new Set(workQueue?.turnoverGovernance?.issues.map(issue=>issue.workId)||[]),now:trainingNow});
  const roomRows=useMemo(()=>apapacho.rooms.map(room=>{
    const units=(pms?.housekeeping??[]).filter(unit=>mapCloudbedsUnit(unit.roomID,unit.roomName).houseRoomId===room.id);
    const roomWork=turnoverItems.filter(item=>item.houseRoomId===room.id&&item.kind==="TURNOVER");
    const states=roomWork.map(item=>({item,status:workState[item.id]?.status??"OPEN"}));
    const verifiedUnitIDs=new Set(states.filter(x=>x.status==="VERIFIED"&&x.item.roomID&&!blockedUnitIDs.has(x.item.roomID)).map(x=>x.item.roomID as string));
    const effectiveDirty=units.filter(unit=>physicalOccupancyState(unit)==="VACANT"&&unit.roomCondition==="dirty"&&!verifiedUnitIDs.has(unit.roomID));
    let status:LiveRoomStatus="N_A";
    if(pms?.counts.housekeepingAvailable){
      if(units.some(unit=>blockedUnitIDs.has(unit.roomID)||unit.roomBlocked))status="BLOCKED";
      else if(states.some(x=>x.status==="REJECTED"||["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(x.item,x.status))))status="AT_RISK";
      else if(states.some(x=>x.status==="SUBMITTED"))status="INSPECTION_DUE";
      else if(states.some(x=>x.status==="IN_PROGRESS"))status="CLEANING";
      else if(effectiveDirty.length)status="DIRTY";
      else if(units.some(unit=>physicalOccupancyState(unit)==="INCOMPLETE"))status="AT_RISK";
      else if(units.some(unit=>physicalOccupancyState(unit)==="OCCUPIED"))status="OCCUPIED";
      else if(units.some(unit=>unconfirmed.has(unit.roomID)))status="UNCONFIRMED";
      else if(units.length)status="READY";
    }
    const mapped=mapRows.find(row=>row.room.id===room.id);
    if(workQueue?.turnoverTraining)status=mapped?.status==='OCCUPIED'?'OCCUPIED':mapped?.status==='BLOCKED'?'BLOCKED':mapped?.readiness==='UNKNOWN'?'N_A':mapped?.status==='TURNOVER_DUE'?'DIRTY':mapped?.status==='UNKNOWN'?'N_A':mapped?.status==='VACANT'?'UNCONFIRMED':mapped?.status as LiveRoomStatus||'N_A';
    return{room,units,work:roomWork,states,status,effectiveDirty,readinessLabel:mapped?.readinessLabel};
  }),[pms,turnoverItems,workState,blockedUnitIDs,unconfirmed,trainingNow,workQueue,state.roomControls,workSync.status,state.operatingDate]);

  const visibleRooms=roomRows.filter(row=>{
    if(filter==="all")return true;
    if(filter==="turnover")return row.work.length>0;
    if(filter==="ready")return row.status==="READY";
    return ["DIRTY","AT_RISK","BLOCKED","INSPECTION_DUE"].includes(row.status);
  });
  const readyRooms=pms?.counts.housekeepingAvailable?roomRows.filter(row=>row.status==="READY").length:null;
  const mappedUnits=pms?.counts.housekeepingAvailable?new Set(pms.housekeeping.filter(unit=>mapCloudbedsUnit(unit.roomID,unit.roomName).confidence!=="UNMAPPED").map(unit=>unit.roomID)).size:null;
  const unmappedUnits=pms?.counts.housekeepingAvailable?pms.housekeeping.length-(mappedUnits??0):null;
  const missingTruth=[
    !pms?"Cloudbeds live PMS":"",
    pms&&!pms.counts.housekeepingAvailable?"Cloudbeds housekeeping status":"",
    !workQueue?"Cloudbeds-generated turnover/readiness queue":"",
    "Measured cleaning minutes required",
    "Productive cleaning capacity / capacity gap",
    !state.publishedRoster?"Published staff roster":"",
  ].filter(Boolean);

  const liveWork=[...pendingTurnovers].sort((a,b)=>{
    const riskRank=(item:CloudbedsWorkItem)=>({OVERDUE:0,CRITICAL:1,AT_RISK:2,ATTENTION:3,ON_TRACK:4,NO_DEADLINE:5}[workRisk(item,workStatus(item))]);
    return riskRank(a)-riskRank(b);
  }).slice(0,12);

  const conditions=[
    {name:"Vacant dirty inventory exists",value:pms?.counts.housekeepingAvailable?pms.counts.vacantDirtyUnits:null,detail:"Housekeeping can work this inventory now."},
    {name:"Pending arrival units remain",value:pms?pms.counts.pendingArrivalUnits:null,detail:"Reception readiness remains active until Cloudbeds check-in."},
    {name:"Independent inspections are due",value:workQueue?inspectionDue:null,detail:"Submitted cleaning cannot release inventory until verified."},
    {name:"Wrong-bed physical units blocked",value:blockedUnitIDs.size,detail:"Front Desk must reconcile physical bed assignment with Cloudbeds before these units can be trusted as READY."},
    {name:"Cloudbeds mapping needs reconciliation",value:pms?.counts.housekeepingAvailable?unmappedUnits:null,detail:"House OS will not guess physical room location."},
  ];

  return <div className="page">
    <PageHeader eyebrow="Living house · live operating truth" title="The living house" right={<>Cloudbeds PMS + shared House OS work<br/>no simulated PMS values · auto-refresh 60s · {workSync.status}</>}/>

    <div className="l35-hero">
      <section className="card dark l35-state">
        <div className="eyebrow">Current house state / {pms?.date||workQueue?.date||"N/A"}</div>
        <h2>{pms?"The house is reading live Cloudbeds state.":pmsFailed?"Cloudbeds live state is unavailable.":"Connecting to Cloudbeds."}</h2>
        <p>{pms?`${pms.counts.bookedUnits} booked accommodation units across ${pms.counts.availableUnits} available Cloudbeds units. House OS overlays cleaning, verification and physical-bed discrepancy state without replacing missing fields with estimates.`:"House OS will show N/A anywhere authoritative live data is not available."}</p>
        <div className="l35-state-line">
          <span className="state-chip live">{formatClock(nowMinute)} · CDMX LIVE</span>
          <span className="state-chip">{pms?`${pms.counts.availableUnits} CLOUDBEDS UNITS`:"N/A UNITS"}</span>
          <span className="state-chip">{workQueue?`${workQueue.counts.turnoverItems} TURNOVERS`:"N/A TURNOVERS"}</span>
          <span className="state-chip">{blockedUnitIDs.size?`${blockedUnitIDs.size} BED BLOCK${blockedUnitIDs.size===1?"":"S"}`:"BED ASSIGNMENTS CLEAR"}</span>
          <span className="state-chip">{state.publishedRoster?"ROSTER PUBLISHED":"ROSTER N/A"}</span>
          <span className="state-chip">{missingTruth.length} DATA GAP{missingTruth.length===1?"":"S"}</span>
        </div>
        <div className="l35-actions"><Link className="btn primary" href="/operations/housekeeping">Open Housekeeping</Link><Link className="btn" href="/app">Open Front Desk</Link><Link className="btn" href="/operations/cloudbeds">Cloudbeds live</Link><Link className="btn" href="/tools/schedule">Open roster</Link></div>
      </section>

      <section className="card"><div className="cardhead"><h3>Operating demand</h3><span>LIVE / N/A only</span></div><div className="l35-summary">
        <div className="stat"><b>{pms?`${pms.counts.occupancyPct}%`:"N/A"}</b><span>occupancy</span></div>
        <div className="stat"><b>{workQueue?workQueue.counts.turnoverItems:"N/A"}</b><span>turnover units</span></div>
        <div className="stat"><b>{pms?.counts.housekeepingAvailable?pms.counts.vacantDirtyUnits:"N/A"}</b><span>vacant dirty</span></div>
        <div className="stat"><b>{blockedUnitIDs.size}</b><span>bed blocks</span></div>
        <div className="stat wide"><b>{readyRooms===null?"N/A":`${readyRooms} / ${apapacho.rooms.length}`}</b><span>logical rooms ready</span></div>
      </div></section>
    </div>

    {(pmsFailed||workFailed)&&<section className="card" style={{marginBottom:12}}><div className="cardhead"><h3>Live source warning</h3><span>NO FALLBACK DATA</span></div><p className="policy">{pmsFailed?"Cloudbeds PMS could not be read. ":""}{workFailed?"The live work-generation endpoint could not be read. ":""}Affected fields remain N/A instead of falling back to the old simulation.</p></section>}

    <div className="living-grid">
      <Card title="Live work spine" meta={workQueue?`${pendingTurnovers.length} turnover outcomes still open · ${arrivalItems.length} active arrival-readiness outcomes`:"N/A · Cloudbeds work feed required"} className="plan-card">
        <div className="plan-toolbar"><div className="plan-status">{workQueue?`${cleaningNow} cleaning · ${inspectionDue} inspection · ${verifiedTurnovers} verified · ${atRiskTurnovers} at risk · ${blockedUnitIDs.size} bed blocked`:"N/A"}</div><Link className="btn" href="/operations/housekeeping">Open route</Link></div>
        <div className="plan-groups"><div className="plan-group"><div className="plan-group-head"><b>Turnover priority</b><span>Cloudbeds demand → House OS state</span></div>{workQueue?liveWork.length?liveWork.map(item=>{const status=workStatus(item),risk=workRisk(item,status);const blocked=Boolean(item.roomID&&blockedUnitIDs.has(item.roomID));return <div className="plan-item" key={item.id}><span className="ptime">{item.dueAt||"N/A"}</span><div><b>{workTitle(item)}</b><p>{workLocation(item)} · {item.nextGuest?`next ${item.nextGuest}`:"next guest N/A"}</p></div><span className="source">{blocked?"BLOCKED · BED DISCREPANCY":`${status.replaceAll("_"," ")} · ${risk.replaceAll("_"," ")}`}</span></div>}):<div className="plan-item"><span className="ptime">—</span><div><b>No open turnover work</b><p>All generated turnover outcomes are currently verified or no turnover demand exists.</p></div><span className="source">LIVE</span></div>:<div className="plan-item"><span className="ptime">N/A</span><div><b>Live turnover queue unavailable</b><p>House OS is not substituting a base or simulated work plan.</p></div><span className="source">N/A</span></div>}</div></div>
      </Card>

      <Card title="Conditional work engine" meta="only conditions backed by current live sources" className="rules-card"><div className="rule-stack">{conditions.map(condition=><div className={`rule ${condition.value!==null&&condition.value>0?"active":""}`} key={condition.name}><div className="if">If</div><div className="rule-head"><b>{condition.name}</b><span>{condition.value===null?"N/A":condition.value>0?`ACTIVE · ${condition.value}`:"CLEAR"}</span></div><p>{condition.detail}</p></div>)}</div></Card>

      <Card title="Staff capacity" meta="published roster truth; no simulated productivity model" className="capacity-card">
        <div className="capacity-top"><div className="stat"><b>N/A</b><span>cleaning hours required</span></div><div className="stat"><b>{state.publishedRoster?`${scheduledHours("Cleaning").toFixed(1)}h`:"N/A"}</b><span>cleaning roster hours</span></div><div className="stat"><b>{state.publishedRoster?todayRoster.length:"N/A"}</b><span>published assignments</span></div></div>
        <div className="capacity-list">{[["Cleaning",activeBy("Cleaning")],["Reception",activeBy("Front Desk")],["Bar",activeBy("Bar")],["Night",activeBy("Night")],["Maintenance",activeBy("Maintenance")]].map(([name,count])=><div className="capacity-row" key={String(name)}><div><b>{name}</b><p>{state.publishedRoster?`${count} published shift${count===1?"":"s"} active now`:`N/A · no published roster for ${rosterDate}`}</p></div><div className="progress"><i style={{width:state.publishedRoster&&Number(count)>0?"78%":"0%"}}/></div><span className={`capstate ${state.publishedRoster&&Number(count)===0?"risk":""}`}>{state.publishedRoster?(Number(count)>0?"ACTIVE":"NO ACTIVE SHIFT"):"N/A"}</span></div>)}</div>
        <p className="policy"><b>Cleaning capacity gap is N/A.</b> We have real scheduled roster hours, but House OS does not yet have measured cleaning minutes per turnover / room type, so it cannot truthfully calculate required labor hours or a capacity surplus.</p>
      </Card>

      <Card title="Published roster / operating truth" meta={state.publishedRoster?`published ${new Date(state.publishedRoster.publishedAt).toLocaleString()}`:"N/A · not published"} className="staffing-reference-card">
        {todayRoster.length?<><table className="table"><thead><tr><th>Function</th><th>Window</th><th>Assigned</th></tr></thead><tbody>{todayRoster.map(a=><tr key={a.id}><td>{a.function}<br/><small>{a.position}</small></td><td>{scheduleTimeLabel(a)}</td><td>{a.person}</td></tr>)}</tbody></table><p className="policy">Roster values are House OS published data for {rosterDate}; they are not Cloudbeds data.</p></>:<p className="policy"><b>N/A — no published assignments for {rosterDate}.</b> House OS will not display a hard-coded staffing schedule.</p>}
      </Card>

      <Card title="Room + bed truth" meta={pms?.counts.housekeepingAvailable?`${mappedUnits}/${pms.housekeeping.length} Cloudbeds units mapped · ${unmappedUnits} unresolved · ${blockedUnitIDs.size} physically blocked`:`N/A · Cloudbeds housekeeping required`} className="rooms-card">
        <div className="room-toolbar"><div className="room-filter">{(["all","turnover","risk","ready"] as const).map(x=><button key={x} className={filter===x?"active":""} onClick={()=>setFilter(x)}>{x}</button>)}</div><span className="plan-status">Live Cloudbeds unit state + House OS cleaning / verification / bed-assignment controls</span></div>
        <div className="room-control">{visibleRooms.map(({room,units,work,status,effectiveDirty,states,readinessLabel})=>{const num=room.id.replace("room-","");const occupied=units.filter(unit=>physicalOccupancyState(unit)==="OCCUPIED").length;const verified=states.filter(x=>x.status==="VERIFIED"&&(!x.item.roomID||!blockedUnitIDs.has(x.item.roomID))).length;return <div className={`room-unit ${status.toLowerCase().replaceAll("_","-")}`} key={room.id}><div className="rhead"><b>{num.padStart(2,"0")}</b><span>{statusLabel(status)}</span></div><div className="rname">{room.name}</div>{workQueue?.turnoverTraining&&<p className="room-readiness-label">{readinessLabel}</p>}<div className="bed-dots">{units.length?[...units].sort((a,b)=>(mapCloudbedsUnit(a.roomID,a.roomName).bedNumber??999)-(mapCloudbedsUnit(b.roomID,b.roomName).bedNumber??999)).map((unit,index)=>{const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);const exactWork=work.find(item=>item.roomID===unit.roomID);const exactState=exactWork?workState[exactWork.id]?.status??"OPEN":null;const blocked=blockedUnitIDs.has(unit.roomID);const verifiedDirty=exactState==="VERIFIED"&&!blocked;const occupancy=physicalOccupancyState(unit);const unitStatus:LiveRoomStatus=workQueue?.turnoverTraining?((value=>value==='TURNOVER_DUE'?'DIRTY':value==='UNKNOWN'?'N_A':value==='VACANT'?'UNCONFIRMED':value)(turnoverUnitReadiness(unit,exactWork,exactWork?workState[exactWork.id]:undefined,readinessQueue,blocked,unconfirmed.has(unit.roomID)||Boolean(exactWork&&workQueue.turnoverGovernance?.issues.some(issue=>issue.workId===exactWork.id)),trainingNow).status)) as LiveRoomStatus:blocked||unit.roomBlocked?"BLOCKED":occupancy==="INCOMPLETE"?"AT_RISK":exactState==="REJECTED"?"AT_RISK":exactState==="SUBMITTED"?"INSPECTION_DUE":exactState==="IN_PROGRESS"?"CLEANING":occupancy==="OCCUPIED"?"OCCUPIED":unit.roomCondition==="dirty"&&!verifiedDirty?"DIRTY":unconfirmed.has(unit.roomID)?"UNCONFIRMED":"READY";return <span key={unit.roomID} data-state={unitStatus} className={`bed-dot ${bedClass(unitStatus)}`} title={`${unit.roomName} · ${physicalUnitAxes(unit,blocked||unit.roomBlocked,unconfirmed.has(unit.roomID))} · ${unitStatus.replaceAll('_',' ')}${blocked?" · WRONG-BED RECONCILIATION REQUIRED":""}`}>{mapping.bedNumber??index+1}</span>}):<span className="bed-dot" title="No mapped live Cloudbeds unit">N/A</span>}</div><div className="room-foot"><span>{room.kind}</span><span>F{room.floor} · {units.length?`${units.length} UNIT${units.length===1?"":"S"}`:"N/A"}</span></div><div style={{fontSize:7,marginTop:5,opacity:.7}}>{units.length?`${occupied} occupied · ${effectiveDirty.length} dirty · ${verified} verified · ${units.filter(unit=>blockedUnitIDs.has(unit.roomID)).length} blocked`:"No live Cloudbeds unit mapped to this room"}</div></div>})}</div>
      </Card>

      <Card title="Ownership + escalation" meta="live exceptions only" className="ownership-live"><div className="owner-table"><div className="head">Priority</div><div className="head">Outcome</div><div className="head">Owner</div><div className="head">Deadline</div><div className="head">State</div>{workQueue?pendingTurnovers.filter(item=>["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workStatus(item)))||workStatus(item)==="SUBMITTED"||item.mappingConfidence==="UNMAPPED"||(item.roomID&&blockedUnitIDs.has(item.roomID))).slice(0,6).map(item=><Fragment key={item.id}><div className="strong atrisk">{item.roomID&&blockedUnitIDs.has(item.roomID)?"BLOCKED":workRisk(item,workStatus(item)).replaceAll("_"," ")}</div><div>{item.outcome||workTitle(item)}</div><div>{item.roomID&&blockedUnitIDs.has(item.roomID)?"Front Desk reconciliation":item.ownerFunction}{workStatus(item)==="SUBMITTED"?" + verifier":""}</div><div>{item.roomID&&blockedUnitIDs.has(item.roomID)?"NOW":item.dueAt||"N/A"}</div><div className={workStatus(item)==="VERIFIED"?"":"atrisk"}>{item.roomID&&blockedUnitIDs.has(item.roomID)?"WRONG BED":workStatus(item).replaceAll("_"," ")}</div></Fragment>):<><div>N/A</div><div>Cloudbeds work queue unavailable</div><div>N/A</div><div>N/A</div><div>N/A</div></>}</div></Card>

      <Card title="House briefing" meta="people + movement + readiness + missing truth" className="ownership-live"><div className="brief-list">
        <div className="brief-item"><div className="label">People</div><b>{state.publishedRoster?`${activeBy("Front Desk")} Front Desk · ${activeBy("Cleaning")} Cleaning · ${activeBy("Bar")} Bar active now.`:"N/A — no authoritative roster published."}</b><p>{state.publishedRoster?`${todayRoster.length} assignments published for ${rosterDate}.`:"Staffing is intentionally not inferred from a default schedule."}</p></div>
        <div className="brief-item"><div className="label">House movement</div><b>{pms?`${pms.counts.departures} departures → ${pms.counts.arrivals} arrivals today.`:"N/A — Cloudbeds PMS unavailable."}</b><p>{pms?`${pms.counts.pendingDepartureUnits} departure units and ${pms.counts.pendingArrivalUnits} arrival units remain pending.`:"No simulated guest movement is shown."}</p></div>
        <div className="brief-item"><div className="label">Readiness</div><b>{workQueue?`${cleaningNow} cleaning · ${inspectionDue} inspection · ${atRiskTurnovers} at risk · ${blockedUnitIDs.size} physical bed${blockedUnitIDs.size===1?"":"s"} blocked.`:"N/A — live work queue unavailable."}</b><p>Reception release remains dependent on exact-unit VERIFIED READY and no unresolved physical-bed discrepancy.</p></div>
        <div className="brief-item"><div className="label">Missing truth</div><b>{missingTruth.length?`${missingTruth.length} known data gaps remain.`:"No known gaps in this view."}</b><p>{missingTruth.length?missingTruth.join(" · "):"All fields displayed here have an authoritative current source."}</p></div>
      </div></Card>

      <Card title="Source audit" meta="what is real, and what is still N/A" className="generated-card"><div className="rows">
        <div className="row"><div><b>Occupancy / arrivals / departures</b><p>{pms?`Cloudbeds PMS · LIVE as of ${new Date(pms.asOf).toLocaleTimeString()}`:"N/A · Cloudbeds PMS not readable"}</p></div><Status state={pms?"READY":"WATCH"}/></div>
        <div className="row"><div><b>Room occupancy / dirty / blocked</b><p>{pms?.counts.housekeepingAvailable?`Cloudbeds housekeeping · ${pms.housekeeping.length} physical units returned · ${blockedUnitIDs.size} House OS bed blocks`:"N/A · housekeeping feed unavailable"}</p></div><Status state={pms?.counts.housekeepingAvailable?"READY":"WATCH"}/></div>
        <div className="row"><div><b>Cleaning / inspection / verification</b><p>{workQueue?`House OS shared work · ${workSync.status}`:"N/A · live work queue unavailable"}</p></div><Status state={workQueue?"READY":"WATCH"}/></div>
        <div className="row"><div><b>Cleaning labor required</b><p>N/A · measured task duration / productivity input is not connected yet.</p></div><Status state="WATCH"/></div>
        <div className="row"><div><b>Published staffing</b><p>{state.publishedRoster?`House OS roster · ${todayRoster.length} assignments on ${rosterDate}`:"N/A · roster not published"}</p></div><Status state={state.publishedRoster?"READY":"WATCH"}/></div>
      </div></Card>
    </div>
  </div>;
}
