"use client";

import {useEffect,useState} from "react";
import type {CapacitySignal} from "@/domain/capacity-exception";
import type {CloudbedsCapacitySnapshot} from "@/server/cloudbeds-capacity";
import ui from "../operations-review.module.css";

type CapacityPayload={ok:true;snapshot:CloudbedsCapacitySnapshot;signals:CapacitySignal[]};
const stamp=(value:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",year:"numeric",month:"short",day:"2-digit",hour:"2-digit",minute:"2-digit"}).format(new Date(value));
const scopeLabel=(signal:CapacitySignal)=>signal.scope==="PROPERTY"?"Property capacity":signal.scope==="ROOM_TYPE"?(signal.roomTypeName||signal.roomTypeID||"Room type"):"Category verification";
export default function CapacityPage(){
 const [payload,setPayload]=useState<CapacityPayload|null>(null),[error,setError]=useState("");
 const load=async()=>{try{const response=await fetch("/api/operations/capacity",{cache:"no-store"}),body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Capacity control unavailable.");setPayload(body as CapacityPayload);setError("")}catch(e){setError(e instanceof Error?e.message:"Capacity control unavailable.")}};
 useEffect(()=>{let active=true;const run=async()=>{if(active)await load()};void run();const timer=window.setInterval(()=>{if(document.visibilityState!=="hidden")void run()},60_000);return()=>{active=false;window.clearInterval(timer)}},[]);
 const snapshot=payload?.snapshot,risks=payload?.signals.length||0,sourceCurrent=Boolean(snapshot&&snapshot.freshness==="LIVE"&&!error);

 const days=new Map<string,CapacitySignal[]>();
 for(const signal of payload?.signals??[]){
   const list=days.get(signal.date)??[];
   list.push(signal);
   days.set(signal.date,list);
 }
 const dates=[...days.keys()].sort();
 const partial=snapshot?.status==="PARTIAL";
 const coverage=snapshot?.coverage;
 return <div className={ui.page}>
   <header className={ui.header}>
     <div><div className="eyebrow">Inventory · Cloudbeds</div><h1>Capacity control</h1></div>
     <p>{snapshot?snapshot.date+" → "+snapshot.horizonEnd:"Forward reservations"} · Read only</p>
   </header>
   {error&&<div className={ui.notice} role="alert"><b>Capacity source unavailable</b><p>{error}</p></div>}
   {!snapshot ? <p className={ui.panel} role="status">{error?"CAPACITY SOURCE UNAVAILABLE":"Checking Cloudbeds reservations…"}</p> : <>
     <section className={ui.summary} aria-label="Capacity summary">
       <div><b>{coverage?.physicalCapacity??"—"}</b><span>Physical capacity</span></div>
       <div><b>{coverage?.reservations??"—"}</b><span>Forward reservations</span></div>
       <div><b>{coverage?.daysScanned??"—"}</b><span>Dates scanned</span></div>
       <div><b>{dates.length}</b><span>{sourceCurrent?"Dates to review":"Dates in saved review"}</span></div>
     </section>
     <section className={sourceCurrent&&!partial&&!risks?ui.panel:ui.notice} role="status">
       <div className={ui.eyebrow}>{!sourceCurrent?"LAST CONFIRMED · CURRENT CAPACITY UNKNOWN":partial?"PARTIAL COVERAGE":"LIVE · CLOUDBEDS"}</div>
       <h2>{!sourceCurrent?"Showing the last saved check":risks?
         dates.length+(dates.length===1?" date needs review":" dates need review"):
         partial?"Some reservation or inventory details are missing":"No uncertain dates reported"}</h2>
       <p>{!sourceCurrent?"Check current availability in Cloudbeds before acting on these figures.":
         risks?"Check room types and the number of units booked in Cloudbeds. Uncertain demand alone does not confirm overbooking.":
         partial?"Confirm room types and unit counts in Cloudbeds before relying on availability.":"Check Cloudbeds for current availability before changing a booking."}</p>
       {snapshot.warning&&<p><b>Source warning</b> · {snapshot.warning}</p>}
       <p className={ui.hint}>Last check · {stamp(snapshot.asOf)} Mexico City · {snapshot.status}</p>
     </section>
     {dates.length>0&&<section className={ui.panel}>
       <div className="cardhead"><h3>{sourceCurrent?"Dates to review":"Saved dates"}</h3><span>{risks} {risks===1?"signal":"signals"} · earliest first</span></div>
       {dates.map(date=>{
         const entries=days.get(date)!;
         return <details key={date} className={ui.date}>
           <summary>{date} · {entries.length===1?scopeLabel(entries[0]):entries.length+" checks"}</summary>
           {entries.map(signal=><div key={signal.id} data-testid="capacity-risk" className={ui.signal}>
             <b>{scopeLabel(signal)}</b>
             <p>{signal.reason}</p>
             <dl className={ui.facts}>
               <div><dt>Minimum demand</dt><dd>{signal.propertyDemandUnits}</dd></div>
               <div><dt>Possible demand</dt><dd>{signal.propertyMaxDemandUnits}</dd></div>
               <div><dt>Property capacity</dt><dd>{signal.propertyCapacity}</dd></div>
             </dl>
             {signal.pressureRoomTypes.length>0&&<>
               <p>Room type · known demand / capacity</p>
               {signal.pressureRoomTypes.map(type=><div key={type.roomTypeID} className={ui.toolbar}>
                 <span>{type.roomTypeName}</span><b>{type.knownDemand} / {type.capacity}</b>
               </div>)}
             </>}
           </div>)}
         </details>
       })}
     </section>}
     {coverage&&<section className={ui.panel}>
       <div className="cardhead"><h3>Coverage gaps</h3><span>Counts may overlap</span></div>
       <dl className={ui.facts}>
         <div><dt>Reservations missing a unit count</dt><dd>{coverage.unknownUnitCountReservations??"—"}</dd></div>
         <div><dt>Booked units missing a room type</dt><dd>{coverage.unknownReservationCategoryUnits??"—"}</dd></div>
         <div><dt>Physical units missing a room type</dt><dd>{coverage.unknownPhysicalCategoryUnits??"—"}</dd></div>
       </dl>
     </section>}
     <details className={ui.reference}>
       <summary>How House OS checks capacity</summary>
       <p>{snapshot.sourceRule}</p>
       <p>Uncertain demand alone never opens an overbooking requirement.</p>
       <p>{snapshot.mutationBoundary}</p>
     </details>
   </>}
 </div>;
}
