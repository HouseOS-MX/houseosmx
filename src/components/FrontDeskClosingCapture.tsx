"use client";

import {readDraftPhoto,removeDraftPhoto,saveDraftPhoto} from "@/lib/staff-draft-photo";
import {useStaffDraft} from "@/lib/use-staff-draft";
import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {closingVariance,type ClosingReconciliationRecord} from "@/domain/front-desk-live-controls";
import type {ClosingSource} from "@/server/front-desk-closing";
import styles from "./FrontDeskClosingCapture.module.css";

const parsed=(value:string)=>{if(!value.trim())return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null};
const fmt=(value:number|null|undefined,currency="MXN")=>value===null||value===undefined?"—":new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:2}).format(value);

type ClosingResponse={ok:true;source:ClosingSource;record:ClosingReconciliationRecord|null};

export default function FrontDeskClosingCapture(){
  const {state}=useHouseRuntime();
  const [source,setSource]=useState<ClosingSource|null>(null),[record,setRecord]=useState<ClosingReconciliationRecord|null>(null);
  const recovery=useStaffDraft("front-desk-closing:"+state.operatingDate);
  const terminal=recovery.fields.terminal??(record?.date===state.operatingDate?String(record.terminalTotal):""),countedCash=recovery.fields.cash??(record?.date===state.operatingDate?String(record.countedCash):"");
  const [file,setFile]=useState<File|null>(null),[notice,setNotice]=useState(""),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
  const photoId=recovery.fields.photoId;
  useEffect(()=>{
    let active=true;setFile(null);
    if(photoId)void readDraftPhoto(photoId).then(photo=>{if(active){setFile(photo);if(!photo)setNotice("Select the closing photo again to submit.");}}).catch(()=>{if(active)setNotice("Select the closing photo again to submit.");});
    return ()=>{active=false;};
  },[photoId]);
  async function choosePhoto(photo:File|undefined){
    if(!photo)return;
    if(!photo.type.startsWith("image/")||photo.size>15*1024*1024){setNotice("Choose a photo up to 15 MB.");return;}
    const id=crypto.randomUUID();
    try{await saveDraftPhoto(id,photo);recovery.change("photoId",id);if(photoId)void removeDraftPhoto(photoId).catch(()=>{});}
    catch{setNotice("This browser could not retain the photo. Keep this tab open until the closing is saved.");}
    setFile(photo);
  }
  const load=async()=>{setLoading(true);try{const response=await fetch("/api/front-desk/closing",{cache:"no-store"});const body=await response.json();if(!response.ok||!body?.ok)throw new Error(body?.error||"Closing source unavailable.");const data=body as ClosingResponse;setSource(data.source);setRecord(data.record);}catch(error){setSource(null);setNotice(error instanceof Error?error.message:"Closing source unavailable.");}finally{setLoading(false)}};
  useEffect(()=>{void load()},[state.operatingDate]);
  const currency=source?.currency||record?.currency||"MXN",terminalValue=parsed(terminal),cashValue=parsed(countedCash);
  const draft=useMemo(()=>source?.status==="LIVE"&&source.expectedCard!==null&&source.expectedCash!==null&&terminalValue!==null&&cashValue!==null?{cloudbedsCardTotal:source.expectedCard,terminalTotal:terminalValue,expectedCash:source.expectedCash,countedCash:cashValue}:null,[source,terminalValue,cashValue]);
  const variance=draft?closingVariance(draft):record?closingVariance(record):null;
  const save=async()=>{if(!draft||!file)return;setSaving(true);setNotice("");try{const form=new FormData();form.set("terminalTotal",String(draft.terminalTotal));form.set("countedCash",String(draft.countedCash));form.set("file",file);form.set("expectedDate",state.operatingDate);form.set("requestId",recovery.operationId());const response=await fetch("/api/front-desk/closing",{method:"POST",body:form});const body=await response.json();if(!response.ok||!body?.ok)throw new Error(body?.error||"Closing submission failed.");setSource(body.source);setRecord(body.record);recovery.clear();if(photoId)void removeDraftPhoto(photoId).catch(()=>{});setFile(null);const result=closingVariance(body.record);setNotice((result.reconciled?"Source totals reconcile to zero. Closing is submitted for functional-lead / management verification.":"Variance remains open. House OS has created governed Front Desk work; the mismatch cannot be hidden or auto-cleared.")+(body.automation?.ok===false?" Closing saved. Front Desk follow-up refresh is pending.":""));}catch(error){setNotice(error instanceof Error?error.message:"Closing submission failed.");}finally{setSaving(false)}};
  const sourceLive=source?.status==="LIVE"&&source.expectedCard!==null&&source.expectedCash!==null;
  const status=record?record.controlStatus==="RECONCILED_PENDING_VERIFICATION"?"AWAITING VERIFICATION":"VARIANCE OPEN":sourceLive?"READY TO SUBMIT":source?.status||(loading?"CONNECTING":"UNAVAILABLE");
  return <div className={styles.wrap}><section className={styles.card} aria-label="Front Desk closing reconciliation"><div className={styles.head}><div><div className={styles.eyebrow}>Money · Front Desk</div><h3>Closing reconciliation</h3><div className={styles.meta}>{state.operatingDate} · Cloudbeds Accounting {loading?"CONNECTING":source?.status||"UNAVAILABLE"}</div></div><span className={styles.status}>{status}</span></div><div className={styles.grid}><label className={styles.field}><span>Cloudbeds card payments · source truth</span><input readOnly value={source?.expectedCard===null||source?.expectedCard===undefined?"":String(source.expectedCard)} placeholder="Unavailable"/></label><label className={styles.field}><span>Terminal close total · actual</span><input inputMode="decimal" value={terminal} onChange={e=>recovery.change("terminal",e.target.value)} placeholder="0.00"/></label><label className={styles.field}><span>Expected cash · source truth</span><input readOnly value={source?.expectedCash===null||source?.expectedCash===undefined?"":String(source.expectedCash)} placeholder="Unavailable"/></label><label className={styles.field}><span>Counted cash · actual</span><input inputMode="decimal" value={countedCash} onChange={e=>recovery.change("cash",e.target.value)} placeholder="0.00"/></label></div>{variance&&<div className={styles.result}><div className={styles.variance}><span className={styles.meta}>Card variance · terminal − Cloudbeds</span><b>{fmt(variance.cardVariance,currency)}</b></div><div className={styles.variance}><span className={styles.meta}>Cash variance · counted − expected</span><b>{fmt(variance.cashVariance,currency)}</b></div></div>}<div className={styles.actions}><div><div className={styles.note}>{sourceLive?`Expected money totals are read-only Cloudbeds Accounting truth from ${source?.fetchedAt?new Date(source.fetchedAt).toLocaleTimeString():"the current source"}. Exact zero is required for normal reconciliation. Photo evidence and functional-lead / management verification remain mandatory.`:source?.message||"House OS will not accept a closing while Cloudbeds Accounting truth is unavailable."}</div><label className={styles.field}><span>Closing photo evidence · required</span><input type="file" accept="image/*" onChange={e=>void choosePhoto(e.target.files?.[0])}/></label>{file&&<div className={styles.saved}>{file.name}</div>}{record?.evidence?.length?<div className={styles.saved}>{record.evidence.length} closing evidence item{record.evidence.length===1?"":"s"} retained · submitted by {record.submittedBy}</div>:null}{(notice||recovery.error)&&<div className={styles.saved}>{notice||recovery.error}</div>}</div><button type="button" className={styles.button} disabled={!draft||!file||saving||!sourceLive} onClick={save}>{saving?"Submitting…":"Submit closing"}</button></div></section></div>;
}
