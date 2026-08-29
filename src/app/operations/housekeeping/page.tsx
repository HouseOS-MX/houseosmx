"use client";

import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {compareCloudbedsWork,defaultCloudbedsWorkState,workLocation,workRisk,workTitle,type CloudbedsWorkItem,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";

const riskLabel=(risk:ReturnType<typeof workRisk>)=>risk==="OVERDUE"?"OVERDUE":risk==="CRITICAL"?"≤30 MIN":risk==="AT_RISK"?"≤60 MIN":risk==="ON_TRACK"?"ON TRACK":"NO ARRIVAL DEADLINE";
const riskOrder={OVERDUE:0,CRITICAL:1,AT_RISK:2,ON_TRACK:3,NO_DEADLINE:4} as const;

type RoomGroup={key:string;floor:number|null;roomNumber:number|null;roomName:string;items:CloudbedsWorkItem[];sameDay:number};
const groupKey=(item:CloudbedsWorkItem)=>item.houseRoomId||`${item.floor??"x"}-${item.houseRoomNumber??item.roomID??item.id}`;
const roomName=(item:CloudbedsWorkItem)=>item.houseRoomName||item.roomName||"Unmapped room";

export default function HousekeepingPage(){
  const {state,addAudit}=useHouseRuntime();
  const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [error,setError]=useState("");
  const [transitioning,setTransitioning]=useState<string|null>(null);
  const [actionError,setActionError]=useState("");
  const [actionNotice,setActionNotice]=useState("");
  const sharedDate=queue?.date||state.operatingDate;
  const {work,commitWork,sync}=useCloudbedsWorkState(sharedDate);
  const canInspect=state.role==="General Manager"||state.role==="Owner";

  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"})
      .then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds housekeeping queue unavailable");return j as CloudbedsWorkQueue})
      .then(j=>{if(active){setQueue(j);setError("")}})
      .catch(e=>{if(active)setError(e instanceof Error?e.message:"Cloudbeds unavailable")});
    load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
  },[]);

  const cleaning=useMemo(()=>queue?.turnover.filter(x=>x.ownerFunction==="Cleaning"&&x.kind==="TURNOVER")??[],[queue]);
  const sorted=(rows:CloudbedsWorkItem[])=>[...rows].sort(compareCloudbedsWork);
  const sameDay=sorted(cleaning.filter(x=>x.priority==="SAME_DAY_ARRIVAL"));
  const reconcile=useMemo(()=>queue?[...queue.turnover,...queue.arrivalReadiness].filter(x=>x.kind==="RECONCILE"):[],[queue]);
  const submitted=sorted(cleaning.filter(x=>(work[x.id]?.status??"OPEN")==="SUBMITTED"));
  const verified=sorted(cleaning.filter(x=>(work[x.id]?.status??"OPEN")==="VERIFIED"));
  const actionable=sorted(cleaning.filter(x=>!["SUBMITTED","VERIFIED"].includes(work[x.id]?.status??"OPEN")));
  const pendingSameDay=sameDay.filter(x=>(work[x.id]?.status??"OPEN")!=="VERIFIED");
  const riskRows=cleaning.filter(item=>{const s=work[item.id]?.status??"OPEN";return s!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,s))});

  const makeGroups=(rows:CloudbedsWorkItem[])=>{
    const map=new Map<string,RoomGroup>();
    for(const item of rows){
      const key=groupKey(item);const existing=map.get(key);
      if(existing){existing.items.push(item);existing.sameDay+=item.priority==="SAME_DAY_ARRIVAL"?1:0;continue}
      map.set(key,{key,floor:item.floor??null,roomNumber:item.houseRoomNumber??null,roomName:roomName(item),items:[item],sameDay:item.priority==="SAME_DAY_ARRIVAL"?1:0});
    }
    const groups=[...map.values()];
    for(const group of groups)group.items.sort(compareCloudbedsWork);
    groups.sort((a,b)=>{
      const riskA=Math.min(...a.items.map(item=>riskOrder[workRisk(item,work[item.id]?.status??"OPEN")]));
      const riskB=Math.min(...b.items.map(item=>riskOrder[workRisk(item,work[item.id]?.status??"OPEN")]));
      if(riskA!==riskB)return riskA-riskB;
      if(Boolean(a.sameDay)!==Boolean(b.sameDay))return a.sameDay? -1:1;
      const itemOrder=compareCloudbedsWork(a.items[0],b.items[0]);if(itemOrder!==0)return itemOrder;
      return (a.roomNumber??999)-(b.roomNumber??999);
    });
    return groups;
  };

  const roomGroups=makeGroups(actionable);
  const inspectionGroups=makeGroups(submitted);
  const resetMessages=()=>{setActionError("");setActionNotice("")};

  const start=async(item:CloudbedsWorkItem)=>{
    resetMessages();setTransitioning(item.id);
    try{
      await commitWork(item.id,current=>{
        if(current.status!=="OPEN"&&current.status!=="REJECTED")throw new Error(`${workTitle(item)} cannot be started from ${current.status.replaceAll("_"," ")}.`);
        return{...current,status:"IN_PROGRESS",rejectionReason:undefined};
      });
      setActionNotice(`${workTitle(item)} · cleaning started and synced`);
      addAudit("CLOUDBEDS_WORK",`Housekeeping started turnover · ${workTitle(item)}`);
    }catch(err){setActionError(err instanceof Error?err.message:"Could not start turnover.")}
    finally{setTransitioning(null)}
  };

  const submitForInspection=async(item:CloudbedsWorkItem)=>{
    resetMessages();setTransitioning(item.id);
    try{
      await commitWork(item.id,current=>{
        if(current.status!=="IN_PROGRESS")throw new Error(`${workTitle(item)} is ${current.status.replaceAll("_"," ")}, not IN PROGRESS. Start the turnover before submitting it.`);
        return{...current,status:"SUBMITTED",rejectionReason:undefined};
      });
      setActionNotice(`${workTitle(item)} · submitted for inspection and synced`);
      addAudit("CLOUDBEDS_WORK",`Housekeeping submitted turnover · ${workTitle(item)}`);
    }catch(err){setActionError(err instanceof Error?err.message:"Could not submit turnover for inspection.")}
    finally{setTransitioning(null)}
  };

  const verifyReady=async(item:CloudbedsWorkItem)=>{
    resetMessages();setTransitioning(item.id);
    try{
      await commitWork(item.id,current=>{
        if(current.status!=="SUBMITTED")throw new Error(`${workTitle(item)} is no longer awaiting inspection.`);
        return{...current,status:"VERIFIED",verifier:state.role,rejectionReason:undefined};
      });
      setActionNotice(`${workTitle(item)} · VERIFIED READY`);
      addAudit("CLOUDBEDS_VERIFY",`${workTitle(item)} turnover VERIFIED READY · verifier ${state.role} · reservation ${item.reservationID}`);
    }catch(err){setActionError(err instanceof Error?err.message:"Could not verify turnover.")}
    finally{setTransitioning(null)}
  };

  const rejectInspection=async(item:CloudbedsWorkItem)=>{
    const reason=window.prompt("Why is this room / bed not ready?","Acceptance criterion not achieved");if(reason===null)return;
    resetMessages();setTransitioning(item.id);
    try{
      await commitWork(item.id,current=>{
        if(current.status!=="SUBMITTED")throw new Error(`${workTitle(item)} is no longer awaiting inspection.`);
        return{...current,status:"REJECTED",verifier:state.role,rejectionReason:reason.trim()||"Acceptance criterion not achieved"};
      });
      setActionNotice(`${workTitle(item)} · rejected and returned to Cleaning`);
      addAudit("CLOUDBEDS_REJECT",`${workTitle(item)} turnover rejected · verifier ${state.role} · ${reason.trim()||"Acceptance criterion not achieved"}`);
    }catch(err){setActionError(err instanceof Error?err.message:"Could not reject turnover.")}
    finally{setTransitioning(null)}
  };

  const card=(item:CloudbedsWorkItem)=>{
    const s=work[item.id]??defaultCloudbedsWorkState();
    const risk=workRisk(item,s.status);
    const arrivalText=item.priority==="SAME_DAY_ARRIVAL"?(item.etaKnown&&item.nextArrivalTime?`NEXT ARRIVAL · ${item.nextArrivalTime}`:`NEXT ARRIVAL · ETA UNKNOWN · OPERATING DEADLINE ${item.arrivalDeadline||"14:00"}`):null;
    const busy=transitioning===item.id;
    return <div className={`hk-work311 ${item.priority==="SAME_DAY_ARRIVAL"?"priority":""} ${s.status.toLowerCase()} risk-${risk.toLowerCase().replaceAll("_","-")}`} key={item.id}>
      <div className="hk-head311"><div><b>{workTitle(item)}</b><small className="hk-location311">{workLocation(item)}</small></div><span>{busy?"SAVING":s.status.replaceAll("_"," ")}</span></div>
      {arrivalText&&<div className={`hk-arrival311 ${risk.toLowerCase().replaceAll("_","-")}`}><b>{arrivalText}</b><span>{riskLabel(risk)}</span></div>}
      <p>{item.outcome}</p>
      <div className="hk-meta311"><span>{item.dueAt}</span><span>{item.housekeepingCondition?`PMS · ${item.housekeepingCondition.toUpperCase()}`:"PMS LIVE"}</span><span>{item.mappingConfidence?.replaceAll("_"," ")||"MAPPED"}</span>{item.nextGuest&&<span>Next · {item.nextGuest}</span>}{s.updatedBy&&<span>UPDATED · {s.updatedBy}</span>}</div>
      {s.rejectionReason&&<p><strong>Rejected:</strong> {s.rejectionReason}</p>}
      <div className="hk-actions311">
        {["OPEN","REJECTED"].includes(s.status)&&<button type="button" className="btn primary" disabled={busy} onClick={()=>void start(item)}>{busy?"Starting…":"Start"}</button>}
        {s.status==="IN_PROGRESS"&&<button type="button" className="btn primary" disabled={busy} onClick={()=>void submitForInspection(item)}>{busy?"Submitting…":"Submit for inspection"}</button>}
        {s.status==="SUBMITTED"&&canInspect&&<><button type="button" className="btn primary" disabled={busy} onClick={()=>void verifyReady(item)}>{busy?"Saving…":"Verify ready"}</button><button type="button" className="btn" disabled={busy} onClick={()=>void rejectInspection(item)}>Reject</button></>}
        {s.status==="SUBMITTED"&&!canInspect&&<span className="btn">Awaiting manager verification</span>}
        {s.status==="VERIFIED"&&<span className="btn">✓ Verified ready</span>}
      </div>
    </div>;
  };

  const group=(room:RoomGroup,index:number,mode:"route"|"inspection")=>{
    const highestRisk=Math.min(...room.items.map(item=>riskOrder[workRisk(item,work[item.id]?.status??"OPEN")]));
    const riskName=(Object.keys(riskOrder) as Array<keyof typeof riskOrder>).find(key=>riskOrder[key]===highestRisk)||"ON_TRACK";
    const floor=room.floor?`Floor ${room.floor}`:"Floor —";const number=room.roomNumber?`Room ${String(room.roomNumber).padStart(2,"0")}`:"Room —";
    return <div className={`hk-room-group311 ${mode}`} key={room.key}>
      <div className="hk-room-group-head311"><div><div className="eyebrow">{mode==="route"?`Route ${index+1}`:"Inspection"} · {floor}</div><h3>{number} · {room.roomName}</h3><p>{room.items.length} turnover {room.items.length===1?"unit":"units"}{room.sameDay?` · ${room.sameDay} same-day`:""}{mode==="route"?" · finish the due work in this room before moving on":" · verify here before Front Desk release"}</p></div><span className={`status ${highestRisk<=1?"bad":highestRisk===2?"":"ok"}`}>{riskName.replaceAll("_"," ")}</span></div>
      <div className="hk-room-items311">{room.items.map(item=>card(item))}</div>
    </div>;
  };

  return <div className="page housekeeping311">
    <div className="pagehead"><div><div className="eyebrow">Cloudbeds demand → room route → cleaning → inspection → verification</div><h1>Housekeeping</h1></div><div className="right">Live accommodation-unit workbench · auto-refresh 60s<br/>{queue?`PMS refreshed ${new Date(queue.asOf).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}`:"Connecting to Cloudbeds"} · WORK STATE {sync.status}</div></div>
    {error&&<section className="card"><div className="cardhead"><h3>Cloudbeds unavailable</h3><span>PMS OFFLINE</span></div><p className="policy">{error}</p></section>}
    {actionError&&<section className="card hk-action-message311 error"><div className="cardhead"><h3>Housekeeping action failed</h3><span>NOT SAVED</span></div><p className="policy">{actionError}</p></section>}
    {actionNotice&&<section className="card hk-action-message311 success"><div className="cardhead"><h3>Housekeeping updated</h3><span>{sync.status}</span></div><p className="policy">{actionNotice}</p></section>}
    <div className="hk-kpis311"><div className="hk-kpi311"><span>Turnovers</span><b>{cleaning.length}</b></div><div className="hk-kpi311"><span>Rooms on route</span><b>{roomGroups.length}</b></div><div className="hk-kpi311"><span>Same-day priority</span><b>{pendingSameDay.length}</b></div><div className="hk-kpi311"><span>At risk ≤60m</span><b>{riskRows.length}</b></div><div className="hk-kpi311"><span>Inspection due</span><b>{submitted.length}</b></div><div className="hk-kpi311"><span>Verified ready</span><b>{verified.length}</b></div></div>
    <section className="card hk-priority-rule311"><div className="cardhead"><h3>Room-first route</h3><span>{sync.status} · revision {sync.revision}</span></div><p className="policy"><strong>House OS now prioritizes the room, then keeps all due turnover units in that room together.</strong> An overdue / critical room still jumps ahead, but once Cleaning is there, the remaining due beds in that room stay together so the team does not leave and come back unnecessarily.</p></section>
    <div className="hk-workbench311">
      <section className="card hk-route311"><div className="cardhead"><h3>Cleaning route</h3><span>{roomGroups.length} rooms · highest operational urgency first</span></div>{roomGroups.length?roomGroups.map((room,index)=>group(room,index,"route")):<div className="hk-empty311">No turnover work currently needs Cleaning.</div>}</section>
      <section className="card hk-inspection311"><div className="cardhead"><h3>Inspection due</h3><span>{canInspect?`${state.role} · Verify / Reject here`:"General Manager / Owner verification"}</span></div>{inspectionGroups.length?inspectionGroups.map((room,index)=>group(room,index,"inspection")):<div className="hk-empty311">Nothing is waiting for inspection.</div>}
        {verified.length>0&&<div className="hk-verified311"><div className="cardhead"><h3>Verified ready today</h3><span>{verified.length}</span></div>{verified.map(item=><div className="row" key={item.id}><div><b>{workTitle(item)}</b><p>{workLocation(item)}</p></div><span>READY</span></div>)}</div>}
      </section>
    </div>
    {reconcile.length>0&&<section className="card" style={{marginTop:10}}><div className="cardhead"><h3>Front Desk reconciliation required</h3><span>{reconcile.length} unresolved mappings / assignments</span></div><p className="policy">House OS could not establish an exact physical inventory identity for these records. Cleaning and Reception should not guess the room or bed.</p>{reconcile.map(x=><div className="row" key={x.id}><div><b>{x.roomName||x.guestName} · reservation {x.reservationID}</b><p>{x.outcome}</p></div><span>{x.dueAt}</span></div>)}</section>}
    <section className="card" style={{marginTop:10}}><div className="cardhead"><h3>Housekeeping rule</h3><span>one operating truth</span></div><p className="policy"><strong>Cleaning submitted does not mean ready.</strong> General Manager / Owner verification is available directly in the Inspection Due queue. VERIFIED READY remains the control that releases same-day inventory to Front Desk.</p></section>
  </div>;
}
