"use client";

import {useEffect,useMemo,useState} from "react";
import {useStaffDraft} from "@/lib/use-staff-draft";
import GuestIssueCapture311 from "./GuestIssueCapture311";
import {useRouter} from "next/navigation";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";

type Mode="guest"|"request";
type Props={mode:Mode;onCancel:()=>void;onSaved?:()=>void};
type ReservationOption={reservationID:string;guestName:string;checkOut:string|null};
type RoomOption={id:string;number:number;name:string;reservations:ReservationOption[]};
const guestCategories=["Wi-Fi","Cleanliness","Maintenance","Noise","Payment","Bed Bugs","Safety","Guest behavior","Activity / event","Room / bed","Bathroom","Staff interaction","Other"] as const;
const requestCategories=["General request","Extra towel / linen","Room / bed","Cleanliness","Maintenance","Payment","Wi-Fi","Activity / event","Late checkout","Other"] as const;
const ownerFor=(category:string)=>category==="Wi-Fi"||category==="Maintenance"?"Maintenance":category==="Cleanliness"||category==="Extra towel / linen"?"Cleaning":category==="Noise"?"Bar Manager":category==="Payment"?"Reception Manager":category==="Activity / event"?"Activities":category==="Bed Bugs"||category==="Safety"?"Management":"Reception";

export default function QuickGuestAction311(props:Props){return props.mode==="guest"?<GuestIssueCapture311 initialOpen onCancel={props.onCancel} onSaved={props.onSaved}/>:<QuickRequestAction311 {...props}/>;}
function QuickRequestAction311({mode,onCancel,onSaved}:Props){
 const router=useRouter();
 const [pms,setPms]=useState<CloudbedsTodaySnapshot|null>(null);
 const [pmsError,setPmsError]=useState("");
 const draft=useStaffDraft("quick-guest-request");
 const roomId=draft.fields.roomId||"";const setRoomId=(value:string)=>draft.change("roomId",value);
 const reservationID=(draft.fields.reservationID||(""));const setReservationID=(value:string)=>draft.change("reservationID",value);
 const category=(draft.fields.category||(mode==="request"?"General request":"Wi-Fi"));const setCategory=(value:string)=>draft.change("category",value);
 const severity=(draft.fields.severity||("medium")) as "low"|"medium"|"high"|"critical";const setSeverity=(value:string)=>draft.change("severity",value);
 const detail=(draft.fields.detail||(""));const setDetail=(value:string)=>draft.change("detail",value);
 const [saving,setSaving]=useState(false),[saveError,setSaveError]=useState("");

 useEffect(()=>{let active=true;const load=()=>fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds in-house guests unavailable");return j as CloudbedsTodaySnapshot}).then(j=>{if(active){setPms(j);setPmsError("")}}).catch(e=>{if(active){setPms(null);setPmsError(e instanceof Error?e.message:"Cloudbeds in-house guests unavailable")}});void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer)}},[]);

 const rooms=useMemo<RoomOption[]>(()=>{if(!pms)return[];const byRoom=new Map<string,RoomOption>();for(const stay of pms.inHouse){if(stay.status.toLowerCase()!=="checked_in")continue;for(const unit of stay.assignedRooms){const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);if(!mapping.houseRoomId||!mapping.houseRoomNumber)continue;const room=apapacho.rooms.find(r=>r.id===mapping.houseRoomId);if(!room)continue;const current=byRoom.get(room.id)??{id:room.id,number:mapping.houseRoomNumber,name:room.name,reservations:[]};if(!current.reservations.some(r=>r.reservationID===stay.reservationID))current.reservations.push({reservationID:stay.reservationID,guestName:stay.guestName,checkOut:stay.checkOut});byRoom.set(room.id,current)}}return[...byRoom.values()].sort((a,b)=>a.number-b.number).map(room=>({...room,reservations:room.reservations.sort((a,b)=>a.guestName.localeCompare(b.guestName))}))},[pms]);
 const room=rooms.find(r=>r.id===roomId)||null;
 const reservation=room?.reservations.find(r=>r.reservationID===reservationID)||null;
 const categories=mode==="request"?requestCategories:guestCategories;
 const submit=async()=>{if(!room||!reservation||!detail.trim()||saving)return;setSaving(true);setSaveError("");try{const finalCategory=mode==="request"?`Request · ${category}`:category;const finalSeverity=mode==="request"&&severity==="medium"?"low":severity;const response=await fetch("/api/guest-care",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"CREATE",requestId:draft.operationId(),guest:reservation.guestName,reservationID:reservation.reservationID,category:finalCategory,severity:finalCategory==="Bed Bugs"&&finalSeverity!=="critical"?"high":finalSeverity,detail:detail.trim(),immediateAction:`Cloudbeds reservation ${reservation.reservationID}`,guestOwner:"Reception",opsOwner:ownerFor(category),containment:category==="Bed Bugs",roomId:room.id,location:`Room ${String(room.number).padStart(2,"0")} · ${room.name}`})});const body=await response.json().catch(()=>null);if(!response.ok||!body?.ok)throw new Error(body?.error||"Guest case could not be saved.");draft.clear();onSaved?.();onCancel();router.push("/operations/guest-care")}catch(error){setSaveError(error instanceof Error?error.message:"Guest case could not be saved.")}finally{setSaving(false)}};

 return <div>{draft.error&&<p role="alert">{draft.error}</p>}
  <p className="policy">Choose the room first. The guest list is generated only from reservations that are actively checked in and assigned to that room in Cloudbeds.</p>
  {pmsError&&<p className="policy" style={{color:"var(--red)"}}>Cloudbeds occupancy unavailable · {pmsError}</p>}{saveError&&<p className="policy" style={{color:"var(--red)"}}>Guest care · {saveError}</p>}
  <div className="field"><label>1 · Room</label><select autoFocus value={roomId} onChange={e=>{setRoomId(e.target.value);setReservationID("")}}><option value="">Select occupied room</option>{rooms.map(r=><option key={r.id} value={r.id}>Room {String(r.number).padStart(2,"0")} · {r.name} · {r.reservations.length} checked in</option>)}</select></div>
  <div className="field"><label>2 · Active reservation / guest</label><select value={reservationID} disabled={!room} onChange={e=>setReservationID(e.target.value)}><option value="">{room?"Select checked-in reservation":"Choose room first"}</option>{room?.reservations.map(r=><option key={r.reservationID} value={r.reservationID}>{r.guestName} · {r.reservationID}{r.checkOut?` · checkout ${r.checkOut}`:""}</option>)}</select></div>
  <div className="formgrid"><div className="field"><label>{mode==="request"?"3 · Request type":"3 · Category"}</label><select value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(v=><option key={v}>{v}</option>)}</select></div><div className="field"><label>Severity</label><select value={severity} onChange={e=>setSeverity(e.target.value as typeof severity)}><option value="low">low</option><option value="medium">medium</option><option value="high">high</option><option value="critical">critical</option></select></div></div>
  <div className="field"><label>Observable facts / detail</label><textarea value={detail} onChange={e=>setDetail(e.target.value)} required placeholder={mode==="request"?"What is the guest requesting?":"What happened? Record observable facts."}/></div>
  {reservation&&<p className="policy">Selected · {reservation.guestName} · reservation {reservation.reservationID} · Room {String(room?.number||0).padStart(2,"0")}</p>}
  <div className="actions"><button type="button" className="btn" onClick={onCancel}>Cancel</button><button type="button" className="btn primary" disabled={!room||!reservation||!detail.trim()||saving} onClick={()=>void submit()}>{saving?"Saving…":"Save + route"}</button></div>
 </div>;
}
