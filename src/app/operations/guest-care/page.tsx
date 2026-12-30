"use client";
import ui from "../operations-review.module.css";
import ReturnFollowUp from './ReturnFollowUp';
import IncidentTimeline from "./IncidentTimeline";
import {guestCaseEvidenceLabel} from "@/domain/no-show-presentation";

import type {NoShowCurrentAssessment} from "@/domain/no-show-current";
import NoShowSourceContext from "@/components/NoShowSourceContext";
import Link from "next/link";
import {useStaffNotePrompt} from '@/components/StaffNotePrompt';
import {useStaffDraft} from '@/lib/use-staff-draft';
import {useSearchParams} from "next/navigation";
import {guestCaseProperty} from "@/domain/front-desk-guest-resolution";
import {Suspense,useCallback,useEffect,useMemo,useRef,useState} from "react";
import type {GuestCase} from "@/domain/types";
import {GuestScreeningCaseLink} from '@/components/GuestScreeningSlots';
import GuestCaseLifecycleControls from "@/components/GuestCaseLifecycleControls";
import {currentConduct} from "@/domain/guest-case-lifecycle";
import {commissioningRoomMoveHistory} from "@/domain/commissioning-room-move";
import {OwnerPhysicalHoldClearance} from "@/components/OwnerPhysicalHoldClearance";
import FrontDeskNoShowResolution from "@/components/FrontDeskNoShowResolution";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import GuestIssueCapture311 from "@/components/GuestIssueCapture311";

type QueueRow={sourceRef:string;treatment:"ACTIVE"|"RETAINED_NO_SHOW"|"NEEDS_OBLIGATION_REVIEW"|"CLOSED"|"COMMISSIONING_HISTORY"|"ROOM_MOVE_HISTORY";reason:string;arrivalAssessment?:NoShowCurrentAssessment};
type ConductCapabilities={report:boolean;evidence:boolean;level1:boolean;finalWarning:boolean;classify:boolean;removal:boolean;blacklistReview:boolean};
type GuestCareResponse={ok:true;cases:GuestCase[];queue:QueueRow[];conductCapabilities:ConductCapabilities};
type GuestCaseDetail={ok:true;propertyId:string;caseRecord:GuestCase;queueEntry:QueueRow;conductCapabilities:ConductCapabilities};
type CaseView="ACTIVE"|"RETAINED_NO_SHOW"|"NEEDS_OBLIGATION_REVIEW"|"HISTORY";
const detailViews:Record<QueueRow["treatment"],CaseView>={
 ACTIVE:"ACTIVE",RETAINED_NO_SHOW:"RETAINED_NO_SHOW",NEEDS_OBLIGATION_REVIEW:"NEEDS_OBLIGATION_REVIEW",
 CLOSED:"HISTORY",COMMISSIONING_HISTORY:"HISTORY",ROOM_MOVE_HISTORY:"HISTORY"
};
const noConductCapabilities:ConductCapabilities={report:false,evidence:false,level1:false,finalWarning:false,classify:false,removal:false,blacklistReview:false};
const precise=(value:string)=>{const parsed=Date.parse(value);return /^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(parsed)?new Date(parsed).toISOString():null};
const stamp=(value:string|undefined)=>{if(!value)return"—";const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return value;return parsed.toLocaleString("en-US",{timeZone:"America/Mexico_City",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})};

export default function GuestCarePage(){
 return <Suspense fallback={<p role="status">Opening Guest Care…</p>}><GuestCareRoute/></Suspense>;
}

function GuestCareRoute(){
 const search=useSearchParams();
 const requested=search?.get('case')??null;
 const {user,profile,verification}=useAccessSession();
 if(requested!==null&&(!profile||verification==='CONFIRMED_UNAUTHENTICATED'||!hasPropertyAccess(profile,guestCaseProperty)
   ||(!hasPermission(profile,'GUEST_VIEW')&&!hasPermission(profile,'GUEST_CASE_VIEW')))){
  return <div className="page"><h1>Guest care</h1><p role="status">Verified Guest Care access is required to open this case.</p></div>;
 }
 const identity=JSON.stringify([requested,user?.id,user?.role,profile?.id,profile?.permissions,profile?.properties]);
 return <GuestCareContent key={identity} requested={requested} showReturn={search?.get("return")==="1"} showTimeline={search?.get("timeline")==="open"}/>;
}

function GuestCareContent({requested,showTimeline,showReturn}:{requested:string|null;showTimeline:boolean;showReturn:boolean}){
 const {profile,verification}=useAccessSession();
 const notes=useStaffNotePrompt('guest-care');
 const pending=useStaffDraft('guest-care-submissions');
 const single=requested!==null,verificationPaused=single&&verification!=='AUTHENTICATED';
 const [detailUnavailable,setDetailUnavailable]=useState(false);
 const actionsPaused=verificationPaused||(single&&detailUnavailable);
 const canReviewArrival=verification==='AUTHENTICATED'&&Boolean(profile);
 const canEditArrival=Boolean(profile&&hasPermission(profile,'GUEST_CASE_EDIT'));
 const [reviewArrivalId,setReviewArrivalId]=useState<string|null>(null);
 const [queue,setQueue]=useState<QueueRow[]>([]),[view,setView]=useState<CaseView>("ACTIVE");
 const [cases,setCases]=useState<GuestCase[]>([]),[conductCapabilities,setConductCapabilities]=useState(noConductCapabilities),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState("");
 const [loaded,setLoaded]=useState(false);
 const selectedCase=single&&loaded?requested:null;
 const actionRunning=useRef(false),loadVersion=useRef(0);
 const [feedback,setFeedback]=useState<{id:string;kind:"pending"|"success"|"error";message:string}|null>(null);
 const load=useCallback(async()=>{
  const version=++loadVersion.current;
  if(verificationPaused)return 'Waiting for session verification.';
  let clearDetail=false;
  try{
   const url=requested===null?'/api/guest-care':'/api/guest-care?'+new URLSearchParams({caseId:requested,view:'detail'});
   const response=await fetch(url,{cache:'no-store'});
   // A denial, missing case, or mismatched response clears cached private detail.
   // A transient outage retains same-session input until this exact case can be read again.
   clearDetail=response.status<500;
   const body=await response.json();
   if(!response.ok||!body?.ok)throw new Error(body?.error||`Guest care unavailable (${response.status}).`);
   if(version!==loadVersion.current)return null;
   if(requested!==null){
    const detail=body as GuestCaseDetail,entry=detail.queueEntry;
    if(detail.propertyId!==guestCaseProperty||detail.caseRecord?.id!==requested||entry?.sourceRef!==requested
     ||!Object.hasOwn(detailViews,entry.treatment))throw new Error('The saved case and its classification could not be confirmed.');
    setCases([detail.caseRecord]);setQueue([entry]);setView(detailViews[entry.treatment]);
   }else{
    const list=body as GuestCareResponse;
    if(!Array.isArray(list.cases)||!Array.isArray(list.queue))throw new Error('Guest-care obligation classification is unavailable.');
    setCases(list.cases);setQueue(list.queue);
   }
   setConductCapabilities(body.conductCapabilities??noConductCapabilities);
   setLoaded(true);setDetailUnavailable(false);setError('');return null;
  }catch(e){
   const message=e instanceof Error?e.message:'Guest care unavailable.';
   if(version===loadVersion.current){
    setError(message);
    if(requested!==null)setDetailUnavailable(true);
    if(requested!==null&&clearDetail){setLoaded(false);setCases([]);setQueue([]);setReviewArrivalId(null);setConductCapabilities(noConductCapabilities);}
   }
   return message;
  }
 },[requested,verificationPaused]);
 useEffect(()=>{if(verificationPaused){setDetailUnavailable(true);return;}void load();const timer=window.setInterval(()=>{if(!actionRunning.current)void load()},30_000);return()=>{++loadVersion.current;window.clearInterval(timer)}},[load,verificationPaused]);
 const act=async(id:string,body:Record<string,unknown>,success:string)=>{if(actionRunning.current||actionsPaused)return false;actionRunning.current=true;++loadVersion.current;setBusy(id);setError("");setNotice("");setFeedback({id,kind:"pending",message:"Saving care action…"});try{
  const slot=JSON.stringify([id,body.action]),payload=JSON.stringify(body),saved=pending.read();
  const same=saved[slot]===payload&&Boolean(saved[slot+':id']);
  const operationId=same?saved[slot+':id']:crypto.randomUUID();
  const expectedVersion=same?Number(saved[slot+':version']):cases.find(row=>row.id===id)?.lifecycleVersion??0;
  pending.update({[slot]:payload,[slot+':id']:operationId,[slot+':version']:String(expectedVersion)});
  const response=await fetch("/api/guest-care",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id,...body,operationId,expectedVersion})}),result=await response.json().catch(()=>null);if(!response.ok||!result?.ok)throw new Error(result?.error||`Guest care action failed (${response.status}).`);pending.forget([slot,slot+':id',slot+':version']);notes.clear(id+':'+body.action+(body.outcome?':'+body.outcome:''));if(result.caseRecord?.id===id)setCases(rows=>rows.map(row=>row.id===id?result.caseRecord:row));const refreshError=await load();const message=refreshError?`${success} Saved by the server, but queue refresh failed: ${refreshError} Reload to confirm the queue.`:success;setFeedback({id,kind:"success",message});setNotice(message);return true;}catch(e){await load();setFeedback({id,kind:"error",message:e instanceof Error?e.message:"Guest care action failed. Reload to check the case before retrying."});return false;}finally{actionRunning.current=false;setBusy("")}};
 const restore=async(g:GuestCase)=>{const note=await notes.ask(g.id+":MARK_OPERATIONAL_RESTORED","What proves the operational cause is actually restored?");if(!note?.trim())return;const raw=await notes.ask(g.id+":MARK_OPERATIONAL_RESTORED","When must Reception follow up with the guest? Enter a precise ISO timestamp, for example 2026-09-05T18:00:00-06:00.");if(!raw)return;const followUpDue=precise(raw.trim());if(!followUpDue){setError("Follow-up deadline must be a precise ISO timestamp with date and time.");return}await act(g.id,{action:"MARK_OPERATIONAL_RESTORED",note:note.trim(),followUpDue},"Operational cause recorded as restored. Guest recovery remains open until the guest confirms the outcome.")};
 const followUp=async(g:GuestCase,outcome:"RECOVERED"|"NOT_RECOVERED")=>{const note=await notes.ask(g.id+":COMPLETE_FOLLOW_UP:"+outcome,outcome==="RECOVERED"?"What did the guest confirm that proves recovery?":"What did the guest say or what outcome proves they are not recovered?");if(!note?.trim())return;let nextFollowUpDue:string|undefined;if(outcome==="NOT_RECOVERED"){const raw=await notes.ask(g.id+":COMPLETE_FOLLOW_UP:"+outcome,"Guest is not recovered. When is the next follow-up due? Enter a precise ISO timestamp.");if(!raw)return;const parsed=precise(raw.trim());if(!parsed){setError("A NOT RECOVERED outcome requires a precise next follow-up deadline.");return}nextFollowUpDue=parsed}await act(g.id,{action:"COMPLETE_FOLLOW_UP",outcome,note:note.trim(),nextFollowUpDue},outcome==="RECOVERED"?"Guest recovery explicitly confirmed. The guest-facing Requirement may now verify.":"Guest is not recovered. The failed outcome is recorded and the Requirement remains alive for the next follow-up.")};
 const conductAction=async(g:GuestCase,action:string,prompt:string,success:string)=>{const note=await notes.ask(g.id+':'+action,prompt);if(!note?.trim())return;await act(g.id,{action,note:note.trim()},success)};
 const classifyConduct=async(g:GuestCase)=>{const raw=await notes.ask(g.id+":CLASSIFY","Management classification: enter 1, 2, 3, or 4.");if(!raw)return;const level=Number(raw);if(![1,2,3,4].includes(level)){setError("Classification must be Level 1, 2, 3, or 4.");return}const reason=await notes.ask(g.id+":CLASSIFY","Record the observable facts and policy reason for this classification.");if(!reason?.trim())return;await act(g.id,{action:"CLASSIFY",level,reason:reason.trim()},`Management classified this incident as Level ${level}.`)};
 const historyIds=new Set(queue.filter(x=>(x.treatment==="COMMISSIONING_HISTORY"||x.treatment==="ROOM_MOVE_HISTORY")).map(x=>x.sourceRef));
 useEffect(()=>{if(selectedCase)document.getElementById('guest-case-'+selectedCase)?.focus();},[selectedCase]);
 const activeIds=new Set(queue.filter(x=>x.treatment==="ACTIVE").map(x=>x.sourceRef)),visibleIds=new Set(queue.filter(x=>x.treatment===view).map(x=>x.sourceRef)),visibleCases=single?cases:cases.filter(x=>view==="HISTORY"?x.status==="RESOLVED"||historyIds.has(x.id):visibleIds.has(x.id));
 const reviewArrival=view==='RETAINED_NO_SHOW'&&(canReviewArrival||verificationPaused)&&reviewArrivalId
  ?visibleCases.find(row=>row.id===reviewArrivalId):undefined;
 const open=cases.filter(x=>activeIds.has(x.id)),recovered=cases.filter(x=>x.status==="RESOLVED"&&x.guestOutcome==="RECOVERED"),notRecovered=cases.filter(x=>x.guestOutcome==="NOT_RECOVERED"),followUps=cases.filter(x=>x.status==="FOLLOW_UP_PENDING"||x.followUpStatus==="DUE");
 const categories=useMemo(()=>cases.filter(g=>!historyIds.has(g.id)).reduce<Record<string,number>>((a,g)=>{a[g.category]=(a[g.category]||0)+1;return a},{}),[cases,queue]);
 const patterns=Object.entries(categories).sort((a,b)=>b[1]-a[1]),patternAlerts=patterns.filter(([,n])=>n>=2).length;
 const [historySearch,setHistorySearch]=useState("");
 const searching=!single && view==="HISTORY";
 const term=searching?historySearch.trim().toLowerCase():"";
 const displayed=term?visibleCases.filter(g=>[g.guest,g.location,g.category,g.id].some(value=>value?.toLowerCase().includes(term))):visibleCases;
 return <div className={ui.page}>{notes.element}
 <header className={ui.header}>
   <div><div className="eyebrow">Guest experience</div><h1>Guest care</h1></div>
   <GuestScreeningCaseLink/>
   {!single&&<GuestIssueCapture311 onSaved={async()=>{await load()}}/>}
 </header>
 {single&&<div className="buttonrow"><Link href="/operations/guest-care" prefetch={false}>View all cases</Link></div>}
 {single&&loaded&&actionsPaused&&<p role="status">Showing the last confirmed case. Your draft is kept here. Saving is paused until the case can be checked again.</p>}
 {notice&&<div role="status" className={ui.notice}><p className="policy">{notice}</p></div>}{error&&<div role="alert" className={ui.notice}><p className="policy"><b>GUEST CARE:</b> {error}</p></div>}
 {!single&&loaded&&<div className={ui.summary}><div><b>{open.length}</b><span>current guest-care concerns</span></div><div><b>{open.filter(x=>x.status==="WAITING_OPS").length}</b><span>waiting on operations</span></div><div><b>{followUps.length}</b><span>follow-ups due</span></div><div><b>{notRecovered.length}</b><span>not recovered</span></div><div><b>{patternAlerts}</b><span>{patternAlerts===1?"repeat category":"repeat categories"}</span></div></div>}
 {reviewArrival&&<FrontDeskNoShowResolution key={reviewArrival.id} readOnly={!canEditArrival||actionsPaused} caseRecord={reviewArrival} onClose={()=>setReviewArrivalId(null)} onResolved={message=>{setNotice(message);void load()}}/>}
 {!single&&view==="HISTORY"&&<OwnerPhysicalHoldClearance standalone/>}
 <div className={ui.queue}>
  {!single&&loaded&&<div className={ui.toggle} role="group" aria-label="Guest care queues">
    <button aria-pressed={view==="ACTIVE"} onClick={()=>setView("ACTIVE")}>Active ({activeIds.size})</button>
    <button aria-pressed={view==="RETAINED_NO_SHOW"} onClick={()=>setView("RETAINED_NO_SHOW")}>Retained arrival follow-up ({queue.filter(x=>x.treatment==="RETAINED_NO_SHOW").length})</button>
    <button aria-pressed={view==="NEEDS_OBLIGATION_REVIEW"} onClick={()=>setView("NEEDS_OBLIGATION_REVIEW")}>Needs obligation review ({queue.filter(x=>x.treatment==="NEEDS_OBLIGATION_REVIEW").length})</button>
    <button aria-pressed={view==="HISTORY"} onClick={()=>setView("HISTORY")}>History ({cases.filter(x=>x.status==="RESOLVED"||historyIds.has(x.id)).length})</button>
  </div>}
  <section className={ui.panel}>
   <div className="cardhead"><h3>{single?"Case details":view==="ACTIVE"?"Active Guest Care":view==="RETAINED_NO_SHOW"?"Retained arrival outcome follow-up":view==="HISTORY"?"Move / resolved history":"Needs obligation review"}</h3>
    <span>Track the operational fix and the guest’s response separately.</span>
   </div>
   {!single&&loaded&&view!=="ACTIVE"&&<p className={ui.hint}>{view==="HISTORY"?"Resolved cases and past room moves. A closed case alone does not confirm room readiness.":view==="RETAINED_NO_SHOW"?"Check the recorded outcome of a past arrival. These records do not indicate a current no-show.":"Review the evidence to decide whether any work remains."}</p>}
   {searching&&loaded&&<label className={ui.filter}>Search history
    <input type="search" value={historySearch} placeholder="Guest, location, category or case ID" onChange={event=>setHistorySearch(event.target.value)}/>
    <span role="status">{displayed.length} of {visibleCases.length} cases</span>
   </label>}
   {!loaded?<p role="status">{verificationPaused?"Waiting for session verification.":error?(single?"Case unavailable.":"Classification unavailable."):(single?"Opening case…":"Loading guest cases…")}</p>:displayed.length?displayed.map(g=>{const retired=historyIds.has(g.id)?commissioningRoomMoveHistory(g):null,ops=g.operationalOutcome||"UNCONFIRMED",guest=g.guestOutcome||"UNKNOWN",failed=guest==="NOT_RECOVERED";return <div className={`guest-row ${ui.case}`} key={g.id} id={'guest-case-'+g.id} tabIndex={selectedCase===g.id?-1:undefined} data-linked-case={selectedCase===g.id||undefined}><span className={`guest-sev ${g.severity}`}>{g.severity}</span><div><b>{g.guest} · {guestCaseEvidenceLabel(g)}</b>{retired&&<p><strong>COMMISSIONING HISTORY</strong> · Readiness unconfirmed. Original {g.status} status retained. Retired by {retired.actor} · {stamp(retired.recordedAt)} · {retired.reason}</p>}<NoShowSourceContext row={g} assessment={queue.find(x=>x.sourceRef===g.id)?.arrivalAssessment}/><p>{g.detail}{g.location?` · ${g.location}`:""}<br/>Guest owner: {g.guestOwner} · Ops owner: {g.opsOwner}{g.containment?" · CONTAINMENT ACTIVE":""}{g.followUpDue?` · follow-up ${stamp(g.followUpDue)}`:""}</p>{g.conduct&&<div className="pattern-item"><div className="pattern-head"><b>{g.conduct.policyLevel===null?"MANAGEMENT REVIEW REQUIRED":`POLICY LEVEL ${g.conduct.policyLevel}`} · {g.conduct.offenseLabel}</b><span>{g.conduct.managementNotification.replaceAll("_"," ")}</span></div><p>Occurred {g.intake?.happened.precision==="unknown"?"at an unknown time":stamp(g.conduct.occurredAt)}{g.intake?.happened.precision==="estimated"?" (estimated)":""} · filed by {g.conduct.reportingActor.displayName} · previous incidents for this reservation/stay: {g.conduct.previousIncidentIds.length}</p><p><b>{currentConduct(g)&&g.status!=="RESOLVED"?"Required response:":"Historical policy response:"}</b> {g.conduct.requiredActions.join(" ")}</p><p><b>Evidence:</b> {g.conduct.evidenceReferences.length} reference(s) · <b>Witnesses:</b> {g.conduct.witnessReferences.length} · <b>Blacklist:</b> {g.conduct.blacklistReview.replaceAll("_"," ")}</p></div>}<div className="buttonrow" style={{marginTop:6,flexWrap:"wrap"}}><span className={`mini-tag ${ops==="RESTORED"?"green":"orange"}`}>OPS · {ops.replaceAll("_"," ")}</span><span className={`mini-tag ${guest==="RECOVERED"?"green":failed?"orange":""}`}>GUEST · {guest.replaceAll("_"," ")}</span>{view==='RETAINED_NO_SHOW'&&canReviewArrival&&<button type="button" className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>setReviewArrivalId(g.id)}>Review arrival outcomes</button>}{!historyIds.has(g.id)&&!currentConduct(g)&&g.category!=="Guest behavior"&&(!g.conduct||g.lifecycleHistory?.some(h=>h.action==="RECLASSIFY_CASE"&&h.to.category==="Safety"))&&<>{g.status==="OPEN"&&<button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void act(g.id,{action:"START_CARE"},"Guest care started. Operational and guest outcomes remain separate.")}>{busy===g.id?"Starting care…":"Start care"}</button>}{g.status==="RECOVERY_IN_PROGRESS"&&<Link className="iconbtn" href={"/app#front-desk-case-"+encodeURIComponent(g.id)}>Route cause · choose recipient at Front Desk</Link>}{g.status==="WAITING_OPS"&&<button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void restore(g)}>Record ops restored + schedule follow-up</button>}{g.status==="FOLLOW_UP_PENDING"&&<><button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void followUp(g,"RECOVERED")}>Guest recovered</button><button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void followUp(g,"NOT_RECOVERED")}>Not recovered</button></>}{g.status==="RESOLVED"&&<span className="mini-tag">{queue.find(row=>row.sourceRef===g.id)?.treatment==="CLOSED"?"ROUTINE CLOSED · OUTCOME RECORDED":"SOURCE RESOLVED - clearance separate"}</span>}</>}{g.conduct&&currentConduct(g)&&g.status!=="RESOLVED"&&<>{g.conduct.policyLevel===null&&conductCapabilities.classify&&<button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void classifyConduct(g)}>Classify incident</button>}{g.conduct.policyLevel===1&&conductCapabilities.level1&&<button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void conductAction(g,"RECORD_VERBAL_WARNING","Record what was explained and the guest response.","Verbal warning recorded on the canonical incident.")}>Record verbal warning</button>}{g.conduct.policyLevel===2&&conductCapabilities.finalWarning&&<button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void conductAction(g,"RECORD_FINAL_WARNING","Record the final warning and the guest response.","Final warning recorded on the canonical incident.")}>Record final warning</button>}{(g.conduct.policyLevel??0)>=3&&conductCapabilities.removal&&<button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void conductAction(g,g.conduct?.policyLevel===4?"RECORD_EMERGENCY_RESPONSE":"RECORD_REMOVAL_OUTCOME","Record the action taken and outcome. This does not cancel, refund, charge, or contact anyone automatically.","Management outcome recorded on the canonical incident.")}>{g.conduct.policyLevel===4?"Record emergency response":"Record removal outcome"}</button>}{conductCapabilities.evidence&&<><button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void conductAction(g,"ADD_EVIDENCE_REFERENCE","Enter an evidence reference. Do not paste sensitive content.","Evidence reference retained on the canonical incident.")}>Add evidence ref</button><button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void conductAction(g,"ADD_WITNESS_REFERENCE","Enter a witness reference. Do not rely on display name alone for guest identity.","Witness reference retained on the canonical incident.")}>Add witness ref</button></>}{conductCapabilities.blacklistReview&&<button className="iconbtn" disabled={Boolean(busy)||actionsPaused} onClick={()=>void conductAction(g,g.conduct?.blacklistReview==="MANAGEMENT_REVIEW_REQUIRED"?"RECORD_BLACKLIST_REVIEW":"REFER_BLACKLIST_REVIEW",g.conduct?.blacklistReview==="MANAGEMENT_REVIEW_REQUIRED"?"Record the management blacklist review outcome. No blacklist action is automatic.":"Record why management should review this guest for the blacklist. No blacklist action is automatic.",g.conduct?.blacklistReview==="MANAGEMENT_REVIEW_REQUIRED"?"Blacklist review outcome recorded.":"Referred for management blacklist review.")}>{g.conduct.blacklistReview==="MANAGEMENT_REVIEW_REQUIRED"?"Record blacklist review":"Refer blacklist review"}</button>}</>}</div><ReturnFollowUp row={g} initial={single&&showReturn} paused={actionsPaused||Boolean(busy)||verification!=='AUTHENTICATED'}/>{g.conduct&&<GuestScreeningCaseLink caseId={g.id}/>}{single?<IncidentTimeline row={g} showTimeline={showTimeline} paused={actionsPaused||Boolean(busy)}/>:<a href={"/operations/guest-care?case="+encodeURIComponent(g.id)+"&timeline=open"} className="iconbtn">Incident timeline</a>}<GuestCaseLifecycleControls key={`${g.id}:${g.lifecycleVersion??0}`} row={g} canManage={!historyIds.has(g.id)&&conductCapabilities.classify} canResolve={!historyIds.has(g.id)&&(g.conduct?.policyLevel===1?conductCapabilities.level1:g.conduct?.policyLevel===2?conductCapabilities.finalWarning:conductCapabilities.removal)} busy={Boolean(busy)||actionsPaused} act={act}/><p role={feedback?.kind==="error"?"alert":"status"} aria-live="polite">{feedback?.id===g.id?feedback.message:null}</p><p className="policy">{queue.find(x=>x.sourceRef===g.id)?.reason} - Source: {g.id}</p>{g.operationalOutcomeNote&&<p className="policy"><b>Operational verification:</b> {g.operationalOutcomeNote}{g.operationalOutcomeBy?` · ${g.operationalOutcomeBy}`:""}</p>}{g.followUpNote&&<p className="policy"><b>Latest guest follow-up:</b> {g.followUpNote}{g.guestOutcomeBy?` · ${g.guestOutcomeBy}`:""}</p>}{(g.followUpHistory?.length||0)>1&&<p className="policy"><b>Follow-up history:</b> {g.followUpHistory?.length} recorded attempts retained.</p>}</div><div className="opscol"><span className="label">OPS OWNER</span><br/><b>{g.opsOwner}</b></div><span className={`carestate ${g.status==="RESOLVED"?"recovered":failed?"open":g.status==="OPEN"?"open":"follow"}`}>{g.status.replaceAll("_"," ")}</span></div>}):<div className="empty-state">{error?"Classification unavailable; do not assume no work.":view==="ACTIVE"?"No confirmed active guest-care obligations. Check Needs obligation review for unresolved historical uncertainty.":term?"No cases match this search.":view==="HISTORY"?"No cases in history.":view==="RETAINED_NO_SHOW"?"No retained arrivals awaiting follow-up.":"No cases awaiting obligation review."}</div>}</section>
    {!single&&loaded&&<details className={ui.reference}><summary>Complaint pattern engine · {patternAlerts} {patternAlerts===1?"repeat category":"repeat categories"}</summary>{patterns.length?patterns.map(([name,n])=><div className={`pattern-item ${n>=3?"alert":n>=2?"known":""}`} key={name}><div className="pattern-head"><b>{name==="No-show"?"Arrival follow-up records":name}</b><span>{name==="No-show"?"CURRENT + RETAINED RECORDS":n>=3?"ACTIVE PATTERN":n>=2?"WATCH":"OBSERVE"}</span></div><p>{name==="No-show"?`${n} saved arrival observations, including retained and resolved history. This is not a count of current physical no-shows.`:<>{n} recorded guest signal{n===1?"":"s"}. {n>=2?"Root-cause review belongs to the operating owner; Reception still owns guest recovery.":"Continue observing for recurrence."}</>}</p></div>):<div className="empty-state">No complaint patterns yet.</div>}<div className="divider"/><div className="pattern-item"><div className="pattern-head"><b>Recovered guests</b><span>{recovered.length}</span></div><p>Only explicit positive guest follow-up counts as recovered. An operational repair does not count.</p></div>{notRecovered.length>0&&<div className="pattern-item alert"><div className="pattern-head"><b>Confirmed not recovered</b><span>{notRecovered.length}</span></div><p>These outcomes stay visible and require another follow-up. They are never counted as verified recovery.</p></div>}</details>}
    {!single&&<details className={ui.reference}><summary>How to handle a guest case</summary><div className="issue-flow"><div className="issue-step em"><b>01 · CAPTURE</b><span>Choose the room, active reservation and observable facts. Governed conduct levels come from policy, not staff choice.</span></div><div className="issue-step"><b>02 · CARE</b><span>Reception owns the immediate guest response.</span></div><div className="issue-step"><b>03 · CAUSE</b><span>Operational problem is routed to one accountable owner.</span></div><div className="issue-step"><b>04 · RESTORE</b><span>Technical / operational outcome is verified separately.</span></div><div className="issue-step"><b>05 · FOLLOW-UP</b><span>Reception explicitly confirms the guest outcome. NOT RECOVERED creates another follow-up, never silent closure.</span></div><div className="issue-step"><b>06 · LEARN</b><span>Repeated complaints and failed recovery attempts become system-change candidates.</span></div></div></details>}</div></div>
}
