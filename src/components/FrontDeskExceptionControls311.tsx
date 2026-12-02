"use client";
import {readFrontDeskSource} from '@/lib/front-desk-source-read';
import NoShowSourceContext from "./NoShowSourceContext";
import {noShowSourceFromToday,retainedNoShowFollowUp} from "@/domain/no-show-current";
import {guestCaseEvidenceLabel} from "@/domain/no-show-presentation";


import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import FrontDeskReturningGuests from "@/components/FrontDeskReturningGuests";
import FrontDeskNoShowResolution from "@/components/FrontDeskNoShowResolution";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {activeBedDiscrepancies,openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {automaticRoomMoveIdentity} from '@/domain/commissioning-room-move';
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import {roomMoveGuestHistory} from '@/domain/room-move-presentation';
import type {LateCheckoutControlRecord} from "@/domain/late-checkout";
import type {GuestCase} from "@/domain/types";
import {routineLateCheckout} from "@/domain/late-checkout-workflow";
import type {CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {useLateCheckoutState} from "@/lib/use-late-checkout-state";
import styles from "./FrontDeskExceptionControls311.module.css";
import {GuestCaseNarrative} from "./GuestCaseNarrative";

type BedAssignment={reservationID:string;guestName:string;unitID:string;unitName:string;roomId:string|null;roomNumber:number|null;roomName:string|null;bedNumber:number|null};
type PhysicalUnit={unitID:string;unitName:string;roomId:string|null;roomNumber:number|null;roomName:string|null;bedNumber:number|null};
type DepartureRecord=LateCheckoutControlRecord;
type QueueState="OVERDUE"|"DEPARTURE OPEN"|"BLOCKING OPERATION"|"FOLLOW-UP DUE"|"WAITING";
type QueueItem=
 |{kind:"departure";key:string;priority:number;state:QueueState;stay:CloudbedsStay;record:DepartureRecord|null}
 |{kind:"case";key:string;priority:number;state:QueueState;item:GuestCase};
type FrontDeskExceptionControlsMode="embedded"|"actions";

const mexicoMinute=()=>{const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(p.find(x=>x.type==="hour")?.value||0)*60+Number(p.find(x=>x.type==="minute")?.value||0)};
const parseTime=(value:string)=>{const [hour,minute]=value.split(":").map(Number);return Number.isFinite(hour)&&Number.isFinite(minute)?hour*60+minute:null};
const remainingLabel=(now:number,due:number)=>now<due?`${due-now} MIN REMAINING`:now===due?"DUE NOW":`${now-due} MIN OVERDUE`;
const bedLabel=(row:{roomNumber:number|null;roomName:string|null;bedNumber:number|null;unitName:string})=>row.roomNumber?`Room ${String(row.roomNumber).padStart(2,"0")}${row.bedNumber?` · Bed ${row.bedNumber}`:""} · ${row.roomName||row.unitName}`:row.unitName;
const departureLocation=(stay:CloudbedsStay)=>{const unit=stay.assignedRooms[0];if(!unit)return{roomId:undefined,location:"Room not mapped"};const mapped=mapCloudbedsUnit(unit.roomID,unit.roomName);return{roomId:mapped.houseRoomId||undefined,location:mapped.houseRoomNumber?`Room ${String(mapped.houseRoomNumber).padStart(2,"0")} · ${mapped.houseRoomName||unit.roomName}`:unit.roomName};};

export default function FrontDeskExceptionControls311({mode="embedded",summaryAlreadyVisible=false}:{mode?:FrontDeskExceptionControlsMode;summaryAlreadyVisible?:boolean}={}){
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
 const [savedLateCases,setSavedLateCases]=useState<Record<string,GuestCase>>({});
 const guestCases=useMemo(()=>state.guestCases.filter(row=>!row.cleaningObstruction).map(row=>{
  const saved=savedLateCases[row.id];return saved&&(saved.lifecycleVersion??0)>(row.lifecycleVersion??0)?saved:row;
 }),[state.guestCases,savedLateCases]);
 const [lateModal,setLateModal]=useState<CloudbedsStay|null>(null);
 const [noShowModal,setNoShowModal]=useState<GuestCase|null>(null);
 const [lateTime,setLateTime]=useState("");
 const [lateNote,setLateNote]=useState("");
 const date=queue?.date||pms?.date||state.operatingDate;
 const {work,commitWork,sync}=useCloudbedsWorkState(date);
 const {state:departureRecords,act:actDeparture,sync:departureSync}=useLateCheckoutState(state.operatingDate);

 useEffect(()=>{
  let active=true;const controller=new AbortController();
  fetch("/api/auth/access",{cache:"no-store"}).then(r=>r.json()).then(j=>{if(active&&j?.ok)setOperator(j.profile?.label||j.user?.name||j.user?.email||"Front Desk")}).catch(()=>{});
  const load=()=>Promise.all([
   readFrontDeskSource<CloudbedsTodaySnapshot&{ok:boolean;error?:string}>("/api/integrations/cloudbeds/today",controller.signal).then(r=>{const j=r.body;if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds live house unavailable");return j as CloudbedsTodaySnapshot}),
   readFrontDeskSource<CloudbedsWorkQueue&{error?:string}>("/api/integrations/cloudbeds/operations",controller.signal).then(r=>{const j=r.body;if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds turnover queue unavailable");return j as CloudbedsWorkQueue}),
  ]).then(([today,ops])=>{if(active){setPms(today);setQueue(ops);setSourceError("")}}).catch(e=>{if(active)setSourceError(e instanceof Error?e.message:"Cloudbeds Front Desk controls unavailable")});
  void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;controller.abort();window.clearInterval(timer)};
 },[state.operatingDate]);

 const nowMinute=mexicoMinute();
 const lateDepartures=useMemo(()=>{const rows=(pms?.departures??[]).filter(stay=>stay.status.toLowerCase()==="checked_in");const seen=new Set<string>();return rows.filter(row=>{if(seen.has(row.reservationID))return false;seen.add(row.reservationID);return true})},[pms]);
 const liveDepartureIds=useMemo(()=>new Set(lateDepartures.map(row=>row.reservationID)),[lateDepartures]);
 const blockedUnitIDs=useMemo(()=>openBedBlockUnitIds(state.guestCases,queue?roomMoveBlockContext(queue,work):undefined),[state.guestCases,queue,work]);
 const discrepancies=useMemo(()=>activeBedDiscrepancies(state.guestCases).filter(row=>{
  const identity=automaticRoomMoveIdentity(row);if(!identity)return true;
  return blockedUnitIDs.has(identity.unitId)&&Boolean(queue?.turnover.some(item=>item.roomID===identity.unitId&&item.houseRoomId===row.roomId));
 }),[state.guestCases,queue,blockedUnitIDs]);

 const assignments=useMemo<BedAssignment[]>(()=>{
  if(!pms)return[];const rows:BedAssignment[]=[];
  for(const stay of pms.inHouse){if(stay.status.toLowerCase()!=="checked_in")continue;for(const unit of stay.assignedRooms){const m=mapCloudbedsUnit(unit.roomID,unit.roomName);rows.push({reservationID:stay.reservationID,guestName:stay.guestName,unitID:unit.roomID,unitName:unit.roomName,roomId:m.houseRoomId,roomNumber:m.houseRoomNumber,roomName:m.houseRoomName,bedNumber:m.bedNumber})}}
  return rows.sort((a,b)=>(a.roomNumber??999)-(b.roomNumber??999)||(a.bedNumber??999)-(b.bedNumber??999)||a.guestName.localeCompare(b.guestName));
 },[pms]);
 const physicalUnits=useMemo<PhysicalUnit[]>(()=>{
  if(!pms)return[];const source=pms.housekeeping.length?pms.housekeeping:pms.rooms;return source.map(unit=>{const m=mapCloudbedsUnit(unit.roomID,unit.roomName);return{unitID:unit.roomID,unitName:unit.roomName,roomId:m.houseRoomId,roomNumber:m.houseRoomNumber,roomName:m.houseRoomName,bedNumber:m.bedNumber}}).filter(row=>row.roomId).sort((a,b)=>(a.roomNumber??999)-(b.roomNumber??999)||(a.bedNumber??999)-(b.bedNumber??999));
 },[pms]);
 const currentBlockedUnits=new Set(physicalUnits.filter(unit=>blockedUnitIDs.has(unit.unitID)).map(unit=>unit.unitID));
 const expected=assignments.find(row=>row.unitID===expectedUnitID)||null;
 const observed=physicalUnits.find(row=>row.unitID===observedUnitID)||null;

 const openLateApproval=(stay:CloudbedsStay)=>{
  const existing=departureRecords[stay.reservationID];
  setLateModal(stay);setLateTime(existing?.checkoutTime??"");setLateNote(existing?.note??"");setError("");
 };
 const saveLateApproval=async()=>{
  if(!lateModal)return;
  const checkoutMinute=parseTime(lateTime);
  if(checkoutMinute===null){setError("Choose the explicitly approved late-checkout time.");return}
  if(checkoutMinute<=nowMinute){setError("Approved late checkout must be later than the current CDMX time.");return}
  const guestName=lateModal.guestName,reservationID=lateModal.reservationID,note=lateNote.trim()||undefined;
  setBusy("late-approval");setError("");
  try{
   const result=await actDeparture({action:"APPROVE",reservationID,checkoutTime:lateTime,note});
   const row=result.state[reservationID];
   for(const item of guestCases.filter(item=>item.status!=="RESOLVED"&&routineLateCheckout(item)&&item.reservationID===reservationID))await saveLateOutcome(item,`Late checkout explicitly approved until ${row?.checkoutTime||lateTime} by ${operator}`);
   addAudit("LATE_CHECKOUT_APPROVED",`${guestName} · reservation ${reservationID} · explicitly approved until ${row?.checkoutTime||lateTime}${note?` · ${note}`:""} · turnover held until Cloudbeds confirms departure`,operator);
   setNotice(`${guestName} · late checkout approved until ${row?.checkoutTime||lateTime} · turnover hold active`);setLateModal(null);
  }catch(e){setError(e instanceof Error?e.message:"Could not approve late checkout.")}
  finally{setBusy("")}
 };
 const removeLateApproval=async()=>{
  if(!lateModal)return;const reservationID=lateModal.reservationID,guestName=lateModal.guestName;
  setBusy("late-approval");setError("");
  try{await actDeparture({action:"REVERT",reservationID});addAudit("LATE_CHECKOUT_REVERTED",`${guestName} · reservation ${reservationID} · explicit late-checkout override removed · Cloudbeds departure truth remains active`,operator);setNotice(`${guestName} · late-checkout override removed`);setLateModal(null)}
  catch(e){setError(e instanceof Error?e.message:"Could not remove late checkout.")}
  finally{setBusy("")}
 };
 const recordContact=async(stay:CloudbedsStay)=>{
  const note=window.prompt("What contact or attempted contact was recorded?","");if(note===null)return;
  try{await actDeparture({action:"CONTACT",reservationID:stay.reservationID,note:note.trim()||undefined});addAudit("DEPARTURE_CONTACT",`${stay.guestName} · reservation ${stay.reservationID} · contact recorded${note.trim()?` · ${note.trim()}`:""}`,operator);setNotice(`${stay.guestName} · contact recorded`)}
  catch(e){setError(e instanceof Error?e.message:"Could not record departure contact.")}
 };

 const reportWrongBed=async()=>{
  setError("");setNotice("");
  if(!expected||!observed){setError("Choose the Cloudbeds-assigned bed and the bed where the guest was physically found.");return}
  if(expected.unitID===observed.unitID){setError("The observed bed matches Cloudbeds. No wrong-bed discrepancy exists.");return}
  const ids=[...new Set([expected.unitID,observed.unitID])];setBusy("wrong-bed");
  try{
   const message=`Cloudbeds assigns ${expected.guestName} to ${bedLabel(expected)}; Front Desk physically found the guest in ${bedLabel(observed)}. The physical assignment must be reconciled before either affected unit can be treated as verified ready.${detail.trim()?` Note: ${detail.trim()}`:""}`;
   addGuestCase({guest:expected.guestName,reservationID:expected.reservationID,category:"Wrong bed",severity:"high",detail:message,immediateAction:`BED_DISCREPANCY · expected ${expected.unitID} · observed ${observed.unitID}`,guestOwner:"Reception",opsOwner:"Reception",roomId:expected.roomId||undefined,location:bedLabel(expected),blockedUnitIds:ids,followUpStatus:"NOT_REQUIRED",guestOutcome:"UNKNOWN"});
   const affected=(queue?.turnover??[]).filter(item=>item.roomID&&ids.includes(item.roomID));
   await Promise.all(affected.map(item=>commitWork(item.id,current=>({...current,status:"REJECTED",verifier:operator,rejectionReason:`Physical bed assignment does not match Cloudbeds · ${expected.guestName} · reconciliation required before verification`}))));
   addAudit("BED_DISCREPANCY",`${expected.guestName} · reservation ${expected.reservationID} · expected ${bedLabel(expected)} · observed ${bedLabel(observed)} · ${ids.length} physical unit${ids.length===1?"":"s"} cannot be verified until reconciled`,operator);
   setExpectedUnitID("");setObservedUnitID("");setDetail("");setNotice(`${expected.guestName} · wrong-bed discrepancy recorded · affected verification blocked`);
  }catch(e){setError(e instanceof Error?e.message:"Could not save wrong-bed discrepancy")}
  finally{setBusy("")}
 };

 const saveLateOutcome=async(item:GuestCase,note:string)=>{
  const response=await fetch("/api/guest-care",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:item.id,action:"COMPLETE_FOLLOW_UP",outcome:"RECOVERED",note,operationId:crypto.randomUUID(),expectedVersion:item.lifecycleVersion??0})});
  const body=await response.json();if(!response.ok||!body.ok||body.caseRecord?.status!=="RESOLVED")throw new Error(body.error||"Late checkout outcome could not be saved.");
  setSavedLateCases(current=>({...current,[item.id]:body.caseRecord}));
 };
 const resolveCase=async(id:string,label:string)=>{
  const note=window.prompt("What confirms this is resolved?","Resolved and verified by Front Desk");if(note===null)return;
  const item=guestCases.find(row=>row.id===id);
  if(item?.category==="Late checkout"){
   setBusy(id);setError("");setNotice("");
   try{await saveLateOutcome(item,note.trim());setNotice(`${label} · outcome saved · case closed`);}
   catch(e){setError(e instanceof Error?e.message:"Late checkout could not be resolved.");}
   finally{setBusy("");}
   return;
  }
  completeGuestFollowUp(id,"RECOVERED",note.trim()||"Resolved and verified by Front Desk");
  addAudit("FRONT_DESK_FOLLOWUP",`${label} · resolved · ${note.trim()||"Front Desk verified resolution"}`,operator);
  setNotice(`${label} · resolved`);
 };

 const arrivalContext={operatingDate:state.operatingDate,source:noShowSourceFromToday(pms as Parameters<typeof noShowSourceFromToday>[0],state.operatingDate,undefined,Boolean(sourceError))};
 const retainedArrivals=guestCases.filter(row=>retainedNoShowFollowUp(row,arrivalContext));
 const openActions:QueueItem[]=(()=>{
  const rows:QueueItem[]=[];
  for(const stay of lateDepartures){
   const record=departureRecords[stay.reservationID]??null;
   const stateLabel:QueueState=record?.checkoutMinute!==undefined?(nowMinute>=record.checkoutMinute?"OVERDUE":"WAITING"):"DEPARTURE OPEN";
   rows.push({kind:"departure",key:`departure-${stay.reservationID}`,priority:stateLabel==="OVERDUE"?0:1,state:stateLabel,stay,record});
  }
  for(const item of guestCases){
   if(item.status==="RESOLVED"||roomMoveGuestHistory(item)||retainedNoShowFollowUp(item,arrivalContext))continue;
   if(item.category==="Late checkout"&&item.reservationID&&liveDepartureIds.has(item.reservationID))continue;
   const blocking=(item.blockedUnitIds?.length??0)>0;
   const stateLabel:QueueState=blocking?"BLOCKING OPERATION":item.followUpStatus==="DUE"?"FOLLOW-UP DUE":"WAITING";
   rows.push({kind:"case",key:`case-${item.id}`,priority:blocking?2:item.followUpStatus==="DUE"?3:4,state:stateLabel,item});
  }
  return rows.sort((a,b)=>a.priority-b.priority||a.key.localeCompare(b.key));
 })();

 return <>
  {mode==="embedded"?<FrontDeskReturningGuests embedded/>:<section className={`card ${styles.openActions}`}><div className="cardhead"><h3>Open Guest Actions</h3><span>{openActions.length} OPEN · SOURCE TRUTH + EXPLICIT OVERRIDES</span></div><p className="policy">One Front Desk queue for recorded exceptions and follow-up. No-show consequences are resolved through a structured source-owned control; payment, reservation and inventory mutations remain explicit human actions.</p>{sourceError&&<p className={styles.error}>{sourceError}</p>}{error&&!lateModal&&!noShowModal&&<p className={styles.error}>{error}</p>}{notice&&<p className={styles.notice}>{notice}</p>}<div className={styles.list}>{openActions.map(row=>{
   if(row.kind==="case"){const isNoShow=row.item.category==="No-show",control=row.item.noShow;return <div className={`${styles.row} ${row.state==="BLOCKING OPERATION"?styles.blocked:""}`} key={row.key}><div><span className={`${styles.queueState} ${styles[`state${row.priority}`]}`}>{row.state}</span><b>{row.item.guest} · {guestCaseEvidenceLabel(row.item)}</b><NoShowSourceContext row={row.item} context={arrivalContext}/><GuestCaseNarrative detail={row.item.detail} caseId={row.item.id} repeated={summaryAlreadyVisible&&row.item.category!=='No-show'&&state.guestCases.some(original=>original.id===row.item.id&&!original.cleaningObstruction&&original.status!=='RESOLVED'&&original.detail===row.item.detail)}/>{row.item.immediateAction&&!row.item.immediateAction.startsWith('AUTO_DETECTED')&&<p>Recorded action · {row.item.immediateAction}</p>}{row.item.followUpNote&&<p>Follow-up · {row.item.followUpNote}</p>}<small>Case {row.item.id} · {isNoShow&&control?`${control.path.replaceAll("_"," ")} · ${control.nights??"?"} NIGHT${control.nights===1?"":"S"} · CLOUDBEDS ${control.sourceStatus}`:`${row.item.location||"location not recorded"} · ${row.item.followUpDue||row.item.status.replaceAll("_"," ")}`}</small></div>{row.item.category==="Room move turnover"?<a className="btn" href="/operations/guest-care">View guest follow-up</a>:<button type="button" className="btn" onClick={()=>isNoShow?setNoShowModal(row.item):resolveCase(row.item.id,`${row.item.guest} · ${row.item.category}`)}>{isNoShow?(control?.detectionKind==="EXPLICIT_NO_SHOW"?"Resolve no-show":"Review arrival follow-up"):"Confirm resolved"}</button>}</div>}
   const stay=row.stay,record=row.record,openLateCase=guestCases.find(item=>item.status!=="RESOLVED"&&item.category==="Late checkout"&&item.reservationID===stay.reservationID);
   return <div className={`${styles.row} ${row.state==="OVERDUE"?styles.overdue:""}`} key={row.key}><div><span className={`${styles.queueState} ${styles[`state${row.priority}`]}`}>{row.state}</span><b>{stay.guestName} · {record?.checkoutTime?`LATE CHECKOUT ${record.checkoutTime}`:"Departure exception"}</b><p>Reservation {stay.reservationID} · {departureLocation(stay).location}</p><small>{record?.checkoutMinute!==undefined?`EXPLICITLY APPROVED BY ${record.approvedBy||"Front Desk"} · ${remainingLabel(nowMinute,record.checkoutMinute)}`:"SCHEDULED DEPARTURE TODAY · NO HOUSE OS TIME POLICY APPLIED"} · STILL CHECKED IN IN CLOUDBEDS{record?.checkoutTime?" · CLEANING HOLD ACTIVE":""}{record?.contactAt?` · CONTACT RECORDED BY ${record.contactBy||"Front Desk"}`:""}</small></div><div className={styles.actions}><button className="btn" onClick={()=>openLateApproval(stay)}>{record?.checkoutTime?`Edit late checkout · ${record.checkoutTime}`:"Approve late checkout"}</button><button className="btn" onClick={()=>void recordContact(stay)}>{record?.contactAt?"Update contact record":"Record contact"}</button>{openLateCase&&<button className="btn" onClick={()=>resolveCase(openLateCase.id,`${stay.guestName} · late checkout`)}>Confirm resolved</button>}</div></div>;
  })}{!openActions.length&&pms&&<p className="fd-empty311">No open guest action currently requires Front Desk attention.</p>}{!pms&&!sourceError&&<p className="fd-empty311">Reading guest actions…</p>}</div>{retainedArrivals.length>0&&<details><summary>Retained arrival outcome follow-up · {retainedArrivals.length}</summary><p className="policy">Not current physical no-shows. Original cases and required outcomes remain open; no payment, inventory or reservation change is inferred.</p>{retainedArrivals.map(item=><div className={styles.row} key={item.id}><div><b>{item.guest}</b><NoShowSourceContext row={item} context={arrivalContext}/></div><button type="button" className="btn" onClick={()=>setNoShowModal(item)}>Review retained outcomes</button></div>)}</details>}<small className={styles.sync}>Guest actions · {sync.status} · server-owned departure/no-show controls · {departureSync.status}</small></section>}

  {mode==="embedded"&&<section className={`card ${styles.bedControl}`}><div className="cardhead"><h3>Bed assignment control</h3><span>{discrepancies.length} OPEN DISCREPANC{discrepancies.length===1?"Y":"IES"} · {sourceError||!pms?'UNCONFIRMED':currentBlockedUnits.size} CURRENT BED{currentBlockedUnits.size===1?"":"S"} BLOCKED FROM VERIFICATION</span></div><p className="policy">Physical-bed reconciliation is a data-integrity control: a unit whose observed guest assignment disagrees with Cloudbeds cannot be verified ready until the identity mismatch is reconciled. No SLA or escalation time is invented here.</p><div className={styles.form}><label><span>1 · Cloudbeds guest / assigned bed</span><select value={expectedUnitID} onChange={e=>{setExpectedUnitID(e.target.value);setObservedUnitID("")}}><option value="">Select checked-in guest + assigned bed</option>{assignments.map(row=><option key={`${row.reservationID}-${row.unitID}`} value={row.unitID}>{row.guestName} · {bedLabel(row)}</option>)}</select></label><label><span>2 · Guest physically found in</span><select value={observedUnitID} disabled={!expected} onChange={e=>setObservedUnitID(e.target.value)}><option value="">{expected?"Select observed physical bed":"Choose Cloudbeds guest first"}</option>{physicalUnits.map(row=><option key={row.unitID} value={row.unitID}>{bedLabel(row)}</option>)}</select></label><label className={styles.note}><span>Optional observation</span><input value={detail} onChange={e=>setDetail(e.target.value)} placeholder="What did Front Desk observe?"/></label><button type="button" className="btn primary" disabled={!expected||!observed||busy==="wrong-bed"} onClick={()=>void reportWrongBed()}>{busy==="wrong-bed"?"Recording…":"Log wrong-bed discrepancy"}</button></div><small className={styles.sync}>Cloudbeds assignment + physical bed truth · {sync.status}</small></section>}

  {mode==="actions"&&lateModal&&<div className={styles.modalBackdrop} onMouseDown={e=>{if(e.target===e.currentTarget)setLateModal(null)}}><section className={styles.modal} role="dialog" aria-modal="true" aria-label="Approve late checkout"><div className={styles.modalHead}><div><span>FRONT DESK · EXPLICIT LATE CHECKOUT OVERRIDE</span><h2>{lateModal.guestName}</h2><small>Reservation {lateModal.reservationID} · {departureLocation(lateModal).location}</small></div><button type="button" onClick={()=>setLateModal(null)}>×</button></div><div className={styles.modalForm}><label><span>Approved checkout time</span><input type="time" value={lateTime} onChange={e=>setLateTime(e.target.value)}/></label><label className={styles.note}><span>Approved by</span><input value={operator} readOnly/></label><label className={styles.note}><span>Note</span><input value={lateNote} onChange={e=>setLateNote(e.target.value)} placeholder="Reason / agreement with guest"/></label></div>{lateTime&&<div className={styles.schedulePreview}><div><span>Explicit departure release</span><b>{lateTime}</b></div></div>}{error&&<p className={styles.error}>{error}</p>}<p className="policy">This is an authorized House OS operating decision. It does not edit Cloudbeds. The turnover Requirement is held until Cloudbeds confirms departure; if the guest is still checked in after this time, Front Desk must reconcile departure before Cleaning can start.</p><div className={styles.modalActions}>{departureRecords[lateModal.reservationID]?.checkoutTime&&<button type="button" className="btn" disabled={busy==="late-approval"} onClick={()=>void removeLateApproval()}>Remove override</button>}<button type="button" className="btn" onClick={()=>setLateModal(null)}>Cancel</button><button type="button" className="btn primary" disabled={busy==="late-approval"||!lateTime} onClick={()=>void saveLateApproval()}>{busy==="late-approval"?"Saving…":"Approve late checkout"}</button></div></section></div>}
  {mode==="actions"&&noShowModal&&<FrontDeskNoShowResolution caseRecord={noShowModal} onClose={()=>setNoShowModal(null)} onResolved={setNotice}/>} 
 </>;
}
