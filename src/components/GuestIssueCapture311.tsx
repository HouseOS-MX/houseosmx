"use client";

import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import styles from "./GuestIssueCapture311.module.css";

type Props={buttonLabel?:string;compact?:boolean};
type RoomOption={id:string;number:number;name:string;reservations:Array<{reservationID:string;guestName:string;checkOut:string|null}>};
const categories=["Request","Complaint","Noise","Cleanliness","Bathroom","Room / bed","Payment","Wi-Fi","Activity / event","Staff interaction","Bed Bugs","Other"] as const;
const owners=["Reception","Cleaning","Maintenance","Bar","Activities","Management"] as const;

export default function GuestIssueCapture311({buttonLabel="+ Guest complaint / request",compact=false}:Props){
 const {addGuestCase}=useHouseRuntime();
 const [open,setOpen]=useState(false);
 const [pms,setPms]=useState<CloudbedsTodaySnapshot|null>(null);
 const [pmsError,setPmsError]=useState("");
 const [roomId,setRoomId]=useState("");
 const [reservationID,setReservationID]=useState("");
 const [category,setCategory]=useState<(typeof categories)[number]>("Request");
 const [severity,setSeverity]=useState<"low"|"medium"|"high"|"critical">("medium");
 const [opsOwner,setOpsOwner]=useState<(typeof owners)[number]>("Reception");
 const [detail,setDetail]=useState("");
 const [saved,setSaved]=useState("");

 useEffect(()=>{
  if(!open)return;
  let active=true;
  const load=()=>fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds in-house guests unavailable");return j as CloudbedsTodaySnapshot}).then(j=>{if(active){setPms(j);setPmsError("")}}).catch(e=>{if(active){setPms(null);setPmsError(e instanceof Error?e.message:"Cloudbeds in-house guests unavailable")}});
  void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer)};
 },[open]);

 const roomOptions=useMemo<RoomOption[]>(()=>{
  if(!pms)return[];
  const byRoom=new Map<string,RoomOption>();
  for(const stay of pms.inHouse){
   if(stay.status.toLowerCase()!=="checked_in")continue;
   for(const unit of stay.assignedRooms){
    const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);if(!mapping.houseRoomId||!mapping.houseRoomNumber)continue;
    const room=apapacho.rooms.find(r=>r.id===mapping.houseRoomId);if(!room)continue;
    const current=byRoom.get(room.id)??{id:room.id,number:mapping.houseRoomNumber,name:room.name,reservations:[]};
    if(!current.reservations.some(r=>r.reservationID===stay.reservationID))current.reservations.push({reservationID:stay.reservationID,guestName:stay.guestName,checkOut:stay.checkOut});
    byRoom.set(room.id,current);
   }
  }
  return [...byRoom.values()].sort((a,b)=>a.number-b.number).map(room=>({...room,reservations:room.reservations.sort((a,b)=>a.guestName.localeCompare(b.guestName))}));
 },[pms]);
 const selectedRoom=roomOptions.find(room=>room.id===roomId)||null;
 const selectedReservation=selectedRoom?.reservations.find(row=>row.reservationID===reservationID)||null;
 const isBedBug=category==="Bed Bugs";
 const reset=()=>{setRoomId("");setReservationID("");setCategory("Request");setSeverity("medium");setOpsOwner("Reception");setDetail("");setSaved("")};
 const close=()=>{setOpen(false);reset()};
 const submit=()=>{
  if(!selectedRoom||!selectedReservation||!detail.trim())return;
  addGuestCase({guest:selectedReservation.guestName,category,severity:isBedBug?"critical":severity,detail:detail.trim(),immediateAction:isBedBug?`BED_BUG_SUSPECTED · Cloudbeds reservation ${selectedReservation.reservationID}`:`Cloudbeds reservation ${selectedReservation.reservationID}`,guestOwner:"Reception",opsOwner:isBedBug?"Management":opsOwner,containment:isBedBug,roomId:selectedRoom.id,location:`Room ${String(selectedRoom.number).padStart(2,"0")} · ${selectedRoom.name}`,followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN"});
  setSaved(`${selectedReservation.guestName} · ${category} logged`);
  window.setTimeout(()=>close(),500);
 };

 return <>
  <button type="button" className={compact?styles.compactButton:"btn primary"} onClick={()=>setOpen(true)}>{buttonLabel}</button>
  {open&&<div className={styles.backdrop} role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}>
   <section className={styles.modal} role="dialog" aria-modal="true" aria-label="Log guest complaint or request">
    <div className={styles.head}><div><span>Guest care · live Cloudbeds occupancy</span><h2>Log complaint / request</h2></div><button type="button" onClick={close}>×</button></div>
    <p className={styles.policy}>Choose the room first. House OS then shows only reservations that are actively checked in and physically assigned to that room.</p>
    {isBedBug&&<p className={styles.policy}><b>Containment control:</b> logging this case immediately holds the selected room in BED BUG CONTAINMENT and escalates the governed case to Management. Reopening requires verified resolution.</p>}
    {pmsError&&<div className={styles.error}>{pmsError}</div>}
    <div className={styles.form}>
     <label><span>1 · Room</span><select value={roomId} onChange={e=>{setRoomId(e.target.value);setReservationID("")}}><option value="">Select occupied room</option>{roomOptions.map(room=><option key={room.id} value={room.id}>Room {String(room.number).padStart(2,"0")} · {room.name} · {room.reservations.length} active</option>)}</select></label>
     <label><span>2 · Active reservation / guest</span><select value={reservationID} disabled={!selectedRoom} onChange={e=>setReservationID(e.target.value)}><option value="">{selectedRoom?"Select checked-in reservation":"Choose room first"}</option>{selectedRoom?.reservations.map(row=><option key={row.reservationID} value={row.reservationID}>{row.guestName} · {row.reservationID}{row.checkOut?` · out ${row.checkOut}`:""}</option>)}</select></label>
     <label><span>3 · Complaint / request</span><select value={category} onChange={e=>{const next=e.target.value as (typeof categories)[number];setCategory(next);if(next==="Bed Bugs"){setSeverity("critical");setOpsOwner("Management")}}}>{categories.map(value=><option key={value}>{value}</option>)}</select></label>
     <label><span>Severity</span><select value={isBedBug?"critical":severity} disabled={isBedBug} onChange={e=>setSeverity(e.target.value as typeof severity)}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label>
     <label><span>Operational owner</span><select value={isBedBug?"Management":opsOwner} disabled={isBedBug} onChange={e=>setOpsOwner(e.target.value as (typeof owners)[number])}>{owners.map(value=><option key={value}>{value}</option>)}</select></label>
     <label className={styles.detail}><span>What happened / what is requested</span><textarea value={detail} onChange={e=>setDetail(e.target.value)} rows={4} placeholder="Record the guest's actual request or complaint and the observable condition."/></label>
    </div>
    {selectedReservation&&<div className={styles.selection}><b>{selectedReservation.guestName}</b><span>Reservation {selectedReservation.reservationID} · {selectedRoom?`Room ${String(selectedRoom.number).padStart(2,"0")}`:""}</span></div>}
    <div className={styles.actions}>{saved&&<span>{saved}</span>}<button type="button" className="btn" onClick={close}>Cancel</button><button type="button" className="btn primary" disabled={!selectedRoom||!selectedReservation||!detail.trim()} onClick={submit}>Log guest case</button></div>
   </section>
  </div>}
 </>;
}
