'use client';
import {useStaffDraft,staffDraftField,staffSubmissionId} from '@/lib/use-staff-draft';
import {useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {useHouseRuntime} from './HouseRuntime';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {automaticRoomMoveIdentity,commissioningRoomMoveHistory} from '@/domain/commissioning-room-move';
import {roomMovePhysicalReconciled} from '@/domain/room-move-physical-reconciliation';
import type {GuestCase} from '@/domain/types';
import type {CloudbedsWorkItem,CloudbedsWorkQueue,CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {routineRoomMoveTurnover} from '@/domain/room-move-presentation';
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import styles from './RoomMoveDisclosure.module.css';

function Reconciliation({row,item,date,houseRevision,workRevision,enabled}:{row:GuestCase;item:CloudbedsWorkItem;date:string;houseRevision:number;workRevision:number;enabled:boolean}){
 const draft=useStaffDraft('room-move-check:'+date+':'+item.id+':'+row.id);
 const [note,setNote]=staffDraftField(draft,'note',''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[locked,setLocked]=useState(false);
 const inFlight=useRef(false);
 const save=async()=>{
  if(inFlight.current||busy||locked)return;inFlight.current=true;const operationId=staffSubmissionId(draft,JSON.stringify([row.id,item.id,date,note]));setBusy(true);setMessage('Checking physical source and saving reconciliation…');
  try{
   const response=await fetch('/api/housekeeping/room-move-reconciliation',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({date,workId:item.id,caseId:row.id,operationId,note,physicallyConfirmed:confirmed,expectedHouseRevision:houseRevision,expectedWorkRevision:workRevision})});
   const body=await response.json();
   if(!response.ok||!body?.ok){if(body?.committed)setLocked(true);throw Error(body?.error||'Reconciliation is unconfirmed. Review saved work before retrying.');}
   if(body.reconciliation?.caseId!==row.id||body.reconciliation?.workId!==item.id||!body.auditId)throw Error('Saved receipt is incomplete. Reload canonical work before any retry.');
   draft.clear();setLocked(true);setMessage('Physical reconciliation saved. Cleaning must start again; READY still requires submission and twelve independent checks. The Guest case remains open.');
  }catch(error){setMessage(error instanceof Error?error.message:'Save outcome is uncertain. Reload saved work before any retry.');setLocked(true);}finally{inFlight.current=false;setBusy(false);}
 };
 return <div className="row"><div><p>Confirm this bed and its current assignment before releasing it for cleaning.</p>{!enabled&&<p>Current turnover binding unavailable. The original physical hold remains; inspection and reconciliation actions are paused.</p>}<label>Physical investigation<textarea aria-label={`Physical reconciliation note ${row.id}`} value={note} onChange={e=>setNote(e.target.value)} maxLength={2000} disabled={busy||locked}/></label><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy||locked}/>I physically checked the exact bed and reconciled its current party/assignment.</label><button className="btn" disabled={!enabled||busy||locked||!confirmed||note.trim().length<5} onClick={()=>void save()}>{busy?'Checking and saving…':'Reconcile for Cleaning'}</button>{draft.error&&<p role="alert">{draft.error}</p>}{message&&<p role="status">{message}</p>}{locked&&<button className="btn" onClick={()=>window.location.reload()}>Reload saved work</button>}</div></div>;
}

export function FrontDeskRoomMoveReconciliation({queue,work,workRevision}:{queue:CloudbedsWorkQueue|null;work:Record<string,CloudbedsWorkState>;workRevision:number}){
 const {profile}=useAccessSession(),{state,sync}=useHouseRuntime();
 const retainedQueue=useRef<CloudbedsWorkQueue|null>(null);
 if(queue?.date===state.operatingDate)retainedQueue.current=queue;
 if(retainedQueue.current?.date!==state.operatingDate)retainedQueue.current=null;
 const displayQueue=retainedQueue.current;
 if(!displayQueue||!profile||!hasPropertyAccess(profile,'8335835769864192')||!hasPermission(profile,'FRONT_DESK_VIEW')||!hasPermission(profile,'BED_DISCREPANCY_RECONCILE')||!hasPermission(profile,'GUEST_VIEW'))return null;
 const current=queue?.date===state.operatingDate?queue:null;
 const context=current?roomMoveBlockContext(current,work):null;
 const age=current?Date.now()-Date.parse(current.asOf):Infinity;
 const enabled=Boolean(current?.sourceFreshness==='LIVE'&&age>=0&&age<=5*60_000&&sync.status==='SYNCED');
 const actions=state.guestCases.flatMap(row=>{
  const id=automaticRoomMoveIdentity(row);
  if(!id||row.status==='RESOLVED'||commissioningRoomMoveHistory(row)||routineRoomMoveTurnover(row)||row.containment||row.cleaningObstruction||row.conduct||row.noShow||!['low','medium'].includes(row.severity))return [];
  if(context&&roomMovePhysicalReconciled(row,context))return [];
  const matches=displayQueue.turnover.filter(item=>item.kind==='TURNOVER'&&item.roomID===id.unitId&&item.houseRoomId===row.roomId);
  const item=matches[0];
  if(matches.length!==1||item.ownerFunction!=='Cleaning'||item.workReleased!==true||item.roomOccupied!==false||item.roomBlocked!==false||!['EXACT_ID','EXACT_LABEL'].includes(item.mappingConfidence||''))return [];
  return <details key={row.id+'-'+item.id} className={styles.group} data-room-move-case={row.id}>
   <summary>{row.location||item.roomName||row.roomId} · Bed needs reconciliation</summary>
   <p>{row.guest} · {id.sourceDate} · {row.status.replaceAll('_',' ')}<br/><small>Case {row.id}</small></p>
   <Reconciliation row={row} item={item} date={displayQueue.date} houseRevision={sync.revision} workRevision={workRevision} enabled={enabled}/>
  </details>;
 });
 return actions.length?<>{actions}</>:null;
}
