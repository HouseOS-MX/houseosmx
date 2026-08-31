"use client";

import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {activeBedDiscrepancies,lateCheckoutStage,lateCheckoutStageLabel,openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {workTitle,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import type {CloudbedsStay,CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import styles from "./FrontDeskExceptionControls311.module.css";

type BedAssignment={reservationID:string;guestName:string;unitID:string;unitName:string;roomId:string|null;roomNumber:number|null;roomName:string|null;bedNumber:number|null};
type PhysicalUnit={unitID:string;unitName:string;roomId:string|null;roomNumber:number|null;roomName:string|null;bedNumber:number|null};
type LateAction="CONTACT_11"|"BELONGINGS_12"|"EXTRA_NIGHT_1330";

const mexicoMinute=()=>{const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(p.find(x=>x.type==="hour")?.value||0)*60+Number(p.find(x=>x.type==="minute")?.value||0)};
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
 const date=queue?.date||pms?.date||state.operatingDate;
 const {work,commitWork,sync}=useCloudbedsWorkState(date);

 useEffect(()=>{
  let active=true;
  fetch("/api/auth/access",{cache:"no-store"}).then(r=>r.json()).then(j=>{if(active&&j?.ok)setOperator(j.profile?.label||j.user?.name||j.user?.email||"Front Desk")}).catch(()=>{});
  const load=()=>Promise.all([
   fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds live house unavailable");return j as CloudbedsTodaySnapshot}),
   fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw new Error(j.error||"Cloudbeds turnover queue unavailable");return j as CloudbedsWorkQueue}),
  ]).then(([today,ops])=>{if(active){setPms(today);setQueue(ops);setSourceError("")}}).catch(e=>{if(active)setSourceError(e instanceof Error?e.message:"Cloudbeds Front Desk controls unavailable")});
  void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer)};
 },[state.operatingDate]);

 const lateDepartures=useMemo(()=>{const rows=(pms?.departures??[]).filter(stay=>stay.status.toLowerCase()==="checked_in");const seen=new Set<string>();return rows.filter(row=>{if(seen.has(row.reservationID))return false;seen.add(row.reservationID);return true})},[pms]);
 const stage=lateCheckoutStage(mexicoMinute());
 const actionLogged=(reservationID:string,key:LateAction)=>state.guestCases.some(item=>item.category==="Late checkout"&&item.reservationID===reservationID&&item.immediateAction?.includes(`LATE_CHECKOUT:${key}`));
 const followUps=useMemo(()=>state.guestCases.filter(item=>item.status!=="RESOLVED"&&item.followUpStatus==="DUE").sort((a,b)=>(a.followUpDue||"").localeCompare(b.followUpDue||"")),[state.guestCases]);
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

 const logLateAction=(stay:CloudbedsStay,key:LateAction)=>{
  const copy:Record<LateAction,{label:string;detail:string;due:string;severity:"medium"|"high"}>={
   CONTACT_11:{label:"11:00 contact",detail:"Guest missed the 11:00 checkout. Front Desk contacted / attempted to contact the guest and requested immediate checkout.",due:"Today 12:00 · confirm checkout or execute belongings action",severity:"medium"},
   BELONGINGS_12:{label:"12:00 belongings action",detail:"Guest remained unresolved at 12:00. Front Desk executed the late-checkout belongings action and moved belongings to Reception as required by house procedure.",due:"Today 13:30 · confirm resolution or execute extra-night action",severity:"high"},
   EXTRA_NIGHT_1330:{label:"13:30 extra-night action",detail:"Guest remained unresolved at 13:30. Front Desk executed the extra-night charge action according to house procedure. Follow-up is required to confirm checkout, payment and bed release.",due:"Today · confirm guest checkout, payment and physical bed release",severity:"high"},
  };
  const row=copy[key],loc=departureLocation(stay);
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
  const note=window.prompt("What confirms this is resolved?","Cloudbeds assignment and physical bed now match");if(note===null)return;
  completeGuestFollowUp(id,"RECOVERED",note.trim()||"Resolved and verified by Front Desk");
  addAudit("FRONT_DESK_FOLLOWUP",`${label} · resolved · ${note.trim()||"Front Desk verified resolution"}`,operator);
  setNotice(`${label} · follow-up resolved`);
 };

 return <>
  <section className={`card ${styles.departures}`}><div className="cardhead"><h3>Departure exceptions</h3><span>{lateDepartures.length} CHECKED-IN DEPARTURE{lateDepartures.length===1?"":"S"} · {lateCheckoutStageLabel(stage).toUpperCase()}</span></div><p className="policy">11:00 checkout → 12:00 belongings action → 13:30 extra-night action. Front Desk executes the action, logs it here, and House OS creates the follow-up alert.</p>{sourceError&&<p className={styles.error}>{sourceError}</p>}<div className={styles.list}>{lateDepartures.map(stay=>{const contact=actionLogged(stay.reservationID,"CONTACT_11"),bags=actionLogged(stay.reservationID,"BELONGINGS_12"),charge=actionLogged(stay.reservationID,"EXTRA_NIGHT_1330");return <div className={styles.row} key={stay.reservationID}><div><b>{stay.guestName}</b><p>Reservation {stay.reservationID} · {departureLocation(stay).location}</p><small>Still CHECKED IN in Cloudbeds · checkout due 11:00</small></div><div className={styles.actions}>{stage!=="BEFORE_CHECKOUT"&&<button className="btn" disabled={contact} onClick={()=>logLateAction(stay,"CONTACT_11")}>{contact?"✓ Contact logged":"Log 11:00 contact"}</button>}{["BELONGINGS_DUE","EXTRA_NIGHT_DUE"].includes(stage)&&<button className="btn" disabled={bags} onClick={()=>logLateAction(stay,"BELONGINGS_12")}>{bags?"✓ 12:00 logged":"Log belongings moved"}</button>}{stage==="EXTRA_NIGHT_DUE"&&<button className="btn primary" disabled={charge} onClick={()=>logLateAction(stay,"EXTRA_NIGHT_1330")}>{charge?"✓ 13:30 logged":"Log extra-night action"}</button>}</div></div>})}{pms&&!lateDepartures.length&&<p className="fd-empty311">No departure reservation is still checked in.</p>}{!pms&&!sourceError&&<p className="fd-empty311">Reading today’s departures…</p>}</div></section>

  <section className={`card ${styles.bedControl}`}><div className="cardhead"><h3>Bed assignment control</h3><span>{discrepancies.length} OPEN DISCREPANC{discrepancies.length===1?"Y":"IES"} · {blockedUnitIDs.size} BED{blockedUnitIDs.size===1?"":"S"} BLOCKED</span></div><p className="policy">If a guest is physically in a different bed from Cloudbeds, record it here. House OS blocks both the expected and observed physical beds until Front Desk reconciles the assignment.</p><div className={styles.form}><label><span>1 · Cloudbeds guest / assigned bed</span><select value={expectedUnitID} onChange={e=>{setExpectedUnitID(e.target.value);setObservedUnitID("")}}><option value="">Select checked-in guest + assigned bed</option>{assignments.map(row=><option key={`${row.reservationID}-${row.unitID}`} value={row.unitID}>{row.guestName} · {bedLabel(row)}</option>)}</select></label><label><span>2 · Guest physically found in</span><select value={observedUnitID} disabled={!expected} onChange={e=>setObservedUnitID(e.target.value)}><option value="">{expected?"Select observed physical bed":"Choose Cloudbeds guest first"}</option>{physicalUnits.map(row=><option key={row.unitID} value={row.unitID}>{bedLabel(row)}</option>)}</select></label><label className={styles.note}><span>Optional observation</span><input value={detail} onChange={e=>setDetail(e.target.value)} placeholder="What did Front Desk observe?"/></label><button type="button" className="btn primary" disabled={!expected||!observed||busy==="wrong-bed"} onClick={()=>void reportWrongBed()}>{busy==="wrong-bed"?"Blocking beds…":"Log wrong-bed discrepancy"}</button></div>{error&&<p className={styles.error}>{error}</p>}{notice&&<p className={styles.notice}>{notice}</p>}<div className={styles.list}>{discrepancies.map(item=><div className={`${styles.row} ${styles.blocked}`} key={item.id}><div><b>{item.guest} · WRONG BED</b><p>{item.detail}</p><small>{item.blockedUnitIds?.length||0} physical units blocked · {item.followUpDue||"reconcile now"}</small></div><button type="button" className="btn primary" onClick={()=>resolveCase(item.id,`${item.guest} wrong-bed discrepancy`)}>Mark reconciled</button></div>)}{!discrepancies.length&&<p className="fd-empty311">No unresolved physical-bed discrepancy is recorded.</p>}</div></section>

  <section className={`card ${styles.followups}`}><div className="cardhead"><h3>Front Desk follow-up alerts</h3><span>{followUps.length} DUE</span></div><div className={styles.list}>{followUps.slice(0,10).map(item=><div className={styles.row} key={item.id}><div><b>{item.guest} · {item.category}</b><p>{item.detail}</p><small>{item.followUpDue||"Follow-up due"} · {item.location||"location not recorded"}</small></div><button type="button" className="btn" onClick={()=>resolveCase(item.id,`${item.guest} · ${item.category}`)}>Confirm resolved</button></div>)}{!followUps.length&&<p className="fd-empty311">No Front Desk follow-up alert is currently due.</p>}</div><small className={styles.sync}>Guest Care + bed controls · {sync.status}</small></section>
 </>;
}
