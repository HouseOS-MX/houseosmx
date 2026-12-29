"use client";

import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from "react";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import type {CloudbedsReservationContext} from "@/server/cloudbeds-reservation-context";
import {guestConductSeverity,guestConductDefinition,guestConductOffenses,guestConductRequiredActions,type GuestConductOffense} from "@/domain/guest-conduct";
import {useStaffDraft} from "@/lib/use-staff-draft";
import styles from "./GuestIssueCapture311.module.css";
import {refreshOpsSafety,useGuestIssueIntake} from "./GuestIssueIntake311";
import {getClientSecuritySnapshot,getServerSecuritySnapshot,subscribeClientSecurity} from "@/lib/client-security-context";
import {pendingGuestCaseSubmission,retainGuestCaseSubmission,confirmGuestCaseSubmission,type GuestCaseSubmission} from '@/lib/guest-case-submission';

type Props={initialOpen?:boolean;onCancel?:()=>void;buttonLabel?:string;compact?:boolean;onSaved?:()=>void};
type Departure={guestName:string;reservationID:string;checkIn:string;checkOut:string};
const deskDay=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City"}).format(new Date());
type RoomOption={id:string;number:number;name:string;reservations:Array<{reservationID:string;guestName:string;checkOut:string|null}>};
const categories=["Request","Special Request","Complaint","Guest Conduct & Safety","Lost & Found","Noise","Cleanliness","Bathroom","Room / bed","Payment","Wi-Fi","Activity / event","Staff interaction","Service recovery","Safety","Bed Bugs","Other"] as const;
const owners=["Reception","Cleaning","Maintenance","Bar","Activities","Management"] as const;

export default function GuestIssueCapture311({buttonLabel="+ Guest complaint / request",compact=false,onSaved,initialOpen=false,onCancel}:Props){
 const [open,setOpen]=useState(initialOpen),[pms,setPms]=useState<CloudbedsTodaySnapshot|null>(null),[pmsError,setPmsError]=useState("");
 const [roomId,setRoomId]=useState(""),[reservationID,setReservationID]=useState(""),[context,setContext]=useState<CloudbedsReservationContext|null>(null),[contextError,setContextError]=useState(""),[contextLoading,setContextLoading]=useState(false);
 const [category,setCategory]=useState<(typeof categories)[number]>("Request"),[severity,setSeverity]=useState<"low"|"medium"|"high"|"critical">("medium"),[opsOwner,setOpsOwner]=useState<(typeof owners)[number]>("Reception"),[detail,setDetail]=useState(""),[saved,setSaved]=useState(""),[saveError,setSaveError]=useState(""),[saving,setSaving]=useState(false);
 const [past,setPast]=useState(false),[checkoutDate,setCheckoutDate]=useState(""),[departures,setDepartures]=useState<Departure[]>([]);
 const [lookup,setLookup]=useState(""),[retryLookup,setRetryLookup]=useState(0);
 const draft=useStaffDraft(initialOpen?"guest-case:quick":"guest-case:desk");
 const security=useSyncExternalStore(subscribeClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot);
 const submission=useRef<(GuestCaseSubmission&{resetVersion:number})|null>(null),busy=useRef(false),mounted=useRef(true),recoveryScope=useRef('');
 const [recoveryBlocked,setRecoveryBlocked]=useState(false);
 const [receipt,setReceipt]=useState<{id:string;pending:boolean}|null>(null),[attempted,setAttempted]=useState(false);
 const [conductOffense,setConductOffense]=useState<GuestConductOffense>("NOISE_AFTER_QUIET_HOURS"),[conductContext,setConductContext]=useState("");
 const intake=useGuestIssueIntake(draft,attempted&&submission.current?JSON.parse(submission.current.body).intake:undefined);

 useEffect(()=>{if(!open||past)return;let active=true;const load=()=>fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds in-house guests unavailable");return j as CloudbedsTodaySnapshot}).then(j=>{if(active){setPms(j);setPmsError("")}}).catch(e=>{if(active){setPms(null);setPmsError(e instanceof Error?e.message:"Cloudbeds in-house guests unavailable")}});void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer)}},[open,past]);
 useEffect(()=>{
  setDepartures([]);setLookup("");
  if(!open||!past||!checkoutDate||attempted||security.phase!=="VERIFIED")return;
  let active=true;
  setLookup("Checking departures…");
  void fetch("/api/guest-care?checkoutDate="+encodeURIComponent(checkoutDate),{cache:"no-store"})
   .then(async r=>{const body=await r.json();if(!r.ok||!body.ok||!Array.isArray(body.departures))throw Error(body.error||"Departures unavailable.");
    if(active){setDepartures(body.departures);setLookup(body.departures.length?"":"No confirmed checkouts for this date.")}})
   .catch(err=>{if(active)setLookup(err instanceof Error?err.message:"Departures unavailable.")});
  return()=>{active=false};
 },[open,past,checkoutDate,attempted,retryLookup,security.identity,security.phase]);
 function chooseStay(history:boolean,day=""){
  const next=history&&category!=="Guest Conduct & Safety"?"Complaint":category;
  const changes={past:history?"yes":"",checkoutDate:day,roomId:"",reservationID:"",category:next};
  draft.update(changes);setCategory(next);setPast(history);setCheckoutDate(day);
  setDepartures([]);setRoomId("");setReservationID("");setContext(null);setContextLoading(false);setSaveError("");
 }
 useEffect(()=>{if(!open||past||!reservationID){setContext(null);setContextError("");return}let active=true;setContextLoading(true);setContextError("");fetch(`/api/integrations/cloudbeds/reservation-context?reservationID=${encodeURIComponent(reservationID)}`,{cache:"no-store"}).then(async response=>{const body=await response.json() as CloudbedsReservationContext&{error?:string};if(!response.ok||!body.ok)throw new Error(body.error||"Reservation context unavailable.");return body}).then(body=>{if(active)setContext(body)}).catch(error=>{if(active){setContext(null);setContextError(error instanceof Error?error.message:"Reservation context unavailable.")}}).finally(()=>{if(active)setContextLoading(false)});return()=>{active=false}},[open,reservationID,past]);

 const roomOptions=useMemo<RoomOption[]>(()=>{if(!pms)return[];const byRoom=new Map<string,RoomOption>();for(const stay of pms.inHouse){if(stay.status.toLowerCase()!=="checked_in")continue;for(const unit of stay.assignedRooms){const mapping=mapCloudbedsUnit(unit.roomID,unit.roomName);if(!mapping.houseRoomId||!mapping.houseRoomNumber)continue;const room=apapacho.rooms.find(r=>r.id===mapping.houseRoomId);if(!room)continue;const current=byRoom.get(room.id)??{id:room.id,number:mapping.houseRoomNumber,name:room.name,reservations:[]};if(!current.reservations.some(r=>r.reservationID===stay.reservationID))current.reservations.push({reservationID:stay.reservationID,guestName:stay.guestName,checkOut:stay.checkOut});byRoom.set(room.id,current)}}return[...byRoom.values()].sort((a,b)=>a.number-b.number).map(room=>({...room,reservations:room.reservations.sort((a,b)=>a.guestName.localeCompare(b.guestName))}))},[pms]);
 const selectedRoom=roomOptions.find(room=>room.id===roomId)||null,selectedReservation=past?departures.find(row=>row.reservationID===reservationID&&row.checkOut===checkoutDate):selectedRoom?.reservations.find(row=>row.reservationID===reservationID)||null,isBedBug=category==="Bed Bugs",isConduct=category==="Guest Conduct & Safety",conductDefinition=isConduct?guestConductDefinition(conductOffense):null;
 const signals=useMemo(()=>context?[...context.guestRequirements.map(value=>`Guest requirement · ${value}`),...context.customFields.map(row=>`${row.name} · ${row.value}`),...context.notes.map(value=>`Reservation note · ${value}`)]:[],[context]);
 const useSignal=(signal:string)=>{const next=detail.trim()?`${detail.trim()}\n${signal}`:signal;draft.update({detail:next,category:category==="Request"?"Special Request":category});setDetail(next);if(category==="Request")setCategory("Special Request")};
 const happened=intake.value.happened.at;
 const occurredDay=happened&&Number.isFinite(Date.parse(happened))?new Date(Date.parse(happened)-360*60000).toISOString().slice(0,10):"";
 const outsideStay=past&&isConduct&&occurredDay&&(occurredDay>checkoutDate||
  Boolean(selectedReservation&&"checkIn" in selectedReservation&&occurredDay<String(selectedReservation.checkIn)));
 const timelineVisible=(category!=="Request"&&category!=="Special Request")||severity==="critical"||
  Boolean(intake.value.alertId||intake.value.risk==="yes"||intake.value.risk==="unsure"||happened||intake.value.received.at||intake.invalid||intake.value.firstAction||intake.value.reportedBy||intake.value.receivedBy||intake.value.channel);
 const incomplete=(!past&&!selectedRoom)||!selectedReservation||detail.trim().length<3||Boolean(outsideStay||intake.invalid)||intake.blocked;
 const reset=()=>{setPast(false);setCheckoutDate("");setDepartures([]);setRoomId("");setReservationID("");setContext(null);setContextError("");setCategory("Request");setSeverity("medium");setOpsOwner("Reception");setConductOffense("NOISE_AFTER_QUIET_HOURS");setConductContext("");setDetail("");setSaved("");setSaveError("");setSaving(false);submission.current=null;busy.current=false;setReceipt(null);setAttempted(false)};const close=()=>{if(busy.current||intake.sending)return;setOpen(false);if(!submission.current||receipt&&!receipt.pending)reset();onCancel?.()};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{
  const scope=JSON.stringify([security.identity,security.resetVersion]);if(recoveryScope.current!==scope){recoveryScope.current=scope;reset();setRecoveryBlocked(false);}if(security.phase!=='VERIFIED'||submission.current)return;
  try{const pending=pendingGuestCaseSubmission(security);if(!pending)return;const p=JSON.parse(pending.body);submission.current={...pending,resetVersion:security.resetVersion};setAttempted(true);setPast(Boolean(p.checkoutDate));setCheckoutDate(p.checkoutDate||"");setRoomId(p.roomId||'');setReservationID(p.reservationID);setCategory(p.action==='CREATE_CONDUCT'?'Guest Conduct & Safety':p.category);setDetail(p.detail);if(p.action==='CREATE_CONDUCT'){setConductOffense(p.offense);setConductContext(p.qualifiers?.observableContext||'');}else{setSeverity(p.severity);setOpsOwner(p.opsOwner);}setSaveError('An earlier submission still needs confirmation. Retry the original submission; do not record it again.');}
  catch{setRecoveryBlocked(true);setSaveError('Saved retry details could not be read safely. Check Guest care before starting another incident.');}
 },[security.identity,security.resetVersion,security.phase]);
 useEffect(()=>{
  if(!open || submission.current || security.phase!=='VERIFIED')return;
  const f=draft.read();
  if(!Object.keys(f).length)return;
  setPast(f.past==='yes');setCheckoutDate(f.checkoutDate||'');setRoomId(f.roomId||'');setReservationID(f.reservationID||'');setDetail(f.detail||'');
  if(categories.includes(f.category as typeof category))setCategory(f.category as typeof category);
  if(['low','medium','high','critical'].includes(f.severity))setSeverity(f.severity as typeof severity);
  if(owners.includes(f.opsOwner as typeof opsOwner))setOpsOwner(f.opsOwner as typeof opsOwner);
  if(f.conductOffense)setConductOffense(f.conductOffense as GuestConductOffense);
  setConductContext(f.conductContext||'');
 },[open,security.identity,security.phase]);
 const submit=async()=>{
  if(recoveryBlocked||busy.current||receipt&&!receipt.pending||!submission.current&&incomplete)return;
  const authority=getClientSecuritySnapshot();
  if(authority.phase!=='VERIFIED'){setSaveError('Session verification is required before saving. Your draft is retained.');return;}
  if(submission.current&&(submission.current.identity!==authority.identity||submission.current.resetVersion!==authority.resetVersion)){setSaveError('Access changed. Reopen under the original authorized account.');return;}
  const firstAttempt=!submission.current;
  busy.current=true;setSaving(true);setSaveError('');
  try{
   if(!submission.current){
    if(!selectedReservation||!past&&!selectedRoom)return;
    const originalStay=past?{checkoutDate,guest:selectedReservation.guestName}:{};
    const location=!selectedRoom?undefined:`Room ${String(selectedRoom.number).padStart(2,"0")} · ${selectedRoom.name}`,payload=isConduct?{action:"CREATE_CONDUCT",requestId:crypto.randomUUID(),...originalStay,reservationID:selectedReservation.reservationID,offense:conductOffense,qualifiers:conductContext.trim()?{observableContext:conductContext.trim()}:undefined,detail:detail.trim(),occurredAt:happened||"",roomId:selectedRoom?.id,location}:{action:"CREATE",...(past?{checkoutDate}:{}),requestId:crypto.randomUUID(),guest:selectedReservation.guestName,reservationID:selectedReservation.reservationID,category,severity:isBedBug?"critical":severity,detail:detail.trim(),immediateAction:isBedBug?`BED_BUG_SUSPECTED · Cloudbeds reservation ${selectedReservation.reservationID}`:`Cloudbeds reservation ${selectedReservation.reservationID} · source Cloudbeds reservation context/manual guest report`,guestOwner:"Reception",opsOwner:isBedBug?"Management":opsOwner,containment:isBedBug,roomId:selectedRoom?.id,location};
    const pending={body:JSON.stringify({...payload,intake:intake.value}),identity:authority.identity!,guestLabel:selectedReservation.guestName,categoryLabel:category};
    try{retainGuestCaseSubmission(pending,authority)}catch{setSaveError('This browser cannot retain the retry safely. Nothing was submitted. Reopen Guest issue to recover any earlier submission.');return;}
    submission.current={...pending,resetVersion:authority.resetVersion};setAttempted(true);
   }
   const original=submission.current;
   const response=await fetch('/api/guest-care',{method:'POST',headers:{'content-type':'application/json'},body:original.body}),body=await response.json().catch(()=>null);
   const current=getClientSecuritySnapshot();if(current.identity!==authority.identity||current.resetVersion!==authority.resetVersion)return;
   // Only unlock a first submission explicitly rejected before persistence.
   // An ambiguous retry must keep its original identity until confirmed.
   if(firstAttempt&&past&&response.status===422&&body?.stayRejected===true){
    confirmGuestCaseSubmission(original,authority);submission.current=null;setAttempted(false);
    setReservationID("");draft.change("reservationID","");setSaveError(body.error);return;
   }
   if(body?.caseRecord?.id&&(body.ok||body.persisted===true)){
    const pending=body.followUpPending===true;
    refreshOpsSafety();
    if(!pending){draft.clear();try{confirmGuestCaseSubmission(original,authority)}catch{/* The original ID remains safe to replay if local cleanup is unavailable. */}}
    if(!mounted.current)return;
    setReceipt({id:body.caseRecord.id,pending});setSaved(original.guestLabel+' · '+original.categoryLabel+' saved · '+body.caseRecord.id);
    if(pending)setSaveError(body.error||'Case saved; required follow-up confirmation is pending. Retry this same submission.');
    if(!pending)void Promise.resolve().then(()=>onSaved?.()).catch(()=>{if(mounted.current)setSaveError('Case saved, but the surrounding view could not refresh. Reopen Guest care to find the saved case.')});return;
   }
   throw new Error(body?.error||('Save confirmation unavailable ('+response.status+').'));
  }catch(error){const current=getClientSecuritySnapshot();if(mounted.current&&current.identity===authority.identity&&current.resetVersion===authority.resetVersion)setSaveError((error instanceof Error?error.message:'Save confirmation unavailable.')+' The case may already be saved. Retry this same submission; its original details are retained.');}
  finally{const current=getClientSecuritySnapshot();if(mounted.current&&current.identity===authority.identity&&current.resetVersion===authority.resetVersion){busy.current=false;setSaving(false);}}
 };

 return <><button type="button" className={compact?styles.compactButton:"btn primary"} onClick={()=>setOpen(true)}>{buttonLabel}</button>{open&&<div className={styles.backdrop} role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><section className={styles.modal} role="dialog" aria-modal="true" aria-label="Log guest complaint or request">
  <div className={styles.head}><div><span>Guest care · live Cloudbeds occupancy + reservation context</span><h2>Log complaint / request</h2></div><button type="button" onClick={close}>×</button></div>
  {!attempted&&intake.riskPanel(category,isConduct?guestConductSeverity(conductDefinition?.level??null):severity,conductDefinition?.level,selectedRoom?.id)}
  <p className={styles.policy}>{past?"Choose the original checkout date and reservation. This report does not affect the current occupant or automatically blacklist anyone.":"Choose the occupied room and active reservation. For an earlier stay, select Checked out."}</p>
  {isBedBug&&<p className={styles.policy}><b>Containment control:</b> logging this case immediately holds the selected room in BED BUG CONTAINMENT and escalates the governed case to Management. Reopening requires verified resolution.</p>}{category==="Safety"&&<p className={styles.policy}><b>Safety:</b> use this for independent security, damage or physical-safety conditions. For a guest offense or behavior incident, select Guest Conduct &amp; Safety so the approved policy response cannot be bypassed.</p>}{isConduct&&<p className={styles.policy}><b>Conduct policy:</b> report the offense and observable facts. House OS assigns Level 1–4 from the approved policy. Other / not listed stays unresolved as MANAGEMENT REVIEW REQUIRED.</p>}{draft.error&&<p role="alert">{draft.error}</p>}{!past&&pmsError&&<div className={styles.error}>{pmsError}</div>}{saveError&&<div role="alert" className={styles.error}>{saveError}</div>}{receipt&&<p role="status">{saved} · {receipt.pending?"Follow-up pending":"Required follow-up confirmed"}. <a href={"/operations/guest-care?case="+encodeURIComponent(receipt.id)+"&timeline=open"}>Open incident timeline</a></p>}
  <fieldset className={styles.form} disabled={attempted||intake.sending} style={{border:0,padding:0,margin:0,minWidth:0}}><div className={styles.detail} role="group" aria-label="Guest stay">
   <button type="button" className={past?"btn":"btn primary"} aria-pressed={!past} onClick={()=>{if(past)chooseStay(false)}}>In house</button>{" "}
   <button type="button" className={past?"btn primary":"btn"} aria-pressed={past} onClick={()=>{if(!past)chooseStay(true)}}>Checked out</button>
  </div>
  {past?<><label><span>1 · Checkout date (Mexico City)</span><input type="date" max={deskDay()} value={checkoutDate} onChange={e=>chooseStay(true,e.target.value)}/></label>
   <label><span>2 · Checked-out reservation / guest</span><select value={reservationID} disabled={!departures.length} onChange={e=>{draft.change("reservationID",e.target.value);setReservationID(e.target.value)}}>
    <option value="">{checkoutDate?"Select previous guest":"Choose date first"}</option>{departures.map(g=><option key={g.reservationID} value={g.reservationID}>{g.guestName} · {g.reservationID} · {g.checkIn} – {g.checkOut}</option>)}</select></label>
    {lookup&&<div role="status">{lookup}{lookup!=="Checking departures…"&&<button type="button" className="btn" onClick={()=>setRetryLookup(n=>n+1)}>Retry lookup</button>}</div>}
   </>:<><label><span>1 · Room</span><select value={roomId} onChange={e=>{draft.update({roomId:e.target.value,reservationID:""});setRoomId(e.target.value);setReservationID("");setContext(null)}}><option value="">Select occupied room</option>{roomOptions.map(room=><option key={room.id} value={room.id}>Room {String(room.number).padStart(2,"0")} · {room.name} · {room.reservations.length} active</option>)}</select></label><label><span>2 · Active reservation / guest</span><select value={reservationID} disabled={!selectedRoom} onChange={e=>{draft.change("reservationID",e.target.value);setReservationID(e.target.value)}}><option value="">{selectedRoom?"Select checked-in reservation":"Choose room first"}</option>{selectedRoom?.reservations.map(row=><option key={row.reservationID} value={row.reservationID}>{row.guestName} · {row.reservationID}{row.checkOut?` · out ${row.checkOut}`:""}</option>)}</select></label></>}<label><span>3 · Guest issue type</span><select value={category} onChange={e=>{const next=e.target.value as (typeof categories)[number];draft.update(next==="Bed Bugs"?{category:next,severity:"critical",opsOwner:"Management"}:{category:next});setCategory(next);if(next==="Bed Bugs"){setSeverity("critical");setOpsOwner("Management")}}}>{categories.filter(value=>!past||value==="Complaint"||value==="Guest Conduct & Safety").map(value=><option key={value}>{value}</option>)}</select></label>{isConduct?<><label><span>4 · What happened?</span><select value={conductOffense} onChange={e=>{draft.change("conductOffense",e.target.value);setConductOffense(e.target.value as GuestConductOffense)}}>{guestConductOffenses.map(value=><option key={value.offense} value={value.offense}>{value.label}</option>)}</select></label><label><span>Observable context qualifier (optional)</span><input value={conductContext} onChange={e=>{draft.change("conductContext",e.target.value);setConductContext(e.target.value)}} placeholder="For example: cooperative, repeated, immediate danger"/></label><div className={styles.policyResult}><b>{conductDefinition?.level?`POLICY LEVEL ${conductDefinition.level}`:"MANAGEMENT REVIEW REQUIRED"}</b><span>{guestConductRequiredActions(conductDefinition?.level??null).join(" ")}</span></div></>:<><label><span>Severity</span><select value={isBedBug?"critical":severity} disabled={isBedBug} onChange={e=>{draft.change("severity",e.target.value);setSeverity(e.target.value as typeof severity)}}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label><label><span>Operational owner</span><select value={isBedBug?"Management":opsOwner} disabled={isBedBug} onChange={e=>{draft.change("opsOwner",e.target.value);setOpsOwner(e.target.value as (typeof owners)[number])}}>{owners.map(value=><option key={value}>{value}</option>)}</select></label></>}<label className={styles.detail}><span>{isConduct?"Observable facts":"What happened / what is requested"}</span><textarea value={detail} onChange={e=>{draft.change("detail",e.target.value);setDetail(e.target.value)}} rows={4} placeholder={isConduct?"Record observable conduct without assumptions or diagnosis.":"Record the guest's actual request or complaint and the observable condition."}/></label>
   {timelineVisible&&(!past||selectedReservation||attempted||intake.invalid)&&intake.timeline}
  </fieldset>
  {selectedReservation&&<div className={styles.selection}><b>{selectedReservation.guestName}</b><span>Reservation {selectedReservation.reservationID} · {selectedRoom?`Room ${String(selectedRoom.number).padStart(2,"0")}`:""} · checkout {selectedReservation.checkOut||"—"}</span></div>}
  {!past&&selectedReservation&&<div className={styles.selection}><b>Reservation context</b><span>{contextLoading?"Reading Cloudbeds requirements, custom fields and notes…":contextError?`Unavailable · ${contextError}`:signals.length?`${signals.length} signal${signals.length===1?"":"s"} found`:"No requirements / custom fields / notes returned."}</span>{signals.length>0&&<div className="buttonrow" style={{marginTop:8,flexWrap:"wrap"}}>{signals.map((signal,index)=><button className="btn" type="button" key={`${signal}-${index}`} onClick={()=>useSignal(signal)}>Use · {signal.length>70?`${signal.slice(0,67)}…`:signal}</button>)}</div>}</div>}
  {!attempted&&incomplete&&<p role="status">{!selectedReservation?(past?"Select the original checkout date and guest.":"Choose a room and guest."):intake.blocked?"Confirm the Ops alert above before filing.":intake.invalid?intake.invalid:outsideStay?"Enter the incident time during the original stay.":"Describe what happened in at least three characters."}</p>}
  {attempted&&past&&<p role="status">{submission.current?.guestLabel} · {reservationID} · Checked out {checkoutDate}</p>}
  <div className={styles.actions}>{saved&&<span>{saved}</span>}<button type="button" className="btn" disabled={saving} onClick={close}>{receipt&&!receipt.pending?"Close":"Close / keep draft"}</button><button type="button" className="btn primary" disabled={recoveryBlocked||saving||Boolean(receipt&&!receipt.pending)||!attempted&&incomplete} onClick={()=>void submit()}>{saving?"Saving…":receipt?.pending?"Retry required follow-up":attempted&&!receipt?"Retry same submission":receipt?"Saved":"Log guest case"}</button></div>
 </section></div>}</>;
}
