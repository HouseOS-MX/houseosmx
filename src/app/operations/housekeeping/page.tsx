"use client";

import {ChangeEvent,useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {compareCloudbedsWork,defaultCloudbedsWorkState,evidenceUrl,workLocation,workRisk,workTitle,type CloudbedsWorkItem,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {uploadCloudbedsEvidence,useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";

const riskLabel=(risk:ReturnType<typeof workRisk>)=>risk==="OVERDUE"?"OVERDUE":risk==="CRITICAL"?"≤30 MIN":risk==="AT_RISK"?"≤60 MIN":risk==="ON_TRACK"?"ON TRACK":"NO ARRIVAL DEADLINE";

export default function HousekeepingPage(){
  const {state,addAudit}=useHouseRuntime();
  const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [error,setError]=useState("");
  const [uploading,setUploading]=useState<string|null>(null);
  const [transitioning,setTransitioning]=useState<string|null>(null);
  const [actionError,setActionError]=useState("");
  const [actionNotice,setActionNotice]=useState("");
  const sharedDate=queue?.date||state.operatingDate;
  const {work,commitWork,sync}=useCloudbedsWorkState(sharedDate);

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
  const standard=sorted(cleaning.filter(x=>x.priority==="STANDARD"));
  const reconcile=useMemo(()=>queue?[...queue.turnover,...queue.arrivalReadiness].filter(x=>x.kind==="RECONCILE"):[],[queue]);
  const submitted=sorted(cleaning.filter(x=>(work[x.id]?.status??"OPEN")==="SUBMITTED"));
  const verified=sorted(cleaning.filter(x=>(work[x.id]?.status??"OPEN")==="VERIFIED"));
  const cleanFirst=sameDay.filter(x=>!["SUBMITTED","VERIFIED"].includes(work[x.id]?.status??"OPEN"));
  const standardOpen=standard.filter(x=>!["SUBMITTED","VERIFIED"].includes(work[x.id]?.status??"OPEN"));
  const pendingSameDay=sameDay.filter(x=>(work[x.id]?.status??"OPEN")!=="VERIFIED");
  const riskRows=cleaning.filter(item=>{const s=work[item.id]?.status??"OPEN";return s!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,s))});

  const resetMessages=()=>{setActionError("");setActionNotice("")};

  const upload=async(item:CloudbedsWorkItem,e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];e.target.value="";if(!file)return;
    resetMessages();setUploading(item.id);
    try{
      const evidence=await uploadCloudbedsEvidence(sharedDate,item.id,file);
      await commitWork(item.id,current=>({...current,evidence:[...current.evidence,evidence]}));
      setActionNotice(`${workTitle(item)} · evidence stored and synced`);
      addAudit("CLOUDBEDS_EVIDENCE",`Housekeeping · ${workTitle(item)} · stored evidence ${file.name}`);
    }catch(err){setActionError(err instanceof Error?err.message:"Evidence upload could not be saved to the shared work state.")}
    finally{setUploading(null)}
  };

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
      let evidenceCount=0;
      await commitWork(item.id,current=>{
        const stored=current.evidence.filter(x=>Boolean(x.path));evidenceCount=stored.length;
        if(current.status!=="IN_PROGRESS")throw new Error(`${workTitle(item)} is ${current.status.replaceAll("_"," ")}, not IN PROGRESS. Start the turnover before submitting it.`);
        if(!stored.length)throw new Error(`${workTitle(item)} has no stored evidence in the shared work record. Re-upload one photo or video, wait for “evidence stored and synced,” then submit.`);
        return{...current,status:"SUBMITTED",rejectionReason:undefined};
      });
      setActionNotice(`${workTitle(item)} · submitted for inspection and synced`);
      addAudit("CLOUDBEDS_WORK",`Housekeeping submitted turnover · ${workTitle(item)} · ${evidenceCount} stored evidence`);
    }catch(err){setActionError(err instanceof Error?err.message:"Could not submit turnover for inspection.")}
    finally{setTransitioning(null)}
  };

  const card=(item:CloudbedsWorkItem,index?:number)=>{
    const s=work[item.id]??defaultCloudbedsWorkState();
    const risk=workRisk(item,s.status);
    const arrivalText=item.priority==="SAME_DAY_ARRIVAL"?(item.etaKnown&&item.nextArrivalTime?`NEXT ARRIVAL · ${item.nextArrivalTime}`:`NEXT ARRIVAL · ETA UNKNOWN · OPERATING DEADLINE ${item.arrivalDeadline||"14:00"}`):null;
    const stored=s.evidence.filter(x=>Boolean(x.path));
    const busy=transitioning===item.id||uploading===item.id;
    return <div className={`hk-work311 ${item.priority==="SAME_DAY_ARRIVAL"?"priority":""} ${s.status.toLowerCase()} risk-${risk.toLowerCase().replaceAll("_","-")}`} key={item.id}>
      <div className="hk-head311"><div><b>{index!==undefined?`${index+1}. `:""}{workTitle(item)}</b><small className="hk-location311">{workLocation(item)}</small></div><span>{transitioning===item.id?"SAVING":s.status.replaceAll("_"," ")}</span></div>
      {arrivalText&&<div className={`hk-arrival311 ${risk.toLowerCase().replaceAll("_","-")}`}><b>{arrivalText}</b><span>{riskLabel(risk)}</span></div>}
      <p>{item.outcome}</p>
      <div className="hk-meta311"><span>{item.dueAt}</span><span>{item.housekeepingCondition?`PMS · ${item.housekeepingCondition.toUpperCase()}`:"PMS LIVE"}</span><span>{item.mappingConfidence?.replaceAll("_"," ")||"MAPPED"}</span>{item.nextGuest&&<span>Next · {item.nextGuest}</span>}<span>{stored.length?`${stored.length} STORED EVIDENCE`:"STORED EVIDENCE REQUIRED"}</span>{s.updatedBy&&<span>UPDATED · {s.updatedBy}</span>}</div>
      {s.evidence.length>0&&<div className="hk-evidence311">{s.evidence.map(ev=>{const href=evidenceUrl(ev);return href?<a href={href} target="_blank" rel="noreferrer" key={ev.id}>View · {ev.name}</a>:<span key={ev.id}>{ev.name} · legacy filename only</span>})}</div>}
      {s.rejectionReason&&<p><strong>Rejected:</strong> {s.rejectionReason}</p>}
      <div className="hk-actions311">
        {s.status!=="VERIFIED"&&<label className={`btn ${busy?"disabled":""}`}>{uploading===item.id?"Uploading…":"+ Evidence"}<input type="file" accept="image/*,video/*" disabled={busy} onChange={e=>void upload(item,e)} style={{display:"none"}}/></label>}
        {["OPEN","REJECTED"].includes(s.status)&&<button type="button" className="btn primary" disabled={busy} onClick={()=>void start(item)}>{transitioning===item.id?"Starting…":"Start"}</button>}
        {s.status==="IN_PROGRESS"&&<button type="button" className={`btn primary ${!stored.length?"needs-evidence":""}`} disabled={busy} onClick={()=>void submitForInspection(item)}>{transitioning===item.id?"Submitting…":stored.length?"Submit for inspection":"Add evidence to submit"}</button>}
        {s.status==="SUBMITTED"&&<span className="btn">Awaiting verification</span>}
        {s.status==="VERIFIED"&&<span className="btn">✓ Verified ready</span>}
      </div>
    </div>;
  };

  return <div className="page housekeeping311">
    <div className="pagehead"><div><div className="eyebrow">Cloudbeds demand → cleaning → stored evidence → verification</div><h1>Housekeeping</h1></div><div className="right">Live accommodation-unit workbench · auto-refresh 60s<br/>{queue?`PMS refreshed ${new Date(queue.asOf).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}`:"Connecting to Cloudbeds"} · WORK STATE {sync.status}</div></div>
    {error&&<section className="card"><div className="cardhead"><h3>Cloudbeds unavailable</h3><span>PMS OFFLINE</span></div><p className="policy">{error}</p></section>}
    {actionError&&<section className="card hk-action-message311 error"><div className="cardhead"><h3>Housekeeping action failed</h3><span>NOT SAVED</span></div><p className="policy">{actionError}</p></section>}
    {actionNotice&&<section className="card hk-action-message311 success"><div className="cardhead"><h3>Housekeeping updated</h3><span>{sync.status}</span></div><p className="policy">{actionNotice}</p></section>}
    <div className="hk-kpis311"><div className="hk-kpi311"><span>Turnovers</span><b>{cleaning.length}</b></div><div className="hk-kpi311"><span>Same-day priority</span><b>{pendingSameDay.length}</b></div><div className="hk-kpi311"><span>At risk ≤60m</span><b>{riskRows.length}</b></div><div className="hk-kpi311"><span>Inspection due</span><b>{submitted.length}</b></div><div className="hk-kpi311"><span>Verified ready</span><b>{verified.length}</b></div></div>
    <section className="card hk-priority-rule311"><div className="cardhead"><h3>Shared operating state</h3><span>{sync.status} · revision {sync.revision}</span></div><p className="policy"><strong>Critical housekeeping actions now wait for a confirmed server save.</strong> Evidence is not considered attached until the shared work record confirms it. Submit for inspection is not considered complete until the SUBMITTED state is saved successfully.</p></section>
    <div className="hk-columns311"><section className="card hk-column311"><div className="cardhead"><h3>Clean first</h3><span>same-day arrival inventory</span></div>{cleanFirst.length?cleanFirst.map((x,i)=>card(x,i)):<div className="hk-empty311">No same-day turnovers currently need cleaning.</div>}</section><section className="card hk-column311"><div className="cardhead"><h3>Standard turnover</h3><span>vacant dirty + no immediate arrival</span></div>{standardOpen.length?standardOpen.map((x,i)=>card(x,i)):<div className="hk-empty311">No standard turnovers currently need cleaning.</div>}</section><section className="card hk-column311"><div className="cardhead"><h3>Inspection / complete</h3><span>submitted + verified</span></div>{[...submitted,...verified].length?[...submitted,...verified].map(x=>card(x)):<div className="hk-empty311">Nothing is waiting for inspection or already verified.</div>}</section></div>
    {reconcile.length>0&&<section className="card" style={{marginTop:10}}><div className="cardhead"><h3>Front Desk reconciliation required</h3><span>{reconcile.length} unresolved mappings / assignments</span></div><p className="policy">House OS could not establish an exact physical inventory identity for these records. Cleaning and Reception should not guess the room or bed.</p>{reconcile.map(x=><div className="row" key={x.id}><div><b>{x.roomName||x.guestName} · reservation {x.reservationID}</b><p>{x.outcome}</p></div><span>{x.dueAt}</span></div>)}</section>}
    <section className="card" style={{marginTop:10}}><div className="cardhead"><h3>Housekeeping rule</h3><span>one operating truth</span></div><p className="policy"><strong>Cleaning submitted does not mean ready.</strong> A turnover becomes arrival-safe only after independent verification. Reception release remains blocked for same-day turnover inventory until the related accommodation unit reaches VERIFIED READY.</p></section>
  </div>;
}
