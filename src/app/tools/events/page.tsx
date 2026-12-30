"use client";
import {revisionDates} from '@/domain/event-builder-revision-dates';
import {occurrenceWork} from '@/domain/weekly-action-dates';
import {isParty,partyTerminals} from '@/domain/party-terminals';
import {mexicoCityClock} from '@/domain/activity-clock';
import {currentOwnerLabel} from '@/domain/current-event-owner';
import dynamic from 'next/dynamic';
import type {ReviewIssue} from '@/domain/brief-review-types';
import {guestAccessError} from '@/domain/brief-guest-access';
import {PlanningLinks} from "@/components/PlanningLinks";
import {useEffect,useMemo,useRef,useState} from "react";
import Link from "next/link";
import {useRouter,useSearchParams} from "next/navigation";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {readEventRoleSchedule} from '@/domain/event-role-projection';
import {EventExecutionPlan,EventPlanningTargets} from '@/components/EventExecutionPlan';
import {Wave2EventControlsBridge} from '@/components/Wave2EventControlsBridge';
import {executionPlanError,participationPlanningError} from '@/domain/event-execution-plan';
import {builderRecovery,builderOriginalCommand,builderSavedRecord,sameBuilderRecord,type BuilderPendingSave,type BuilderRecovery,type BuilderBasics} from '@/domain/event-builder-save-recovery';
import type {reviewBuilderPlan} from '@/domain/event-builder-review';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {RejectedSharedWrite,type PreparedSharedWrite} from '@/lib/use-shared-state';
import {AVERAGE_GUEST_SPEND_CHANGE_NOTE,averageGuestSpendDefinition} from '@/domain/event-average-guest-spend';
import {eventActionKey} from '@/domain/event-action-readiness';
import {activityBriefFields,activityPlanningMeasures,EVENT_BRIEF_SECTION_ORDER,occurrenceMeasures,planBriefFields} from '@/domain/event-brief';
import {EVENT_BRIEF_ARCHIVE_REASONS,eventBriefDeleteAssessment} from "@/domain/event-brief-cleanup";
import {planningDefinitionFromBrief,activityDraftFromDefinition} from '@/domain/event-to-activity';
import {eventBuilderNavigation,seriesNavigationId} from '@/domain/event-builder-navigation';
import {EventLeadIdentityAssignment} from '@/components/EventLeadIdentityAssignment';
import {RecurringActivityBuilder} from '@/components/RecurringActivityBuilder';
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {ActivityStandardDefinition,CalendarEvent,EventBriefArchiveReason,EventPlan,StandardTemplateDefinition,ToolStatus} from "@/domain/tools";

const RecreateBriefPanel=dynamic(()=>import('@/components/RecreateBriefPanel').then(m=>m.RecreateBriefPanel),{
 loading:({error,retry})=>error?<button className="btn" onClick={retry}>Retry loading brief recreation</button>:null
});
const BriefReadinessReview=dynamic(()=>import('@/components/BriefReadinessReview'),{
 ssr:false,loading:({error})=><p role="status">{error?'Review unavailable. Reload to check the brief.':'Checking brief readiness…'}</p>
});
const statusClass=(s:ToolStatus)=>s.toLowerCase();
const lines=(value:string)=>value.split("\n").map(x=>x.trim()).filter(Boolean);
const nullableNumber=(value:string)=>value.trim()===""?undefined:Number(value);
const activityKey=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const cloneWork=(rows:ActivityStandardDefinition["departmentWork"])=>(rows||[]).map((row,index)=>{const id=row.id||`activity-work-${index}`;return{...row,id,sourceActionId:row.sourceActionId||id,status:"OPEN" as const}});

import {useTeamExperienceAction} from '@/lib/use-team-experience-action';
import {useTeamExperienceScreen} from '@/lib/use-team-experience-screen';
import type {ExperienceToken} from '@/lib/team-experience';

// Rebuild the original form from its saved inputs when checking tab recovery.
// Comparing directly to the dated plan misses template dates and task identities.
function standardForm(effectiveStandard:StandardTemplateDefinition,occurrence?:EventPlan,event?:CalendarEvent){
 const standard=effectiveStandard.activityDefinition!;
 const priorWork=occurrence?.departmentWork||[];
 const departmentWork=cloneWork(standard.departmentWork).map(row=>{const previous=priorWork.find(item=>eventActionKey(item)===eventActionKey(row))||priorWork.find(item=>!item.sourceActionId&&item.department===row.department&&item.task===row.task);return previous?{...row,id:event?.recurrenceSeriesId?row.id:previous.id,status:previous.status}:row;});
 const draft:EventPlan={id:occurrence?.id||`plan-${event?.id||"new"}`,eventId:event?.id||"",status:occurrence?.status||"DRAFT",intention:standard.intention,guestPromise:standard.guestPromise,...planBriefFields(standard),dependencies:[...standard.dependencies],contingencies:[...standard.contingencies],contentCapture:[...standard.contentCapture],closeConditions:[...standard.closeConditions],notes:standard.notes,departmentWork,successMeasures:occurrenceMeasures(standard,occurrence),performance:{capacity:standard.capacity,ticketPrice:standard.ticketPrice,...(occurrence?.performance||{})},activityStandardId:effectiveStandard?.status==="PUBLISHED"?effectiveStandard.id:occurrence?.activityStandardId,activityStandardVersion:effectiveStandard?.status==="PUBLISHED"?effectiveStandard.version:occurrence?.activityStandardVersion};
 const basics:BuilderBasics={title:standard.title,start:standard.start,end:standard.end,location:standard.location,owner:standard.owner,expectedAttendance:standard.expectedAttendance,capacity:standard.capacity,ticketPrice:standard.ticketPrice};
 return {draft,basics};
}

export default function EventBuilder(){
 const timing=useTeamExperienceAction('BRIEF'),timingToken=useRef<ExperienceToken|null>(null),timingKind=useRef<'SAVE'|'REOPEN'>('SAVE'),restoredForTiming=useRef(false),visibleTiming=useRef({notice:'',error:'',pending:false});
 const query=useSearchParams(),router=useRouter();
 const standalone=query.get("create")==="activity-standard";
 const sourceEventId=standalone?query.get("sourceEvent")||"":"";
 const [authoredStandardId,setAuthoredStandardId]=useState(query.get("standard")||"");
 const {profile,user,verification}=useAccessSession();
 const canAuthorStandard=Boolean(profile&&hasPermission(profile,"TOOLS")&&hasPermission(profile,"TOOLS_EVENT_BUILDER")&&hasPermission(profile,"STANDARD_EDIT"));
 const canPublishStandard=Boolean(canAuthorStandard&&profile&&hasPermission(profile,"STANDARD_PUBLISH"));
 const {state,sync,saveEventPlan,saveEventPlanConfirmed,setEventPlanStatus,deleteEventBrief,archiveEventBrief,generateMarketingForEvent,saveStandardConfirmed,cloneStandardVersion,applyActivityStandardToEvent,readToolsConfirmed}=useToolsRuntime();
 const eventChoices=useMemo(()=>state.calendarEvents.filter(e=>!e.briefArchive&&(e.type==="EVENT"||e.type==="ACTIVITY"||e.type==="SPECIAL_DATE")),[state.calendarEvents]);
 const navigation=useMemo(()=>eventBuilderNavigation(state),[state.calendarEvents,state.activityRecurrenceSeries,state.standards]);
 const defaultSeries=!query.get("event")&&eventChoices[0]?.type==="ACTIVITY"&&navigation.series.some(row=>row.series.id===eventChoices[0]?.recurrenceSeriesId)?eventChoices[0]?.recurrenceSeriesId:"";
 const requestedSeries=standalone?"":query.get("series")||defaultSeries||"";
 const selectedSeries=navigation.series.find(row=>row.series.id===requestedSeries);
 const archivedBriefs=useMemo(()=>state.calendarEvents.filter(e=>Boolean(e.briefArchive)&&(e.type==="EVENT"||e.type==="ACTIVITY"||e.type==="SPECIAL_DATE")),[state.calendarEvents]);
 const [focusIssue,setFocusIssue]=useState<ReviewIssue>();
 const [interactive,setInteractive]=useState(false);
 useEffect(()=>setInteractive(true),[]);
 const [eventId,setEventId]=useState(query.get('event')||eventChoices[0]?.id||"");
 const event=standalone?undefined:eventChoices.find(e=>e.id===eventId),existing=standalone?undefined:state.eventPlans.find(p=>p.eventId===eventId);
 const empty=(id:string):EventPlan=>({id:`plan-${id||"new"}`,eventId:id,status:"DRAFT",intention:"",guestPromise:eventChoices.find(e=>e.id===id)?.promise||"",propertyExpression:"",experienceStandards:[],antiStandards:[],decisionRules:[],dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:"",performance:{}});
 const pinnedStandard=event?.type==="ACTIVITY"?state.standards.find(row=>row.id===event.activityStandardId||row.id===existing?.activityStandardId):undefined;
 const activityIdentity=pinnedStandard?.activityDefinition?.activityKey||(event?activityKey(event.title):"");
 const standardsForActivity=useMemo(()=>standalone?state.standards.filter(row=>row.id===authoredStandardId&&row.area==="Activities"&&row.activityDefinition):event?.type==="ACTIVITY"?state.standards.filter(row=>row.area==="Activities"&&row.activityDefinition?.activityKey===activityIdentity).sort((a,b)=>b.version-a.version):[],[standalone,authoredStandardId,activityIdentity,event?.type,state.standards]);
 const workingStandard=standardsForActivity.find(row=>row.status==="DRAFT"||row.status==="IN_REVIEW")||null;
 const publishedStandard=standardsForActivity.find(row=>row.status==="PUBLISHED")||null;
 const effectiveStandard=workingStandard||publishedStandard;
 const [baseStandard,setBaseStandard]=useState<StandardTemplateDefinition|undefined>(effectiveStandard??undefined);
 const [saveError,setSaveError]=useState(''),[saveNotice,setSaveNotice]=useState(''),[saving,setSaving]=useState(false);
 const [pendingSave,setPendingSave]=useState<BuilderPendingSave|null>(null),pendingRef=useRef<BuilderPendingSave|null>(null),saveFlight=useRef(false);
 const [canReviewOriginal,setCanReviewOriginal]=useState(false),[recoveryReady,setRecoveryReady]=useState(''),[recoveryWarning,setRecoveryWarning]=useState('');
 const [recoveryInvalid,setRecoveryInvalid]=useState(false);
 const [checkingBuilder,setCheckingBuilder]=useState(false);
 const identity=user?clientSecurityIdentity(user,profile):'',identityRef=useRef(identity);identityRef.current=identity;
 const draftIdentity=useRef(identity);
 const context=standalone?'standard:'+(query.get('standard')||sourceEventId||'new'):'event:'+eventId;
 const contextRef=useRef(context);contextRef.current=context;
 useEffect(()=>setFocusIssue(undefined),[context]);
 const recoveryKey=identity?`houseos:builder-draft:v1:${identity}:${context}`:'';
 const [readingPlan,setReadingPlan]=useState(false);
 const [review,setReview]=useState<{key:string;original:EventPlan;latest:EventPlan;diff:ReturnType<typeof reviewBuilderPlan>;Panel:typeof import('@/components/BuilderPlanChoices').BuilderPlanChoices}>();
 const saveBlocked=saving||Boolean(pendingSave)||recoveryInvalid||readingPlan||!!review;
 const [archiveReason,setArchiveReason]=useState<EventBriefArchiveReason|"">(""),[otherArchiveReason,setOtherArchiveReason]=useState("");
 const [basePlan,setBasePlan]=useState<EventPlan|undefined>(existing);
 const [draft,setDraft]=useState<EventPlan>(existing||empty(standalone?"":eventId));
 const currentDraft=useRef(draft);currentDraft.current=draft;
 const loadedDraft=useRef({eventId,planId:existing?.id,draft});
 const [basics,setBasics]=useState<BuilderBasics>(()=>({title:event?.title||"",start:event?.start||"",end:event?.end||"",location:event?.location||"",owner:event?.owner||"",expectedAttendance:event?.expectedAttendance as number|undefined,capacity:existing?.performance?.capacity,ticketPrice:existing?.performance?.ticketPrice}));
 const currentBasics=useRef(basics);currentBasics.current=basics;
 const preserveStandardForm=useRef<{id:string;draft:EventPlan;basics:typeof basics}|null>(null);
 const isActivity=standalone||event?.type==="ACTIVITY";
 const standardEditable=Boolean(isActivity&&(!publishedStandard||workingStandard));
 const definition=effectiveStandard?.activityDefinition;
 const sourceSeed=useMemo(()=>{if(!sourceEventId)return null;try{return{definition:planningDefinitionFromBrief(state,sourceEventId),error:''}}catch(error){return{definition:null,error:error instanceof Error?error.message:'Source brief is unavailable.'}}},[sourceEventId,state.calendarEvents,state.eventPlans]);
 const [loadedSourceId,setLoadedSourceId]=useState('');
 useTeamExperienceScreen('BRIEF',interactive&&verification==='AUTHENTICATED'&&Boolean(profile&&user)&&sync?.status==='SYNCED'&&Boolean(event||standalone&&(!sourceEventId||sourceSeed?.definition&&loadedSourceId===sourceEventId)),Boolean(sourceSeed?.error));
 visibleTiming.current={notice:saveNotice,error:saveError,pending:Boolean(pendingSave)};
 const reportTiming=(outcome:'CONFIRMED'|'UNCONFIRMED'|'FAILED'|'UNAVAILABLE')=>timing.visible(timingToken.current,outcome,()=>outcome==='CONFIRMED'?Boolean(visibleTiming.current.notice&&!visibleTiming.current.error&&!visibleTiming.current.pending):Boolean(visibleTiming.current.error||visibleTiming.current.pending||visibleTiming.current.notice));
 const [sourceBaseline,setSourceBaseline]=useState<{event:CalendarEvent;plan:EventPlan}|undefined>();
 useEffect(()=>{
  if(!sourceSeed?.definition||effectiveStandard||authoredStandardId||loadedSourceId===sourceEventId)return;
  const definition=sourceSeed.definition;setDraft(activityDraftFromDefinition(definition));setSourceBaseline({event:state.calendarEvents.find(row=>row.id===sourceEventId)!,plan:state.eventPlans.find(row=>row.eventId===sourceEventId)!});
  setBasics({title:definition.title,start:definition.start,end:definition.end,location:definition.location,owner:currentOwnerLabel(definition.owner,state.people),expectedAttendance:definition.expectedAttendance,capacity:definition.capacity,ticketPrice:definition.ticketPrice});setLoadedSourceId(sourceEventId);
 },[sourceSeed,sourceEventId,effectiveStandard,authoredStandardId,loadedSourceId,state.calendarEvents,state.eventPlans]);

 useEffect(()=>{
  if(!event&&!effectiveStandard)return;
  if(pendingRef.current?.kind==='STANDARD'&&recoveryReady===recoveryKey)return;
  // A later Tools hydration can supply a plan ID after we restored the tab.
  // Never replace a dirty recovery or an unresolved save with that incoming row.
  if(!isActivity&&recoveryReady===recoveryKey&&draftIdentity.current===identity&&currentDraft.current.eventId===eventId&&
     (pendingRef.current||basePlan&&!sameBuilderRecord(basePlan,currentDraft.current)))return;
  const occurrence=standalone?undefined:state.eventPlans.find(plan=>plan.eventId===event?.id);
  if(!standalone&&loadedDraft.current.eventId===eventId&&!basePlan&&occurrence&&JSON.stringify(currentDraft.current)!==JSON.stringify(loadedDraft.current.draft)){
   if(!saving)setSaveError('A saved Event Plan is now available. Your unsaved fields are retained. Review the latest plan before saving.');return;
  }
  const loadDraft=(next:EventPlan)=>{loadedDraft.current={eventId,planId:occurrence?.id,draft:next};setDraft(next)};
  const firstConfirmedSave=loadedDraft.current.eventId===eventId&&!loadedDraft.current.planId&&Boolean(occurrence&&basePlan?.id===occurrence.id);
  setBasePlan(occurrence);if(!standalone&&!firstConfirmedSave&&loadedDraft.current.eventId!==eventId){setSaveNotice('');setSaveError('');}
  const standard=effectiveStandard?.activityDefinition;
  if(isActivity&&standard){
   const retained=preserveStandardForm.current;if(retained?.id===effectiveStandard?.id){setDraft(retained.draft);setBasics(retained.basics);preserveStandardForm.current=null;return;}
   setBaseStandard(effectiveStandard??undefined);
   const form=standardForm(effectiveStandard,occurrence,event);
   loadDraft(form.draft);
   setBasics(form.basics);
  }else if(event){
   loadDraft(occurrence||empty(event.id));
   setBasics({title:event.title,start:event.start,end:event.end,location:event.location,owner:event.owner,expectedAttendance:event.expectedAttendance,capacity:occurrence?.performance?.capacity,ticketPrice:occurrence?.performance?.ticketPrice});
  }
 // Load on selection/standard identity or first canonical plan arrival, not every save.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[eventId,existing?.id,effectiveStandard?.id,standalone,identity]);

 useEffect(()=>{
  setReview(undefined);timingToken.current=null;timingKind.current='SAVE';restoredForTiming.current=false;setRecoveryReady('');pendingRef.current=null;setPendingSave(null);setCanReviewOriginal(false);setRecoveryWarning('');setRecoveryInvalid(false);
  if(draftIdentity.current!==identity){draftIdentity.current=identity;setSaveError('');setSaveNotice('');setDraft(existing||empty(standalone?'':eventId));setBasePlan(existing);setBaseStandard(effectiveStandard??undefined);setBasics({title:event?.title||'',start:event?.start||'',end:event?.end||'',location:event?.location||'',owner:event?.owner||'',expectedAttendance:event?.expectedAttendance,capacity:existing?.performance?.capacity,ticketPrice:existing?.performance?.ticketPrice});setSourceBaseline(undefined);setLoadedSourceId('');preserveStandardForm.current=null;}
  let stored:string|null=null;if(recoveryKey)try{stored=window.sessionStorage.getItem(recoveryKey)}catch{setRecoveryWarning('Browser recovery storage is unavailable. Keep this tab open until your save is confirmed.');}
  if(stored)try{const recovered=builderRecovery(JSON.parse(stored),identity,context);if(!recovered||!standalone&&recovered.draft.eventId!==eventId)throw Error('invalid recovery');
   if(!standalone&&event?.recurrenceSeriesId&&effectiveStandard?.activityDefinition&&
      recovered.baseStandard?.activityDefinition&&!recovered.pending){
    const initial=standardForm(recovered.baseStandard,recovered.basePlan,event);
    if(sameBuilderRecord(initial.draft,recovered.draft)&&sameBuilderRecord(initial.basics,recovered.basics)){
     setRecoveryReady(recoveryKey);return;
    }
   }
   // Older versions cached even untouched forms. Reopen those from shared state.
   if(!standalone&&!recovered.baseStandard&&!recovered.pending&&recovered.basePlan&&sameBuilderRecord(recovered.draft,recovered.basePlan)){
    setRecoveryReady(recoveryKey);return;
   }
   setDraft(recovered.draft);setBasics(recovered.basics);setBasePlan(recovered.basePlan);setBaseStandard(recovered.baseStandard);if(recovered.sourceBaseline)setSourceBaseline(recovered.sourceBaseline);pendingRef.current=recovered.pending??null;setPendingSave(recovered.pending??null);restoredForTiming.current=Boolean(recovered.pending);setRecoveryWarning(recovered.pending?'Recovered your original unconfirmed save and fields. Check the saved record before another save.':'Recovered your Builder fields and original baseline. Review before saving.');}catch{setRecoveryInvalid(true);setRecoveryWarning('The retained Builder reference is malformed. A replacement save is blocked; this is not evidence that the original saved.');}
  setRecoveryReady(recoveryKey);
 },[recoveryKey]);
 useEffect(()=>{
  if(!recoveryKey||recoveryReady!==recoveryKey||recoveryInvalid||!standalone&&(!event||draft.eventId!==eventId))return;
  try{const recovery:BuilderRecovery={version:1,identity,context,draft,basics,basePlan,baseStandard,sourceBaseline,...(pendingSave?{pending:pendingSave}:{})};window.sessionStorage.setItem(recoveryKey,JSON.stringify(recovery));}catch{setRecoveryWarning('This tab retains your fields, but browser recovery storage is unavailable. Keep it open until confirmed.');}
 },[recoveryReady,recoveryKey,recoveryInvalid,draft,basics,basePlan,baseStandard,sourceBaseline,pendingSave]);
 const retainOriginal=(pending:BuilderPendingSave|null)=>{
  pendingRef.current=pending;setPendingSave(pending);if(!pending)restoredForTiming.current=false;setCanReviewOriginal(false);
  if(recoveryKey)try{window.sessionStorage.setItem(recoveryKey,JSON.stringify({version:1,identity,context,draft:currentDraft.current,basics:currentBasics.current,basePlan,baseStandard,sourceBaseline,...(pending?{pending}:{})}));}catch{setRecoveryWarning('This tab retains the original save; browser recovery is unavailable. Keep it open.');}
 };
 const preparedFor=(original:BuilderPendingSave)=>(command:PreparedSharedWrite)=>{const safe=builderOriginalCommand(command,original);retainOriginal({...original,prepared:true,...(safe?{command:safe}:{})});};
 const originalWasPrepared=()=>Boolean(pendingRef.current?.prepared);
 const finishOriginal=(original:BuilderPendingSave,saved:EventPlan|StandardTemplateDefinition)=>{
  const newer=!sameBuilderRecord(currentDraft.current,original.formDraft)||!sameBuilderRecord(currentBasics.current,original.formBasics);
  if(original.kind==='PLAN'){
   const plan=saved as EventPlan;if(currentDraft.current.eventId!==plan.eventId)return;setBasePlan(plan);setDraft(newer?{...currentDraft.current,status:plan.status}:plan);
   setSaveNotice('Event plan saved to shared state. Find it again in Event Command.'+(newer?' Newer planning edits remain unsaved.':''));
  }else{
   const standard=saved as StandardTemplateDefinition;setBaseStandard(standard);preserveStandardForm.current={id:standard.id,draft:currentDraft.current,basics:currentBasics.current};
   if(standalone){setAuthoredStandardId(standard.id);const nextQuery=new URLSearchParams(query.toString());nextQuery.set('standard',standard.id);router.replace('/tools/events?'+nextQuery,{scroll:false});}
   setSaveNotice(`Activity Standard v${standard.version} ${standard.status==='PUBLISHED'?'published':standard.status==='IN_REVIEW'?'sent to review':'saved as a draft'}. Canonical saved values confirmed.${newer?' Newer planning edits remain unsaved.':''}`);
  }
  retainOriginal(null);setSaveError('');reportTiming('CONFIRMED');
 };
 const inspectOriginal=async(original:BuilderPendingSave)=>{
  const saved=await readToolsConfirmed();if(identityRef.current!==identity||contextRef.current!==context)throw Error('Access or selection changed. The earlier saved response was not applied.');
  const matched=builderSavedRecord(original,saved.state);
  if(matched&&(!original.command||saved.revision>original.command.expectedRevision)){finishOriginal(original,matched);return null;}
  if(original.command&&saved.revision>original.command.expectedRevision){setCanReviewOriginal(true);setSaveError('The saved revision advanced and the original command cannot commit later. Your fields remain; review the latest saved version before a new save.');return saved.revision;}
  setSaveError('Checking whether it saved. No matching saved record is confirmed. Your original fields and command remain; nothing was resubmitted.');return saved.revision;
 };
 const recoverOriginal=async(retry=false)=>{
  const original=pendingRef.current;if(saveFlight.current||!original)return;
  if(retry){if(timingKind.current==='REOPEN'){reportTiming('UNAVAILABLE');timingToken.current=null;}restoredForTiming.current=false;}else if(!timingToken.current&&restoredForTiming.current){timingToken.current=timing.begin('REOPEN');timingKind.current='REOPEN';}
  saveFlight.current=true;setSaving(true);setCheckingBuilder(true);setSaveError('');
  try{
   const revision=await inspectOriginal(original);if(revision!==null)reportTiming('UNCONFIRMED');if(revision===null||!retry||!original.command||revision!==original.command.expectedRevision)return;
   await fetch('/api/shared/tools',{method:'PUT',headers:{'content-type':'application/json'},body:original.command.body});
   await inspectOriginal(original);
  }catch(error){if(identityRef.current===identity&&contextRef.current===context)setSaveError(`Checking whether it saved. ${error instanceof Error?error.message:'Saved record is unavailable.'} Your fields remain; no automatic write retry.`);if(identityRef.current===identity&&contextRef.current===context)reportTiming('UNCONFIRMED');}finally{saveFlight.current=false;setSaving(false);setCheckingBuilder(false)}
 };
 const endOriginalCheck=async()=>{
  const original=pendingRef.current;if(saveFlight.current||!original?.command)return;saveFlight.current=true;setSaving(true);setCheckingBuilder(true);
  try{const saved=await readToolsConfirmed();if(identityRef.current!==identity||contextRef.current!==context)throw Error('Access or selection changed.');if(saved.revision<=original.command.expectedRevision)throw Error('The original command is not yet fenced by a newer saved revision.');
   if(original.kind==='STANDARD'){
    const current=saved.state.standards.filter(row=>row.id===original.record.id);if(current.length>1)throw Error('The original Standard identity is not unique.');
    if(current.length===1){setBaseStandard(original.record as StandardTemplateDefinition);preserveStandardForm.current={id:original.record.id,draft:currentDraft.current,basics:currentBasics.current};if(standalone){setAuthoredStandardId(original.record.id);const nextQuery=new URLSearchParams(query.toString());nextQuery.set('standard',original.record.id);router.replace('/tools/events?'+nextQuery,{scroll:false});}}
   }
   retainOriginal(null);setSaveNotice('Original save check ended: that command cannot commit later. Your draft and original editing baseline are retained. Review any newer saved plan before another deliberate save. No new fields were submitted.');setSaveError('');reportTiming('UNCONFIRMED');}
  catch(error){if(identityRef.current===identity&&contextRef.current===context)setSaveError(error instanceof Error?error.message:'The original outcome remains unconfirmed.');}finally{saveFlight.current=false;setSaving(false);setCheckingBuilder(false)}
 };

 useEffect(()=>setEventId(current=>eventChoices.some(row=>row.id===query.get('event'))?query.get('event')!:(eventChoices.some(row=>row.id===current)?current:eventChoices[0]?.id||"")),[eventChoices,query]);
 const load=(id:string)=>{
  if(id.startsWith("series:")){router.replace("/tools/events?series="+encodeURIComponent(id.slice(7)),{scroll:false});return;}
  setEventId(id);router.replace("/tools/events?event="+encodeURIComponent(id),{scroll:false});
 };
 const canPlanParty=()=>{
  const now=mexicoCityClock();
  return event?.type==='EVENT'&&!event.briefArchive&&event.status!=='ARCHIVED'&&event.date+'T'+event.start>now.date+'T'+now.time;
 };
 const applyReview=(original:EventPlan,latest:EventPlan,merged:EventPlan)=>{
  setReview(undefined);
  if(currentDraft.current!==original){setSaveError('Your draft changed during review. Review the latest plan again.');return;}
  setBasePlan(latest);setDraft(merged);setSaveError('');
  setRecoveryWarning(message=>message.startsWith('Recovered')?'':message);
  setSaveNotice(sameBuilderRecord(merged,latest)?'Your draft matches the latest saved plan.':'Saved changes combined with your draft. Review the fields, then save. Your edits are still unsaved.');
 };
 const reviewLatest=async()=>{
  if(!event||saveFlight.current||pendingRef.current||saveBlocked)return;
  saveFlight.current=true;setReadingPlan(true);setSaveNotice('');setSaveError('');
  try{
   const [result,logic,ui]=await Promise.all([readToolsConfirmed(),import('@/domain/event-builder-review'),import('@/components/BuilderPlanChoices')]);
   if(identityRef.current!==identity||contextRef.current!==context)return;
   const latest=logic.latestBuilderPlan(result.state,event,canPublishEvent),original=currentDraft.current;
   const diff=logic.reviewBuilderPlan(basePlan??empty(event.id),original,latest);
   if(!diff.conflicts.length)applyReview(original,latest,diff.apply([]));
   else setReview({key:recoveryKey,original,latest,diff,Panel:ui.BuilderPlanChoices});
  }catch(error){
   if(identityRef.current===identity&&contextRef.current===context)setSaveError(error instanceof Error?error.message:'Review unavailable. Your draft is still here.');
  }finally{saveFlight.current=false;setReadingPlan(false)}
 };
 const saveOccurrence=async(next=draft,publishOccurrence=false)=>{
  if(saveFlight.current||pendingRef.current||saveBlocked||standalone||!event||event.id!==next.eventId)return false;timingToken.current=timing.begin();timingKind.current='SAVE';restoredForTiming.current=false;saveFlight.current=true;setSaving(true);setSaveError('');setSaveNotice('');
  try{
   if(event&&canPlanParty())next=partyTerminals(event,next,basePlan);
   const error=guestAccessError(next,next.status==='PUBLISHED',publishOccurrence||basePlan?.status!=='PUBLISHED'?undefined:basePlan)|| (publishOccurrence?participationPlanningError(next.successMeasures,basePlan?.successMeasures,true):null)||executionPlanError(next,basePlan);if(error)throw Error(error);
   const original:BuilderPendingSave={kind:'PLAN',record:structuredClone(next),event:structuredClone(event),publish:publishOccurrence,formDraft:structuredClone(draft),formBasics:structuredClone(basics)};retainOriginal(original);
   const saved=await saveEventPlanConfirmed(next,basePlan,publishOccurrence,preparedFor(original),event.date);
   if(identityRef.current!==identity||contextRef.current!==context)return false;
   if(!sameBuilderRecord(next,saved))throw Error('Canonical response did not confirm these Event plan fields.');
   finishOriginal(original,saved);return true;
  }catch(error){
   if(identityRef.current!==identity||contextRef.current!==context)return false;
   let rejected=!originalWasPrepared()||error instanceof RejectedSharedWrite&&!error.uncertain;
   const pending=pendingRef.current as BuilderPendingSave|null;
   // A concurrent Tools write can advance the document revision before PUT.
   // Release that command only once a fresh read proves it cannot land later.
   if(error instanceof RejectedSharedWrite&&error.uncertain&&pending?.command){
    const fresh=await readToolsConfirmed().catch(()=>null);
    if(identityRef.current!==identity||contextRef.current!==context)return false;
    if(fresh&&fresh.revision>pending.command.expectedRevision){
     const matched=builderSavedRecord(pending,fresh.state);
     if(matched){finishOriginal(pending,matched);return true;}
     rejected=true;
    }
   }
   if(rejected)retainOriginal(null);
   setSaveError(`${rejected?'Not saved.':'Checking whether it saved. Your original command and fields remain. Do not create a replacement.'} ${error instanceof Error?error.message:'Save confirmation is unavailable.'}`);
   reportTiming(rejected?'FAILED':'UNCONFIRMED');return false;
  }
  finally{saveFlight.current=false;setSaving(false)}
 };
 const publishEventPlan=async()=>{const next={...draft,status:"PUBLISHED" as const};if(await saveOccurrence(next,true))generateMarketingForEvent(next.eventId)};
 const makeDefinition=():ActivityStandardDefinition=>({sourceEvent:effectiveStandard?.activityDefinition?.sourceEvent||sourceSeed?.definition?.sourceEvent,activityKey:effectiveStandard?.activityDefinition?.activityKey||activityKey(event?.title||basics.title||"activity"),title:basics.title||event?.title||"Activity",start:basics.start||"TBD",end:basics.end||"TBD",location:basics.location||event?.location||"",owner:basics.owner||event?.owner||"Activities",expectedAttendance:basics.expectedAttendance,capacity:basics.capacity,ticketPrice:basics.ticketPrice,intention:draft.intention,guestPromise:draft.guestPromise,...activityBriefFields(draft),successMeasures:activityPlanningMeasures(draft),dependencies:[...draft.dependencies],contingencies:[...draft.contingencies],contentCapture:[...draft.contentCapture],closeConditions:[...draft.closeConditions],departmentWork:(draft.departmentWork||[]).map(row=>({...row,sourceActionId:row.sourceActionId||row.id,status:"OPEN"})),notes:draft.notes});
 const persistActivityStandard=async(status:ToolStatus,expected=baseStandard??workingStandard)=>{
  if(!isActivity||saveFlight.current||pendingRef.current||recoveryInvalid||!canAuthorStandard||(status==="PUBLISHED"&&!canPublishStandard))return false;
  timingToken.current=timing.begin();timingKind.current='SAVE';restoredForTiming.current=false;saveFlight.current=true;
  setSaving(true);setSaveError("");setSaveNotice("");
  try{
   const policyError=guestAccessError(draft,status==='PUBLISHED');if(policyError)throw Error(policyError);
   if(standalone&&!basics.title.trim())throw new Error("Enter an Activity title before saving the Standard.");
   if(sourceEventId&&!effectiveStandard&&(!sourceSeed?.definition||loadedSourceId!==sourceEventId))throw new Error(sourceSeed?.error||'Source brief has not loaded. No Activity Standard was created.');
   if(standalone&&authoredStandardId&&!effectiveStandard)throw new Error("Saved Activity Standard is unavailable. Reload before saving; no new Standard was created.");
   // A recovered optimistic clone can predate server attribution. Use the
   // canonical baseline only for that same, otherwise unchanged revision.
   if(expected){
    const id=expected.id,current=state.standards.filter(row=>row.id===id);
    if(current.length!==1||workingStandard?.id!==id||!sameBuilderRecord(current[0],expected))throw Error('Activity Standard changed. Reload and review before saving; nothing was overwritten.');
    expected=current[0];
   }
   const standard:StandardTemplateDefinition=expected?{...expected,status,title:(basics.title||event?.title)+" Activity Standard",owner:basics.owner||expected.owner,intent:draft.intention,activityDefinition:makeDefinition()}:{id:"std-activity-"+activityKey(event?.title||basics.title)+"-"+crypto.randomUUID(),title:(basics.title||event?.title)+" Activity Standard",area:"Activities",version:Math.max(0,...standardsForActivity.map(row=>row.version))+1,status,owner:basics.owner||event?.owner||"Activities",intent:draft.intention,criteria:[],evidence:"Occurrence execution + verification + activity results",verifier:"Management",frequency:"Every occurrence",failureResponse:"Do not vary the occurrence silently. Revise and publish a new Activity Standard before changing the operating definition.",changeNote:standardsForActivity.length?"Revised standardized activity definition":"Initial standardized activity definition",activityDefinition:makeDefinition()};
   if(standard.activityDefinition?.successMeasures?.some(measure=>measure.metric==='averageGuestSpend'&&averageGuestSpendDefinition(measure)!==averageGuestSpendDefinition(expected?.activityDefinition?.successMeasures?.find(row=>row.id===measure.id)||{id:'',name:'',unit:'',explanation:''})))standard.changeNote=`${standard.changeNote} ${AVERAGE_GUEST_SPEND_CHANGE_NOTE}`;
   const original:BuilderPendingSave={kind:'STANDARD',record:structuredClone(standard),formDraft:structuredClone(draft),formBasics:structuredClone(basics)};retainOriginal(original);
   const saved=await saveStandardConfirmed(standard,expected||undefined,!expected&&sourceEventId?sourceBaseline:undefined,preparedFor(original));
   if(identityRef.current!==identity||contextRef.current!==context)return false;
   if(!saved||!sameBuilderRecord(standard,saved))throw Error('The Activity Standard response did not confirm the original fields.');
   finishOriginal(original,saved);
   return true;
  }catch(error){if(identityRef.current===identity&&contextRef.current===context){const rejected=!originalWasPrepared()||error instanceof RejectedSharedWrite&&!error.uncertain;if(rejected)retainOriginal(null);setSaveError(`${rejected?'Not saved.':'Checking whether it saved. Your original Standard ID and fields remain; no replacement will be created.'} ${error instanceof Error?error.message:'Activity Standard confirmation is unavailable.'}`);reportTiming(rejected?'FAILED':'UNCONFIRMED');}return false;}finally{saveFlight.current=false;setSaving(false)}
 };
 const createActivityStandard=()=>{
  if(!isActivity)return;
  void persistActivityStandard("DRAFT",null);
 };
 const saveActivityStandard=()=>void persistActivityStandard("DRAFT");
 const publishActivityStandard=()=>void persistActivityStandard("PUBLISHED");
 const applyPublishedStandard=async()=>{if(!event||event.type!=="ACTIVITY"||!publishedStandard||saving)return;setSaving(true);setSaveError("");setSaveNotice("");try{await applyActivityStandardToEvent(event.id,publishedStandard.id);setSaveNotice(`Activity Standard v${publishedStandard.version} applied. The pinned brief is now available in Event Command.`);}catch(error){setSaveError(error instanceof Error?error.message:"Activity Standard was not applied.");}finally{setSaving(false)}};
 const canManageBrief=Boolean(profile&&hasPermission(profile,"EVENT_EDIT"));
 const deleteAssessment=event?eventBriefDeleteAssessment(state,event.id):null;
 const removeDraft=async()=>{if(!event||saving||!window.confirm("Delete this draft permanently? This cannot be undone."))return;setSaving(true);setSaveError("");setSaveNotice("");try{const warnings=await deleteEventBrief(event.id);setEventId("");setSaveNotice(`Unused draft permanently deleted after the server confirmed there was no operational history.${warnings.length?` Warning: ${warnings.join(" ")}`:""}`);}catch(error){setSaveError(error instanceof Error?error.message:"Draft was not deleted. Archive the brief instead.");}finally{setSaving(false);globalThis.requestAnimationFrame?.(()=>document.getElementById("brief-feedback")?.scrollIntoView({block:"center"}));}};
 const archive=async()=>{if(!event||saving)return;if(!archiveReason){setSaveError("Select an archive reason.");return}setSaving(true);setSaveError("");setSaveNotice("");try{const warnings=await archiveEventBrief(event.id,archiveReason,otherArchiveReason);setEventId("");setArchiveReason("");setOtherArchiveReason("");setSaveNotice(`Brief archived. It remains in history and is hidden from active Event Builder and Event Command lists.${warnings.length?` Warning: ${warnings.join(" ")}`:""}`);}catch(error){setSaveError(error instanceof Error?error.message:"Brief was not archived.");}finally{setSaving(false);globalThis.requestAnimationFrame?.(()=>document.getElementById("brief-feedback")?.scrollIntoView({block:"center"}));}};
 const consequenceRows=[["Schedule","Coverage and named ownership."],["Event Command","Published responsibilities, readiness and contingencies."],["Bar","Stock, payment, service and close requirements."],["Cleaning","Guest-load preparation and recovery work."],["Night","Night coverage and quiet-hours consequences."],["Marketing","Promotion, capture and promise approval."],["Finance","Revenue, commission and commercial result."],["Reports","Participation, capacity, revenue and learning record."]];
 const canPublishEvent=Boolean(profile&&hasPermission(profile,'EVENT_PUBLISH'));
 const canEditOccurrence=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')&&(existing?.status!=='PUBLISHED'||canPublishEvent));
 const structuralLocked=Boolean(isActivity&&publishedStandard&&!workingStandard||event?.type==='EVENT'&&!canEditOccurrence);
 const calendarReturnQuery=new URLSearchParams();
 if(query.get("date"))calendarReturnQuery.set("date",query.get("date")!);
 if(publishedStandard)calendarReturnQuery.set("standard",publishedStandard.id);
 const calendarReturnHref="/tools/calendar?"+calendarReturnQuery+"#calendar-create";
 const origin=definition?.sourceEvent||sourceSeed?.definition?.sourceEvent;
 const planLoading=!standalone&&sync?.status==='LOADING';
 const planConfirmed=sync?.status==='SYNCED';
 // Only a full property schedule can prove a unique match. Never treat a
 // department-filtered roster as the entire shift.
 const propertySchedule=!!profile&&(hasPermission(profile,'TOOLS')||hasPermission(profile,'TOOLS_SCHEDULE')||hasPermission(profile,'SCHEDULE_PROPERTY_VIEW'));
 // A dated locked Standard uses the occurrence's actual deadlines and assignments.
 const withTerminals=event&&!structuralLocked&&canPlanParty()?partyTerminals(event,draft,basePlan,true):draft;
 const dates=useMemo(()=>revisionDates(event,baseStandard?.activityDefinition,state,baseStandard),[event,baseStandard,state]);
 const reviewPlan=useMemo(()=>event?.type==='ACTIVITY'&&structuralLocked&&existing&&existing.activityStandardId===publishedStandard?.id&&publishedStandard
  ?{...existing,departmentWork:occurrenceWork(event,existing.departmentWork??[])}:dates?.display(draft)??draft,
  [event,structuralLocked,existing,publishedStandard,draft,dates]);
 const roleSchedule=useMemo(()=>event&&reviewPlan.eventId===event.id&&propertySchedule&&planConfirmed
  ?readEventRoleSchedule(event,reviewPlan,state):undefined,[event,reviewPlan,state,propertySchedule,planConfirmed]);
 const stale=useMemo(()=>!isActivity&&!!existing&&!sameBuilderRecord(basePlan,existing),[isActivity,basePlan,existing]);
 const planSourceStatus=sync?.status||'UNAVAILABLE';
 const planStatus=standalone?effectiveStandard?.status:existing?`${draft.status}${planConfirmed?'':` · RETAINED · ${planSourceStatus}`}`:planLoading?'LOADING PLAN':planConfirmed?'UNSAVED PLAN':'PLAN UNAVAILABLE';
 const consequencePlanLabel=existing?`Plan ${existing.status.replaceAll('_',' ').toLowerCase()}${planConfirmed?'':` · retained, ${planSourceStatus.toLowerCase()}`}`:planLoading?'Loading plan':planConfirmed?'No saved plan':`Plan unavailable · ${planSourceStatus.toLowerCase()}`;
 return <div className="page tools-page planning-tools"><PageHeader eyebrow="Tools / 03" title="Activity + Event Builder" right={<>Activities follow a standard · Events have a dated plan</>}/><ToolsNav/>
  {!standalone&&<div className="tool-toolbar"><div className="tool-toolbar-left"><label><span className="eyebrow">Activity / Event</span><select disabled={!interactive||saveBlocked} aria-label="Event occurrence" value={requestedSeries?seriesNavigationId(requestedSeries):event?.type==="ACTIVITY"&&navigation.series.some(row=>row.series.id===event.recurrenceSeriesId)?seriesNavigationId(event.recurrenceSeriesId!):eventId} onChange={e=>load(e.target.value)}>
    <option value="">Choose an Activity or Event…</option>
    {navigation.series.length>0&&<optgroup label="Recurring Activities">{navigation.series.map(({series})=><option key={series.id} value={seriesNavigationId(series.id)}>{series.title} · recurring · Standard v{series.activityStandardVersion}{series.active?"":" · paused"}</option>)}</optgroup>}
    <optgroup label="One-off Activities / Events">{navigation.oneOffs.map(e=><option key={e.id} value={e.id}>{e.date} · {e.title} · {e.type.replaceAll("_"," ")}</option>)}</optgroup>
  </select></label></div></div>}
  {standalone&&query.get("returnSeries")&&<Link className="btn" href={"/tools/events?series="+encodeURIComponent(query.get("returnSeries")!)}>Return to recurring Activity</Link>}
  {standalone&&<section className="rule" style={{marginBottom:14}}><strong>{authoredStandardId?"ACTIVITY STANDARD":"CREATE NEW ACTIVITY STANDARD"}</strong><p>Create the reusable operating model here. Save a draft, review and publish it before scheduling. No Calendar occurrence or recurring series is created by this builder.</p><Link className="btn" href={calendarReturnHref}>RETURN TO HOUSE CALENDAR</Link></section>}
  {!standalone&&!requestedSeries&&event&&<RecreateBriefPanel key={event.id} source={event}/>}
  {standalone&&origin&&<section className="rule" aria-label="Source Event"><strong>BRIEF CARRIED FORWARD FROM {origin.title}</strong><p>Source calendar brief dated {origin.date} remains unchanged. Planning content is copied; actual results, execution evidence and debrief stay with the source. Occurrence-specific deadlines require review.</p><Link href={'/tools/events?event='+encodeURIComponent(origin.eventId)}>View source brief / continue recreation</Link></section>}
  {standalone&&sourceEventId&&!effectiveStandard&&sourceSeed?.error&&<p role="alert">{sourceSeed.error}</p>}
  {standalone&&authoredStandardId&&!effectiveStandard&&<p role="status">Saved Activity Standard is not available yet. Reload to load its canonical state. Creating a replacement is disabled.</p>}
  {recoveryWarning&&<p role="status">{recoveryWarning}</p>}
  {saving&&<p role="status" aria-live="polite">{checkingBuilder?'Checking whether it saved…':'Saving…'} Your fields remain here.</p>}
  {pendingSave&&(!saving||checkingBuilder)&&<section className="rule" aria-label="Builder save recovery"><p>Checking whether it saved. The original {pendingSave.kind==='STANDARD'?'Activity Standard ID':'Event plan'} and fields are retained. No replacement is created automatically.</p><div className="actions"><button className="btn" disabled={saving} onClick={()=>void recoverOriginal()}>Check saved brief</button>{pendingSave.command&&<button className="btn" disabled={saving||canReviewOriginal} onClick={()=>void recoverOriginal(true)}>Retry original Builder save</button>}{canReviewOriginal&&<button className="btn" disabled={saving} onClick={()=>void endOriginalCheck()}>Keep draft; end original check</button>}</div></section>}
  {saveError&&<p id="brief-feedback" role="alert">{saveError}</p>}{saveNotice&&<p id={saveError?undefined:"brief-feedback"} role="status">{saveNotice}</p>}
  {!requestedSeries&&!isActivity&&event&&canEditOccurrence&&!pendingSave&&!recoveryInvalid&&<>
   {review?.key===recoveryKey?<review.Panel review={review.diff} apply={merged=>applyReview(review.original,review.latest,merged)} cancel={()=>setReview(undefined)}/>:
    (stale||saveError||readingPlan)&&<div className="rule" style={{marginBottom:12}}>
     {stale&&<p>The saved plan changed. Review it alongside your draft before saving.</p>}
     <button className="btn dark" disabled={saving||readingPlan} onClick={reviewLatest}>{readingPlan?'Reading saved plan…':'Review latest plan'}</button>
    </div>}
  </>}
  {requestedSeries?(selectedSeries?<RecurringActivityBuilder entry={selectedSeries}/>:<p role="alert">Recurring Activity is unavailable. Choose another Activity or Event; no replacement was created.</p>):<div className="tool-grid">
   <section id="brief-controls" tabIndex={-1} className="card tool-main"><div className="tool-toolbar"><div className="tool-toolbar-left">{(event||effectiveStandard)&&planStatus&&<span className={`tool-status ${statusClass(standalone?effectiveStandard!.status:draft.status)}`}>{planStatus.replaceAll("_"," ")}</span>}</div><div className="tool-toolbar-right">
    {event?.type==="EVENT"&&canEditOccurrence&&<><button className="btn" disabled={saveBlocked} onClick={()=>void saveOccurrence()}>Save draft</button><button className="btn" disabled={saveBlocked} onClick={()=>void saveOccurrence({...draft,status:"IN_REVIEW"})}>Send to review</button>{canPublishEvent&&<button className="btn primary" disabled={saveBlocked} onClick={()=>void publishEventPlan()}>Publish event plan</button>}</>}
    {isActivity&&!effectiveStandard&&canAuthorStandard&&<button className="btn primary" disabled={saveBlocked||Boolean(standalone&&authoredStandardId)||Boolean(sourceEventId&&(!sourceSeed?.definition||loadedSourceId!==sourceEventId))} onClick={createActivityStandard}>Create activity standard</button>}
    {isActivity&&workingStandard&&canAuthorStandard&&<><button className="btn" disabled={saveBlocked} onClick={saveActivityStandard}>Save standard draft</button>{workingStandard.status==="DRAFT"&&<button className="btn" disabled={saveBlocked} onClick={()=>void persistActivityStandard("IN_REVIEW")}>Send standard to review</button>}<button className="btn primary" disabled={saveBlocked||!canPublishStandard} onClick={publishActivityStandard}>Publish standard v{workingStandard.version}</button></>}
    {event?.type==="ACTIVITY"&&publishedStandard&&!workingStandard&&canEditOccurrence&&canPublishEvent&&profile&&hasPermission(profile,"TOOLS_MARKETING")&&<><button className="btn primary" disabled={saveBlocked} onClick={()=>void applyPublishedStandard()}>Apply standard v{publishedStandard.version}</button>{canAuthorStandard&&<button className="btn" disabled={saveBlocked} onClick={()=>cloneStandardVersion(publishedStandard.id)}>Create v{publishedStandard.version+1} revision</button>}</>}
    {event?.type==="SPECIAL_DATE"&&<><button className="btn" disabled={saveBlocked} onClick={()=>void saveOccurrence()}>Save plan</button><button className="btn primary" disabled={saveBlocked} onClick={publishEventPlan}>Publish plan</button></>}
   </div></div>
    {planLoading&&event&&<p role="status">Loading the saved Event Plan…</p>}
    {!standalone&&planConfirmed&&event&&!existing&&<p role="status"><strong>No saved Event Plan is linked to this Calendar entry.</strong> Calendar status: {event.status.replaceAll('_',' ')}. The guest promise comes from Calendar; the remaining fields are an unsaved plan, not recovered preparation or debrief.</p>}
    {!standalone&&!planLoading&&!planConfirmed&&event&&<p role="status">The saved Event Plan could not be confirmed. Refresh before treating the displayed fields as current saved preparation.</p>}
    {!standalone&&event?.type==='ACTIVITY'&&existing&&effectiveStandard&&existing.activityStandardId&&(existing.activityStandardId!==effectiveStandard.id||existing.activityStandardVersion!==effectiveStandard.version)&&<p role="status"><strong>Saved occurrence plan: {existing.status.replaceAll('_',' ')} · Standard v{existing.activityStandardVersion}.</strong> The operating model below is Standard v{effectiveStandard.version} {effectiveStandard.status.replaceAll('_',' ')}. <Link href={'/operations/events/'+encodeURIComponent(event.id)}>Open the saved occurrence brief and debrief</Link>.</p>}
    {standalone&&!canAuthorStandard?<p className="policy">Ask an authorized manager to create an Activity Standard. Your scheduling permissions do not grant Standard authoring.</p>:(event||standalone)?<>
    <BriefReadinessReview key={context} plan={reviewPlan} event={event} schedule={roleSchedule} roster={roleSchedule?state:undefined} locked={structuralLocked}
     unconfirmed={!planConfirmed||!!pendingSave||!!recoveryInvalid} onTask={setFocusIssue}/>
    <PlanningLinks label="Brief sections" links={[['brief-1','01 Intention'],['brief-2','02 What to avoid'],['brief-3','03 Guest experience'],['brief-4','04 Decision rules'],['brief-5','05 Targets'],['brief-6','06 Execution plan'],...(event&&canManageBrief?[['brief-cleanup','Manage brief'] as const]:[])]}/><>{event&&["EVENT","ACTIVITY"].includes(event.type)&&<div data-review-lead="" tabIndex={-1}><EventLeadIdentityAssignment key={event.id+":"+user?.id} event={event} people={state.people} schedule={roleSchedule} readToolsConfirmed={readToolsConfirmed}/></div>}</><div data-review-basics="" tabIndex={-1} className="builder-section"><h4>{isActivity?"Activity operating model":"Event object"}</h4>{isActivity?<><div className="rule"><strong>{publishedStandard&&!workingStandard?`STANDARD-CONTROLLED · ${publishedStandard.title} v${publishedStandard.version}`:workingStandard?`STANDARD REVISION · v${workingStandard.version} ${workingStandard.status.replaceAll("_"," ")}`:"NO ACTIVITY STANDARD YET"}</strong><br/><br/>{publishedStandard&&!workingStandard?standalone?"This published Activity Standard is read-only. Return to House Calendar to schedule it. Later changes must use a new Standard version.":"This occurrence uses the published Activity Standard. Structural fields are locked; occurrence results remain editable. To change how the activity operates, create a new standard version.":"Define the activity once: owner, time/location, capacity, promise, preflight, departmental work, close conditions and measurement. Publish it before treating future occurrences as standardized."}</div><div className="formgrid" style={{marginTop:10}}><label><span className="eyebrow">Activity title</span><input disabled={structuralLocked} value={basics.title} onChange={e=>setBasics({...basics,title:e.target.value})}/></label><label><span className="eyebrow">Owner</span><input disabled={structuralLocked} placeholder="Name or Event Lead" value={basics.owner} onChange={e=>setBasics({...basics,owner:e.target.value})}/></label><label><span className="eyebrow">Start</span><input disabled={structuralLocked} type="time" value={basics.start==="TBD"?"":basics.start} onChange={e=>setBasics({...basics,start:e.target.value})}/></label><label><span className="eyebrow">End</span><input disabled={structuralLocked} type="time" value={basics.end==="TBD"?"":basics.end} onChange={e=>setBasics({...basics,end:e.target.value})}/></label><label><span className="eyebrow">Location</span><input disabled={structuralLocked} value={basics.location} onChange={e=>setBasics({...basics,location:e.target.value})}/></label><label><span className="eyebrow">Expected attendance</span><input disabled={structuralLocked} type="number" min="0" value={basics.expectedAttendance??""} onChange={e=>setBasics({...basics,expectedAttendance:nullableNumber(e.target.value)})}/></label><label><span className="eyebrow">Capacity</span><input disabled={structuralLocked} type="number" min="0" value={basics.capacity??""} onChange={e=>setBasics({...basics,capacity:nullableNumber(e.target.value)})}/></label><label><span className="eyebrow">Price / person · MXN</span><input disabled={structuralLocked} type="number" min="0" value={basics.ticketPrice??""} onChange={e=>setBasics({...basics,ticketPrice:nullableNumber(e.target.value)})}/></label></div></>:<div className="consequence-grid"><div className="consequence"><span>{event!.type.replaceAll("_"," ")}</span><b>{event!.title}</b></div><div className="consequence"><span>When</span><b>{event!.date} · {event!.start}–{event!.end}</b></div><div className="consequence"><span>Where / owner</span><b>{event!.location} · {event!.owner}</b></div></div>}</div>
    <div className="event-brief" aria-label="Event operating brief">
     <section id="brief-1" tabIndex={-1} className="event-brief-section" data-brief-section="1"><header><span>01</span><div><h3>{EVENT_BRIEF_SECTION_ORDER[0]}</h3><p>Define why this event or activity exists and the promise made to guests.</p></div></header><div className="builder-section"><h4>Intention</h4><textarea aria-label="Intention" readOnly={structuralLocked} value={draft.intention} onChange={e=>setDraft({...draft,intention:e.target.value})} placeholder="Why are we doing this?"/></div><div className="builder-section"><h4>Guest promise</h4><p className="policy">The guest-facing promise remains distinct from the operating intention.</p><textarea aria-label="Guest promise" readOnly={structuralLocked} value={draft.guestPromise} onChange={e=>setDraft({...draft,guestPromise:e.target.value})} placeholder="What experience are we promising?"/></div>
      <div className="builder-section"><h4>Guest access</h4>
       <label>Who can attend?
        <select aria-label="Guest access" disabled={structuralLocked} value={draft.guestAccess||''}
         onChange={e=>setDraft({...draft,guestAccess:e.target.value as EventPlan['guestAccess']||undefined})}>
         <option value="">Not confirmed</option><option value="HOUSE">In-house guests only</option><option value="OUTSIDE">Outside guests welcome</option>
        </select>
       </label>
       <label>Security plan{draft.guestAccess==='OUTSIDE'?' · required before publication':''}
        <textarea readOnly={structuralLocked} maxLength={2000} aria-label="Security plan" value={draft.securityPlan??''}
         placeholder="Who checks entry, the guest limit, who can stop admission and whom to contact"
         onChange={e=>setDraft({...draft,securityPlan:e.target.value||undefined})}/>
       </label>
       <p className="policy">Instructions appear under Security in Team briefings. Confirm the briefing separately after speaking to the team.</p>
      </div></section>
     <section id="brief-2" tabIndex={-1} className="event-brief-section" data-brief-section="2"><header><span>02</span><div><h3>{EVENT_BRIEF_SECTION_ORDER[1]}</h3><p>State the prohibited experience or failure mode without duplicating policy text.</p></div></header><div className="builder-section"><h4>Anti-standards · one per line</h4><textarea aria-label="What this event must not become" readOnly={structuralLocked} value={(draft.antiStandards||[]).join("\n")} onChange={e=>setDraft({...draft,antiStandards:lines(e.target.value)})}/></div></section>
     <section id="brief-3" tabIndex={-1} className="event-brief-section" data-brief-section="3"><header><span>03</span><div><h3>{EVENT_BRIEF_SECTION_ORDER[2]}</h3><p>Record the property-specific expression separately from purpose and guest promise.</p></div></header><div className="builder-section"><h4>Apapacho expression</h4><textarea aria-label="Apapacho expression" readOnly={structuralLocked} value={draft.propertyExpression||""} onChange={e=>setDraft({...draft,propertyExpression:e.target.value})} placeholder="What makes this recognizably ours?"/></div><div className="builder-section"><h4>Guest experience standards · one per line</h4><textarea aria-label="Guest experience standards" readOnly={structuralLocked} value={(draft.experienceStandards||[]).join("\n")} onChange={e=>setDraft({...draft,experienceStandards:lines(e.target.value)})}/></div></section>
     <section id="brief-4" tabIndex={-1} className="event-brief-section" data-brief-section="4"><header><span>04</span><div><h3>{EVENT_BRIEF_SECTION_ORDER[3]}</h3><p>Give operators explicit pre-event guidance for decisions during execution.</p></div></header><div className="builder-section"><h4>Decision rules · one per line</h4><textarea aria-label="Decision rules" readOnly={structuralLocked} value={(draft.decisionRules||[]).join("\n")} onChange={e=>setDraft({...draft,decisionRules:lines(e.target.value)})}/></div></section>
     <section id="brief-5" tabIndex={-1} className="event-brief-section" data-brief-section="5"><header><span>05</span><div><h3>{EVENT_BRIEF_SECTION_ORDER[4]}</h3><p>Define planning targets here. Actuals, variance and debrief remain in Event Command.</p></div></header><EventPlanningTargets plan={reviewPlan} onChange={structuralLocked?undefined:setDraft}/></section>
     <section id="brief-6" tabIndex={-1} className="event-brief-section" data-brief-section="6"><header><span>06</span><div><h3>{EVENT_BRIEF_SECTION_ORDER[5]}</h3><p>Translate the brief into readiness, contingencies, departmental ownership and verifiable actions.</p></div></header>
      <div className="builder-section"><h4>Dependencies / readiness / preflight · one per line</h4><textarea readOnly={structuralLocked} value={draft.dependencies.join("\n")} onChange={e=>setDraft({...draft,dependencies:lines(e.target.value)})}/></div>
      <div className="builder-section"><h4>Contingencies · one per line</h4><textarea readOnly={structuralLocked} aria-label="Contingencies" value={draft.contingencies.join("\n")} onChange={e=>setDraft({...draft,contingencies:e.target.value.split("\n")})} onBlur={e=>{if(!structuralLocked)setDraft({...draft,contingencies:lines(e.target.value)})}}/></div>
      <div className="builder-section"><h4>Content creators / photographers · one shot per line</h4><p className="policy">These shots appear in the photography briefing in Event Command.</p><textarea aria-label="Content capture" readOnly={structuralLocked} value={draft.contentCapture.join("\n")} onChange={e=>setDraft({...draft,contentCapture:e.target.value.split("\n")})} onBlur={e=>{if(!structuralLocked)setDraft({...draft,contentCapture:lines(e.target.value)})}}/></div>
      <div className="builder-section"><h4>Return to baseline / close conditions</h4><textarea readOnly={structuralLocked} value={draft.closeConditions.join("\n")} onChange={e=>setDraft({...draft,closeConditions:lines(e.target.value)})}/></div>
      {event&&withTerminals!==draft&&<div className="builder-section"><button type="button" className="btn" onClick={()=>setDraft(withTerminals)}>Add party terminal checks</button>{isParty(event.title)&&<p className="policy">Charging and payment tests are added automatically on save.</p>}</div>}
      <EventExecutionPlan event={event} plan={reviewPlan} jump={focusIssue} schedule={roleSchedule} onChange={structuralLocked?undefined:next=>setDraft(dates?.restore(next)??next)}/>
      <div className="builder-section"><h4>Planning notes / hypothesis</h4><p className="policy">Planning assumptions belong here. Post-event explanations and learning are recorded in Event Command.</p><textarea readOnly={structuralLocked} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})}/></div>
     </section>
    </div><PlanningLinks label="Return to brief" links={[["brief-controls","↑ Back to save and review"]]}/></>:<p className="policy">Create an Event, Activity or Special Date in House Calendar first.</p>}
    {event&&canManageBrief&&<div id="brief-cleanup" tabIndex={-1} className="builder-section planning-cleanup" aria-label="Brief cleanup controls"><h4>Duplicate / cancelled brief cleanup</h4><p className="policy">A truly unused unpublished draft may be permanently deleted. If publication, execution, results, debrief, Activity, recurrence, Schedule, Requirement, marketing or other operational history exists, the server blocks deletion and the brief must be archived.</p><div className="buttonrow">{deleteAssessment?.allowed&&<button className="btn" disabled={saveBlocked} onClick={()=>void removeDraft()}>Delete Draft</button>}<select aria-label="Archive reason" value={archiveReason} onChange={e=>setArchiveReason(e.target.value as EventBriefArchiveReason|"")}><option value="">Select archive reason…</option>{EVENT_BRIEF_ARCHIVE_REASONS.map(row=><option key={row.value} value={row.value}>{row.label}</option>)}</select>{archiveReason==="OTHER"&&<input aria-label="Other archive reason" value={otherArchiveReason} onChange={e=>setOtherArchiveReason(e.target.value)} placeholder="Archive reason"/>}<button className="btn" disabled={saveBlocked||!archiveReason||(archiveReason==="OTHER"&&!otherArchiveReason.trim())} onClick={()=>void archive()}>Archive Brief</button></div>{deleteAssessment&&!deleteAssessment.allowed&&<p className="policy">Hard delete unavailable: {deleteAssessment.reasons.join(" ")} Use Archive Brief.</p>}</div>}
   </section>
   <section className="card tool-side"><div className="cardhead"><h3>Departments and follow-up</h3></div><div className="rows">{consequenceRows.map(([name,note])=><div className="row" key={name}><div><b>{name}</b><p>{note}</p></div>{name==='Event Command'&&!standalone&&<span className={`mini-tag ${existing?.status==='PUBLISHED'&&planConfirmed?'green':''}`}>{consequencePlanLabel}</span>}</div>)}</div><div className="rule" style={{marginTop:12}}><strong>How changes work</strong><p>For recurring activities, publish a new standard version. Each event keeps its own plan and results.</p></div></section>
   {archivedBriefs.length>0&&<section className="card tool-full"><div className="cardhead"><h3>Archived briefs</h3><span>{archivedBriefs.length} HISTORY</span></div><p className="policy">Archived briefs stay auditable and keep all canonical references. They are excluded from normal active Event Builder and Event Command lists.</p><div className="rows">{archivedBriefs.map(row=>{const reason=EVENT_BRIEF_ARCHIVE_REASONS.find(item=>item.value===row.briefArchive?.reason)?.label||row.briefArchive?.reason;return <div className="row" key={row.id}><div><b>{row.title}</b><p>{row.date} · {reason}{row.briefArchive?.otherReason?` · ${row.briefArchive.otherReason}`:""}</p><small>Archived {row.briefArchive?.archivedAt?new Date(row.briefArchive.archivedAt).toLocaleString():"time unavailable"} by {row.briefArchive?.archivedByName||row.briefArchive?.archivedBy||"unknown"}</small></div><span className="tool-status archived">ARCHIVED</span></div>})}</div></section>}
   <div className="tool-full"><PlanningLinks label="Back to builder" links={[["brief-controls","↑ Back to brief"]]}/></div>
  </div>}
  {isActivity&&!standalone&&!requestedSeries&&<Wave2EventControlsBridge selectedEventId={eventId}/>}
 </div>;
}
