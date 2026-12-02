'use client';
import {useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {HOLD_CLEARANCE_PROPERTY,type RoomMoveHoldClearance} from '@/domain/room-move-hold-clearance';
import type {HoldClearanceCommand} from '@/server/room-move-hold-clearance';

type Preview={preparedAt:string;expectedHouseRevision:number;expectedSourceRevision:number;sourceAt:string;cases:Array<{id:string;label:string;fingerprint:string;expectedVersion:number}>};
const endpoint='/api/housekeeping/room-move-reconciliation';
/** Deliberate Owner action only. No initial-page reads, polling, provider calls or guest-recovery writes. */
export function OwnerPhysicalHoldClearance({standalone=false}:{standalone?:boolean}){
 const {user,profile}=useAccessSession(),[open,setOpen]=useState(false),[preview,setPreview]=useState<Preview|null>(null),[selected,setSelected]=useState<string[]>([]),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[receipts,setReceipts]=useState<RoomMoveHoldClearance[]>([]),[locked,setLocked]=useState(false),[rejected,setRejected]=useState(false);
 const command=useRef<HoldClearanceCommand|null>(null);
 if(user?.role!=='Owner'||!profile||!hasPropertyAccess(profile,HOLD_CLEARANCE_PROPERTY)||!(['GUEST_VIEW','FRONT_DESK_VIEW','BED_DISCREPANCY_RECONCILE'] as const).every(permission=>hasPermission(profile,permission)))return null;
 const key=`houseos:physical-hold-clearance:${user.id}:${HOLD_CLEARANCE_PROPERTY}`;
 const result=(body:{ok?:boolean;auditId?:string;receipts?:RoomMoveHoldClearance[];error?:string},expected?:HoldClearanceCommand|null)=>{
  if(!body.ok||!body.auditId||!body.receipts?.length||body.receipts.some(r=>r.auditId!==body.auditId||r.actorId!==user.id)||expected&&JSON.stringify(body.receipts.map(r=>r.caseId).sort())!==JSON.stringify(expected.cases.map(r=>r.id).sort()))throw Error(body.error||'Saved receipts are incomplete. Check the original operation before another action.');
  setReceipts(body.receipts);setLocked(true);setMessage(`${body.receipts.length} historical physical hold${body.receipts.length===1?'':'s'} cleared and read back. Original guest cases, guest outcomes, occupancy and cleaning verification are unchanged.`);
 };
 const check=async()=>{
  if(!command.current)return;setBusy(true);setMessage('Checking the original saved operation…');
  try{const response=await fetch(`${endpoint}?operationId=${encodeURIComponent(command.current.operationId)}`,{cache:'no-store'}),body=await response.json();if(!response.ok)throw Error(body.error||'Saved result is unconfirmed. Keep the original operation.');result(body,command.current);}catch(e){setMessage(e instanceof Error?e.message:'Saved result is unconfirmed.');}finally{setBusy(false);}
 };
 const load=async()=>{
  setOpen(true);setBusy(true);setMessage('Reading saved historical holds…');
  try{
   if(!rejected){const retained=window.sessionStorage.getItem(key);if(retained){command.current=JSON.parse(retained) as HoldClearanceCommand;setLocked(true);setMessage('An earlier decision is retained. Check its saved result before any new decision.');return;}}
   const response=await fetch(endpoint,{cache:'no-store'}),body=await response.json();if(!response.ok||!body.ok||!Array.isArray(body.cases))throw Error(body.error||'Saved physical holds are unavailable.');
   if(rejected)window.sessionStorage.removeItem(key);
   command.current=null;setLocked(false);setRejected(false);setReceipts([]);setSelected([]);setConfirmed(false);setPreview(body);setMessage(body.cases.length?'Review the exact beds and confirm your physical inspection.':'No eligible historical physical holds are recorded.');
  }catch(e){setMessage(e instanceof Error?e.message:'Physical holds are unavailable.');}finally{setBusy(false);}
 };
 const save=async(retry=false)=>{
  if(busy||!preview&&!command.current)return;
  setBusy(true);setMessage('Saving the selected physical-hold decision…');
  try{
   if(!retry){
    const next:HoldClearanceCommand={action:'CLEAR_OWNER_PHYSICAL_HOLDS',operationId:crypto.randomUUID(),preparedAt:preview!.preparedAt,expectedHouseRevision:preview!.expectedHouseRevision,expectedSourceRevision:preview!.expectedSourceRevision,note,physicallyConfirmed:true,cases:preview!.cases.filter(c=>selected.includes(c.id)).map(({id,expectedVersion,fingerprint})=>({id,expectedVersion,fingerprint}))};
    // Persist immutable intent before submission; failed browser storage prevents an unsafe untraceable write.
    window.sessionStorage.setItem(key,JSON.stringify(next));command.current=next;
   }
   setLocked(true);const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(command.current)}),body=await response.json();
   if(!response.ok){setRejected(body.committed===false&&response.status!==503);throw Error(body.error||'Save outcome is unconfirmed. Check the original operation.');}
   result(body,command.current);
  }catch(e){setMessage(e instanceof Error?e.message:'Save outcome is uncertain. Check the original operation before retrying.');}finally{setBusy(false);}
 };
 const Container=standalone?'section':'div';
 return <Container className={standalone?'card':'row'}><div><b>Owner · historical physical holds</b><p>Clear an old room-move hold after physically checking the exact bed. Guest recovery, current occupancy and independent cleaning/READY verification remain separate.</p>
  {!open?<button className="btn" onClick={()=>void load()}>Review historical physical holds</button>:<>
   {preview&&!locked&&<><p>Saved occupancy confirmation: <time>{preview.sourceAt}</time></p>{preview.cases.map(row=><label key={row.id} style={{display:'block'}}><input type="checkbox" checked={selected.includes(row.id)} disabled={busy||selected.length>=5&&!selected.includes(row.id)} onChange={()=>setSelected(ids=>ids.includes(row.id)?ids.filter(id=>id!==row.id):[...ids,row.id])}/>{row.label}</label>)}
    <label>Physical inspection note<textarea aria-label="Owner physical inspection note" maxLength={2000} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
    <label style={{display:'block'}}><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I confirm the selected beds have been physically checked and cleared. This does not record guest recovery or cleaning verification.</label>
    <button className="btn" disabled={busy||!selected.length||!confirmed||note.trim().length<5} onClick={()=>void save()}>Clear selected physical holds</button></>}
   {locked&&command.current&&!receipts.length&&<><button className="btn" disabled={busy} onClick={()=>void check()}>Check saved result</button>{rejected?<button className="btn" disabled={busy} onClick={()=>void load()}>Review current holds again</button>:<button className="btn" disabled={busy} onClick={()=>void save(true)}>Retry exact decision</button>}</>}
   {receipts.map(r=><p key={r.caseId}>Physical hold cleared · {r.unitId} · {r.actorName} · <time>{r.recordedAt}</time><br/>Original case retained · guest recovery unchanged.</p>)}
   <p role="status">{message}</p>
  </>}
 </div></Container>;
}
