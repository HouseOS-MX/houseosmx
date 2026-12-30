"use client";

import dynamic from 'next/dynamic';
import eventStyles from "../performance.module.css";
const BriefDetails=dynamic(()=>import('@/components/EventBriefContext').then(m=>m.BriefDetails),{ssr:false,loading:({error,retry})=>error?<button className="btn" onClick={retry}>Retry brief details</button>:<p>Loading brief details…</p>});
import {EventCommandExecution} from '@/components/EventCommandExecution';
import {EventResultsPanel} from '@/components/EventResultsPanel';
import {EventCloseoutStatus} from '@/components/EventCloseoutStatus';
import {useAccessSession} from '@/components/AccessGate';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import {previousOccurrenceLearning} from '@/domain/event-debrief';
import {acknowledgeEventResultsSave,eventResultsSnapshot,reconcileEventResultsDraft,reviewEventResultsDraft,resolveEventResultsConflict,eventResultsConflictText,eventResultsConflictValue,sameEventResults,type EventResultsEditorState} from '@/domain/event-results-draft';
import {eventNightPerformance,type EventNightBarRevenue} from '@/domain/event-night-bar-revenue';
import {eventResultsSaveIssues,eventResultsScopeSnapshot,type EventResultsSaveScope,type EventResultsSaveIssue} from '@/domain/event-results-feedback';
import {pendingEventResultsSave,pendingEventResultsMatch,type PendingEventResultsSave} from '@/domain/event-results-save-recovery';
import {browserEventSaveHash} from '@/domain/event-save-intent';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useTeamExperienceAction} from '@/lib/use-team-experience-action';
import {useTeamExperienceScreen} from '@/lib/use-team-experience-screen';
import {useEventBrief} from '@/lib/use-event-brief';
import type {ExperienceToken} from '@/lib/team-experience';
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {useParams} from "next/navigation";
import {PageHeader} from "@/components/Primitives";
import type {CalendarEvent,EventPlan,RosterPerson} from "@/domain/tools";



import {canAccessProductionPath} from '@/config/access/production-route-permissions';

const block=(title:string,items:string[])=><section className="card"><div className="cardhead"><h3>{title}</h3><span>{items.length}</span></div>{items.length?<div className="rows">{items.map(item=><div className="row" key={item}><div><b>{item}</b></div></div>)}</div>:<p className="policy">Nothing has been published for this section.</p>}</section>;

function CommandResults({event,plan,revision,nightBarRevenue,canEditDebrief,people,onSaved}:{event:CalendarEvent;plan:EventPlan;revision:number;nightBarRevenue?:EventNightBarRevenue;canEditDebrief:boolean;people:RosterPerson[];onSaved:(plan:EventPlan,revision:number)=>void}){
 const {state,refreshToolsConfirmed}=useToolsRuntime(),{profile,user}=useAccessSession();
 const canEdit=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(plan.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH')));
 // The occurrence readback is authoritative; the broader Tools cache can lag it.
 const canonical=plan;
 const canonicalFingerprint=JSON.stringify(canonical);
 const [editor,setEditor]=useState<EventResultsEditorState>({draft:canonical,baseline:canonical,conflict:false}),[saving,setSaving]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [draftLoaded,setDraftLoaded]=useState(false),draftKey=`houseos:event-results-draft:v1:${user.id}:${event.id}`;
 const identity=clientSecurityIdentity(user,profile),pendingKey=`${draftKey}:pending:v1:${identity}`;
 const accessRef=useRef({identity,canEdit,canEditDebrief});accessRef.current={identity,canEdit,canEditDebrief};
 const [pendingSave,setPendingSave]=useState<PendingEventResultsSave|null>(null),pendingRef=useRef<PendingEventResultsSave|null>(null),invalidRecovery=useRef(false);
 const [checking,setChecking]=useState(false);
 const [sharedRefresh,setSharedRefresh]=useState(''),refreshSequence=useRef(0);
 const [recoveryWarning,setRecoveryWarning]=useState('');
 const [validationIssues,setValidationIssues]=useState<EventResultsSaveIssue[]>([]);
 const saveError=useRef<HTMLElement>(null);
 const inFlight=useRef(false),mounted=useRef(true),editVersion=useRef(0);
 const timing=useTeamExperienceAction('BRIEF'),timingToken=useRef<ExperienceToken|null>(null),timingKind=useRef<'SAVE'|'REOPEN'|null>(null),restoredForTiming=useRef(false);
 const visibleFeedback=useRef({notice,error,pendingSave});visibleFeedback.current={notice,error,pendingSave};
 const reportTiming=(outcome:'CONFIRMED'|'UNCONFIRMED'|'FAILED'|'UNAVAILABLE')=>timing.visible(timingToken.current,outcome,()=>{
  const shown=visibleFeedback.current;
  return outcome==='CONFIRMED'?shown.notice.includes('Canonical readback confirmed')&&!shown.error&&!shown.pendingSave:outcome==='FAILED'?Boolean(shown.error)&&!shown.pendingSave:outcome==='UNCONFIRMED'?Boolean(shown.error||shown.pendingSave):true;
 });
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{if(error)saveError.current?.focus()},[error]);
 useEffect(()=>{
  try{const raw=window.sessionStorage.getItem(draftKey),cached=raw?JSON.parse(raw):null;
   if(cached&&cached.planId===plan.id&&cached.baseline&&cached.draft&&(canEdit||canEditDebrief)){
    const baseline=canEdit?cached.baseline:{debrief:cached.baseline.debrief},draft=canEdit?cached.draft:{debrief:cached.draft.debrief};
    setEditor(reconcileEventResultsDraft({baseline:{...canonical,...baseline},draft:{...canonical,...draft},conflict:false,conflicts:Array.isArray(cached.conflicts)?cached.conflicts:undefined},canonical));
    setNotice('Recovered your unsaved entries for this occurrence. Review before saving.');
   }
  }catch{setRecoveryWarning('Draft recovery is unavailable in this browser. Keep this page open until the save succeeds.')}finally{setDraftLoaded(true)}
 },[draftKey]);
 useEffect(()=>{
  pendingRef.current=null;setPendingSave(null);invalidRecovery.current=false;
  restoredForTiming.current=false;timingToken.current=null;timingKind.current=null;
  if(!(canEdit||canEditDebrief))return;
  try{const raw=window.sessionStorage.getItem(pendingKey);if(raw){const saved=pendingEventResultsSave(JSON.parse(raw),identity,event.id,plan.id,event.date);if(!saved)throw Error('Invalid recovery reference');pendingRef.current=saved;restoredForTiming.current=true;setPendingSave(saved);setError('Checking whether it saved. Your original submission is retained; check the saved occurrence before submitting again.');}}
  catch{invalidRecovery.current=true;setRecoveryWarning('The original save reference is unavailable. Your entries remain; saving is blocked until the recorded occurrence can be reviewed safely.');}
 },[pendingKey]);
 const rememberPending=(value:PendingEventResultsSave|null)=>{
  pendingRef.current=value;setPendingSave(value);
  if(!value)restoredForTiming.current=false;
  try{if(value)window.sessionStorage.setItem(pendingKey,JSON.stringify(value));else window.sessionStorage.removeItem(pendingKey)}catch{setRecoveryWarning('Save recovery is unavailable in this browser. Keep this page open until confirmation succeeds.');}
 };
 useEffect(()=>{if(!draftLoaded||!(canEdit||canEditDebrief))return;try{
  const baseline=canEdit?eventResultsSnapshot(editor.baseline):{debrief:editor.baseline.debrief},draft=canEdit?eventResultsSnapshot(editor.draft):{debrief:editor.draft.debrief};
  if(sameEventResults(baseline,draft)&&!editor.conflicts?.length)window.sessionStorage.removeItem(draftKey);
  else window.sessionStorage.setItem(draftKey,JSON.stringify({planId:plan.id,savedAt:Date.now(),baseline,draft,conflicts:editor.conflicts}));
 }catch{setRecoveryWarning('Draft recovery is unavailable in this browser. Keep this page open until the save succeeds.')}},[editor,draftLoaded,draftKey,canEdit,canEditDebrief,plan.id]);
 useEffect(()=>setEditor(current=>reconcileEventResultsDraft(current,canonical)),[canonicalFingerprint]);
 const draft=editor.draft,setDraft=(next:EventPlan)=>{editVersion.current++;setEditor(current=>({...current,draft:next}))};
 const editedNight=!sameEventResults(draft.performance?.facts?.FULL_NIGHT_BAR_REVENUE,editor.baseline.performance?.facts?.FULL_NIGHT_BAR_REVENUE);
 const chooseNight=editedNight&&nightBarRevenue?.state==='VERIFIED_SOURCE'&&!sameEventResults(draft.performance?.facts?.FULL_NIGHT_BAR_REVENUE,nightBarRevenue.fact);
 const displayedNight=chooseNight?undefined:nightBarRevenue;
 const priorLearning=canEdit?previousOccurrenceLearning(state,event):null;
 const compareLatest=async()=>{
  const response=await fetch(`/api/events/${encodeURIComponent(event.id)}/command?view=brief`,{cache:'no-store'}),latest=await response.json();
  if(!response.ok||!latest.ok||latest.event?.id!==event.id||latest.plan?.eventId!==event.id||latest.plan?.id!==plan.id||!Number.isSafeInteger(latest.revision)||latest.revision<revision)throw Error('Latest saved results could not be read. Your draft is retained; retry comparison when available.');
  if(latest.event.briefArchive||latest.event.status==='ARCHIVED'||latest.plan.status==='ARCHIVED')throw Error('This occurrence is archived. Your draft is retained; saving remains unavailable.');
  if(!mounted.current)return;
  setEditor(current=>reviewEventResultsDraft(current,latest.plan));onSaved(latest.plan,latest.revision);
  setNotice('Latest saved results loaded. Your edits are retained and separate fields are combined. Review any choices below, then Save again. Nothing was saved by this comparison.');
 };
 const review=async()=>{if(inFlight.current)return;inFlight.current=true;setSaving(true);try{await compareLatest()}catch(reason){if(mounted.current)setError(reason instanceof Error?reason.message:'Comparison unavailable. Your draft is retained.')}finally{inFlight.current=false;if(mounted.current)setSaving(false)}};
 const confirmPending=async(original:PendingEventResultsSave)=>{
  const permitted=()=>accessRef.current.identity===original.identity&&(original.scope==='debrief'?accessRef.current.canEdit||accessRef.current.canEditDebrief:accessRef.current.canEdit);
  if(!permitted())throw Error('Access changed. Reopen this occurrence under the current account.');
  const query=original.requestId?`&saveRequestId=${encodeURIComponent(original.requestId)}&saveIntent=${original.intentHash}`:'';
  const response=await fetch(`/api/events/${encodeURIComponent(event.id)}/command?view=save-confirmation${query}`,{cache:'no-store'}),latest=await response.json();
  if(!permitted())throw Error('Access changed. The earlier account response was not applied.');
  if(!response.ok||!latest.ok||latest.event?.id!==event.id||latest.event.date!==original.date||latest.plan?.id!==original.planId||latest.plan?.eventId!==event.id||!Number.isSafeInteger(latest.revision)||latest.revision<Math.max(revision,original.receipt?.revision??0))throw Error('The saved occurrence is unavailable or older than the original confirmation.');
  if(original.requestId&&!original.receipt){
   if(latest.receipt?.requestId===original.requestId&&['REJECTED','CHANGED'].includes(latest.receipt.status)){
    rememberPending(null);setEditor(current=>reviewEventResultsDraft(current,latest.plan));onSaved(latest.plan,latest.revision);
    reportTiming(latest.receipt.status==='REJECTED'?'FAILED':'UNCONFIRMED');
    throw Error(latest.receipt.status==='REJECTED'?'The original command was rejected and cannot commit later. Review your retained entries before a new save.':'The original save committed, then this occurrence changed. Review the latest saved results before a new save.');
   }
   if(latest.receipt?.requestId!==original.requestId||latest.receipt.status!=='CONFIRMED')throw Error('The original transaction is not yet confirmed. Check again or deliberately retry the same original command; no replacement is sent automatically.');
  }
  if(!pendingEventResultsMatch(original,latest.plan,user.displayName))throw Error('The recorded values do not yet confirm your original submission. It may still be processing; no replacement was sent.');
  if(!mounted.current)return;
  setEditor(current=>acknowledgeEventResultsSave(current,original.submitted,latest.plan));onSaved(latest.plan,latest.revision);rememberPending(null);setError('');
  setNotice(`Saved values match your submitted entries. Canonical readback confirmed for ${event.date}. Newer edits, if any, remain unsaved.`);
  reportTiming('CONFIRMED');
 };
 const checkPending=async()=>{if(inFlight.current||!pendingRef.current)return;
  if(!timingToken.current&&restoredForTiming.current){timingToken.current=timing.begin('REOPEN');timingKind.current='REOPEN';}
  inFlight.current=true;setChecking(true);setError('');try{await confirmPending(pendingRef.current)}catch(reason){if(mounted.current){setError(`${pendingRef.current?'Checking whether it saved. Your entries and original submission remain.':'Review needed.'} ${reason instanceof Error?reason.message:'Confirmation unavailable.'}`);reportTiming('UNCONFIRMED');}}finally{inFlight.current=false;if(mounted.current)setChecking(false)}};
 const retryOriginal=async()=>{
  const original=pendingRef.current;if(inFlight.current||!original?.input||!original.requestId)return;
  // A write retry cannot certify that a save predated this reopen. Continuous
  // same-screen SAVE timing still keeps its original tap; restored timing does not.
  if(timingKind.current==='REOPEN'){reportTiming('UNAVAILABLE');timingToken.current=null;timingKind.current=null;}
  restoredForTiming.current=false;
  inFlight.current=true;setChecking(true);setError('');try{
   const permitted=()=>accessRef.current.identity===original.identity&&(original.scope==='debrief'?accessRef.current.canEdit||accessRef.current.canEditDebrief:accessRef.current.canEdit);
   if(!permitted()||await browserEventSaveHash(original.input)!==original.intentHash)throw Error('The original command is unavailable for this account.');
   if(!permitted())throw Error('Access changed. The original command was not resent.');
   // Explicit tap only: same UUID and byte-equivalent original intent. The
   // server transaction fences late originals, intervening edits and retries.
   await fetch(`/api/events/${encodeURIComponent(event.id)}/command`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(original.input)});
   await confirmPending(original);
  }catch(reason){if(mounted.current&&accessRef.current.identity===original.identity){setError(`${pendingRef.current?'Checking whether the original save completed.':'Review needed.'} ${reason instanceof Error?reason.message:'Confirmation unavailable.'}`);reportTiming('UNCONFIRMED');}}finally{inFlight.current=false;if(mounted.current)setChecking(false)}
 };
 const save=async(requestedScope:EventResultsSaveScope='all')=>{if(inFlight.current||pendingRef.current||invalidRecovery.current||editor.conflict)return;
  const scope=canEdit?requestedScope:'debrief';
  if(scope==='debrief'&&!(canEdit||canEditDebrief))return;
  const tapTime=timing.tapTime();timingToken.current=null;timingKind.current=null;restoredForTiming.current=false;
  inFlight.current=true;
  const submitted=scope==='debrief'?{...editor.baseline,debrief:draft.debrief}:scope==='results'?{...draft,debrief:editor.baseline.debrief}:draft,version=editVersion.current;
  setSaving(true);setNotice('');setError('');setValidationIssues([]);let accepted=false,requestSent=false,rejected=false,readbackAttempted=false,original:PendingEventResultsSave|null=null;try{
  if(submitted.eventId!==event.id||editor.baseline.eventId!==event.id||submitted.id!==plan.id)throw Error('Occurrence changed. Reopen the selected date before saving. Your entries remain in this tab.');
  let saved:EventPlan,savedRevision:number,warning='';
  {
   const results=eventResultsSnapshot(submitted);
   if(scope!=='debrief'&&!chooseNight&&nightBarRevenue?.state==='VERIFIED_SOURCE')results.performance=eventNightPerformance(submitted.performance||{},nightBarRevenue);
   const issues=scope==='debrief'?[]:eventResultsSaveIssues(results,editor.baseline);
   if(issues.length){setValidationIssues(issues);throw Error('Correct the fields listed below, then Save again. You can save only the debrief while Results remain incomplete.');}
   if(sameEventResults(eventResultsScopeSnapshot(results,scope),eventResultsScopeSnapshot(editor.baseline,scope))){setNotice('These entries already match the saved occurrence. Nothing was submitted.');return;}
   timingToken.current=timing.begin('SAVE',tapTime);timingKind.current='SAVE';
   const requestId=crypto.randomUUID(),input=scope!=='debrief'?{requestId,occurrenceDate:event.date,results,expectedResults:eventResultsSnapshot(editor.baseline)}:{requestId,occurrenceDate:event.date,debrief:submitted.debrief,expectedPlan:editor.baseline};
   const intentHash=await browserEventSaveHash(input);
   if(!mounted.current||accessRef.current.identity!==identity)throw Error('Access changed before saving. Nothing was submitted.');
   original={version:1,identity,eventId:event.id,planId:plan.id,date:event.date,scope,submitted:structuredClone(submitted),requested:structuredClone(results),baseline:structuredClone(eventResultsSnapshot(editor.baseline)),requestId,intentHash,input:structuredClone(input)};rememberPending(original);
   requestSent=true;
   const response=await fetch(`/api/events/${encodeURIComponent(event.id)}/command`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(input)});
   rejected=!response.ok&&response.status<500;
   const result=await response.json();if(!mounted.current||accessRef.current.identity!==identity)return;
   if(result.saveState==='REJECTED')rejected=true;
   if(response.status===409){rememberPending(null);setEditor(current=>({...current,conflict:true}));const conflictError=result.error||'The saved occurrence changed. Nothing was saved.';setError(`NOT SAVED. ${conflictError}`);reportTiming('FAILED');try{await compareLatest()}catch(reason){throw Error(`${conflictError} ${reason instanceof Error?reason.message:'Comparison unavailable. Your draft is retained.'}`)}return;}
   if(!response.ok||!result.ok||!result.plan){if(Array.isArray(result.validationIssues))setValidationIssues(result.validationIssues);throw new Error(result.error||'Results or debrief were not saved.');}
   saved=result.plan;accepted=true;warning=result.auditWarning||'';
   if(saved.eventId!==event.id||saved.id!==plan.id)throw Error('The save response identifies a different occurrence.');
   if(!Number.isSafeInteger(result.revision))throw Error('The saved occurrence revision could not be confirmed.');
   original={...original,receipt:{revision:result.revision,snapshot:eventResultsSnapshot(saved)}};rememberPending(original);
   readbackAttempted=true;
   const readback=await fetch(`/api/events/${encodeURIComponent(event.id)}/command?view=save-confirmation`,{cache:'no-store'});
   const confirmed=await readback.json();
   if(!readback.ok||!confirmed.ok||confirmed.event?.id!==event.id||confirmed.plan?.eventId!==event.id||confirmed.plan?.id!==saved.id||!Number.isSafeInteger(confirmed.revision)||confirmed.revision<result.revision)throw Error('Canonical occurrence readback is unavailable.');
   if(!sameEventResults(eventResultsScopeSnapshot(saved,scope),eventResultsScopeSnapshot(confirmed.plan,scope)))throw Error('Canonical results changed before confirmation. Review the latest saved results before retrying.');
   saved=confirmed.plan;savedRevision=confirmed.revision;
  }
  if(!mounted.current||accessRef.current.identity!==identity)return;
  rememberPending(null);
  setEditor(current=>acknowledgeEventResultsSave(current,submitted,saved));onSaved(saved,savedRevision);
  setNotice(`${scope==='debrief'?'Debrief':'Results'} saved.${scope==='all'?' Debrief saved.':scope==='debrief'?' Only debrief was submitted; any Results edits remain unsaved.':' Only Results were submitted; any debrief edits remain unsaved.'} Canonical readback confirmed for ${event.date}.${version!==editVersion.current?' Newer edits remain unsaved in this form.':''}${warning?` ${warning}`:''}`);
  reportTiming('CONFIRMED');
  if(canEdit){const sequence=++refreshSequence.current;setSharedRefresh('Saved. Updating the other shared views…');void refreshToolsConfirmed().then(()=>{if(mounted.current&&accessRef.current.identity===identity&&sequence===refreshSequence.current)setSharedRefresh('Other shared views refreshed.')},()=>{if(mounted.current&&accessRef.current.identity===identity&&sequence===refreshSequence.current)setSharedRefresh('Results persisted, but the shared view could not refresh. The saved occurrence is confirmed; do not repeat this save.');});}
 }catch(reason){
  if(rejected&&mounted.current&&accessRef.current.identity===identity)rememberPending(null);
  if(mounted.current&&accessRef.current.identity===identity)setError(`${accepted?'Save accepted, but persistence confirmation is incomplete. Checking whether it saved. Your entries remain in this tab. ':requestSent&&!rejected?'Save outcome unconfirmed. Checking whether it saved. Your entries and original submission remain; no replacement will be sent. ':'NOT SAVED. No fields from this attempt were saved. Your entries remain in this tab. '}${reason instanceof Error?reason.message:'Results or debrief were not saved.'}`);
  if(mounted.current&&accessRef.current.identity===identity){if(!timingToken.current){timingToken.current=timing.begin('SAVE',tapTime);timingKind.current='SAVE';}reportTiming(requestSent&&!rejected?'UNCONFIRMED':'FAILED');}
  if(original&&requestSent&&!rejected&&!readbackAttempted&&mounted.current&&accessRef.current.identity===identity)try{setChecking(true);await confirmPending(original)}catch{/* The original reference stays blocked for an explicit read-only check. */}finally{if(mounted.current)setChecking(false)}
 }finally{inFlight.current=false;if(mounted.current)setSaving(false)}};
 return <div id="event-results" style={{gridColumn:'1 / -1'}}>
  {recoveryWarning&&<p role='status'>{recoveryWarning}</p>}
  {saving&&!checking&&<p role='status' aria-live='polite'>Saving… Keep your entries open until confirmation.</p>}
  {sharedRefresh&&<p role='status'>{sharedRefresh}</p>}
  {pendingSave&&<section aria-label='Original save confirmation'><p role='status'>Checking whether it saved. Your original submission is retained. Check first; retrying sends only that same protected original command.</p><button className='btn' disabled={saving||checking} onClick={()=>void checkPending()}>{checking?'Checking…':'Check whether it saved'}</button>{pendingSave.requestId&&<button className='btn' disabled={saving||checking} onClick={()=>void retryOriginal()}>Retry original save</button>}</section>}
  {editor.conflict&&(canEdit||canEditDebrief)&&<section aria-label='Review changed results'>
   <p role='alert'>Newer results exist for {event.date}. Your entries remain below. Compare before saving; nothing will be overwritten automatically.</p>
   <button className='btn' disabled={saving} onClick={()=>void review()}>Compare with latest saved results</button>
   {editor.conflicts?.map(item=><section className='card' key={item.key} aria-label={'Resolve '+item.label}>
    <h4>{item.label}</h4><p>Your entry: {eventResultsConflictText(item.key.startsWith('removed.')?item.local:eventResultsConflictValue(draft,item.key))}</p><p>Latest saved: {eventResultsConflictText(item.saved)}</p>
    {!item.allowLocal&&<p>The target definition changed or was removed. Retain the latest definition and review its actual before entering a value.</p>}
    <div className='actions'>{item.allowLocal&&<button className='btn' disabled={saving} onClick={()=>{editVersion.current++;setEditor(current=>resolveEventResultsConflict(current,item.key,'local'))}}>Keep my entry for {item.label}</button>}
    <button className='btn' disabled={saving} onClick={()=>{editVersion.current++;setEditor(current=>resolveEventResultsConflict(current,item.key,'saved'))}}>Use saved value for {item.label}</button></div>
   </section>)}
  </section>}
  <EventCloseoutStatus event={event} plan={canonical} canEditDebrief={canEdit||canEditDebrief}/>
  <p className='policy'>Closeout reflects saved information. Checklist updates do not save Results or debrief.</p>
  {!sameEventResults(eventResultsSnapshot(draft),eventResultsSnapshot(editor.baseline))&&<p role='status'>Unsaved Results or debrief entries remain in this form.</p>}
  {chooseNight&&<section className='rule' aria-label='Review canonical Bar context'><p role='status'>Canonical Bar context arrived after your edit. Your entered fact is retained. Saving still validates the authoritative source.</p>{canEdit&&<button className='btn' disabled={saving||checking} onClick={()=>setDraft({...draft,performance:eventNightPerformance(draft.performance||{},nightBarRevenue)})}>Use canonical Bar report</button>}</section>}
  <EventResultsPanel plan={draft} eventDate={event.date} nightBarRevenue={displayedNight} eventType={event.type} people={people} priorLearning={priorLearning} actorName={user.displayName} onChange={canEdit||canEditDebrief?setDraft:undefined} editable={canEdit} debriefEditable={canEdit||canEditDebrief}/>
  {canEdit||canEditDebrief?<><p className='policy'>{canEdit?'Save event results submits Results and debrief together. Section buttons submit only the named section; other entries remain unsaved. Nothing is silently partially saved.':'Save event debrief submits only debrief.'}</p><div className='actions'><button className='btn primary' disabled={saving||checking||Boolean(pendingSave)||invalidRecovery.current||editor.conflict} onClick={()=>void save()}>{saving?'Saving…':canEdit?'Save event results':'Save event debrief'}</button>{canEdit&&<><button className='btn' disabled={saving||checking||Boolean(pendingSave)||invalidRecovery.current||editor.conflict} onClick={()=>void save('results')}>Save Results only</button><button className='btn' disabled={saving||checking||Boolean(pendingSave)||invalidRecovery.current||editor.conflict} onClick={()=>void save('debrief')}>Save debrief only</button></>}</div></>:<p className='policy'>You can view recorded results and debrief. Saving the debrief requires assignment as this event’s lead or existing Event edit authority.</p>}
  {notice&&<p role='status'>{notice}</p>}{error&&<section ref={saveError} tabIndex={-1} role='alert' aria-label='Save needs attention'><p>{error}</p>{validationIssues.length>0&&<ul>{validationIssues.map((issue,index)=><li key={`${issue.field}-${index}`}>{issue.inputId?<a href={`#${issue.inputId}`}>{issue.field}: {issue.message}</a>:`${issue.field}: ${issue.message}`}</li>)}</ul>}</section>}
 </div>;
}

const EventStock=dynamic(()=>import('@/components/EventStock'),{ssr:false,loading:({error,retry})=>error?<button className="btn" onClick={retry}>Retry stock check</button>:null});
const PartnerTimeline=dynamic(()=>import('@/components/PartnerTimeline'),{ssr:false,loading:({error,retry})=>error?<button className="btn" onClick={retry}>Retry PDF export</button>:<span role="status">Preparing timeline…</span>});
export default function EventCommandPage(){
 const [exportOpen,setExportOpen]=useState(false);
 const {profile,user}=useAccessSession(),identity=clientSecurityIdentity(user,profile);
 const params=useParams<{id:string}>();
 // The App Router exposes the encoded path segment. The API client accepts
 // the saved ID and encodes it once for each request.
 const {data,error,refreshing,reload,loadHistory,acceptSaved}=useEventBrief(decodeURIComponent(params.id),identity);
 const event=data?.event,plan=data?.plan;
 useTeamExperienceScreen('BRIEF',Boolean(event&&plan&&!error&&!refreshing&&data?.contextState!=='DENIED'),Boolean(error)||Boolean(event&&!plan)||data?.contextState==='DENIED');
 if(event?.status==='ARCHIVED'&&event.cancellation)return <div className="page">
  <PageHeader eyebrow="Event Command · Cancelled" title={event.title} right={event.date}/>
  <section className="card tool-full"><h3>This date was cancelled</h3>
   <p>{event.cancellation.reason} · {event.cancellation.by}</p>
   {event.cancellation.replacementId&&<Link className="btn primary" href={'/operations/events/'+encodeURIComponent(event.cancellation.replacementId)}>Open replacement brief</Link>}
   <Link className="btn" href="/operations/events">Event Command</Link>
   {plan&&<details><summary>Original checklist · history</summary>
    {plan.departmentWork?.map(row=><p key={row.id}>{row.scheduledAt?.replace('T',' ')} · {row.status} · {row.task}</p>)}
   </details>}
  </section>
 </div>;
 return <div className="page"><PageHeader eyebrow="Operations · Event Command" title={event?.title||"Event Command"} right={event?<>{event.date} · {event.start}–{event.end}<br/>{event.location}</>:"READING PUBLISHED EVENT STATE"}/>{error&&<section className="card"><p className="policy">{error}</p></section>}{!event&&!error&&<section className='card' role='status'>Loading the saved dated brief… Supporting sources load separately.</section>}{event&&data&&<div className="grid">
  {data.contextState!=='AVAILABLE'&&<section className='card' style={{gridColumn:'1 / -1'}} aria-label='Supporting brief context'><p role={data.contextState==='DENIED'?'alert':'status'}>{data.contextState==='LOADING'?'Saved brief loaded. Requirements, Bar and marketing context are still loading. No readiness or new Bar total is inferred.':data.contextState==='DENIED'?'Current brief access could not be confirmed. The retained form is read-only until access is revalidated.':data.contextState==='STALE'?'Supporting context predates the latest saved brief. Reload it when needed; the saved form remains available.':(data.contextError||'Supporting context is unavailable. The saved brief remains available.')}</p>{data.contextState!=='LOADING'&&<button className='btn' disabled={refreshing} onClick={()=>void reload()}>{refreshing?'Reloading saved context…':'Reload saved context'}</button>}</section>}
  <nav aria-label="Event sections" className={eventStyles.jump}>
   {plan&&data.contextState!=="DENIED"&&<>
    <a className="btn" href="#event-brief" onClick={()=>{const el=document.getElementById("event-brief");if(el instanceof HTMLDetailsElement)el.open=true}}>Event brief</a>
    {['ACTIVITY','EVENT'].includes(event.type)&&<a className="btn" href="#event-team-briefings" onClick={()=>{const el=document.getElementById("event-team-briefings");if(el instanceof HTMLDetailsElement)el.open=true}}>Team briefings</a>}
    <a className="btn" href="#event-execution">Execution</a>
    <a className="btn" href="#event-results">Results &amp; debrief</a>
   </>}
   <a className="btn" href="#event-work">Live requirements</a>
   <a className="btn" href="#event-history">History</a>
   {event&&plan&&profile&&!error&&data.contextState!=='DENIED'&&hasPermission(profile,'EVENTS_VIEW')&&(hasPermission(profile,'REPORT_EXPORT')||hasPermission(profile,'EVENT_EDIT')||hasPermission(profile,'EVENT_PUBLISH'))&&<>
    <button type="button" className="btn" disabled={refreshing} onClick={()=>setExportOpen(true)}>Export timeline PDF</button>
    {exportOpen&&<PartnerTimeline key={event.id+':'+data.revision} event={event} plan={plan} close={()=>setExportOpen(false)}/>}
   </>}
  </nav>
  {!plan&&<>  <section className="card"><div className="cardhead"><h3>Event instance</h3><span>{event.status.replaceAll("_"," ")}</span></div><div className="rows"><div className="row"><div><b>Owner</b><p>{event.owner||"Not assigned"}</p></div></div><div className="row"><div><b>Guest promise</b><p>{event.promise||"No guest-facing promise recorded."}</p></div></div><div className="row"><div><b>Plan</b><p>No Event Plan linked to this event instance.</p></div>{canAccessProductionPath(profile,'/tools/events')&&<Link className="btn" href={"/tools/events?event="+encodeURIComponent(event.id)}>Open Event Builder</Link>}</div></div></section>
<div className="card tool-full">Day Sheet · No linked checklist or briefing recorded. No progress can be calculated.</div></>}
  {plan&&<div inert={data.contextState==='DENIED'} style={{display:'contents'}}><div id="event-execution" style={{gridColumn:"1 / -1"}}><EventCommandExecution board key={event.id+event.date} event={event} plan={plan} revision={data.revision} approvedActions={data.approvedActions} canExecuteAssignedActions={data.canExecuteAssignedActions} onSaved={acceptSaved}/></div>
   {!error&&event.status==='PUBLISHED'&&plan.status==='PUBLISHED'&&data.contextState!=='DENIED'&&<EventStock key={identity+event.id+data.revision} eventId={event.id}/>}
   <details className="event-details card" id="event-brief"><summary>Event brief · Guest promise, standards and contingencies</summary>
   <BriefDetails plan={plan}/>
   {canAccessProductionPath(profile,'/tools/events')&&<Link className="btn" href={"/tools/events?event="+encodeURIComponent(event.id)}>Open Event Builder</Link>}
     {block("Close conditions",plan?.closeConditions||[])}
</details>
   <CommandResults key={event.id} event={event} plan={plan} revision={data.revision} nightBarRevenue={data.nightBarRevenue} canEditDebrief={data.canEditDebrief} people={data.debriefPeople} onSaved={acceptSaved}/></div>}
  <section className="card"><div className="cardhead"><h3>Requirement state</h3><span>{data.requirementCounts?`${data.requirementCounts.open} OPEN`:(data.requirementsState==='LOADING'?'LOADING':'UNAVAILABLE')}</span></div><div className="consequence-grid"><div className="consequence"><span>Critical</span><b>{data.requirementCounts?.critical??"Unknown"}</b></div><div className="consequence"><span>High</span><b>{data.requirementCounts?.high??"Unknown"}</b></div><div className="consequence"><span>Waiting verification</span><b>{data.requirementCounts?.waitingVerification??"Unknown"}</b></div></div>{data.requirementsState==="UNAVAILABLE"&&<p role="status">Requirements source unavailable. Current readiness is unconfirmed; the saved event plan below is still available.</p>}<p className="policy">This Command does not invent event-readiness criteria. Requirements appear only from source truth and published Standards.</p></section>
  <section id="event-work" className="card"><div className="cardhead"><h3>Live Requirements</h3><span>{data.requirements?.length??(data.requirementsState==='LOADING'?'LOADING':'UNAVAILABLE')}</span></div>{data.requirements===null?<p className="policy">{data.requirementsState==='LOADING'?'Live Requirements are still loading.':'Live Requirements could not be refreshed.'} No zero count or readiness is inferred.</p>:data.requirements.length?<div className="rows">{data.requirements.map(requirement=><div className="row" key={requirement.id}><div><b>{requirement.observation}</b><p>{requirement.requiredOutcome}</p><small>{requirement.status} · {requirement.assignedPersonId||requirement.ownerFunction} · {requirement.deadline||"no automatic deadline"}</small></div><Link className="btn" href={`/operations/requirements/${encodeURIComponent(requirement.id)}`}>Open</Link></div>)}</div>:<p className="policy">No active Requirement is bound to this event. If the Event Plan is published but no executable Event Standard exists, House OS will not fabricate work.</p>}</section>
  <section className="card"><div className="cardhead"><h3>Marketing linkage</h3><span>{data.marketing?.length??(data.contextState==='LOADING'?'LOADING':'UNAVAILABLE')}</span></div>{data.marketing===null?<p className='policy'>Marketing context {data.contextState==='LOADING'?'is still loading':'is unavailable'}. No empty result is inferred.</p>:data.marketing.length?<div className="rows">{data.marketing.map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.stage} · {item.owner} · {item.due}</p><small>{item.operationalPromise?`Promise: ${item.operationalPromise} · ${item.promiseStatus}`:"No operational promise attached"}</small></div></div>)}</div>:<p className="policy">No marketing work is linked to this event.</p>}</section>
  <section id="event-history" className="card"><div className="cardhead"><h3>Operational history</h3><span>{data.historyState==='AVAILABLE'?data.history?.length:data.historyState.replaceAll('_',' ')}</span></div>{data.historyState==='AVAILABLE'&&data.history?.length?<div className="rows">{data.history!.map(item=><div className="row" key={item.id}><div><b>{item.eventType.replaceAll("_"," ")}</b><p>{new Date(item.occurredAt).toLocaleString()} · {item.actor}</p></div></div>)}</div>:data.historyState==='AVAILABLE'?<p className='policy'>No permanent event history recorded yet.</p>:<><p className='policy'>{data.historyError||'Operational history is read only when requested. The saved brief is already available.'}</p><button className='btn' disabled={data.historyState==='LOADING'||data.contextState==='DENIED'} onClick={()=>void loadHistory()}>{data.historyState==='LOADING'?'Loading history…':data.historyState==='UNAVAILABLE'?'Retry history':'Load operational history'}</button></>}</section>
 </div>}</div>;
}
