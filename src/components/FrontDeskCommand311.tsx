"use client";
import {useHandoverDestination} from '@/lib/use-handover-destination';
import {GuestScreeningLink} from '@/components/GuestScreeningSlots';
import {maintenanceStage} from '@/domain/maintenance-stage';
import {useStaffNotePrompt} from './StaffNotePrompt';
import {useFrontDeskMilestone} from '@/lib/front-desk-startup';
import {useStaffDraft,staffSubmissionId} from '@/lib/use-staff-draft';
import {readFrontDeskSource} from '@/lib/front-desk-source-read';
import {inspectedMoves,inspectedMoveCase} from '@/domain/inspected-moves';
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import {currentInspectionQueue,useFrontDeskInspectionSource} from '@/lib/use-front-desk-inspection-source';
import {HouseInventoryMap} from './HouseInventoryMap';
import {bedReviewReason,buildHouseInventoryMap,inventoryMapCurrent,preferredInventoryMap} from '@/domain/house-inventory-map';
import {useFrontDeskInspectionAction} from '@/lib/use-front-desk-inspection-action';
import {useTurnoverTrainingClock} from '@/lib/use-turnover-training-clock';
import {requiresIndependentInspector} from '@/domain/housekeeping-verification';
import {bedAwaitsInspection,trainingContextForQueue,verificationBedList,trainingTurnoverLabel} from '@/domain/turnover-training';
import {TurnoverTrainingNotice} from './TurnoverTrainingNotice';
import {projectBirthdayPresence,birthdayPresenceEvidence} from '@/domain/birthday-presence';
import {CONTROL_CONFIRMATION_MAX_MS} from '@/domain/overview-display-continuity';
import {DormRound} from './DormRound';
import {dormRounds,saveDormRound,type RoundBed} from '@/domain/dorm-round';
import {clientSecurityIdentity,getClientSecuritySnapshot,isClientSecurityCurrent} from '@/lib/client-security-context';
import {birthdayView} from '@/domain/front-desk-birthdays';
import {LoadingCard,SourceFeedback} from './LoadingFeedback';
import dynamic from 'next/dynamic';

import {TomorrowLookAhead} from "@/components/TomorrowLookAheadBridge";
import {TodayContextPanel,HouseProgrammingPanel,type TodayForecast} from "@/components/HouseTodayPanels";
import {BirthdayPlanningPanel} from './BirthdayPlanningBridge';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {useBirthdayCalendarDate} from '@/lib/use-front-desk-birthdays';
import {useFrontDeskBirthdaySource} from './FrontDeskBirthdaySource';
import {FrontDeskDobCoverage} from './FrontDeskDobCoverage';
import type {HouseConditionSnapshot} from './HouseConditionCard';
import {FrontDeskSavedHouseContext} from './FrontDeskSavedHouseContext';
import {FrontDeskHouseTeam} from "./FrontDeskHouseTeam";
import {FrontDeskPendingBalances} from "@/components/FrontDeskPendingBalances";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {DailyBriefNarrative} from "@/components/DailyBriefNarrative";
import type {HistoricalFlows} from '@/domain/cloudbeds-display';
import todayStyles from "./FrontDeskToday.module.css";
import {TurnoverSheetCard} from './TurnoverSheetCard';
import {useEffect,useMemo,useRef,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {FrontDeskAnnouncement} from '@/components/FrontDeskAnnouncement';
import GuestIssueCapture311 from "@/components/GuestIssueCapture311";
import FrontDeskExceptionControls311 from "@/components/FrontDeskExceptionControls311";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {canVerifyTurnoverBed,openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {activeBlockingTurnoverDefects,type TurnoverDefectClass,type TurnoverDefectImpact} from "@/domain/housekeeping-defects";
import {cloudbedsRequirementSourceRef,mergeCloudbedsWorkRecords,defaultCloudbedsWorkState,workLocation,workRisk,workTitle,type CloudbedsWorkItem,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {TurnoverGovernanceNotice} from "@/components/TurnoverGovernanceNotice";
import {turnoverGovernanceIssue} from "@/domain/turnover-governance";
import {InspectionDaySummary} from './InspectionDaySummary';
import {completedBedInspections} from '@/domain/inspection-day-summary';
import {operatingDateFor} from '@/domain/operating-day';
import {turnoverProgressStats} from "@/domain/turnover-progress";
import {TurnoverAcceptanceChecklist} from "./TurnoverAcceptanceChecklist";
import {DormSection,DormResults,useDormInspections} from "./DormInspection";
import {DORM_STANDARD} from "@/domain/turnover-acceptance";
import type {DormInput} from "@/domain/dorm-inspection";
import {inspectionRoom,turnoverStandardFor} from "@/domain/turnover-room-standard";
import {missingInspectionChecks,acceptanceCriteriaFor} from "@/domain/private-room-inspection";
import type {TurnoverAcceptanceCriterionId} from "@/domain/turnover-acceptance";
import type {OperationalException,TaskInstance} from "@/domain/types";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {FrontDeskCleaningObstructions} from './FrontDeskCleaningObstructions';
import {FrontDeskRoomMoveReconciliation} from './FrontDeskRoomMoveReconciliation';
import {programPreflights,birthdayPreflights} from '@/domain/house-preflights';
import {useProgrammingChecks} from "@/lib/use-programming-checks";
import type {CalendarEvent,EventPlan} from "@/domain/tools";
import {deskCheckAnchor,nextMorningCheck} from "@/domain/handover-event-link";
import styles from "./FrontDeskCommand311.module.css";

type RoomMapStatus="READY"|"VACANT"|"OCCUPIED"|"DIRTY"|"TURNOVER_DUE"|"CLEANING"|"INSPECTION_DUE"|"AT_RISK"|"BLOCKED"|"UNKNOWN";
// Map geometry is below the core controls and must not enter their initial bundle.
const FrontDeskWorldGuestMap=dynamic(()=>import('./FrontDeskWorldGuestMap').then(module=>module.FrontDeskWorldGuestMap),{ssr:false});

const money=(value:number|null,currency:string)=>value===null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const exceptionSeverityRank:Record<OperationalException["severity"],number>={CRITICAL:4,HIGH:3,MEDIUM:2,LOW:1};
const normalizeChecks=(value:unknown)=>{if(!value||typeof value!=="object"||Array.isArray(value))return{};const out:Record<string,boolean>={};for(const [key,row] of Object.entries(value as Record<string,unknown>))out[key]=Boolean(row);return out};
const programmingChecklist=[["details","Know the time, location and guest promise"],["brief","Brief the Front Desk team before guests ask"],["owner","Confirm the activity / event owner and escalation contact"],["readiness","Confirm current readiness before promoting it to guests"],["guest-impact","Monitor guest impact and log any failed promise or issue"]] as const;
const weatherLabel=(code?:number)=>code===undefined?"Weather unavailable":code===0?"Clear":code<=3?"Partly cloudy":code<=48?"Fog":code<=57?"Drizzle":code<=67?"Rain":code<=82?"Rain showers":"Thunderstorms";

type DeskItems={items:CalendarEvent[];plans:EventPlan[]};
function MorningProgramming({items,plans}:DeskItems){
 const date=items[0].date;
 const checks=useProgrammingChecks(date);
 return <><h4>After midnight · {date} · {checks.status}</h4>
  <DeskProgramming items={items} plans={plans} checks={checks}/></>;
}

function DeskProgramming({items,plans,checks}:DeskItems&{checks:ReturnType<typeof useProgrammingChecks>}){
 const landed=useRef('');
 useEffect(()=>{
  if(checks.status!=='SYNCED'||typeof window==='undefined')return;
  const anchor=window.location?.hash?.slice(1);
  if(!anchor?.startsWith('desk-programme-')||landed.current===anchor||
    !items.some(item=>programmingChecklist.some(([key])=>deskCheckAnchor(item.id,key)===anchor)))return;
  const check=document.getElementById(anchor);
  if(check){landed.current=anchor;check.scrollIntoView({block:'center'});check.focus({preventScroll:true});}
 },[checks.status,items]);
 return <>{checks.message&&<p role="status">{checks.message}</p>}
  <div className="fd-program-list311">{items.map(item=>{
   const plan=plans.find(plan=>plan.eventId===item.id);
   return <div className="fd-program-card311" key={item.id}>
    <div className="fd-program-head311"><div><span>{item.type}</span><b>{item.title}</b><small>{item.start}–{item.end} · {item.location} · owner {item.owner}</small></div>
     <strong>{item.promise||plan?.guestPromise||"Guest promise not recorded"}</strong></div>
    <div className="fd-program-checks311">{programmingChecklist.map(([key,label])=>{
     const id=item.id+':'+key,checked=Boolean(checks.state[id]);
     return <button id={deskCheckAnchor(item.id,key)} type="button" className={checked?"done":""} disabled={checks.status!=="SYNCED"}
      onClick={()=>void checks.toggle(id)} key={key}><i>{checked?"✓":""}</i><span>{label}</span></button>;
    })}</div>
   </div>;
  })}</div></>;
}

export default function FrontDeskCommand311(){
 const inspectionNotes=useStaffNotePrompt("inspection");
 const defectDraft=useStaffDraft("inspection-defect-submissions");
 const {profile,user,verification}=useAccessSession();
 const trainingNow=useTurnoverTrainingClock();
 const trainingAt=new Date(trainingNow);
 const {state,transitionTask,verifyTask,rejectTask,addAudit,sync:houseSync}=useHouseRuntime();
 const {state:tools,sync:toolsSync,refreshToolsConfirmed}=useToolsRuntime();
 const birthdayDate=useBirthdayCalendarDate();
 const rawBirthdaySource=useFrontDeskBirthdaySource(birthdayDate);
 const [pms,setPms]=useState<(CloudbedsTodaySnapshot&{houseCondition?:HouseConditionSnapshot|null;sync?:{syncedAt:string;freshness?:string}})|null>(null);
 const conditionScope=JSON.stringify([user?clientSecurityIdentity(user,profile):null,state.operatingDate,verification==='AUTHENTICATED']);
 const activeConditionScope=useRef(conditionScope);activeConditionScope.current=conditionScope;
 const inspectionSource=useFrontDeskInspectionSource(state.operatingDate,conditionScope);
 const queue=inspectionSource.queue,queueError=inspectionSource.error;
 const refreshInspection=inspectionSource.refresh;
 const inspectionCurrent=Boolean(!queueError&&currentInspectionQueue(queue,state.operatingDate,trainingNow));
 // Retained rows preserve input and layout, never permission to inspect expired evidence.
 const inspectionAt=inspectionCurrent?trainingAt:new Date(Math.min(trainingNow,Date.parse(queue?.asOf||'')+300000));
 const [pastFlows,setPastFlows]=useState<{scope:string;flows:HistoricalFlows}|null>(null);
 const [pmsScope,setPmsScope]=useState<string|null>(null);
 const [mapClock,expireCondition]=useState(0);
 const mapAt=pms?.sync?.syncedAt;
 useEffect(()=>{const remaining=Date.parse(mapAt||'')+CONTROL_CONFIRMATION_MAX_MS+1-Date.now();if(!Number.isFinite(remaining)||remaining<=0)return;const timer=setTimeout(()=>expireCondition(n=>n+1),remaining);return()=>clearTimeout(timer)},[mapAt,conditionScope]);
 const rawBirthday=rawBirthdaySource.value??rawBirthdaySource.lastConfirmed;
 const projectedBirthday=rawBirthday&&pms?.property?.id==='8335835769864192'&&pms.date===birthdayDate&&pms.sync?.syncedAt?projectBirthdayPresence(rawBirthday,birthdayPresenceEvidence(pms,pms.sync.syncedAt)):rawBirthday;
 const birthdaySource=projectedBirthday?{...rawBirthdaySource,...birthdayView(projectedBirthday,birthdayDate,Date.now(),rawBirthdaySource.refreshFailed?'FAILED':'SUCCESS')}:rawBirthdaySource;
 const guestIntel=birthdaySource.value;
 const birthdayAssessment=assessBirthdaySource(birthdaySource.value??birthdaySource.lastConfirmed??null,birthdayDate,Date.now(),birthdaySource.refreshFailed);
 const todayBirthdayNames=(guestIntel??birthdaySource.lastConfirmed)?.birthdays.filter(g=>g.birthdayDate===birthdayDate).map(g=>g.guestName)??[];
 const tomorrowBirthdayNames=(guestIntel??birthdaySource.lastConfirmed)?.upcomingBirthdays.filter(g=>g.birthdayInDays===1).map(g=>g.guestName)??[];
 const todayBirthdayHistory=projectedBirthday?.birthdayHistory?.filter(h=>h.guest.birthdayDate===birthdayDate).flatMap(h=>h.guest.guestName?[{name:h.guest.guestName,reason:h.reason}]:[])??[];
 const [briefDate,setBriefDate]=useState<string|null>(null);
 const [weatherFailed,setWeatherFailed]=useState(false);
 const [weather,setWeather]=useState<TodayForecast|null>(null);
 const guestIntelError=birthdaySource.phase==="LOADING"||birthdaySource.phase==="CURRENT"||birthdaySource.phase==="INCOMPLETE"&&guestIntel||birthdaySource.phase==="LAST_CONFIRMED"&&!birthdaySource.refreshFailed?"":birthdaySource.message;
 const [pmsError,setPmsError]=useState("");
 const [reading,setReading]=useState(false),[pmsAttempted,setPmsAttempted]=useState(false);
 const retrySources=useRef<(()=>void)|null>(null);
 const [savingBed,setSavingBed]=useState<string|null>(null);
 const [bedAcceptance,setBedAcceptance]=useState<Record<string,TurnoverAcceptanceCriterionId[]>>({});
 const [expandedInspection,setExpandedInspection]=useState<string|null>(null);
 const operatorName=profile?.label||user?.displayName||"Front Desk";
 const sharedDate=queue?.date||state.operatingDate;
 // Context and its Brief always follow the canonical 07:00 operating-day projection.
 // A retained provider day must not silently choose a different publication.
 // One prompt retry after a transient queue failure, without replaying a write.
 useEffect(()=>{
  if(!queueError||inspectionSource.restricted)return;
  const timer=setTimeout(()=>{if(typeof document!=='undefined'&&document.visibilityState==='visible')void refreshInspection(true)},2500);
  return()=>clearTimeout(timer);
 },[!!queueError,inspectionSource.restricted,refreshInspection]);
 const contextDate=state.operatingDate;
 const contextPms=pmsScope===conditionScope&&pms?.date===contextDate?pms:null;
 const lastFlows=pastFlows?.scope===conditionScope&&pastFlows.flows.date===contextDate?pastFlows.flows:null;
 const contextQueue=queue?.date===contextDate?queue:null;
 const contextGuests=guestIntel?.date===birthdayDate?guestIntel:null;
 const {work:remoteWork,sync:workSync}=useCloudbedsWorkState(sharedDate);
 const inspectionAction=useFrontDeskInspectionAction(sharedDate,conditionScope);
 const work=useMemo(()=>mergeCloudbedsWorkRecords(remoteWork,inspectionAction.confirmed,{remoteRevision:workSync.revision,revisions:inspectionAction.revisions}),[remoteWork,inspectionAction.confirmed,inspectionAction.revisions,workSync.revision]);
 const completedInspections=useMemo(()=>{
  const authorized=verification==='AUTHENTICATED'&&profile&&hasPropertyAccess(profile,'8335835769864192');
  if(!authorized||workSync.status!=='SYNCED'||sharedDate!==state.operatingDate||sharedDate!==operatingDateFor(new Date(trainingNow))||inspectionSource.restricted)return null;
  return completedBedInspections(work,sharedDate,trainingNow);
 },[verification,profile,workSync.status,sharedDate,state.operatingDate,inspectionSource.restricted,work,trainingNow]);
 // A disconnected revision feed pauses releases. Keep only the last verified
 // count for this operator and day, never a count inferred from local drafts.
 const [savedCount,setSavedCount]=useState<{scope:string;count:number}|null>(null);
 useEffect(()=>{
  if(completedInspections!==null)setSavedCount({scope:conditionScope,count:completedInspections});
  else if(workSync.status!=='OFFLINE'||inspectionSource.restricted)setSavedCount(null);
 },[completedInspections,conditionScope,workSync.status,inspectionSource.restricted]);
 const previousCount=workSync.status==='OFFLINE'&&!inspectionSource.restricted&&savedCount?.scope===conditionScope&&sharedDate===state.operatingDate?savedCount.count:null;
 const feedbackRef=useRef<HTMLParagraphElement>(null);
 const draftBindings=useRef<Record<string,string>>({});
 const inspectionReady=inspectionCurrent&&workSync.status==='SYNCED';
 useFrontDeskMilestone('inspection',inspectionReady||Boolean(queueError)||inspectionSource.restricted||['OFFLINE','RESTRICTED'].includes(workSync.status));
 const inspectionLoading=!inspectionReady&&!queueError&&!inspectionSource.restricted&&(!queue||workSync.status==='LOADING');
 const inspectionLabel=inspectionReady?'CURRENT':inspectionSource.restricted?'ACCESS UNAVAILABLE':inspectionLoading?'LOADING':'UNCONFIRMED';

 useEffect(()=>{setBedAcceptance({});setExpandedInspection(null);},[conditionScope]);
 useEffect(()=>{if(inspectionAction.feedback&&['CONFIRMED','UNCONFIRMED','FAILED','RECORDED'].includes(inspectionAction.feedback.phase))feedbackRef.current?.focus();},[inspectionAction.feedback]);
 const deskChecks=useProgrammingChecks(state.operatingDate);
 const {state:eventChecks,status:eventCheckStatus}=deskChecks;

 useEffect(()=>{
  let active=true,readinessRequest=0,controller=new AbortController();
  const load=(force=false)=>{
   controller.abort();controller=new AbortController();setReading(true);const request=++readinessRequest;
   const queueRead=refreshInspection(force);
   const pmsRead=readFrontDeskSource<CloudbedsTodaySnapshot&{ok:boolean;error?:string;historicalFlows?:HistoricalFlows}>("/api/integrations/cloudbeds/today",controller.signal,force).then(r=>{const j=r.body;
    if(active&&request===readinessRequest&&activeConditionScope.current===conditionScope){
     setPastFlows(r.status===503&&j.historicalFlows?{scope:conditionScope,flows:j.historicalFlows}:null);
    }
    if(!r.ok||!j.ok)throw Object.assign(new Error(j.error||"Cloudbeds live house unavailable"),{status:r.status});return j as CloudbedsTodaySnapshot}).then(j=>{if(active&&request===readinessRequest&&activeConditionScope.current===conditionScope){setPms(j);setPmsScope(conditionScope);setPmsError("")}}).catch(e=>{if(active&&request===readinessRequest){if(e?.status===401||e?.status===403){setPms(null);setPmsScope(null);}setPmsError(e instanceof Error?e.message:"Cloudbeds live house unavailable")}});
   void Promise.allSettled([queueRead,pmsRead]).finally(()=>{if(active&&request===readinessRequest){setReading(false);setPmsAttempted(true)}});
  };
  const retry=()=>void load(true);retrySources.current=retry;
  void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;controller.abort();if(retrySources.current===retry)retrySources.current=null;window.clearInterval(timer)};
 },[state.operatingDate,conditionScope,refreshInspection]);

 useEffect(()=>{const c=new AbortController();fetch("https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,weather_code&hourly=precipitation_probability,precipitation&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1",{signal:c.signal}).then(r=>{if(!r.ok)throw new Error("weather");return r.json()}).then(value=>{setWeather(value);setWeatherFailed(false)}).catch(()=>{if(!c.signal.aborted)setWeatherFailed(true)});return()=>c.abort()},[]);

 const frontDeskTasks=useMemo(()=>state.tasks.filter(t=>t.scheduledDate===state.operatingDate&&t.function==="Front Desk").sort((a,b)=>a.dueAt.localeCompare(b.dueAt)),[state.tasks,state.operatingDate]);
 const shiftLink=useHandoverDestination('shift',houseSync?.status==='SYNCED',frontDeskTasks,
  task=>[state.operatingDate,task.id],()=>{},task=>document.getElementById('desk-task-'+task.id));
 const taskVerified=frontDeskTasks.filter(t=>t.status==="VERIFIED").length;
 const taskCompletion=frontDeskTasks.length?Math.round(taskVerified/frontDeskTasks.length*100):0;
 const {programming,morning}=useMemo(()=>{
  const programming:CalendarEvent[]=[],morning:CalendarEvent[]=[];
  for(const item of tools.calendarEvents){
   if(item.status!=="PUBLISHED"||item.briefArchive||item.recurrenceArchived||(item.type!=="ACTIVITY"&&item.type!=="EVENT"))continue;
   if(item.date===state.operatingDate)programming.push(item);
   else if(nextMorningCheck(state.operatingDate,item.date,item.start))morning.push(item);
  }
  const byTime=(a:CalendarEvent,b:CalendarEvent)=>a.start.localeCompare(b.start);
  return {programming:programming.sort(byTime),morning:morning.sort(byTime)};
 },[tools.calendarEvents,state.operatingDate]);
 const activeActivity=programming.find(item=>item.type==="ACTIVITY");const activeEvent=programming.find(item=>item.type==="EVENT");
 const guestExceptions=useMemo(()=>state.exceptions.filter(item=>item.kind==="GUEST"&&item.status!=="RESOLVED").sort((a,b)=>exceptionSeverityRank[b.severity]-exceptionSeverityRank[a.severity]),[state.exceptions]);
 const blockedUnitIDs=useMemo(()=>new Set([...openBedBlockUnitIds(state.guestCases,queue?roomMoveBlockContext(queue,work):undefined),...(queue?.physicalBlocks?.status==='CURRENT'?queue.physicalBlocks.unitIds:queue?.physicalBlocks?.status==='UNAVAILABLE'?queue.turnover.flatMap(item=>item.roomID?[item.roomID]:[]):[]),...(state.cleaningObstructions||[]).filter(row=>row.status==='OPEN').map(row=>row.unitId),...(queue?.turnover||[]).filter(item=>item.houseRoomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].some(hold=>state.rooms[item.houseRoomId!]===hold||state.roomControls[item.houseRoomId!]?.status===hold)).flatMap(item=>item.roomID?[item.roomID]:[])]),[state.guestCases,state.cleaningObstructions,state.rooms,state.roomControls,queue,work]);
 useEffect(()=>{
  if(!queue)return;
  const bindings=Object.fromEntries(queue.turnover.map(item=>[item.id,JSON.stringify([conditionScope,cloudbedsRequirementSourceRef(item),item.roomID,item.houseRoomId,turnoverStandardFor(item),item.reservationID,item.assignmentChangedAt,item.conditionCheckAfter,item.kind,item.readinessReason,item.roomOccupied,item.roomBlocked,item.workReleased,item.releaseState,item.departureReleaseTime,Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)),activeBlockingTurnoverDefects(tools.maintenanceTickets,item.id).map(ticket=>ticket.id).sort(),work[item.id]?.status,work[item.id]?.updatedAt])]));
  const previous=draftBindings.current;
  setBedAcceptance(current=>{const kept=Object.entries(current).filter(([id])=>bindings[id]&&(!previous[id]||previous[id]===bindings[id]));return kept.length===Object.keys(current).length?current:Object.fromEntries(kept)});
  draftBindings.current=bindings;
 },[queue,work,conditionScope,blockedUnitIDs,tools.maintenanceTickets]);
 const inspectionAuthority=Boolean(canVerifyTurnoverBed(state.role)&&inspectionReady&&verification==='AUTHENTICATED'&&profile&&hasPropertyAccess(profile,'8335835769864192'));
 const canVerifyBeds=Boolean(inspectionAuthority&&profile&&hasPermission(profile,'BED_READY_VERIFY'));
 // Checkboxes are local notes, never release authority. Submission still needs
 // fresh physical sources and unchanged turnover, access and hold checks.
 const canStageInspection=Boolean(queue&&!inspectionSource.restricted&&workSync.status!=='RESTRICTED'&&verification==='AUTHENTICATED'&&canVerifyTurnoverBed(state.role)&&profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'BED_READY_VERIFY'));
 const canRejectBeds=Boolean(inspectionAuthority&&profile&&hasPermission(profile,'BED_READY_REJECT'));
 const canReportDefects=Boolean(inspectionAuthority&&profile&&(hasPermission(profile,'BED_READY_REJECT')||hasPermission(profile,'MAINTENANCE_CREATE')));
 const progress=useMemo(()=>turnoverProgressStats(queue,work,blockedUnitIDs,trainingAt),[queue,work,blockedUnitIDs,trainingNow]);
 const progressUnconfirmed=(queue?.turnover||[]).some(item=>work[item.id]?.status==='VERIFIED'&&inspectionAction.feedbacks[item.id]&&!['CONFIRMED','RECORDED'].includes(inspectionAction.feedbacks[item.id].phase));
 const progressCurrent=inspectionReady&&!progress.unknown&&!progressUnconfirmed;
 const dorms=useDormInspections(operatingDateFor(trainingAt),conditionScope,canStageInspection||canRejectBeds,Math.floor(trainingNow/30000));
 const dormFor=(item:CloudbedsWorkItem)=>turnoverStandardFor(item)===DORM_STANDARD?dorms.forBed(inspectionRoom(item)!.id,item.id):undefined;
 const verificationBeds=useMemo(()=>verificationBedList(queue,work,blockedUnitIDs,inspectionAt,true),[queue,work,blockedUnitIDs,trainingNow,inspectionCurrent]);
 const roomBeds=dormRounds(verificationBeds);
 const disclosureId=(item:CloudbedsWorkItem)=>roomBeds.has(item.id)?inspectionRoom(item)!.id:item.id;
 const inspectionLink=useHandoverDestination('inspection',inspectionReady,verificationBeds,
  bed=>[sharedDate,cloudbedsRequirementSourceRef(bed)],bed=>setExpandedInspection(disclosureId(bed)),
  bed=>document.getElementById((roomBeds.has(bed.id)?'dorm-bed-':'inspection-')+bed.id)
   ??document.getElementById('inspection-preview-'+bed.id));
 const nextInspectionBed=(afterId:string)=>{
  const eligible=new Set(verificationBeds.filter(item=>item.id!==afterId).map(item=>item.id));
  const ordered=[...(queue?.turnover||[])].sort((a,b)=>a.dueAt.localeCompare(b.dueAt));
  const index=ordered.findIndex(item=>item.id===afterId);
  return ordered.slice(index+1).find(item=>eligible.has(item.id))||verificationBeds.find(item=>eligible.has(item.id));
 };
 const focusNextInspection=(afterId:string)=>{
  const next=nextInspectionBed(afterId);if(!next)return;
  setExpandedInspection(disclosureId(next));
  const focus=()=>{const element=document.getElementById('inspection-'+(roomBeds.get(next.id)?.[0].id??next.id));element?.focus({preventScroll:true});element?.scrollIntoView({block:'start'});};
  if(typeof requestAnimationFrame==='function')requestAnimationFrame(focus);else queueMicrotask(focus);
 };

 const todayLabel=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",month:"long",day:"numeric"}).format(new Date());
 const weatherText=weather?`${Math.round(weather.current?.temperature_2m??0)}°C · ${weatherLabel(weather.current?.weather_code)}`:"Weather unavailable";
 const weatherMeta=weather?`High ${Math.round(weather.daily?.temperature_2m_max?.[0]??0)}° · Low ${Math.round(weather.daily?.temperature_2m_min?.[0]??0)}° · rain ${weather.daily?.precipitation_probability_max?.[0]??0}%`:"CDMX weather feed";

 const mapAllowed=Boolean(profile&&verification==='AUTHENTICATED'&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'HOUSE_MAP_VIEW'));
 const physicalMapFallback=useMemo(()=>{
  const age=trainingNow-Date.parse(pms?.sync?.syncedAt||'');
  const scoped=Boolean(mapAllowed&&pmsScope===conditionScope&&pms?.property.id==='8335835769864192'&&age>=0&&age<=CONTROL_CONFIRMATION_MAX_MS);
  const sameRead=Boolean(inspectionReady&&queue&&pms&&queue.date===pms.date&&queue.asOf===pms.asOf&&queue.physicalBlocks?.status==='CURRENT');
  const passes=inspectedMoves(inspectionReady&&!queueError?queue?.inventoryMap:null,queue?.asOf??'',trainingNow);
  const holds=new Set([...openBedBlockUnitIds(state.guestCases.filter(row=>!inspectedMoveCase(row,passes)),sameRead&&queue?roomMoveBlockContext(queue,work):undefined),...(state.cleaningObstructions||[]).filter(row=>row.status==='OPEN').map(row=>row.unitId),...(queue?.physicalBlocks?.status==='CURRENT'?queue.physicalBlocks.unitIds.filter(id=>!passes.has(id)):[])]);
  const roomHolds=new Set(Object.entries(state.roomControls).filter(([,v])=>['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(v.status)).map(([id])=>id));
  for(const [id,status] of Object.entries(state.rooms))if(['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(status))roomHolds.add(id);
  const turnover=sameRead&&queue?queue.turnover:[];
  for(const item of turnover)if(item.roomID&&activeBlockingTurnoverDefects(tools.maintenanceTickets,item.id).length)holds.add(item.roomID);
  return buildHouseInventoryMap({today:scoped?pms:null,confirmedAt:scoped?pms?.sync?.syncedAt??null:null,
   current:scoped&&!pmsError&&pms?.sync?.freshness==='LIVE',workCurrent:sameRead&&workSync.status==='SYNCED',holds,holdsKnown:sameRead,roomHolds,
   training:sameRead?trainingContextForQueue(queue):null,governanceIssues:new Set(queue?.turnoverGovernance?.issues.map(issue=>issue.workId)),
   turnover,work:sameRead?work:{},requirementIds:new Map(),unconfirmed:new Set(),proofs:[],now:trainingNow});
 },[pms,pmsError,pmsScope,conditionScope,mapAllowed,mapClock,trainingNow,inspectionReady,queueError,workSync.status,state.roomControls,state.rooms,state.guestCases,state.cleaningObstructions,queue,work,tools.maintenanceTickets]);
 const displayedMap=preferredInventoryMap(queueError&&queue?.inventoryMap?{...queue.inventoryMap,current:false}:queue?.inventoryMap,physicalMapFallback,trainingNow);
 const deskReviews=mapAllowed&&inspectionReady&&!queue?.inventoryMapPending&&displayedMap.current&&inventoryMapCurrent(displayedMap,trainingNow)
  ?displayedMap.rooms.flatMap(room=>room.units.flatMap(unit=>{
    const reason=bedReviewReason(unit);
    if(!reason||verificationBeds.some(item=>item.roomID===unit.unitId))return [];
    const location='Room '+room.roomId.slice(5).padStart(2,'0')+(unit.bedNumber?' · Bed '+unit.bedNumber:'');
    return [{id:unit.unitId,location,reason}];
  })):[];
 const rooftopAreas=[{name:"Bar",terms:["bar","payment","payments"]},{name:"Terrace",terms:["terrace","rooftop","venue"]},{name:"Bathrooms",terms:["bathroom","bathrooms","house"]},{name:"Kitchen",terms:["kitchen"]}];
 const rooftopMap=rooftopAreas.map(area=>{const match=(s:string)=>area.terms.some(term=>s.toLowerCase().includes(term));const maintenance=tools.maintenanceTickets.filter(t=>!["VERIFIED","CLOSED"].includes(t.status)&&match(`${t.area} ${t.title} ${t.detail}`));const preflight=Object.entries(state.eventPreflight).filter(([id])=>match(id));let status:RoomMapStatus="UNKNOWN";if(maintenance.some(t=>t.severity==="CRITICAL")||preflight.some(([,v])=>v==="BLOCKER"))status="BLOCKED";else if(maintenance.some(t=>t.severity==="URGENT")||preflight.some(([,v])=>v==="AT_RISK"))status="AT_RISK";else if(preflight.length&&preflight.every(([,v])=>v==="READY"))status="READY";const note=maintenance[0]?.title||(preflight.length?"Event preflight":"No live area state");return{...area,status,note}});

 const actTask=(task:TaskInstance)=>{if(task.status==="OPEN")transitionTask(task.id,"IN_PROGRESS");else if(task.status==="IN_PROGRESS")transitionTask(task.id,"SUBMITTED");else if(task.status==="REJECTED")transitionTask(task.id,"IN_PROGRESS")};
 const toggleBedAcceptance=(workId:string,criterion:TurnoverAcceptanceCriterionId)=>setBedAcceptance(current=>{const values=current[workId]??[];const selected=values.includes(criterion);return{...current,[workId]:selected?values.filter(value=>value!==criterion):[...values,criterion]}});
 const canonicalBedAction=(item:CloudbedsWorkItem,action:"VERIFY"|"REJECT",reason?:string,acceptanceCriteria?:readonly TurnoverAcceptanceCriterionId[],dorm?:DormInput)=>inspectionAction.save(item.id,workTitle(item),action,reason,acceptanceCriteria,JSON.stringify([work[item.id]?.status,work[item.id]?.updatedAt]),cloudbedsRequirementSourceRef(item),()=>{retrySources.current?.();void dorms.refresh();},dorm);
 const verifyBed=async(item:CloudbedsWorkItem)=>{if(!canVerifyBeds||requiresIndependentInspector(work[item.id]??defaultCloudbedsWorkState(),user?.displayName))return;if(item.roomID&&blockedUnitIDs.has(item.roomID)){window.alert("This bed is blocked by an unresolved Front Desk bed-assignment discrepancy. Reconcile the physical bed with Cloudbeds before verification.");return}const acceptanceCriteria=bedAcceptance[item.id]??[];const standard=turnoverStandardFor(item);const missing=missingInspectionChecks(acceptanceCriteria,standard);if(missing.length){window.alert(`Complete the physical VERIFIED READY inspection first. Missing: ${missing.map(row=>row.label).join("; ")}.`);return}setSavingBed(item.id);try{const dorm=dormFor(item);
  if(dorm&&!dorm.ready)return;
  const saved=await canonicalBedAction(item,"VERIFY",undefined,acceptanceCriteria,dorm?.input);
  if(dorm)await dorms.refresh();
  if(!saved)return;setBedAcceptance(current=>{const next={...current};delete next[item.id];return next});addAudit("CLOUDBEDS_VERIFY",`${workTitle(item)} readiness VERIFIED READY · ${acceptanceCriteria.length}/${acceptanceCriteriaFor(standard).length} physical checks · verifier ${operatorName} · authority ${state.role} · source ${item.readinessReason||"DEPARTURE"} · reservation ${item.reservationID}`,operatorName)}catch(error){window.alert(error instanceof Error?error.message:"Could not verify bed ready.")}finally{setSavingBed(null)}};
 const rejectBedWithReason=async(item:CloudbedsWorkItem,reason:string,eventType="CLOUDBEDS_REJECT",dorm?:DormInput)=>{if(!canRejectBeds)return;if(item.roomID&&blockedUnitIDs.has(item.roomID))return;const cleanReason=reason.trim()||"Acceptance criterion not achieved";setSavingBed(item.id);try{const saved=await canonicalBedAction(item,"REJECT",cleanReason,undefined,dorm);
  if(dorm)await dorms.refresh();
  if(!saved)return;setBedAcceptance(current=>{const next={...current};delete next[item.id];return next});inspectionNotes.clear(sharedDate+":"+item.id+":reject");addAudit(eventType,`${workTitle(item)} readiness rejected by ${operatorName} · authority ${state.role} · source ${item.readinessReason||"DEPARTURE"} · ${cleanReason}`,operatorName)}catch(error){window.alert(error instanceof Error?error.message:"Could not reject submitted bed.")}finally{setSavingBed(null)}};
 const failDorm=async(item:CloudbedsWorkItem,dorm:DormInput)=>{
  const key=sharedDate+":"+item.id+":reject";
  const reason=await inspectionNotes.ask(key,"Fail this dorm and hold further bed releases until reinspection. What needs fixing?","");
  if(reason?.trim())await rejectBedWithReason(item,"Dorm failed · "+reason.trim(),"CLOUDBEDS_REJECT",dorm);
 };
 const rejectBed=async(item:CloudbedsWorkItem)=>{const reason=await inspectionNotes.ask(sharedDate+":"+item.id+":reject","Why is this bed not ready?","Acceptance criterion not achieved");if(reason===null)return;await rejectBedWithReason(item,reason)};
 const bedNotClean=async(item:CloudbedsWorkItem)=>{await rejectBedWithReason(item,"BED NOT CLEAN · cleaning / turnover acceptance failed","CLOUDBEDS_TURNOVER_FAILURE")};
 const [defectEditor,setDefectEditor]=useState<{item:CloudbedsWorkItem;key:string;impact:TurnoverDefectImpact;error?:string}|null>(null);
 const [ticketReceipt,setTicketReceipt]=useState<{key:string;id:string;impact:TurnoverDefectImpact;title:string}|null>(null);
 const ticketRef=useRef<HTMLParagraphElement>(null);
 const defectSaving=useRef(false);
 const [ticketNotice,setTicketNotice]=useState("");
 const [pendingBlock,setPendingBlock]=useState<Record<string,string>>({});
 const openReport=(node:HTMLDialogElement|null)=>{if(node?.isConnected&&!node.open)node.showModal()};
 useEffect(()=>{
  setPendingBlock(current=>{
   const resolved=Object.keys(current).filter(key=>tools.maintenanceTickets.some(t=>t.id===current[key]));
   if(!resolved.length)return current;
   const next={...current}; for(const key of resolved)delete next[key];return next;
  });
 },[tools.maintenanceTickets]);
 useEffect(()=>{if(ticketReceipt)ticketRef.current?.focus()},[ticketReceipt]);
 const defectKey=(item:CloudbedsWorkItem)=>JSON.stringify([conditionScope,sharedDate,cloudbedsRequirementSourceRef(item)]);
 const reportDefect=(item:CloudbedsWorkItem,impact:TurnoverDefectImpact)=>{
  if(canReportDefects&&!defectSaving.current){setTicketReceipt(null);setTicketNotice("");setDefectEditor({item,key:defectKey(item),impact})}
 };
 useEffect(()=>{setDefectEditor(null)},[conditionScope,sharedDate,inspectionSource.restricted,workSync.status==='RESTRICTED']);
 // The dialog belongs to the operator, not to a replaceable queue row.
 const roundState=useRef(new Map<string,RoundBed>());
 const roundActive=useRef(false);
 const [roundNotice,setRoundNotice]=useState('');
 const [savingRoom,setSavingRoom]=useState('');
 useEffect(()=>{setRoundNotice('');},[conditionScope,sharedDate]);
 useEffect(()=>()=>{roundState.current.clear();},[]);
 const describeBed=(item:CloudbedsWorkItem):RoundBed=>{
  const physical=work[item.id]??defaultCloudbedsWorkState();
  const blocked=Boolean(item.roomBlocked||item.roomID&&blockedUnitIDs.has(item.roomID));
  const maintenance=activeBlockingTurnoverDefects(tools.maintenanceTickets,item.id).length>0||!!pendingBlock[defectKey(item)];
  const restriction=blocked?'Blocked':!bedAwaitsInspection(item,physical,trainingContextForQueue(queue),inspectionAt,blocked)?(inspectionReady?'Sign-off opens at 13:00':'Readiness unconfirmed'):
    turnoverGovernanceIssue(queue,item)?'Review linkage':'';
  const hold=restriction||(requiresIndependentInspector(physical,user?.displayName)?'Another inspector required':maintenance?'Maintenance hold':'');
  const binding=JSON.stringify([conditionScope,sharedDate,item.id,item.roomID,item.houseRoomId,item.bedNumber,cloudbedsRequirementSourceRef(item),item.reservationID,item.assignmentChangedAt,item.conditionCheckAfter,item.readinessReason,item.departureReleaseTime,physical.status,physical.updatedAt]);
  return {item,hold,binding,canReport:!restriction,checking:inspectionAction.blocked(item.id)&&!savingRoom,rework:physical.status==='REJECTED'?physical.rejectionReason||'Needs rework':undefined};
 };
 const roundRows=new Map(verificationBeds.filter(b=>roomBeds.has(b.id)).map(b=>[b.id,describeBed(b)]));
 roundState.current=canVerifyBeds?roundRows:new Map();
 const verifyDorm=async(beds:RoundBed[],checks:TurnoverAcceptanceCriterionId[],shared:ReturnType<typeof dorms.forBed>)=>{
  if(!canVerifyBeds||roundActive.current||inspectionAction.busy()||savingBed||!shared.ready||missingInspectionChecks(checks,DORM_STANDARD).length)return;
  const room=shared.input.room,title='Dorm '+room.slice(5);
  const security=getClientSecuritySnapshot();
  roundActive.current=true;setSavingRoom(room);setSavingBed(room);
  // A House audit write between beds can invalidate our own next source assertion.
  // The server still records each bed's independent verification event.
  const verified:string[]=[];
  try{
   const result=await saveDormRound(beds,shared.input,{
    current:bed=>{
     const live=roundState.current.get(bed.item.id);
     return isClientSecurityCurrent(security)&&live?.binding===bed.binding&&!live.hold&&!inspectionAction.blocked(bed.item.id);
    },
    verify:async({item},input)=>{
     setRoundNotice(title+' · Saving bed '+item.bedNumber+' · '+verified.length+' of '+beds.length+' confirmed');
     const ok=await canonicalBedAction(item,'VERIFY',undefined,checks,input);
     if(ok)verified.push(workTitle(item)+' · '+(item.readinessReason||'DEPARTURE')+' · reservation '+item.reservationID);
     return ok;
    },
    readRoom:dorms.refresh
   });
   if(isClientSecurityCurrent(security)){
    if(verified.length)addAudit('CLOUDBEDS_VERIFY',title+' · VERIFIED READY · '+checks.length+'/28 physical checks per bed · verifier '+operatorName+' · authority '+state.role+' · '+verified.join(' / '),operatorName);
    setRoundNotice([title,result.confirmed.length?'Verified ready · '+result.confirmed.join(', '):'',result.pending.length?'Not confirmed · '+result.pending.join(', '):'',result.reason].filter(Boolean).join(' · '));
    if(result.reason)void dorms.refresh();
   }
  }finally{roundActive.current=false;setSavingRoom('');setSavingBed(null);}
 };
 const bedIssueActions=({item,hold,canReport,rework}:RoundBed,rechecking:boolean)=>{
  const disabled=savingBed!==null||inspectionAction.busy()||inspectionAction.blocked(item.id)||!canReport;
  const dirty=!rechecking&&Boolean(rework?.startsWith('BED NOT CLEAN'));
  return <>
   {tools.maintenanceTickets.filter(t=>t.sourceWorkId===item.id&&!['VERIFIED','CLOSED'].includes(t.status)).map(ticket=><a key={ticket.id} href={'/tools/maintenance#repair-'+encodeURIComponent(ticket.id)} target="_blank" rel="noopener noreferrer">Maintenance #{ticket.id.slice(-8)} · {maintenanceStage(ticket)}</a>)}
   <button className="btn" disabled={disabled||!canRejectBeds||dirty} onClick={()=>void bedNotClean(item)}>{dirty?"Bed not clean · recorded":"Bed not clean"}</button>
   <button className="btn" disabled={disabled||!canRejectBeds} onClick={()=>void rejectBed(item)}>Fail inspection</button>
   <button className="btn" disabled={disabled||!!hold||!canReportDefects} onClick={()=>reportDefect(item,'NON_BLOCKING')}>Report maintenance · Room usable</button>
   <button className="btn" disabled={disabled||!!hold||!canReportDefects} onClick={()=>reportDefect(item,'BLOCKING')}>Report maintenance · Room unavailable</button>
  </>;
 };
 const defectForm=()=>{
  if(!defectEditor||defectEditor.key!==defectKey(defectEditor.item)||inspectionSource.restricted||workSync.status==='RESTRICTED')return null;
  const item=defectEditor.item;
  const live=verificationBeds.find(row=>row.id===item.id&&row.roomID===item.roomID&&defectKey(row)===defectEditor.key);
  const blocked=Boolean(live?.roomBlocked||live?.roomID&&blockedUnitIDs.has(live.roomID));
  const disabled=!live||!canReportDefects||blocked||!!turnoverGovernanceIssue(queue,live)||inspectionAction.blocked(item.id)||inspectionAction.busy()||
   !bedAwaitsInspection(live,work[live.id]??defaultCloudbedsWorkState(),trainingContextForQueue(queue),inspectionAt,blocked);
  const {impact,key}=defectEditor, blocking=impact==="BLOCKING";
  const choices:[TurnoverDefectClass,string][]=blocking?
   [["OTHER_BLOCKING","Other issue preventing use"],["SAFETY","Safety"],["SECURITY","Security"],["SANITATION","Sanitation"],["ELECTRICAL","Electrical"],["SIGNIFICANT_LEAK","Significant leak"],["ESSENTIAL_FUNCTION","Essential function"]]:
   [["COSMETIC","Cosmetic"],["OTHER_NON_BLOCKING","Other non-blocking issue"]];
  const group=sharedDate+":"+cloudbedsRequirementSourceRef(item)+":"+impact;
  const problemClass=choices.find(([id])=>id===defectDraft.fields[group+"class"])?.[0]??choices[0][0];
  const detail=defectDraft.fields[group+"detail"]||"";
  const submit=async()=>{
   if(disabled||savingBed||defectSaving.current||detail.trim().length<4)return;
   defectSaving.current=true;
   setDefectEditor({item,key,impact});
   setSavingBed(item.id);
   try{
    const response=await fetch("/api/housekeeping/defect",{method:"POST",headers:{"content-type":"application/json"},
     body:JSON.stringify({date:sharedDate,workId:item.id,expectedSourceRef:cloudbedsRequirementSourceRef(item),impact,problemClass,detail,
      requestId:staffSubmissionId(defectDraft,JSON.stringify([group,problemClass,detail]),group)})});
    const body=await response.json().catch(()=>null);
    if(activeConditionScope.current!==conditionScope)return;
    if(!response.ok||!body?.ok||!body.ticket?.id||body.ticket.sourceWorkId!==item.id||body.ticket.defectImpact!==impact)throw new Error(body?.error||"Ticket not confirmed. Check Tools → Maintenance before retrying.");
    if(impact==="BLOCKING")setPendingBlock(previous=>({...previous,[key]:body.ticket.id}));
    setTicketReceipt({key:conditionScope,id:body.ticket.id,impact,title:workTitle(item)});
    setTicketNotice(body.warning||"");
    void refreshToolsConfirmed().catch(()=>{if(activeConditionScope.current===conditionScope)setTicketNotice(current=>current+" Refresh to see the latest maintenance status.")});
    setDefectEditor(null);
    defectDraft.forget(["submissionId","submissionIntent","class","detail"].map(field=>group+field));
    inspectionNotes.clear(group);
    addAudit("TURNOVER_DEFECT",workTitle(item)+" · "+impact.replaceAll("_"," ")+" · "+problemClass.replaceAll("_"," ")+" · Maintenance "+body.ticket.id,operatorName);
    }catch(error){
    if(activeConditionScope.current===conditionScope)setDefectEditor({item,key,impact,error:error instanceof Error&&error.name!=="TypeError"?error.message:"Save unconfirmed. Check Maintenance before retrying. Your draft is retained."});
   }finally{defectSaving.current=false;setSavingBed(null)}
  };
  const cancel=()=>{if(!defectSaving.current)setDefectEditor(null)};
  return <dialog ref={openReport} className={styles.repairDialog} aria-label={"Report maintenance for "+workTitle(item)} onCancel={event=>{event.preventDefault();cancel()}}>
   <form aria-label="Report maintenance" style={{display:"grid",gap:10,marginTop:12}} onSubmit={event=>{event.preventDefault();void submit()}}>
   <strong>{workTitle(item)} · {blocking?"Room unavailable":"Room usable"}</strong>
   <small>Enter the issue and save to send it to Maintenance.</small>
   <label>Issue type<select style={{width:"100%",minHeight:44}} disabled={savingBed!==null} value={problemClass} onChange={event=>defectDraft.change(group+"class",event.target.value)}>
    {choices.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <label>What needs repair?<textarea style={{width:"100%",minHeight:80}} disabled={savingBed!==null} value={detail} onChange={event=>defectDraft.change(group+"detail",event.target.value)} placeholder="Describe the issue and its location" required/></label>
   {detail.trim().length<4&&<small>Enter at least 4 characters to save.</small>}
   {disabled&&<span role="alert">Saving paused. Check the current inspection status. Your draft is retained.</span>}
   <small>{blocking?"Blocks readiness until repaired and reinspected.":"You can finish the inspection if the room is safe, clean and usable."}</small>
   {defectDraft.error&&<span role="alert">{defectDraft.error}</span>}
   {defectEditor.error&&<span role="alert">{defectEditor.error}</span>}
   <div><button className="btn primary" type="submit" disabled={savingBed!==null||disabled||detail.trim().length<4}>{savingBed===item.id?"Saving ticket…":"Save maintenance ticket"}</button>{" "}
   <button className="btn" type="button" disabled={savingBed!==null} onClick={cancel}>Cancel</button></div>
  </form></dialog>;
 };


 const calendarPreflights=profile&&hasPermission(profile,'EVENTS_VIEW')?programPreflights(programming.map(e=>({...e,readiness:state.eventPreflight[e.id]})),eventCheckStatus==='SYNCED'&&toolsSync?.status==='SYNCED'?eventChecks:null):[];
 const pmsSource={state:pmsError?(pms?"LAST_CONFIRMED" as const:"UNAVAILABLE" as const):pms?"CURRENT" as const:"UNAVAILABLE" as const,value:pms,lastConfirmedValue:pms,lastConfirmedAt:pms?.sync?.syncedAt||null,lastAttemptAt:null,latestAttempt:pmsError?"FAILED" as const:pms?"SUCCESS" as const:pmsAttempted?"FAILED" as const:null,error:pmsError,loading:reading,refresh:()=>retrySources.current?.()};
 const readinessSource={...pmsSource,value:queue,lastConfirmedValue:queue,lastConfirmedAt:null,latestAttempt:queueError?"FAILED" as const:queue?"SUCCESS" as const:null,error:queueError};
 return <div className="page frontdesk311">{inspectionNotes.element}
  {(shiftLink||inspectionLink)&&<p role="status" className="policy">{shiftLink||inspectionLink}</p>}
  <div className={`pagehead ${styles.pageHeader}`}><div><div className="eyebrow">Front Desk · live operating command</div><h1>Front Desk</h1></div><div className={todayStyles.headerActions}><GuestScreeningLink place="desk"/>{profile?.frontDeskOnly&&profile.deskPersonalHandover&&<a className="btn" href="/app?handover=personal">Your handover</a>}<FrontDeskPendingBalances operatingDate={state.operatingDate}/><div className={styles.sourceStatus}>current bed actions → guest follow-ups → House context<br/>{state.operatingDate} · Saved bed work · {workSync.status} · Inspection · {inspectionLabel}</div></div></div>
  {briefDate&&<DailyBriefNarrative mode="modal" audience="front-desk" date={briefDate} onClose={()=>setBriefDate(null)}/>}
  <div className={`fd-grid311 ${styles.commandGrid} ${profile&&hasPermission(profile,"HOUSE_STATE_VIEW")?'':todayStyles.partialHeader}`}>
   <FrontDeskSavedHouseContext key={conditionScope} scope={conditionScope} preflights={{
    operatingDate:state.operatingDate,calendarDate:birthdayDate,
    items:[
     ...calendarPreflights,
     ...(profile&&hasPermission(profile,'GUEST_VIEW')&&hasPermission(profile,'GUEST_MOMENTS_VIEW')?birthdayPreflights(projectedBirthday?.bookedBirthdays,birthdayDate,birthdaySource.refreshFailed||projectedBirthday?.dobSync?.status==='FAILED'):[])
    ],partial:toolsSync?.status!=='SYNCED'||eventCheckStatus==='UNAVAILABLE'||(!projectedBirthday?.bookedBirthdays&&!birthdayAssessment.verifiedEmptyToday)
   }}>
   <TodayContextPanel birthdayVerification={projectedBirthday?.birthdayVerification} compactBirthday bookedBirthdays={projectedBirthday?.bookedBirthdays} bookedBirthdayFailed={birthdaySource.refreshFailed} birthdayNames={todayBirthdayNames} birthdayTomorrowNames={tomorrowBirthdayNames} birthdayNamesRetained={birthdaySource.phase==='EXPIRED'||birthdaySource.phase==='LAST_CONFIRMED'} birthdayHistory={todayBirthdayHistory} birthdayPhase={birthdaySource.phase} className={todayStyles.context} operatingDate={contextDate} dateLabelBasis="operating" birthdayCalendarDate={birthdayDate} birthdayAssessment={birthdayAssessment} frontDeskBirthdayCoverage={render=><FrontDeskDobCoverage compact source={birthdaySource} calendarDate={birthdayDate} render={render}/>} birthdayEvidenceMessage={birthdaySource.phase==="INCOMPLETE"?birthdaySource.message:undefined} pms={contextPms} pmsFailed={Boolean(pmsError)||Boolean(pms&&!contextPms)} weather={weather} weatherFailed={weatherFailed} guestIntel={contextGuests} guestIntelFailed={Boolean(guestIntelError)||Boolean(guestIntel&&!contextGuests)} workQueue={contextQueue} workQueueAttempted={Boolean(queueError)||Boolean(queue&&!contextQueue)} workState={work} blockedUnitIDs={blockedUnitIDs} onOpenBrief={profile&&hasPermission(profile,"DAILY_BRIEFING")?()=>setBriefDate(contextDate):undefined} frontDeskFlows={lastFlows??contextPms?.counts??null} flowAsOf={lastFlows?.asOf??contextPms?.asOf}/>
   {toolsSync?.status==='LOADING'?<LoadingCard label="House programming" className={todayStyles.programming}/>:<HouseProgrammingPanel preflights={eventCheckStatus==='SYNCED'&&toolsSync?.status==='SYNCED'?calendarPreflights:undefined} className={todayStyles.programming} tools={tools} operatingDate={contextDate} eventPreflight={state.eventPreflight} calendarAccess={Boolean(profile&&hasPermission(profile,"TOOLS_CALENDAR"))} eventsAccess={Boolean(profile&&!profile.frontDeskOnly&&hasPermission(profile,"EVENTS_VIEW"))}><TomorrowLookAhead birthdayEntriesShownElsewhere={Boolean(projectedBirthday?.bookedBirthdays)} tools={tools} baseDate={contextDate} birthdayBaseDate={birthdayDate} birthdayIncomplete={birthdaySource.phase==="INCOMPLETE"} birthdayExpired={birthdaySource.phase==="EXPIRED"} lastConfirmedBirthdays={birthdayAssessment.lastConfirmed?.tomorrow??null} guestIntel={contextGuests} guestFailed={Boolean(guestIntelError)||Boolean(guestIntel&&!contextGuests)}/></HouseProgrammingPanel>}
   <SourceFeedback source={pmsSource} label="Live house context"/>

   {verification==='AUTHENTICATED'&&profile&&hasPermission(profile,'FRONT_DESK_VIEW')&&<FrontDeskAnnouncement key={conditionScope}/>}
   </FrontDeskSavedHouseContext>
   <FrontDeskHouseTeam date={birthdayDate}/>
   <FrontDeskExceptionControls311 mode="actions" capture={<div className={styles.guestAction}><GuestIssueCapture311 compact/></div>}>
    <FrontDeskRoomMoveReconciliation queue={inspectionCurrent?queue:null} work={work} workRevision={workSync.revision}/>
    <a className="fd-link311" href="/operations/guest-care">Open Guest Care →</a>
   </FrontDeskExceptionControls311>
   <FrontDeskWorldGuestMap section={birthdaySource.countries}/>
   {mapAllowed&&queue?.inventoryMapPending&&<LoadingCard label="House map" className={styles.mapCard}/>}
   {mapAllowed&&!queue?.inventoryMapPending&&<section className={`card ${styles.mapCard}`}><div className="cardhead"><h3>House map</h3><span>Physical inventory · exact-unit evidence</span></div><HouseInventoryMap canInspect={canVerifyBeds} key={conditionScope} map={displayedMap} now={trainingNow} rooftop={rooftopMap}/></section>}
   <TurnoverSheetCard key={conditionScope} date={state.operatingDate} now={trainingNow} enabled={verification==='AUTHENTICATED'&&workSync.status!=='LOADING'} refreshKey={JSON.stringify([workSync.revision,Math.floor(trainingNow/60000)])}/>
   <section className={`card fd-verification311 ${styles.verificationCard}`}><div className="cardhead"><h3>Beds awaiting verification</h3><span>{inspectionReady?verificationBeds.length:inspectionLabel} FOR INSPECTION · {!inspectionReady?inspectionLoading?"READING SOURCE":"ACTIONS PAUSED":canVerifyBeds?`${state.role.toUpperCase()} AUTHORIZED`:canRejectBeds?"FAILURE REPORTING AUTHORIZED":"VIEW ONLY"}</span></div><DormResults key={"dorm:"+conditionScope+operatingDateFor(trainingAt)} rooms={dorms.rooms} refresh={dorms.refresh} canPass={canVerifyBeds} canFail={canRejectBeds}/>{deskReviews.length>0&&<div className={styles.inspectionDisclosure} role="group" aria-label="Entry restrictions">
    <strong>Entry restrictions · Do not enter ({deskReviews.length})</strong>
    {deskReviews.map(row=><p key={row.id}>{row.location} · {row.reason}</p>)}
    <small>Confirm clearance in Cloudbeds and House OS before inspection.</small>
   </div>}<TurnoverTrainingNotice policy={queue?.turnoverTraining} onConfirmedChange={()=>retrySources.current?.()}/><p className="policy">Use one checklist per dorm. Physically inspect every included bed. Flag a bed that needs rework before verifying the others. Each bed must pass separately.</p>{!inspectionReady&&<p role={inspectionLoading?"status":"alert"} className="policy">{inspectionLoading?"Reading the current inspection queue; unknown is not zero.":inspectionSource.restricted?'Inspection access unavailable.':'Inspection availability is unconfirmed.'} {queue?'Last confirmed beds and checklist input are retained below; saving is paused. Local checks can continue under unchanged access; they do not mark a bed Ready.':'Reading the current readiness queue; unknown is not zero.'} {queueError}</p>}{ticketReceipt?.key===conditionScope&&canReportDefects&&<p role="status" tabIndex={-1} ref={ticketRef} className={styles.inspectionFeedback}>
   <strong>{ticketReceipt.title} · Ticket saved</strong>{" · "}
   <a href={"/tools/maintenance#repair-"+encodeURIComponent(ticketReceipt.id)} target="_blank" rel="noopener noreferrer">Open ticket #{ticketReceipt.id.slice(-8)}</a>
   {ticketNotice&&<span role="alert"> {ticketNotice}</span>}{" · Tools → Maintenance · "}{ticketReceipt.impact==="BLOCKING"?"Repair and reinspect before release.":"Finish the inspection if the room is safe, clean and usable."}
  </p>}{roundNotice&&<p role="status" className={styles.inspectionFeedback}>{roundNotice}</p>}{Object.values(inspectionAction.feedbacks).filter(feedback=>feedback.id===inspectionAction.feedback?.id||['SAVING','CHECKING','UNCONFIRMED'].includes(feedback.phase)).map(feedback=><p key={feedback.id} ref={feedback.id===inspectionAction.feedback?.id?feedbackRef:undefined} tabIndex={-1} role="status" data-testid="inspection-save-feedback" className={`${styles.inspectionFeedback} policy`}><strong>{feedback.title}</strong> · {feedback.message} {feedback.phase==='UNCONFIRMED'&&<button className="btn" onClick={()=>void inspectionAction.check(feedback.id)}>Check saved inspection</button>}{feedback.phase==='CONFIRMED'&&nextInspectionBed(feedback.id)&&<button className="btn" onClick={()=>focusNextInspection(feedback.id)}>Next bed</button>}</p>)} <div className={`fd-work-list311 ${styles.inspectionList}`} role="region" aria-label="Beds awaiting physical inspection" tabIndex={0}>{verificationBeds.map(item=>{
   const round=roomBeds.get(item.id);
   if(round){
    if(item!==round[0])return null;
    const room=disclosureId(item),shared=dorms.forBed(room,room);
    const expanded=(expandedInspection??disclosureId(verificationBeds[0]))===room;
    const busy=savingBed!==null||inspectionAction.busy()||!!defectEditor;
    return <DormRound key={conditionScope+sharedDate+room} beds={round.map(b=>roundRows.get(b.id)!)} shared={shared}
     expanded={expanded} open={open=>setExpandedInspection(prev=>open?room:prev===room||prev===null&&expanded?'':prev)}
     canStage={canStageInspection} canVerify={canVerifyBeds} busy={busy} saving={savingRoom===room}
     issueActions={bedIssueActions} failRoom={canRejectBeds?bed=>void failDorm(bed.item,shared.input):undefined}
     submit={(beds,checks)=>verifyDorm(beds,checks,shared)}/>;
   }
   const s=work[item.id]??defaultCloudbedsWorkState();
   const independent=requiresIndependentInspector(s,user?.displayName);
   const condition=item.readinessReason==="PRIOR_RELEASE";
   const notice=s.status==="REJECTED"
    ? <strong className={styles.inspectionFailure}>Needs rework · {s.rejectionReason||"Failed inspection"}. Correct the issue and reinspect.</strong>
    : independent?<strong className={styles.inspectionNotice}>Another inspector required · You started or submitted this work. Ask another authorized inspector to check this bed.</strong>:null;
   const risk=workRisk(item,s.status);const wrongBedBlocked=Boolean(item.roomBlocked||item.roomID&&blockedUnitIDs.has(item.roomID));if(!bedAwaitsInspection(item,s,trainingContextForQueue(queue),inspectionAt,wrongBedBlocked))return <div key={item.id} id={"inspection-preview-"+item.id} tabIndex={-1} style={{padding:'12px 4px',fontSize:13,lineHeight:1.4}} className={styles.inspectionDisclosure} data-testid={"inspection-summary-"+item.id}><b>{workTitle(item)}</b> · {inspectionReady?(condition?"Check condition · sign-off opens at 13:00":"Sign-off opens at 13:00"):"Readiness unconfirmed"}{notice}</div>;const maintenanceBlockers=activeBlockingTurnoverDefects(tools.maintenanceTickets,item.id);const pendingId=pendingBlock[defectKey(item)];const maintenanceBlocked=maintenanceBlockers.length>0||!!pendingId;const tickets=tools.maintenanceTickets.filter(t=>t.sourceWorkId===item.id&&!["VERIFIED","CLOSED"].includes(t.status));const linkageIssue=turnoverGovernanceIssue(queue,item);const trainingLabel=trainingTurnoverLabel(item,s,trainingContextForQueue(queue),trainingAt,wrongBedBlocked);const reporting=defectEditor?.key===defectKey(item)&&canReportDefects;const blocked=independent||reporting||wrongBedBlocked||maintenanceBlocked||Boolean(linkageIssue)||!inspectionReady||inspectionAction.blocked(item.id);const localBlocked=independent||wrongBedBlocked||maintenanceBlocked||Boolean(linkageIssue)||!canStageInspection||inspectionAction.blocked(item.id);const phase=inspectionAction.feedbacks[item.id]?.phase;const pendingLabel=phase==='SAVING'?'Saving inspection…':phase==='CHECKING'?'Checking saved inspection…':phase==='UNCONFIRMED'?'Save unconfirmed · check original inspection':null;const failedSave=phase==='FAILED'?inspectionAction.feedbacks[item.id]?.message:undefined;const dorm=dormFor(item);const accepted=bedAcceptance[item.id]??[];const standard=turnoverStandardFor(item);const missing=missingInspectionChecks(accepted,standard);const expanded=(expandedInspection??verificationBeds[0]?.id)===item.id;return <details key={item.id} className={styles.inspectionDisclosure} open={expanded} onToggle={event=>{if(event.target&&event.target!==event.currentTarget)return;const open=event.currentTarget.open;setExpandedInspection(previous=>open?item.id:previous===item.id||previous===null&&verificationBeds[0]?.id===item.id?"":previous)}}><summary data-testid={"inspection-summary-"+item.id}><b>{workTitle(item)}</b><span>{pendingLabel||(!inspectionReady?"Readiness unconfirmed · checks retained, save paused":reporting?"Reporting maintenance":wrongBedBlocked||maintenanceBlocked||linkageIssue?"Blocked · review exception":condition?"Check condition":notice?"Inspection":"Awaiting inspection")} · {accepted.length}/{acceptanceCriteriaFor(standard).length} checks</span>{notice}</summary>{expanded&&<div className={`fd-work-row311 ${styles.verificationRow}`} id={"inspection-"+item.id} tabIndex={-1}><div><p>{workLocation(item)} · {item.nextGuest?`next ${item.nextGuest} · `:""}{item.dueAt}</p><small>{linkageIssue?"READINESS UNKNOWN · GOVERNED LINKAGE REQUIRED":wrongBedBlocked?"BLOCKED · WRONG-BED RECONCILIATION REQUIRED":maintenanceBlocked?`BLOCKED · MAINTENANCE · ${maintenanceBlockers.map(ticket=>ticket.title).join(" · ")||"Ticket saved · refresh to check status"}`:`${s.status==="REJECTED"?"NEEDS REWORK · ":trainingLabel==="AWAITING_INSPECTION"?"AWAITING INSPECTION · ":""}${item.readinessReason?.replaceAll("_"," ")||"DEPARTURE"} · ${risk.replaceAll("_"," ")} · ${item.priority.replaceAll("_"," ")}`}</small>{tickets.map(ticket=><p key={ticket.id}><a href={"/tools/maintenance#repair-"+encodeURIComponent(ticket.id)} target="_blank" rel="noopener noreferrer">Maintenance #{ticket.id.slice(-8)} · {maintenanceStage(ticket)}</a></p>)}<TurnoverAcceptanceChecklist workId={item.id} standard={standard} accepted={accepted} disabled={!canStageInspection||localBlocked||savingBed===item.id} onCheck={toggleBedAcceptance}/>
    {dorm&&<DormSection bed={dorm} disabled={localBlocked||savingBed===item.id}
     onFail={canRejectBeds&&!blocked&&savingBed===null&&!inspectionAction.busy()?()=>void failDorm(item,dorm.input):undefined}/>}</div><div className="fd-row-actions311"><button className="btn" disabled={savingBed!==null||inspectionAction.busy()||!canReportDefects||wrongBedBlocked||Boolean(linkageIssue)||inspectionAction.blocked(item.id)} onClick={()=>void reportDefect(item,"NON_BLOCKING")}>Report maintenance · Room usable</button><button className="btn" disabled={savingBed!==null||inspectionAction.busy()||!canReportDefects||wrongBedBlocked||Boolean(linkageIssue)||inspectionAction.blocked(item.id)} onClick={()=>void reportDefect(item,"BLOCKING")}>Report maintenance · Room unavailable</button><button className="btn" disabled={savingBed!==null||inspectionAction.busy()||!canRejectBeds||wrongBedBlocked||Boolean(linkageIssue)||inspectionAction.blocked(item.id)} onClick={()=>void bedNotClean(item)}>Bed not clean</button><button className="btn" disabled={savingBed!==null||inspectionAction.busy()||!canRejectBeds||wrongBedBlocked||Boolean(linkageIssue)||inspectionAction.blocked(item.id)} onClick={()=>void rejectBed(item)}>Fail inspection</button><div className={styles.verificationSubmit}>{failedSave&&<span role="alert">Inspection not saved · {failedSave}</span>}<small role="status" data-testid={`turnover-check-count-${item.id}`}>{accepted.length}/{acceptanceCriteriaFor(standard).length} physical acceptance checks complete{missing.length?` · ${missing.length} remaining`:dorm&&!dorm.ready?" · dorm inspection required":inspectionReady?failedSave?" · checks retained":" · ready for current release checks":" · local checks retained; fresh readiness required before saving"}</small><button data-testid={`turnover-verify-${item.id}`} className="btn primary" disabled={savingBed!==null||inspectionAction.busy()||!canVerifyBeds||blocked||missing.length>0||!!dorm&&!dorm.ready} onClick={()=>void verifyBed(item)}>{savingBed===item.id?(phase==='CHECKING'?"Checking…":"Saving…"):!inspectionReady?"Readiness unconfirmed":reporting?"Save or cancel ticket":independent?"Another inspector required":blocked?"Blocked":"Verify ready"}</button></div></div></div>}</details>})}{!verificationBeds.length&&<p className="fd-empty311">{!inspectionReady?inspectionLoading?"Reading the inspection queue. No empty result is inferred.":"Inspection queue unavailable. No empty result is inferred.":"No eligible beds are currently awaiting inspection."}</p>}</div></section>


   {defectForm()}
   <SourceFeedback source={readinessSource} label="Bed readiness"/>

   <TurnoverGovernanceNotice queue={queue} current={inspectionCurrent}/>
   <section className="card turnover-progress311 turnover-progress-compact311 fd-turnover311" aria-label="Today's bed inspections"><InspectionDaySummary pending={workSync.status==='LOADING'&&!inspectionSource.restricted} now={trainingNow} date={state.operatingDate} summary={{date:state.operatingDate,completed:{state:completedInspections!==null?'CURRENT':previousCount!==null?'LAST_CONFIRMED':'UNAVAILABLE',data:completedInspections??previousCount,asOf:workSync.updatedAt??null,source:'Complete saved bed inspections'},awaiting:{state:progressCurrent?'CURRENT':'UNAVAILABLE',data:progressCurrent?verificationBeds.length:null,asOf:queue?.asOf??null,source:'Current eligible inspection queue'}}} testId="inspection-day-summary"/>{queueError&&<p className="policy" role="alert">Current inspection queue is unconfirmed. {queueError}</p>}</section>

   <FrontDeskExceptionControls311/>

   <BirthdayPlanningPanel compactEvidence calendarDate={birthdayDate} data={guestIntel??birthdaySource.lastConfirmed??null} phase={birthdaySource.phase} message={birthdaySource.message}/>


   <section className="card fd-checklist311"><div className="cardhead"><h3>Front Desk checklist</h3><span>{taskVerified}/{frontDeskTasks.length} VERIFIED</span></div><div className="fd-mini-progress311"><i style={{width:`${taskCompletion}%`}}/></div><div className="fd-task-list311">{frontDeskTasks.map(task=><div id={'desk-task-'+task.id} tabIndex={-1} className={`fd-task-row311 ${task.status.toLowerCase()}`} key={task.id}><button className="fd-check311" disabled={task.status==="SUBMITTED"||task.status==="VERIFIED"} onClick={()=>actTask(task)}>{task.status==="VERIFIED"?"✓":task.status==="SUBMITTED"?"↗":task.status==="IN_PROGRESS"?"→":task.status==="REJECTED"?"!":""}</button><div><b>{task.dueAt} · {task.title}</b><p>{task.desiredOutcome}</p><small>{task.owner} · {task.status.replaceAll("_"," ")}</small></div><div className="fd-row-actions311">{task.status==="SUBMITTED"&&<><button className="btn" onClick={()=>rejectTask(task.id,"Acceptance criterion not achieved")}>Reject</button><button className="btn primary" onClick={()=>verifyTask(task.id)}>Verify</button></>}</div></div>)}{!frontDeskTasks.length&&<p className="fd-empty311">No Front Desk baseline checklist has been generated for today.</p>}</div></section>

   <section className="card fd-programming311"><div className="cardhead"><h3>Activities + events · Front Desk execution</h3><span>{programming.length+morning.length} THIS OPERATING DAY · CHECKS {eventCheckStatus}</span></div>
    <DeskProgramming items={programming} plans={tools.eventPlans} checks={deskChecks}/>
    {!programming.length&&!morning.length&&<p className="fd-empty311">No published Activity or Event today.</p>}
    {!!morning.length&&<MorningProgramming key={morning[0].date} items={morning} plans={tools.eventPlans}/>}
    {profile&&!profile.frontDeskOnly&&hasPermission(profile,"EVENTS_VIEW")&&<a className="fd-link311" href="/operations/events">Open Event Command →</a>}</section>

   <FrontDeskCleaningObstructions/>

   <section className="card fd-guest-issues311"><div className="cardhead"><h3>Guest issues / escalations</h3><span>{guestExceptions.length} UNRESOLVED</span></div><div className="fd-guest-list311">{guestExceptions.slice(0,8).map(item=><div className={`fd-guest-row311 severity-${item.severity.toLowerCase()}`} key={item.id}><div><b>{item.title}</b><p>{item.detail}</p><small>OWNER · {item.owner} · OUTCOME · {item.outcome} · DUE · {item.deadline}</small></div><span>{item.severity}</span></div>)}{!guestExceptions.length&&<p className="fd-empty311">No escalated guest exception is currently recorded.</p>}</div></section>
  </div>

 </div>;
}
