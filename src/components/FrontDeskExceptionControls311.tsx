"use client";

import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {activeBedDiscrepancies,lateCheckoutSchedule,lateCheckoutStage,openBedBlockUnitIds} from "@/domain/front-desk-controls";
import type {GuestCase} from "@/domain/types";
import {workTitle,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {useSharedState} from "@/lib/use-shared-state";
import styles from "./FrontDeskExceptionControls311.module.css";

type BedAssignment={reservationID:string;guestName:string;unitID:string;unitName:string;roomId:string|null;roomNumber:number|null;roomName:string|null;bedNumber:number|null};
type PhysicalUnit={unitID:string;unitName:string;roomId:string|null;roomNumber:number|null;roomName:string|null;bedNumber:number|null};
type LateAction="CONTACT"|"BELONGINGS"|"EXTRA_NIGHT";
type LateCheckoutApproval={reservationID:string;guestName:string;checkoutMinute:number;checkoutTime:string;reminderMinute:number;reminderTime:string;approvedBy:string;approvedAt:string;note?:string};
type QueueState="OVERDUE"|"DUE NOW"|"BLOCKING OPERATION"|"FOLLOW-UP DUE"|"WAITING";
type QueueItem=
 |{kind:"departure";key:string;priority:number;state:QueueState;stay:CloudbedsStay;approval:LateCheckoutApproval|null;checkoutMinute:number;reminderMinute:number}
 |{kind:"case";key:string;priority:number;state:QueueState;item:GuestCase};

const normalizeApprovals=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,LateCheckoutApproval>:{};
const mexicoMinute=()=>{const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(p.find(x=>x.type==="hour")?.value||0)*60+Number(p.find(x=>x.type==="minute")?.value||0)};
const parseTime=(value:string)=>{const [hour,minute]=value.split(":").map(Number);return Number.isFinite(hour)&&Number.isFinite(minute)?hour*60+minute:null};
const formatMinute=(value:number)=>`${String(Math.floor((value%1440)/60)).padStart(2,"0")}:${String(value%60).padStart(2,"0")}`;
const remainingLabel=(now:number,due:number)=>now<due?`${due-now} MIN REMAINING`:now===due?"DUE NOW":`${now-due} MIN OVERDUE`;
const bedLabel=(row:{roomNumber:number|null;roomName:string|null;bedNumber:number|null;unitName:string})=>row.roomNumber?`Room ${String(row.roomNumber).padStart(2,"0")}${row.bedNumber?` · Bed ${row.bedNumber}`:""} · ${row.roomName||row.unitName}`:row.unitName;
const departureLocation=(stay:CloudbedsStay)=>{const unit=stay.assignedRooms[0];if(!unit)return{roomId:undefined,location:"Room not mapped"};const mapped=mapCloudbedsUnit(unit.roomID,unit.roomName);return{roomId:mapped.houseRoomId||undefined,location:mapped.houseRoomNumber?`Room ${String(mapped.houseRoomNumber).padStart(2,"0")} · ${mapped.houseRoomName||unit.roomName}`:unit.roomName};};

export default function FrontDeskExceptionControls311(){
 const {state,addGuestCase,completeGuestFollowUp,addAudit}=useHouseRuntime();
 const [pms,setPms]=useState<CloudbedsTodaySnapshot|null>(null);
 const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
 const [sourceError,setSourceError]=useState("");
 const [operator,setOperator]=useState("Front Desk");
 const [expectedUnitID,setExpectedUnitID]=useState("");
 const [observedUnitID,setObservedUnitID]=useState("");
 const [detail,setDetail]=useState("");
 const [busy,setBusy]=useState("");
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [lateModal,setLateModal]=useState<CloudbedsStay|null>(null);
 const [lateTime,setLateTime]=useState("12:00");
 const [reminderTime,setReminderTime]=useState("11:45");
 const [lateNote,setLateNote]=useState("");
 const date=queue?.date||pms?.date||state.operatingDate;
 const {work,commitWork,sync}=useCloudbedsWorkState(date);
 const {state:approvals,commit:commitApprovals,sync:approvalSync}=useSharedState<Record<string,LateCheckoutApproval>>(`frontdesk-late-checkout-${state.operatingDate}`,{},`houseos-frontdesk-late-checkout-${state.operatingDate}`,{normalize:normalizeApprovals});

 useEffect(()=>{
  let active=true;
  fetch("/api/auth/access",{cache:"no-store"}).then(r=>r.json()).then(j=>{if(active&&j?.ok)setOperator(j.profile?.label||j.user?.name||j.user?.email||"Front Desk")}).catch(()=>{});
  const load=()=>Promise.all([
   fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds live house unavailable");return j as CloudbedsTodaySnapshot}),
   fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds turnover queue unavailable");return j as CloudbedsWorkQueue}),
  ]).then(([today,ops])=>{if(active){setPms(today);setQueue(ops);setSourceError("")}}).catch(e=>{if(active)setSourceError(e instanceof Error?e.message:"Cloudbeds Front Desk controls unavailable")});
  void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer)};
 },[state.operatingDate]);

 const nowMinute=mexicoMinute();
 const lateDepartures=useMemo(()=>{const rows=(pms?.departures??[]).filter(stay=>stay.status.toLowerCase()==="checked_in");const seen=new Set<string>();return rows.filter(row=>{if(seen.has(row.reservationID))return false;seen.add(row.reservationID);return true})},[pms]);
 const liveDepartureIds=useMemo(()=>new Set(lateDepartures.map(row=>row.reservationID)),[lateDepartures]);
 const actionLogged=(reservationID:string,key:LateAction)=>state.guestCases.some(item=>item.category==="Late checkout"&&item.reservationID===reservationID&&item.immediateAction?.includes(`LATE_CHECKOUT:${key}`));
 const discrepancies=useMemo(()=>activeBedDiscrepancies(state.guestCases),[state.guestCases]);
 const blockedUnitIDs=useMemo(()=>openBedBlockUnitIds(state.guestCases),[state.guestCases]);

 const assignments=useMemo<BedAssignment[]>(()=>{
  if(!pms)return[];const rows:BedAssignment[]=[];
  for(const stay of pms.inHouse){if(stay.status.toLowerCase()!=="checked_in")continue;for(const unit of stay.assignedRooms){const m=mapCloudbedsUnit(unit.roomID,unit.roomName);rows.push({reservationID:stay.reservationID,guestName:stay.guestName,unitID:unit.roomID,unitName:unit.roomName,roomId:m.houseRoomId,roomNumber:m.houseRoomNumber,roomName:m.houseRoomName,bedNumber:m.bedNumber})}}
  return rows.sort((a,b)=>(a.roomNumber??999)-(b.roomNumber??999)||(a.bedNumber??999)-(b.bedNumber??999)||a.guestName.localeCompare(b.guestName));
 },[pms]);
 const physicalUnits=useMemo<PhysicalUnit[]>(()=>{
  if(!pms)return[];const source=pms.housekeeping.length?pms.housekeeping:pms.rooms;return source.map(unit=>{const m=mapCloudbedsUnit(unit.roomID,unit.roomName);return{unitID:unit.roomID,unitName:unit.roomName,roomId:m.houseRoomId,roomNumber:m.houseRoomNumber,roomName:m.houseRoomName,bedNumber:m.bedNumber}}).filter(row=>row.roomId).sort((a,b)=>(a.roomNumber??999)-(b.roomNumber??999)||(a.bedNumber??999)-(b.bedNumber??999));
 },[pms]);
 const expected=assignments.find(row=>row.unitID===expectedUnitID)||null;
 const observed=physicalUnits.find(row=>row.unitID===observedUnitID)||null;

 const openLateApproval=(stay:CloudbedsStay)=>{
  const existing=approvals[stay.reservationID];
  const suggested=Math.min(23*60+45,Math.max(12*60,nowMinute+30));
  const checkout=existing?.checkoutMinute??suggested;
  setLateModal(stay);setLateTime(existing?.checkoutTime??formatMinute(checkout));setReminderTime(existing?.reminderTime??formatMinute(Math.max(0,checkout-15)));setLateNote(existing?.note??"");setError("");
 };
 const saveLateApproval=async()=>{
  if(!lateModal)return;
  const checkoutMinute=parseTime(lateTime),reminderMinute=parseTime(reminderTime);
  if(checkoutMinute===null||reminderMinute===null){setError("Enter a valid late checkout time and reminder time.");return}
  if(checkoutMinute<=nowMinute){setError("Approved late checkout must be later than the current CDMX time.");return}
  if(reminderMinute>=checkoutMinute){setError("Reminder must be before the approved checkout time.");return}
  const row:LateCheckoutApproval={reservationID:lateModal.reservationID,guestName:lateModal.guestName,checkoutMinute,checkoutTime:formatMinute(checkoutMinute),reminderMinute,reminderTime:formatMinute(reminderMinute),approvedBy:operator,approvedAt:new Date().toISOString(),note:lateNote.trim()||undefined};
  setBusy("late-approval");
  await commitApprovals(current=>({...current,[lateModal.reservationID]:row}));
  for(const item of state.guestCases.filter(item=>item.status!=="RESOLVED"&&item.category==="Late checkout"&&item.reservationID===lateModal.reservationID))completeGuestFollowUp(item.id,"RECOVERED",`Late checkout approved until ${row.checkoutTime} by ${operator}`);
  addAudit("LATE_CHECKOUT_APPROVED",`${lateModal.guestName} · reservation ${lateModal.reservationID} · approved until ${row.checkoutTime} · reminder ${row.reminderTime}${row.note?` · ${row.note}`:""}`,operator);
  setNotice(`${lateModal.guestName} · late checkout approved until ${row.checkoutTime} · reminder ${row.reminderTime}`);setLateModal(null);setBusy("");
 };
 const removeLateApproval=async()=>{
  if(!lateModal)return;const reservationID=lateModal.reservationID,guestName=lateModal.guestName;
  setBusy("late-approval");await commitApprovals(current=>{const next={...current};delete next[reservationID];return next});addAudit("LATE_CHECKOUT_REVERTED",`${guestName} · reservation ${reservationID} · approved late checkout removed · standard 11:00 deadline restored`,operator);setNotice(`${guestName} · standard 11:00 checkout restored`);setLateModal(null);setBusy("");
 };

 const logLateAction=(stay:CloudbedsStay,key:LateAction,checkoutMinute:number)=>{
  const schedule=lateCheckoutSchedule(checkoutMinute);
  const copy:Record<LateAction,{label:string;detail:string;due:string;severity:"medium"|"high"}>={
   CONTACT:{label:`${formatMinute(schedule.checkoutMinute)} checkout contact`,detail:`Guest remained checked in at the active checkout deadline of ${formatMinute(schedule.checkoutMinute)}. Front Desk contacted / attempted to contact the guest and requested immediate checkout.`,due:`Today ${formatMinute(schedule.belongingsMinute)} · confirm checkout or execute belongings action`,severity:"medium"},
   BELONGINGS:{label:`${formatMinute(schedule.belongingsMinute)} belongings action`,detail:`Guest remained unresolved one hour after the active checkout deadline. Front Desk executed the late-checkout belongings action and moved belongings to Reception as required by house procedure.`,due:`Today ${formatMinute(schedule.extraNightMinute)} · confirm resolution or execute extra-night action`,severity:"high"},
   EXTRA_NIGHT:{label:`${formatMinute(schedule.extraNightMinute)} extra-night action`,detail:`Guest remained unresolved two and a half hours after the active checkout deadline. Front Desk executed the extra-night charge action according to house procedure. Follow-up is required to confirm checkout, payment and bed release.`,due:"Today · confirm guest checkout, payment and physical bed release",severity:"high"},
  };
  const row=copy[key],loc=departureLocation(stay);
  for(const item of state.guestCases.filter(item=>item.status!=="RESOLVED"&&item.category==="Late checkout"&&item.reservationID===stay.reservationID))completeGuestFollowUp(item.id,"RECOVERED",`Superseded by ${row.label}`);
  addGuestCase({guest:stay.guestName,reservationID:stay.reservationID,category:"Late checkout",severity:row.severity,detail:row.detail,immediateAction:`LATE_CHECKOUT:${key} · ${row.label}`,guestOwner:"Reception",opsOwner:"Reception",roomId:loc.roomId,location:loc.location,followUpStatus:"DUE",followUpDue:row.due,guestOutcome:"UNKNOWN"});
  addAudit("LATE_CHECKOUT",`${stay.guestName} · reservation ${stay.reservationID} · ${row.label} logged · follow-up ${row.due}`,operator);
  setNotice(`${stay.guestName} · ${row.label} logged and follow-up alert created`);
 };

 const reportWrongBed=async()=>{
  setError("");setNotice("");
  if(!expected||!observed){setError("Choose the Cloudbeds-assigned bed and the bed where the guest was physically found.");return}
  if(expected.unitID===observed.unitID){setError("The observed bed matches Cloudbeds. No wrong-bed discrepancy exists.");return}
  const ids=[...new Set([expected.unitID,observed.unitID])];setBusy("wrong-bed");
  try{
   const message=`Cloudbeds assigns ${expected.guestName} to ${bedLabel(expected)}; Front Desk physically found the guest in ${bedLabel(observed)}. Both physical units are blocked from READY / turnover release until Front Desk reconciles the assignment.${detail.trim()?` Note: ${detail.trim()}`:""}`;
   addGuestCase({guest:expected.guestName,reservationID:expected.reservationID,category:"Wrong bed",severity:"high",detail:message,immediateAction:`BED_DISCREPANCY · expected ${expected.unitID} · observed ${observed.unitID}`,guestOwner:"Reception",opsOwner:"Reception",roomId:expected.roomId||undefined,location:bedLabel(expected),blockedUnitIds:ids,followUpStatus:"DUE",followUpDue:"NOW · reconcile physical bed with Cloudbeds",guestOutcome:"UNKNOWN"});
   const affected=(queue?.turnover??[]).filter(item=>item.roomID&&ids.includes(item.roomID));
   await Promise.all(affected.map(item=>commitWork(item.id,current=>({...current,status:"REJECTED",verifier:operator,rejectionReason:`Wrong-bed discrepancy · ${expected.guestName} · Front Desk reconciliation required`}))));
   addAudit("BED_DISCREPANCY",`${expected.guestName} · reservation ${expected.reservationID} · expected ${bedLabel(expected)} · observed ${bedLabel(observed)} · ${ids.length} physical unit${ids.length===1?"":"s"} blocked`,operator);
   setExpectedUnitID("");setObservedUnitID("");setDetail("");setNotice(`${expected.guestName} · wrong-bed discrepancy logged · affected beds blocked`);
  }catch(e){setError(e instanceof Error?e.message:"Could not save wrong-bed discrepancy")}
  finally{setBusy("")}
 };

 const resolveCase=(id:string,label:string)=>{
  const note=window.prompt("What confirms this is resolved?","Resolved and verified by Front Desk");if(note===null)return;
  completeGuestFollowUp(id,"RECOVERED",note.trim()||"Resolved and verified by Front Desk");
  addAudit("FRONT_DESK_FOLLOWUP",`${label} · resolved · ${note.trim()||"Front Desk verified resolution"}`,operator);
  setNotice(`${label} · resolved`);
 };

 const openActions=useMemo<QueueItem[]>(()=>{
  const rows:QueueItem[]=[];
  for(const stay of lateDepartures){
   const approval=approvals[stay.reservationID]??null,checkoutMinute=approval?.checkoutMinute??11*60,reminderMinute=approval?.reminderMinute??checkoutMinute-15;
   const stateLabel:QueueState=nowMinute>=checkoutMinute?"OVERDUE":nowMinute>=reminderMinute?"DUE NOW":"WAITING";
   rows.push({kind:"departure",key:`departure-${stay.reservationID}`,priority:stateLabel==="OVERDUE"?0:stateLabel==="DUE NOW"?1:4,state:stateLabel,stay,approval,checkoutMinute,reminderMinute});
  }
  for(const item of state.guestCases){
   if(item.status==="RESOLVED")continue;
   if(item.category==="Late checkout"&&item.reservationID&&liveDepartureIds.has(item.reservationID))continue;
   const blocking=(item.blockedUnitIds?.length??0)>0;
   const stateLabel:QueueState=blocking?"BLOCKING OPERATION":item.followUpStatus==="DUE"?"FOLLOW-UP DUE":"WAITING";
   rows.push({kind:"case",key:`case-${item.id}`,priority:blocking?2:item.followUpStatus==="DUE"?3:4,state:stateLabel,item});
  }
  return rows.sort((a,b)=>a.priority-b.priority||a.key.localeCompare(b.key));
 },[lateDepartures,approvals,nowMinute,state.guestCases,liveDepartureIds]);

 return <>
  <section className={`card ${styles.openActions}`}><div className="cardhead"><h3>Open Guest Actions</h3><span>{openActions.length} OPEN · OVERDUE → DUE NOW → BLOCKING → FOLLOW-UP → WAITING</span></div><p className="policy">One Front Desk queue for exceptions and follow-up. House OS keeps the internal distinction for audit and reporting, but the shift works from one ordered action list.</p>{sourceError&&<p className={styles.error}>{sourceError}</p>}{error&&!lateModal&&<p className={styles.error}>{error}</p>}{notice&&<p className={styles.notice}>{notice}</p>}<div className={styles.list}>{openActions.slice(0,20).map(row=>{
   if(row.kind==="case")return <div className={`${styles.row} ${row.state==="BLOCKING OPERATION"?styles.blocked:""}`} key={row.key}><div><span className={`${styles.queueState} ${styles[`state${row.priority}`]}`}>{row.state}</span><b>{row.item.guest} · {row.item.category}</b><p>{row.item.detail}</p><small>{row.item.location||"location not recorded"} · {row.item.followUpDue||row.item.status.replaceAll("_"," ")}</small></div><button type="button" className="btn" onClick={()=>resolveCase(row.item.id,`${row.item.guest} · ${row.item.category}`)}>Confirm resolved</button></div>;
   const stay=row.stay,approval=row.approval,schedule=lateCheckoutSchedule(row.checkoutMinute),stage=lateCheckoutStage(nowMinute,row.checkoutMinute),contact=actionLogged(stay.reservationID,"CONTACT"),bags=actionLogged(stay.reservationID,"BELONGINGS"),charge=actionLogged(stay.reservationID,"EXTRA_NIGHT"),openLateCase=state.guestCases.find(item=>item.status!=="RESOLVED"&&item.category==="Late checkout"&&item.reservationID===stay.reservationID);
   return <div className={`${styles.row} ${row.state==="OVERDUE"?styles.overdue:""}`} key={row.key}><div><span className={`${styles.queueState} ${styles[`state${row.priority}`]}`}>{row.state}</span><b>{stay.guestName} · {approval?`LATE CHECKOUT ${approval.checkoutTime}`:"Departure exception"}</b><p>Reservation {stay.reservationID} · {departureLocation(stay).location}</p><small>{approval?`APPROVED BY ${approval.approvedBy} · REMINDER ${approval.reminderTime} · ${remainingLabel(nowMinute,row.checkoutMinute)}`:`CHECKOUT 11:00 · ${remainingLabel(nowMinute,11*60)}`} · STILL CHECKED IN IN CLOUDBEDS</small></div><div className={styles.actions}><button className="btn" onClick={()=>openLateApproval(stay)}>{approval?`Edit late checkout · ${approval.checkoutTime}`:"Approve late checkout"}</button>{stage!=="BEFORE_CHECKOUT"&&<button className="btn" disabled={contact} onClick={()=>logLateAction(stay,"CONTACT",row.checkoutMinute)}>{contact?"✓ Contact logged":`Log ${formatMinute(schedule.checkoutMinute)} contact`}</button>}{["BELONGINGS_DUE","EXTRA_NIGHT_DUE"].includes(stage)&&<button className="btn" disabled={bags} onClick={()=>logLateAction(stay,"BELONGINGS",row.checkoutMinute)}>{bags?"✓ Belongings logged":`Log ${formatMinute(schedule.belongingsMinute)} belongings`}</button>}{stage==="EXTRA_NIGHT_DUE"&&<button className="btn primary" disabled={charge} onClick={()=>logLateAction(stay,"EXTRA_NIGHT",row.checkoutMinute)}>{charge?"✓ Extra-night logged":`Log ${formatMinute(schedule.extraNightMinute)} extra-night`}</button>}{openLateCase&&<button className="btn" onClick={()=>resolveCase(openLateCase.id,`${stay.guestName} · late checkout`)}>Confirm resolved</button>}</div></div>;
  })}{!openActions.length&&pms&&<p className="fd-empty311">No open guest action currently requires Front Desk attention.</p>}{!pms&&!sourceError&&<p className="fd-empty311">Reading guest actions…</p>}</div><small className={styles.sync}>Guest actions · {sync.status} · late-checkout overrides · {approvalSync.status}</small></section>

  <section className={`card ${styles.bedControl}`}><div className="cardhead"><h3>Bed assignment control</h3><span>{discrepancies.length} OPEN DISCREPANC{discrepancies.length===1?"Y":"IES"} · {blockedUnitIDs.size} BED{blockedUnitIDs.size===1?"":"S"} BLOCKED</span></div><p className="policy">Physical-bed reconciliation lives here. If a guest is in a different bed from Cloudbeds, House OS blocks both physical units until Front Desk reconciles the assignment. The resulting case appears in Open Guest Actions above.</p><div className={styles.form}><label><span>1 · Cloudbeds guest / assigned bed</span><select value={expectedUnitID} onChange={e=>{setExpectedUnitID(e.target.value);setObservedUnitID("")}}><option value="">Select checked-in guest + assigned bed</option>{assignments.map(row=><option key={`${row.reservationID}-${row.unitID}`} value={row.unitID}>{row.guestName} · {bedLabel(row)}</option>)}</select></label><label><span>2 · Guest physically found in</span><select value={observedUnitID} disabled={!expected} onChange={e=>setObservedUnitID(e.target.value)}><option value="">{expected?"Select observed physical bed":"Choose Cloudbeds guest first"}</option>{physicalUnits.map(row=><option key={row.unitID} value={row.unitID}>{bedLabel(row)}</option>)}</select></label><label className={styles.note}><span>Optional observation</span><input value={detail} onChange={e=>setDetail(e.target.value)} placeholder="What did Front Desk observe?"/></label><button type="button" className="btn primary" disabled={!expected||!observed||busy==="wrong-bed"} onClick={()=>void reportWrongBed()}>{busy==="wrong-bed"?"Blocking beds…":"Log wrong-bed discrepancy"}</button></div><small className={styles.sync}>Cloudbeds assignment + physical bed truth · {sync.status}</small></section>

  {lateModal&&<div className={styles.modalBackdrop} onMouseDown={e=>{if(e.target===e.currentTarget)setLateModal(null)}}><section className={styles.modal} role="dialog" aria-modal="true" aria-label="Approve late checkout"><div className={styles.modalHead}><div><span>FRONT DESK · LATE CHECKOUT OVERRIDE</span><h2>{lateModal.guestName}</h2><small>Reservation {lateModal.reservationID} · {departureLocation(lateModal).location}</small></div><button type="button" onClick={()=>setLateModal(null)}>×</button></div><div className={styles.modalForm}><label><span>Approved checkout time</span><input type="time" value={lateTime} onChange={e=>{const value=e.target.value;setLateTime(value);const minute=parseTime(value);if(minute!==null)setReminderTime(formatMinute(Math.max(0,minute-15)))}}/></label><label><span>Reminder</span><input type="time" value={reminderTime} onChange={e=>setReminderTime(e.target.value)}/></label><label className={styles.note}><span>Approved by</span><input value={operator} readOnly/></label><label className={styles.note}><span>Note</span><input value={lateNote} onChange={e=>setLateNote(e.target.value)} placeholder="Reason / agreement with guest"/></label></div><div className={styles.schedulePreview}>{(()=>{const minute=parseTime(lateTime);if(minute===null)return null;const s=lateCheckoutSchedule(minute);return <><div><span>Checkout</span><b>{formatMinute(s.checkoutMinute)}</b></div><div><span>Belongings action</span><b>{formatMinute(s.belongingsMinute)}</b></div><div><span>Extra-night action</span><b>{formatMinute(s.extraNightMinute)}</b></div></>})()}</div>{error&&<p className={styles.error}>{error}</p>}<p className="policy">This changes the House OS operating deadline and reminder; it does not edit the Cloudbeds reservation. Escalations recalculate from the approved checkout time.</p><div className={styles.modalActions}>{approvals[lateModal.reservationID]&&<button type="button" className="btn" disabled={busy==="late-approval"} onClick={()=>void removeLateApproval()}>Restore 11:00 checkout</button>}<button type="button" className="btn" onClick={()=>setLateModal(null)}>Cancel</button><button type="button" className="btn primary" disabled={busy==="late-approval"} onClick={()=>void saveLateApproval()}>{busy==="late-approval"?"Saving…":"Approve late checkout"}</button></div></section></div>}
 </>;
}
