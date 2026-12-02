'use client';
import {useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {useHouseRuntime} from './HouseRuntime';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {automaticRoomMoveIdentity,commissioningRoomMoveHistory} from '@/domain/commissioning-room-move';
import {roomMovePhysicalReconciled} from '@/domain/room-move-physical-reconciliation';
import type {GuestCase} from '@/domain/types';
import type {CloudbedsWorkItem,CloudbedsWorkQueue,CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {OwnerPhysicalHoldClearance} from './OwnerPhysicalHoldClearance';
import {roomMoveDisplayGroups,routineRoomMoveTurnover} from '@/domain/room-move-presentation';
import {roomMoveBlockContext,roomMoveHandledByTurnover} from '@/domain/room-move-handoff';
import styles from './RoomMoveDisclosure.module.css';

function Reconciliation({row,item,date,houseRevision,workRevision,enabled}:{row:GuestCase;item:CloudbedsWorkItem|null;date:string;houseRevision:number;workRevision:number;enabled:boolean}){
 const [note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[locked,setLocked]=useState(false);
 const operation=useRef<string|null>(null);
 const save=async()=>{
  if(!item||busy||locked)return;operation.current??=crypto.randomUUID();setBusy(true);setMessage('Checking physical source and saving reconciliation…');
  try{
   const response=await fetch('/api/housekeeping/room-move-reconciliation',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({date,workId:item.id,caseId:row.id,operationId:operation.current,note,physicallyConfirmed:confirmed,expectedHouseRevision:houseRevision,expectedWorkRevision:workRevision})});
   const body=await response.json();
   if(!response.ok||!body?.ok){if(body?.committed)setLocked(true);throw Error(body?.error||'Reconciliation is unconfirmed. Review saved work before retrying.');}
   if(body.reconciliation?.caseId!==row.id||body.reconciliation?.workId!==item.id||!body.auditId)throw Error('Saved receipt is incomplete. Reload canonical work before any retry.');
   setLocked(true);setMessage('Physical reconciliation saved. Cleaning must start again; READY still requires submission and twelve independent checks. The Guest case remains open.');
  }catch(error){setMessage(error instanceof Error?error.message:'Save outcome is uncertain. Reload saved work before any retry.');setLocked(true);}finally{setBusy(false);}
 };
 return <div className="row"><div><b>{row.location||row.roomId} · room-move physical reconciliation</b><p>The original Guest case and recovery work remain open. Confirm this exact unit and its current party/assignment before admitting new Cleaning work.</p>{!enabled&&item&&<p>Current turnover binding unavailable. The original physical hold remains; inspection and reconciliation actions are paused.</p>}{!item?<p>Current turnover binding unavailable. The original physical hold remains.</p>:<><label>Physical investigation<textarea aria-label={`Physical reconciliation note ${row.id}`} value={note} onChange={e=>setNote(e.target.value)} maxLength={2000} disabled={busy||locked}/></label><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy||locked}/>I physically checked the exact bed and reconciled its current party/assignment.</label><button className="btn" disabled={!enabled||busy||locked||!confirmed||note.trim().length<5} onClick={()=>void save()}>{busy?'Checking and saving…':'Reconcile for Cleaning'}</button></>}{message&&<p role="status">{message}</p>}{locked&&<button className="btn" onClick={()=>window.location.reload()}>Reload saved work</button>}</div></div>;
}

export function FrontDeskRoomMoveReconciliation({queue,work,workRevision}:{queue:CloudbedsWorkQueue|null;work:Record<string,CloudbedsWorkState>;workRevision:number}){
 const {profile}=useAccessSession(),{state,sync}=useHouseRuntime();
 const retainedQueue=useRef<CloudbedsWorkQueue|null>(null),[historyOpen,setHistoryOpen]=useState(false);
 if(queue?.date===state.operatingDate)retainedQueue.current=queue;
 if(retainedQueue.current?.date!==state.operatingDate)retainedQueue.current=null;
 const displayQueue=queue??retainedQueue.current;
 if(!profile||!hasPropertyAccess(profile,'8335835769864192')||!hasPermission(profile,'FRONT_DESK_VIEW')||!hasPermission(profile,'BED_DISCREPANCY_RECONCILE')||!hasPermission(profile,'GUEST_VIEW'))return null;
 const rows=state.guestCases.filter(c=>c.status!=='RESOLVED'&&!commissioningRoomMoveHistory(c)&&(automaticRoomMoveIdentity(c)||c.category==='Room move turnover'||c.id.startsWith('FD-AUTO-MOVE-')));
 if(!rows.length)return <OwnerPhysicalHoldClearance standalone/>;
 const context=queue?roomMoveBlockContext(queue,work):null;
 const currentRows=rows.filter(row=>{
  if(context&&roomMoveHandledByTurnover(row,context))return false;
  const identity=automaticRoomMoveIdentity(row);
  return identity?Boolean(displayQueue?.turnover.some(item=>item.roomID===identity.unitId&&item.houseRoomId===row.roomId))||identity.sourceDate===state.operatingDate:typeof row.time==='string'&&row.time.startsWith(state.operatingDate);
 });
 const history=rows.filter(row=>!currentRows.includes(row));
 const age=queue?Date.now()-Date.parse(queue.asOf):Infinity,enabled=Boolean(queue?.sourceFreshness==='LIVE'&&age>=0&&age<=5*60_000&&sync.status==='SYNCED');
 return <section className="card" id="fd-room-move-reconciliation"><div className="cardhead"><h3>Room-move exceptions</h3><span>{queue?currentRows.length:"UNCONFIRMED"} RECORDED MOVE EXCEPTIONS</span></div><OwnerPhysicalHoldClearance/>{roomMoveDisplayGroups(currentRows).map(group=><details key={group.key} className={styles.group} data-room-move-group={group.exactBed?'BED':'SEPARATE'}><summary>{group.label} · {group.rows.length} {group.rows.length===1?'move record':'move records'}{!group.exactBed&&<span> · separate source record</span>}</summary>{group.rows.map(row=>{
  const id=automaticRoomMoveIdentity(row);
  const items=id?displayQueue?.turnover.filter(i=>i.kind==='TURNOVER'&&i.roomID===id.unitId&&i.houseRoomId===row.roomId)||[]:[];
  return <div key={row.id} className={styles.record} data-room-move-case={row.id}>
   <p><b>{id?'Move dated '+id.sourceDate:'Source identity unverified'}</b> · {row.status.replaceAll('_',' ')}<br/><small>Case {row.id}</small></p><p>{row.guest} · {row.detail}</p>
   {routineRoomMoveTurnover(row)?<p role="status">Waiting for matching current bed evidence. This routine recorded move needs no duplicate Reception acknowledgment or reconciliation. Cleaning and any genuine readiness exception remain in the existing bed workflow.</p>:id&&context&&roomMovePhysicalReconciled(row,context)?<p>{row.location||row.roomId} · physical reconciliation saved for this turnover; Guest case remains open.</p>:id?<Reconciliation row={row} item={items.length===1?items[0]:null} date={queue?.date||state.operatingDate} houseRevision={sync.revision} workRevision={workRevision} enabled={enabled}/>:<p>Exact turnover binding is unverified. Review this original case in Guest Care; no physical action is offered here.</p>}
  </div>;
 })}</details>)}{history.length>0&&<details className={styles.group} onToggle={event=>setHistoryOpen(event.currentTarget.open)} data-room-move-history><summary>Move history · {history.length} original records</summary>{historyOpen&&<><p>Historical or unbound records are retained, not a request to repeat a Cloudbeds move. Their original holds and history are unchanged; current exceptions and physical readiness remain separate.</p>{roomMoveDisplayGroups(history).map(group=><div key={group.key} className={styles.record}><b>{group.label}</b>{group.rows.map(row=><p key={row.id} data-room-move-history-case={row.id}>{row.guest} · {row.status.replaceAll('_',' ')} · {row.detail}<br/><small>{row.id}</small></p>)}</div>)}</>}</details>}</section>;
}
