"use client";

import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {removeDraftPhoto} from '@/lib/staff-draft-photo';
import {useStaffDraft} from '@/lib/use-staff-draft';
import {BathroomReportCard} from '@/components/BathroomReportCard';
import type {BathroomConditionsResponse} from '@/domain/bathroom-followup';

type Requirement={id:string;sourceRef:string;subjectId:string;roomId?:string;observation:string;requiredOutcome:string;priority:string;status:string;ownerFunction:string;evidenceIds?:string[];relatedRequirementIds?:string[];policy:{standardId?:string;standardVersion?:number;standardTitle?:string;independentVerification?:boolean}};
type Stayover={sourceRef:string;reservationID:string;guestName:string;operatingDate:string;roomID:string;roomName:string;daysElapsed:number|null;housekeepingObserved:boolean;roomOccupied:boolean|null;housekeepingCondition:string;roomBlocked:boolean|null;doNotDisturb:boolean|null;refusedService:boolean|null;houseRoomId:string|null;mappingConfidence:string};
type StayoverResponse={ok:boolean;requirements:Requirement[];stayovers:Stayover[];date:string;source:{status:"LIVE"|"STALE"|"UNAVAILABLE";syncedAt?:string;ageMs?:number;staleReason?:string|null};error?:string};
type ConditionResponse=BathroomConditionsResponse;
type StayoverDisposition="SERVICE_DECLINED"|"DND"|"LIMITED_BY_GUEST_BELONGINGS";
type BathroomFailureClass="CLEANLINESS"|"SUPPLIES"|"FLOOR_CONDITION"|"ODOR"|"SANITATION_HAZARD"|"DRAINAGE"|"WATER_SUPPLY"|"ACTIVE_LEAK"|"FIXTURE_FUNCTION"|"ELECTRICAL_SAFETY"|"LOCK_SECURITY"|"LIGHTING"|"VENTILATION"|"COSMETIC";
type StayoverDefectClass="SAFETY"|"SECURITY"|"SANITATION"|"ELECTRICAL"|"SIGNIFICANT_LEAK"|"ESSENTIAL_FUNCTION"|"OTHER_BLOCKING"|"COSMETIC"|"OTHER_NON_BLOCKING";

const bathroomClasses:Array<[BathroomFailureClass,string]>=[
 ["CLEANLINESS","Cleanliness"],["SUPPLIES","Supplies"],["FLOOR_CONDITION","Floor condition"],["ODOR","Odor"],["SANITATION_HAZARD","Sanitation hazard"],["DRAINAGE","Drainage"],["WATER_SUPPLY","Water supply"],["ACTIVE_LEAK","Active leak"],["FIXTURE_FUNCTION","Fixture function"],["ELECTRICAL_SAFETY","Electrical / safety"],["LOCK_SECURITY","Lock / security"],["LIGHTING","Lighting"],["VENTILATION","Ventilation"],["COSMETIC","Cosmetic"],
];
const stayoverDefects:Array<[StayoverDefectClass,string]>=[
 ["SAFETY","Safety"],["SECURITY","Security"],["SANITATION","Sanitation"],["ELECTRICAL","Electrical"],["SIGNIFICANT_LEAK","Significant leak"],["ESSENTIAL_FUNCTION","Essential function"],["OTHER_BLOCKING","Other blocking"],["COSMETIC","Cosmetic"],["OTHER_NON_BLOCKING","Other non-blocking"],
];
const blockingStayoverDefects=new Set<StayoverDefectClass>(["SAFETY","SECURITY","SANITATION","ELECTRICAL","SIGNIFICANT_LEAK","ESSENTIAL_FUNCTION","OTHER_BLOCKING"]);
const label=(value:string)=>value.replaceAll("_"," ");
async function readBathroom(reportId:string|null){
 const response=await fetch(`/api/housekeeping/condition${reportId?`?report=${encodeURIComponent(reportId)}`:''}`,{cache:'no-store'}),body=await response.json().catch(()=>null);
 if(!response.ok)throw Object.assign(new Error(body?.error||'Bathroom condition unavailable.'),{denied:response.status===401||response.status===403});
 if(!body?.ok||typeof body.readerKey!=='string')throw new Error('Bathroom condition evidence is unavailable.');return body as ConditionResponse;
}

export default function HousekeepingConditionsPage(){
 const [stayover,setStayover]=useState<StayoverResponse|null>(null);
 const [bathroom,setBathroom]=useState<ConditionResponse|null>(null);
 const [bathroomError,setBathroomError]=useState('');
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [busy,setBusy]=useState("");
 const reportDraft=useStaffDraft('bathroom-condition-intake');
 const workDraft=useStaffDraft('housekeeping-condition-work');
 const draftsRef=useRef({report:reportDraft,work:workDraft});
 draftsRef.current={report:reportDraft,work:workDraft};
 const bathroomLocation=reportDraft.fields.location??'1F bathroom',bathroomRoomId=reportDraft.fields.roomId??'';
 const bathroomClass=(reportDraft.fields.problemClass??'CLEANLINESS') as BathroomFailureClass,bathroomDetail=reportDraft.fields.detail??'';
 const selectedReport=useRef<string|null>(typeof window==='undefined'?null:new URLSearchParams(window.location.search).get('report'));
 const loadSequence=useRef(0),bathroomSequence=useRef(0),lastReader=useRef('');
 const clearBathroomDrafts=useCallback(()=>{
  draftsRef.current.report.clear();
  for(const [key,id] of Object.entries(draftsRef.current.work.read()))if(key.startsWith('photoId:'))void removeDraftPhoto(id).catch(()=>{});
  draftsRef.current.work.clear();
 },[]);
 const acceptBathroom=useCallback((saved:ConditionResponse)=>{if(lastReader.current&&lastReader.current!==saved.readerKey)clearBathroomDrafts();lastReader.current=saved.readerKey;setBathroom(saved);setBathroomError('')},[clearBathroomDrafts]);

 const load=useCallback(async()=>{
  const sequence=++loadSequence.current,conditionSequence=++bathroomSequence.current;
  const [stayoverResult,conditionResult]=await Promise.allSettled([
   fetch("/api/housekeeping/stayover",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok)throw Object.assign(new Error(body.error||"Stayover source unavailable."),{body});return body as StayoverResponse;}),
   readBathroom(selectedReport.current),
  ]);
  if(sequence!==loadSequence.current)return;
  if(stayoverResult.status==="fulfilled"){setStayover(stayoverResult.value);setError(current=>current.startsWith("Stayover:")?"":current)}else{
   const body=(stayoverResult.reason as {body?:Partial<StayoverResponse>})?.body;
   setStayover({ok:false,requirements:[],stayovers:[],date:"",source:{status:"UNAVAILABLE"},error:body?.error||stayoverResult.reason?.message||"Stayover source unavailable."});
   setError(`Stayover: ${body?.error||stayoverResult.reason?.message||"source unavailable"}`);
  }
  if(conditionSequence===bathroomSequence.current){if(conditionResult.status==="fulfilled")acceptBathroom(conditionResult.value);else{if(conditionResult.reason?.denied){setBathroom(null);clearBathroomDrafts()}setBathroomError(conditionResult.reason?.message||'Bathroom condition unavailable.');}}
 },[acceptBathroom,clearBathroomDrafts]);

 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(),60_000);return()=>window.clearInterval(timer)},[load]);
 const activeStayover=stayover?.requirements||[];
 const activeBathroom=bathroom?.requirements||[];
 const existingBySource=useMemo(()=>new Set(activeStayover.map(row=>row.sourceRef)),[activeStayover]);
 const noteFor=(id:string)=>workDraft.fields['note:'+id]||"";
 const setNote=(id:string,value:string)=>workDraft.change('note:'+id,value);
 const resetMessages=()=>{setError("");setNotice("")};
 const rememberReport=(id:string)=>{selectedReport.current=id;const location=new URL(window.location.href);location.searchParams.set('report',id);window.history.replaceState(null,'',location)};
 const reloadBathroom=async(id?:string)=>{if(id)rememberReport(id);const sequence=++bathroomSequence.current;try{const saved=await readBathroom(selectedReport.current);if(sequence===bathroomSequence.current)acceptBathroom(saved)}catch(e){if(sequence===bathroomSequence.current){if((e as {denied?:boolean})?.denied){setBathroom(null);clearBathroomDrafts()}setBathroomError(e instanceof Error?e.message:'Bathroom condition unavailable.');}}};

 const post=async(url:string,data:Record<string,unknown>,key:string)=>{
  resetMessages();setBusy(key);
  try{const response=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(data)});const body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Housekeeping condition action failed.");const savedId=body.condition?.id||(body.requirement?.policy?.standardId==='std-bathroom'?body.requirement.id:null);setNotice("Saved to the canonical Requirement history.");if(typeof data.requirementId==='string'){
   const fields=data.action==='REPORT_DEFECT'?['defectClass:','defectDetail:']:['note:'];
   workDraft.forget(fields.map(field=>field+data.requirementId));
  }if(url==='/api/housekeeping/condition')await reloadBathroom(savedId||undefined);else await load();return body;}catch(err){setError(err instanceof Error?err.message:"Housekeeping condition action failed.");return null}finally{setBusy("")}
 };

 const disposition=(requirement:Requirement,value:StayoverDisposition)=>post("/api/housekeeping/stayover",{action:"DISPOSITION",requirementId:requirement.id,disposition:value,note:noteFor(requirement.id)},`${requirement.id}:${value}`);
 const resume=(requirement:Requirement)=>post("/api/housekeeping/stayover",{action:"RESUME",requirementId:requirement.id,note:noteFor(requirement.id)},`${requirement.id}:RESUME`);
 const submitStayover=(requirement:Requirement)=>post("/api/housekeeping/stayover",{action:"SUBMIT",requirementId:requirement.id,note:noteFor(requirement.id)},`${requirement.id}:SUBMIT`);
 const verifyStayover=(requirement:Requirement)=>post("/api/housekeeping/stayover",{action:"VERIFY",requirementId:requirement.id,note:noteFor(requirement.id)},`${requirement.id}:VERIFY`);
 const reportDefect=(requirement:Requirement)=>{
  const problemClass=(workDraft.fields['defectClass:'+requirement.id] as StayoverDefectClass)||"ESSENTIAL_FUNCTION";const detail=workDraft.fields['defectDetail:'+requirement.id]||"";const impact=blockingStayoverDefects.has(problemClass)?"BLOCKING":"NON_BLOCKING";
  return post("/api/housekeeping/stayover",{action:"REPORT_DEFECT",requirementId:requirement.id,impact,problemClass,detail},`${requirement.id}:DEFECT`);
 };
 const verifyBathroom=(requirement:Requirement)=>post("/api/housekeeping/condition",{action:"VERIFY",requirementId:requirement.id,note:noteFor(requirement.id)},`${requirement.id}:VERIFY`);
 const reportBathroom=async()=>{
  const body=await post("/api/housekeeping/condition",{action:"REPORT_FAILURE",observationId:reportDraft.operationId(),location:bathroomLocation,roomId:bathroomRoomId||undefined,problemClass:bathroomClass,detail:bathroomDetail},"bathroom:REPORT");
  if(body)reportDraft.clear();
 };

 return <div className="page">
  <div className="pagehead"><div><div className="eyebrow">Occupied-space and recurring-condition control</div><h1>Stayover + Bathroom Condition</h1></div><div className="right">Daily eligible stayover work<br/>Due 15:00 · independent verification</div></div>

  {(reportDraft.error||workDraft.error)&&<p role="status">{reportDraft.error||workDraft.error}</p>}
  {error&&<section className="card"><div className="cardhead"><h3>Condition workbench exception</h3><span className="status bad">VISIBLE</span></div><p className="policy">{error}</p></section>}
  {notice&&<section className="card"><div className="cardhead"><h3>Canonical state updated</h3><span className="status ok">SAVED</span></div><p className="policy">{notice}</p></section>}

  <section className="card" data-testid="w35-source-state"><div className="cardhead"><h3>Current stayover observations</h3><span className={`status ${stayover?.source.status==="LIVE"?"ok":stayover?.source.status==="STALE"?"attention":"bad"}`}>{stayover?.source.status||"LOADING"}</span></div>
   <p className="policy">Cloudbeds facts are observations only. Clean/dirty, DND and refused-service flags never close a House OS Requirement. {stayover?.source.status==="STALE"&&stayover.source.staleReason?`Latest refresh failed: ${stayover.source.staleReason}`:""}</p>
   <div className="stack">
    {(stayover?.stayovers||[]).map(source=><article className="card" key={source.sourceRef} data-testid="w35-stayover-source"><div className="cardhead"><div><b>{source.roomName} · {source.guestName}</b><p className="policy">Reservation {source.reservationID} · day {source.daysElapsed??"?"} · PMS condition {source.housekeepingCondition.toUpperCase()}</p></div><span className={`status ${source.mappingConfidence==="UNMAPPED"?"bad":"ok"}`}>{source.mappingConfidence}</span></div>
      <div className="chips"><span className="status">{source.roomOccupied===null?"OCCUPANCY UNKNOWN":source.roomOccupied?"OCCUPIED":"NOT OCCUPIED"}</span>{source.doNotDisturb===true&&<span className="status attention">DND OBSERVED</span>}{source.refusedService===true&&<span className="status attention">SERVICE REFUSED OBSERVED</span>}{source.housekeepingObserved===false&&<span className="status attention">HK TELEMETRY UNKNOWN</span>}</div>
      <div className="actions"><button className="btn primary" disabled={busy===source.sourceRef||source.mappingConfidence==="UNMAPPED"||existingBySource.has(source.sourceRef)} onClick={()=>void post("/api/housekeeping/stayover",{action:"OPEN",sourceRef:source.sourceRef},source.sourceRef)}>{existingBySource.has(source.sourceRef)?"Requirement already open":source.mappingConfidence==="UNMAPPED"?"Front Desk mapping required":"Open stayover obligation"}</button></div>
     </article>)}
    {stayover?.source.status!=="UNAVAILABLE"&&!(stayover?.stayovers||[]).length&&<p className="policy">No current in-house stayover observations returned by Cloudbeds.</p>}
   </div>
  </section>

  <section className="card" data-testid="w35-stayover-requirements"><div className="cardhead"><h3>Active stayover Requirements</h3><span>{activeStayover.length}</span></div><p className="policy">Each eligible operating day is a separate governed obligation. Cleaning submits the checklist result and inspection note; a different authorized person independently verifies it. DND, refusal and belongings limitations remain explicit blockers.</p>
   <div className="stack">{activeStayover.map(requirement=><article className="card" key={requirement.id} data-testid="w35-stayover-requirement"><div className="cardhead"><div><b>{requirement.roomId||requirement.subjectId}</b><p className="policy">{requirement.requiredOutcome}</p></div><span className={`status ${requirement.status==="BLOCKED"?"attention":""}`}>{label(requirement.status)}</span></div>
     <p className="policy">{requirement.observation}</p>
     <div className="field"><label>Condition / exception note</label><textarea value={noteFor(requirement.id)} onChange={event=>setNote(requirement.id,event.target.value)} placeholder="Record the specific physical condition, guest decision, or what changed."/></div>
     <div className="actions">{requirement.status==="BLOCKED"?<button className="btn primary" disabled={busy.startsWith(requirement.id)} onClick={()=>void resume(requirement)}>Resume after condition changed</button>:<><button className="btn" disabled={busy.startsWith(requirement.id)||requirement.status==="WAITING_VERIFICATION"} onClick={()=>void disposition(requirement,"DND")}>DND</button><button className="btn" disabled={busy.startsWith(requirement.id)||requirement.status==="WAITING_VERIFICATION"} onClick={()=>void disposition(requirement,"SERVICE_DECLINED")}>Service declined</button><button className="btn" disabled={busy.startsWith(requirement.id)||requirement.status==="WAITING_VERIFICATION"} onClick={()=>void disposition(requirement,"LIMITED_BY_GUEST_BELONGINGS")}>Limited by belongings</button>{requirement.status==="WAITING_VERIFICATION"?<button className="btn primary" disabled={busy.startsWith(requirement.id)} onClick={()=>void verifyStayover(requirement)}>Independently verify</button>:<button className="btn primary" disabled={busy.startsWith(requirement.id)} onClick={()=>void submitStayover(requirement)}>Submit work + inspection</button>}</>}</div>
     <div className="formgrid"><div className="field"><label>Maintenance defect discovered</label><select value={(workDraft.fields['defectClass:'+requirement.id] as StayoverDefectClass)||"ESSENTIAL_FUNCTION"} onChange={event=>workDraft.change('defectClass:'+requirement.id,event.target.value)}>{stayoverDefects.map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></div><div className="field"><label>Observed defect</label><input value={workDraft.fields['defectDetail:'+requirement.id]||""} onChange={event=>workDraft.change('defectDetail:'+requirement.id,event.target.value)} placeholder="Specific defect"/></div></div>
     <div className="actions"><button className="btn" disabled={busy.startsWith(requirement.id)} onClick={()=>void reportDefect(requirement)}>Create linked Maintenance Requirement</button>{Boolean(requirement.relatedRequirementIds?.length)&&<span className="status">{requirement.relatedRequirementIds!.length} linked Requirement(s)</span>}</div>
    </article>)}{!activeStayover.length&&<p className="policy">No eligible daily stayover Requirements are currently open.</p>}</div>
  </section>

  <section className="card" data-testid="w35-bathroom"><div className="cardhead"><h3>Bathroom condition</h3><span>Decision 16</span></div><p className="policy">Report an observed failure. Safety, sanitation, security and essential-function failures create blocking Maintenance work; cosmetic defects may stay open without pretending the condition problem disappeared.</p>
   {bathroomError&&<div role="alert"><p>{bathroomError} {bathroom?'The latest read is unavailable. Retained report details are unconfirmed; actions are paused and unsaved input is kept.':'Bathroom actions are unavailable until authorized saved evidence loads.'}</p><button className="btn" onClick={()=>void reloadBathroom()}>Retry saved bathroom evidence</button></div>}
   <div className="formgrid"><div className="field"><label>Bathroom / location</label><input value={bathroomLocation} onChange={event=>reportDraft.change('location',event.target.value)}/></div><div className="field"><label>House OS room ID (optional)</label><input value={bathroomRoomId} onChange={event=>reportDraft.change('roomId',event.target.value)} placeholder="room-24"/></div></div>
   <div className="formgrid"><div className="field"><label>Failure class</label><select value={bathroomClass} onChange={event=>reportDraft.change('problemClass',event.target.value)}>{bathroomClasses.map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></div><div className="field"><label>Observed failure</label><input value={bathroomDetail} onChange={event=>reportDraft.change('detail',event.target.value)} placeholder="What physically failed the Standard?"/></div></div>
   <div className="actions"><button className="btn primary" disabled={!bathroom?.canReport||!!bathroomError||busy==="bathroom:REPORT"} onClick={()=>void reportBathroom()}>Report condition failure</button></div>
   <div className="stack">{activeBathroom.map(requirement=>{const followup=bathroom?.followups.find(f=>f.requirementId===requirement.id);return followup?<BathroomReportCard key={`${bathroom!.readerKey}:${requirement.id}`} recovery={workDraft} readerKey={bathroom!.readerKey} requirement={requirement} followup={followup} note={noteFor(requirement.id)} setNote={value=>setNote(requirement.id,value)} verify={()=>void verifyBathroom(requirement)} onChanged={()=>reloadBathroom(requirement.id)} busy={!!bathroomError||busy.startsWith(requirement.id)}/>:null})}{bathroom&&!bathroomError&&!activeBathroom.length&&<p className="policy">No active bathroom condition failures. Automatic inspection frequency remains disabled until an operating cadence is approved.</p>}{!bathroom&&<p role="status">Bathroom condition evidence is loading or unavailable; no absence or acceptance is inferred.</p>}</div>
  </section>
 </div>;
}
