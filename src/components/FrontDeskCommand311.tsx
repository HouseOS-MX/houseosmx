"use client";
import {readFrontDeskSource} from '@/lib/front-desk-source-read';
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import {frontDeskGuestFollowUp} from '@/domain/front-desk-guest-follow-up';
import {currentInspectionQueue,useFrontDeskInspectionSource} from '@/lib/use-front-desk-inspection-source';
import {RoomBedSummary} from './RoomBedSummary';
import {HouseMapStatusIcon} from './HouseMapStatus';
import mapStyles from './HouseMapStatus.module.css';
import {useFrontDeskInspectionAction} from '@/lib/use-front-desk-inspection-action';
import {useTurnoverTrainingClock} from '@/lib/use-turnover-training-clock';
import {trainingContextForQueue,trainingInspectionAllowed,trainingTurnoverLabel} from '@/domain/turnover-training';
import {TurnoverTrainingNotice} from './TurnoverTrainingNotice';
import ContextualHandover from "./ContextualHandover";
import {workAfterCleaningClearance} from '@/domain/cleaning-obstruction';
import {projectBirthdayPresence,birthdayPresenceEvidence} from '@/domain/birthday-presence';
import {CONTROL_CONFIRMATION_MAX_MS} from '@/domain/overview-display-continuity';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {birthdayView} from '@/domain/front-desk-birthdays';
import {BookedStayBirthdays} from './BookedStayBirthdays';
import {bookedBirthdayRows} from '@/domain/booked-birthdays';
import {TodayBirthdayProgramming} from './TodayBirthdayProgramming';
import {LoadingCard,SourceFeedback} from './LoadingFeedback';
import dynamic from 'next/dynamic';
import {scheduleTouchesDate,scheduleActiveAt,scheduleHoursOnDate,scheduleTimeLabel} from "@/domain/schedule-roster";
import {noShowSourceFromToday} from "@/domain/no-show-current";
import {GuestCareSummaryRows} from "./GuestCareSummaryRows";

import {TomorrowLookAhead} from "@/components/TomorrowLookAheadBridge";
import {TodayContextPanel,HouseProgrammingPanel,type TodayForecast} from "@/components/HouseTodayPanels";
import {BirthdayPlanningPanel} from './BirthdayPlanningBridge';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {useBirthdayCalendarDate} from '@/lib/use-front-desk-birthdays';
import {useFrontDeskBirthdaySource} from './FrontDeskBirthdaySource';
import {FrontDeskDobCoverage} from './FrontDeskDobCoverage';
import type {HouseConditionSnapshot} from './HouseConditionCard';
import {FrontDeskSavedHouseContext} from './FrontDeskSavedHouseContext';
import {HouseCoverage} from "@/components/HouseCoverage";
import {FrontDeskPendingBalances} from "@/components/FrontDeskPendingBalances";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {overviewRoomMap} from '@/domain/overview-room-map';
import {DailyBriefNarrative} from "@/components/DailyBriefNarrative";
import todayStyles from "./FrontDeskToday.module.css";
import {useEffect,useMemo,useRef,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import GuestIssueCapture311 from "@/components/GuestIssueCapture311";
import FrontDeskExceptionControls311 from "@/components/FrontDeskExceptionControls311";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {canVerifyTurnoverBed,openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {commissioningUnconfirmedUnitIds} from "@/domain/commissioning-room-move";
import {activeBlockingTurnoverDefects,type TurnoverDefectClass,type TurnoverDefectImpact} from "@/domain/housekeeping-defects";
import {mergeCloudbedsWorkRecords,defaultCloudbedsWorkState,workLocation,workRisk,workTitle,type CloudbedsWorkItem,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {TurnoverGovernanceNotice} from "@/components/TurnoverGovernanceNotice";
import {turnoverGovernanceIssue} from "@/domain/turnover-governance";
import {completedBedInspections} from '@/domain/inspection-day-summary';
import {operatingDateFor} from '@/domain/operating-day';
import {turnoverProgressStats} from "@/domain/turnover-progress";
import {missingTurnoverAcceptanceCriteria,TURNOVER_ACCEPTANCE_CRITERIA,type TurnoverAcceptanceCriterionId} from "@/domain/turnover-acceptance";
import type {GuestCase,OperationalException,TaskInstance} from "@/domain/types";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {FrontDeskCleaningObstructions} from './FrontDeskCleaningObstructions';
import {FrontDeskRoomMoveReconciliation} from './FrontDeskRoomMoveReconciliation';
import {useProgrammingChecks} from "@/lib/use-programming-checks";
import styles from "./FrontDeskCommand311.module.css";

type RoomMapStatus="READY"|"VACANT"|"OCCUPIED"|"DIRTY"|"TURNOVER_DUE"|"CLEANING"|"INSPECTION_DUE"|"AT_RISK"|"BLOCKED"|"UNKNOWN";
// Map geometry is below the core controls and must not enter their initial bundle.
const FrontDeskWorldGuestMap=dynamic(()=>import('./FrontDeskWorldGuestMap').then(module=>module.FrontDeskWorldGuestMap),{ssr:false});

const timeMinutes=(value:string)=>{const [hour,minute]=value.split(":").map(Number);return Number.isFinite(hour)&&Number.isFinite(minute)?hour*60+minute:0};
const currentMexicoMinute=()=>{const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());return Number(parts.find(part=>part.type==="hour")?.value||0)*60+Number(parts.find(part=>part.type==="minute")?.value||0)};
const money=(value:number|null,currency:string)=>value===null?"—":new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const severityRank={critical:4,high:3,medium:2,low:1} as const;
const exceptionSeverityRank:Record<OperationalException["severity"],number>={CRITICAL:4,HIGH:3,MEDIUM:2,LOW:1};
const normalizeChecks=(value:unknown)=>{if(!value||typeof value!=="object"||Array.isArray(value))return{};const out:Record<string,boolean>={};for(const [key,row] of Object.entries(value as Record<string,unknown>))out[key]=Boolean(row);return out};
const programmingChecklist=[["details","Know the time, location and guest promise"],["brief","Brief the Front Desk team before guests ask"],["owner","Confirm the activity / event owner and escalation contact"],["readiness","Confirm current readiness before promoting it to guests"],["guest-impact","Monitor guest impact and log any failed promise or issue"]] as const;
const weatherLabel=(code?:number)=>code===undefined?"Weather unavailable":code===0?"Clear":code<=3?"Partly cloudy":code<=48?"Fog":code<=57?"Drizzle":code<=67?"Rain":code<=82?"Rain showers":"Thunderstorms";

export default function FrontDeskCommand311({savedGuestCases={}}:{savedGuestCases?:Record<string,GuestCase>}={}){
 const {profile,user,verification}=useAccessSession();
 const trainingNow=useTurnoverTrainingClock();
 const trainingAt=new Date(trainingNow);
 const {state,transitionTask,verifyTask,rejectTask,addAudit}=useHouseRuntime();
 const {state:tools,sync:toolsSync}=useToolsRuntime();
 const birthdayDate=useBirthdayCalendarDate();
 const rawBirthdaySource=useFrontDeskBirthdaySource(birthdayDate);
 const [pms,setPms]=useState<(CloudbedsTodaySnapshot&{houseCondition?:HouseConditionSnapshot|null;sync?:{syncedAt:string}})|null>(null);
 const conditionScope=JSON.stringify([user?clientSecurityIdentity(user,profile):null,state.operatingDate,verification==='AUTHENTICATED']);
 const activeConditionScope=useRef(conditionScope);activeConditionScope.current=conditionScope;
 const inspectionSource=useFrontDeskInspectionSource(state.operatingDate,conditionScope);
 const queue=inspectionSource.queue,queueError=inspectionSource.error;
 const refreshInspection=inspectionSource.refresh;
 const inspectionCurrent=Boolean(!queueError&&currentInspectionQueue(queue,state.operatingDate,trainingNow));
 // Retained rows preserve input and layout, never permission to inspect expired evidence.
 const inspectionAt=inspectionCurrent?trainingAt:new Date(Math.min(trainingNow,Date.parse(queue?.asOf||'')+300000));
 const [pmsScope,setPmsScope]=useState<string|null>(null);
 const [mapClock,expireCondition]=useState(0);
 const mapAt=pms?.sync?.syncedAt;
 useEffect(()=>{const remaining=Date.parse(mapAt||'')+CONTROL_CONFIRMATION_MAX_MS+1-Date.now();if(!Number.isFinite(remaining)||remaining<=0)return;const timer=setTimeout(()=>expireCondition(n=>n+1),remaining);return()=>clearTimeout(timer)},[mapAt,conditionScope]);
 const rawBirthday=rawBirthdaySource.value??rawBirthdaySource.lastConfirmed;
 const projectedBirthday=rawBirthday&&pms?.property?.id==='8335835769864192'&&pms.date===birthdayDate&&pms.sync?.syncedAt?projectBirthdayPresence(rawBirthday,birthdayPresenceEvidence(pms,pms.sync.syncedAt)):rawBirthday;
 const birthdaySource=projectedBirthday?{...rawBirthdaySource,...birthdayView(projectedBirthday,birthdayDate,Date.now(),rawBirthdaySource.refreshFailed?'FAILED':'SUCCESS')}:rawBirthdaySource;
 const guestIntel=birthdaySource.value;
 const birthdayAssessment=assessBirthdaySource(birthdaySource.value??birthdaySource.lastConfirmed??null,birthdayDate,Date.now(),birthdaySource.refreshFailed);
 const birthdayCountRetained=birthdaySource.phase==='EXPIRED'||birthdaySource.phase==='LAST_CONFIRMED';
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
 const [operatorName,setOperatorName]=useState("Front Desk");
 const sharedDate=queue?.date||state.operatingDate;
 // Context and its Brief always follow the canonical 07:00 operating-day projection.
 // A retained provider day must not silently choose a different publication.
 const contextDate=state.operatingDate;
 const contextPms=pms?.date===contextDate?pms:null;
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
 const feedbackRef=useRef<HTMLParagraphElement>(null);
 const draftBindings=useRef<Record<string,string>>({});
 const inspectionReady=inspectionCurrent&&workSync.status==='SYNCED';
 const inspectionLoading=!inspectionReady&&!queueError&&!inspectionSource.restricted&&(!queue||workSync.status==='LOADING');
 const inspectionLabel=inspectionReady?'CURRENT':inspectionSource.restricted?'ACCESS UNAVAILABLE':inspectionLoading?'LOADING':'UNCONFIRMED';

 useEffect(()=>{setBedAcceptance({});setExpandedInspection(null);},[conditionScope]);
 useEffect(()=>{if(inspectionAction.feedback&&['CONFIRMED','UNCONFIRMED','FAILED'].includes(inspectionAction.feedback.phase))feedbackRef.current?.focus();},[inspectionAction.feedback]);
 const {state:eventChecks,toggle:toggleEventCheck,status:eventCheckStatus,message:eventCheckMessage}=useProgrammingChecks(state.operatingDate);

 useEffect(()=>{
  let active=true,readinessRequest=0,controller=new AbortController();
  const load=(force=false)=>{
   controller.abort();controller=new AbortController();setReading(true);const request=++readinessRequest;
   const queueRead=refreshInspection(force);
   const pmsRead=readFrontDeskSource<CloudbedsTodaySnapshot&{ok:boolean;error?:string}>("/api/integrations/cloudbeds/today",controller.signal,force).then(r=>{const j=r.body;if(!r.ok||!j.ok)throw Object.assign(new Error(j.error||"Cloudbeds live house unavailable"),{status:r.status});return j as CloudbedsTodaySnapshot}).then(j=>{if(active&&request===readinessRequest&&activeConditionScope.current===conditionScope){setPms(j);setPmsScope(conditionScope);setPmsError("")}}).catch(e=>{if(active&&request===readinessRequest){if(e?.status===401||e?.status===403){setPms(null);setPmsScope(null);}setPmsError(e instanceof Error?e.message:"Cloudbeds live house unavailable")}});
   void Promise.allSettled([queueRead,pmsRead]).finally(()=>{if(active&&request===readinessRequest){setReading(false);setPmsAttempted(true)}});
  };
  const retry=()=>void load(true);retrySources.current=retry;
  void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;controller.abort();if(retrySources.current===retry)retrySources.current=null;window.clearInterval(timer)};
 },[state.operatingDate,conditionScope,refreshInspection]);

 useEffect(()=>{let active=true;fetch("/api/auth/access",{cache:"no-store"}).then(r=>r.json()).then(j=>{if(active&&j?.ok)setOperatorName(j.profile?.label||j.user?.name||j.user?.email||"Front Desk")}).catch(()=>{});return()=>{active=false}},[]);
 useEffect(()=>{const c=new AbortController();fetch("https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,weather_code&hourly=precipitation_probability,precipitation&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1",{signal:c.signal}).then(r=>{if(!r.ok)throw new Error("weather");return r.json()}).then(value=>{setWeather(value);setWeatherFailed(false)}).catch(()=>{if(!c.signal.aborted)setWeatherFailed(true)});return()=>c.abort()},[]);

 const nowMinute=currentMexicoMinute();
 const frontDeskAssignments=useMemo(()=>tools.scheduleAssignments.filter(a=>scheduleTouchesDate(a,state.operatingDate)&&a.status==="PUBLISHED"&&a.function==="Front Desk").sort((a,b)=>a.start.localeCompare(b.start)),[tools.scheduleAssignments,state.operatingDate]);
 const isActive=(a:(typeof frontDeskAssignments)[number])=>scheduleActiveAt(a,state.operatingDate,nowMinute);
 const activeAssignments=frontDeskAssignments.filter(isActive);
 const leadAssignments=frontDeskAssignments.filter(a=>/(lead|manager|supervisor|head)/i.test(a.position));
 const deskLead=leadAssignments.find(isActive)||activeAssignments[0]||leadAssignments[0]||frontDeskAssignments[0]||null;
 const nextAssignment=frontDeskAssignments.find(a=>timeMinutes(a.start)>nowMinute)||null;
 const frontDeskTasks=useMemo(()=>state.tasks.filter(t=>t.scheduledDate===state.operatingDate&&t.function==="Front Desk").sort((a,b)=>a.dueAt.localeCompare(b.dueAt)),[state.tasks,state.operatingDate]);
 const taskVerified=frontDeskTasks.filter(t=>t.status==="VERIFIED").length;
 const taskCompletion=frontDeskTasks.length?Math.round(taskVerified/frontDeskTasks.length*100):0;
 const programming=useMemo(()=>tools.calendarEvents.filter(item=>item.date===state.operatingDate&&item.status==="PUBLISHED"&&(item.type==="ACTIVITY"||item.type==="EVENT")).sort((a,b)=>a.start.localeCompare(b.start)),[tools.calendarEvents,state.operatingDate]);
 const activeActivity=programming.find(item=>item.type==="ACTIVITY");const activeEvent=programming.find(item=>item.type==="EVENT");
 const arrivalContext={operatingDate:state.operatingDate,source:noShowSourceFromToday(pms,state.operatingDate,undefined,Boolean(pmsError))};
 const guestCases=state.guestCases.map(item=>{
  const saved=savedGuestCases[item.id];return saved&&(saved.lifecycleVersion??0)>(item.lifecycleVersion??0)?saved:item;
 }).filter(item=>frontDeskGuestFollowUp(item,arrivalContext)).sort((a,b)=>severityRank[b.severity]-severityRank[a.severity]);
 const guestExceptions=useMemo(()=>state.exceptions.filter(item=>item.kind==="GUEST"&&item.status!=="RESOLVED").sort((a,b)=>exceptionSeverityRank[b.severity]-exceptionSeverityRank[a.severity]),[state.exceptions]);
 const blockedUnitIDs=useMemo(()=>new Set([...openBedBlockUnitIds(state.guestCases,queue?roomMoveBlockContext(queue,work):undefined),...(queue?.physicalBlocks?.status==='CURRENT'?queue.physicalBlocks.unitIds:queue?.physicalBlocks?.status==='UNAVAILABLE'?queue.turnover.flatMap(item=>item.roomID?[item.roomID]:[]):[]),...(state.cleaningObstructions||[]).filter(row=>row.status==='OPEN').map(row=>row.unitId),...(queue?.turnover||[]).filter(item=>item.houseRoomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].some(hold=>state.rooms[item.houseRoomId!]===hold||state.roomControls[item.houseRoomId!]?.status===hold)).flatMap(item=>item.roomID?[item.roomID]:[])]),[state.guestCases,state.cleaningObstructions,state.rooms,state.roomControls,queue,work]);
 useEffect(()=>{
  if(!queue)return;
  const bindings=Object.fromEntries(queue.turnover.map(item=>[item.id,JSON.stringify([conditionScope,item.roomID,item.houseRoomId,item.reservationID,item.assignmentChangedAt,item.kind,item.readinessReason,item.roomOccupied,item.roomBlocked,item.workReleased,item.releaseState,item.departureReleaseTime,Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)),activeBlockingTurnoverDefects(tools.maintenanceTickets,item.id).map(ticket=>ticket.id).sort(),work[item.id]?.status,work[item.id]?.updatedAt])]));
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
 const progressUnconfirmed=(queue?.turnover||[]).some(item=>work[item.id]?.status==='VERIFIED'&&inspectionAction.feedbacks[item.id]&&inspectionAction.feedbacks[item.id].phase!=='CONFIRMED');
 const progressCurrent=inspectionReady&&!progress.unknown&&!progressUnconfirmed;
 const progressHasRange=progressCurrent&&progress.total>0&&progress.percent!==null;
 const verificationBeds=useMemo(()=>((queue?.turnover??[]).filter(item=>item.kind==="TURNOVER"&&item.workReleased!==false&&item.roomOccupied!==true&&((work[item.id]?.status??"OPEN")==="SUBMITTED"&&trainingTurnoverLabel(item,work[item.id]??defaultCloudbedsWorkState(),trainingContextForQueue(queue),inspectionAt,Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)))!=='TURNOVER'||trainingInspectionAllowed(item,work[item.id]??defaultCloudbedsWorkState(),trainingContextForQueue(queue),inspectionAt,Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)))))).sort((a,b)=>a.dueAt.localeCompare(b.dueAt)),[queue,work,blockedUnitIDs,trainingNow,inspectionCurrent]);
 const nextInspectionBed=(afterId:string)=>{
  const eligible=new Set(verificationBeds.filter(item=>item.id!==afterId).map(item=>item.id));
  const ordered=[...(queue?.turnover||[])].sort((a,b)=>a.dueAt.localeCompare(b.dueAt));
  const index=ordered.findIndex(item=>item.id===afterId);
  return ordered.slice(index+1).find(item=>eligible.has(item.id))||verificationBeds.find(item=>eligible.has(item.id));
 };
 const focusNextInspection=(afterId:string)=>{
  const next=nextInspectionBed(afterId);if(!next)return;
  setExpandedInspection(next.id);
  const focus=()=>{const element=document.getElementById('inspection-'+next.id);element?.focus({preventScroll:true});element?.scrollIntoView({block:'start'});};
  if(typeof requestAnimationFrame==='function')requestAnimationFrame(focus);else queueMicrotask(focus);
 };
 const upcomingBirthdays=(guestIntel??birthdaySource.lastConfirmed)?.upcomingBirthdays??[];const birthdaysToday=guestIntel?.birthdays??[];const birthdaysTomorrow=upcomingBirthdays.filter(g=>g.birthdayInDays===1);

 const todayLabel=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",month:"long",day:"numeric"}).format(new Date());
 const weatherText=weather?`${Math.round(weather.current?.temperature_2m??0)}°C · ${weatherLabel(weather.current?.weather_code)}`:"Weather unavailable";
 const weatherMeta=weather?`High ${Math.round(weather.daily?.temperature_2m_max?.[0]??0)}° · Low ${Math.round(weather.daily?.temperature_2m_min?.[0]??0)}° · rain ${weather.daily?.precipitation_probability_max?.[0]??0}%`:"CDMX weather feed";

 const mapAllowed=Boolean(profile&&verification==='AUTHENTICATED'&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'HOUSE_MAP_VIEW'));
 const roomMap=useMemo(()=>{
  const age=Date.now()-Date.parse(pms?.sync?.syncedAt||'');
  const physical=!pmsError&&mapAllowed&&pmsScope===conditionScope&&pms?.property?.id==='8335835769864192'&&(pms.date===birthdayDate||pms.date===state.operatingDate)&&pms.counts.housekeepingAvailable&&Number.isFinite(age)&&age>=0&&age<=CONTROL_CONFIRMATION_MAX_MS?pms:null;
  const dated=physical&&inspectionCurrent&&physical.date===state.operatingDate&&queue?.date===state.operatingDate&&queue.sourceFreshness==='LIVE'&&workSync.status==='SYNCED'?queue:null;
  const trusted=workAfterCleaningClearance(dated?.turnover||[],work,state.cleaningObstructions||[]);
  const unconfirmed=commissioningUnconfirmedUnitIds(state.guestCases,dated?.turnover||[],trusted,state.operatingDate);
  for(const item of dated?.turnover||[]){
   const feedback=inspectionAction.feedbacks[item.id];
   if(item.roomID&&(turnoverGovernanceIssue(dated,item)||trusted[item.id]?.status==='VERIFIED'&&feedback&&feedback.phase!=='CONFIRMED'))unconfirmed.add(item.roomID);
  }
  return overviewRoomMap(physical,dated?.turnover||[],trusted,state.roomControls,blockedUnitIDs,{inspectionDay:physical&&workSync.status==='SYNCED'&&sharedDate===state.operatingDate?{date:sharedDate,work}:undefined,houseHoldsUnavailable:queue?.physicalBlocks?.status==='UNAVAILABLE',readinessAvailable:Boolean(dated),verifiedOnly:true,unconfirmedUnitIds:unconfirmed,training:trainingContextForQueue(dated),trainingUnavailableWorkIds:new Set(dated?.turnoverGovernance?.issues.map(issue=>issue.workId)||[]),now:trainingNow});
 },[pms,pmsError,queue,work,workSync.status,state.roomControls,state.operatingDate,state.guestCases,state.cleaningObstructions,blockedUnitIDs,sharedDate,inspectionCurrent,mapAllowed,pmsScope,conditionScope,birthdayDate,mapClock,trainingNow,inspectionAction.feedbacks]);
 const rooftopAreas=[{name:"Bar",terms:["bar","payment","payments"]},{name:"Terrace",terms:["terrace","rooftop","venue"]},{name:"Bathrooms",terms:["bathroom","bathrooms","house"]},{name:"Kitchen",terms:["kitchen"]}];
 const rooftopMap=rooftopAreas.map(area=>{const match=(s:string)=>area.terms.some(term=>s.toLowerCase().includes(term));const maintenance=tools.maintenanceTickets.filter(t=>!["VERIFIED","CLOSED"].includes(t.status)&&match(`${t.area} ${t.title} ${t.detail}`));const preflight=Object.entries(state.eventPreflight).filter(([id])=>match(id));let status:RoomMapStatus="UNKNOWN";if(maintenance.some(t=>t.severity==="CRITICAL")||preflight.some(([,v])=>v==="BLOCKER"))status="BLOCKED";else if(maintenance.some(t=>t.severity==="URGENT")||preflight.some(([,v])=>v==="AT_RISK"))status="AT_RISK";else if(preflight.length&&preflight.every(([,v])=>v==="READY"))status="READY";const note=maintenance[0]?.title||(preflight.length?"Event preflight":"No live area state");return{...area,status,note}});
 const mapKnown=roomMap.filter(item=>item.status!=="UNKNOWN").length;
 const rooftopKnown=rooftopMap.filter(item=>item.status!=="UNKNOWN").length;

 const actTask=(task:TaskInstance)=>{if(task.status==="OPEN")transitionTask(task.id,"IN_PROGRESS");else if(task.status==="IN_PROGRESS")transitionTask(task.id,"SUBMITTED");else if(task.status==="REJECTED")transitionTask(task.id,"IN_PROGRESS")};
 const toggleBedAcceptance=(workId:string,criterion:TurnoverAcceptanceCriterionId)=>setBedAcceptance(current=>{const values=current[workId]??[];const selected=values.includes(criterion);return{...current,[workId]:selected?values.filter(value=>value!==criterion):[...values,criterion]}});
 const canonicalBedAction=(item:CloudbedsWorkItem,action:"VERIFY"|"REJECT",reason?:string,acceptanceCriteria?:readonly TurnoverAcceptanceCriterionId[])=>inspectionAction.save(item.id,workTitle(item),action,reason,acceptanceCriteria,JSON.stringify([work[item.id]?.status,work[item.id]?.updatedAt]));
 const verifyBed=async(item:CloudbedsWorkItem)=>{if(!canVerifyBeds)return;if(item.roomID&&blockedUnitIDs.has(item.roomID)){window.alert("This bed is blocked by an unresolved Front Desk bed-assignment discrepancy. Reconcile the physical bed with Cloudbeds before verification.");return}const acceptanceCriteria=bedAcceptance[item.id]??[];const missing=missingTurnoverAcceptanceCriteria(acceptanceCriteria);if(missing.length){window.alert(`Complete the physical VERIFIED READY inspection first. Missing: ${missing.map(row=>row.label).join("; ")}.`);return}setSavingBed(item.id);try{if(!await canonicalBedAction(item,"VERIFY",undefined,acceptanceCriteria))return;setBedAcceptance(current=>{const next={...current};delete next[item.id];return next});addAudit("CLOUDBEDS_VERIFY",`${workTitle(item)} readiness VERIFIED READY · ${acceptanceCriteria.length}/${TURNOVER_ACCEPTANCE_CRITERIA.length} physical checks · verifier ${operatorName} · authority ${state.role} · source ${item.readinessReason||"DEPARTURE"} · reservation ${item.reservationID}`,operatorName)}catch(error){window.alert(error instanceof Error?error.message:"Could not verify bed ready.")}finally{setSavingBed(null)}};
 const rejectBedWithReason=async(item:CloudbedsWorkItem,reason:string,eventType="CLOUDBEDS_REJECT")=>{if(!canRejectBeds)return;if(item.roomID&&blockedUnitIDs.has(item.roomID))return;const cleanReason=reason.trim()||"Acceptance criterion not achieved";setSavingBed(item.id);try{if(!await canonicalBedAction(item,"REJECT",cleanReason))return;setBedAcceptance(current=>{const next={...current};delete next[item.id];return next});addAudit(eventType,`${workTitle(item)} readiness rejected by ${operatorName} · authority ${state.role} · source ${item.readinessReason||"DEPARTURE"} · ${cleanReason}`,operatorName)}catch(error){window.alert(error instanceof Error?error.message:"Could not reject submitted bed.")}finally{setSavingBed(null)}};
 const rejectBed=async(item:CloudbedsWorkItem)=>{const reason=window.prompt("Why is this bed not ready?","Acceptance criterion not achieved");if(reason===null)return;await rejectBedWithReason(item,reason)};
 const bedNotClean=async(item:CloudbedsWorkItem)=>{await rejectBedWithReason(item,"BED NOT CLEAN · cleaning / turnover acceptance failed","CLOUDBEDS_TURNOVER_FAILURE")};
 const reportDefect=async(item:CloudbedsWorkItem,impact:TurnoverDefectImpact)=>{
  if(!canReportDefects)return;
  const allowed:TurnoverDefectClass[]=impact==="BLOCKING"?["SAFETY","SECURITY","SANITATION","ELECTRICAL","SIGNIFICANT_LEAK","ESSENTIAL_FUNCTION","OTHER_BLOCKING"]:["COSMETIC","OTHER_NON_BLOCKING"];
  const defaultClass:TurnoverDefectClass=impact==="BLOCKING"?"OTHER_BLOCKING":"COSMETIC";
  const raw=window.prompt(`Defect type · ${allowed.join(" / ")}`,defaultClass);if(raw===null)return;
  const problemClass=raw.trim().toUpperCase().replaceAll(" ","_") as TurnoverDefectClass;if(!allowed.includes(problemClass)){window.alert(`Choose one of: ${allowed.join(", ")}`);return}
  const detail=window.prompt("Describe the defect clearly.","");if(detail===null||!detail.trim())return;
  setSavingBed(item.id);
  try{const response=await fetch("/api/housekeeping/defect",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({date:sharedDate,workId:item.id,impact,problemClass,detail})});const body=await response.json();if(!response.ok||!body?.ok)throw new Error(body?.error||"Could not create Maintenance Requirement.");addAudit("TURNOVER_DEFECT",`${workTitle(item)} · ${impact.replaceAll("_"," ")} · ${problemClass.replaceAll("_"," ")} · Maintenance ${body.ticket?.id||"created"}`,operatorName);window.alert(impact==="BLOCKING"?"Blocking Maintenance Requirement created. This bed cannot become VERIFIED READY until Maintenance resolves the defect and Front Desk physically re-verifies it.":"Non-blocking Maintenance Requirement created. The bed may still be VERIFIED READY if it is otherwise safe, clean, functional and presentable.")}
  catch(error){window.alert(error instanceof Error?error.message:"Could not report turnover defect.")}
  finally{setSavingBed(null)}
 };
 const toggleProgrammingCheck=(eventId:string,key:string)=>{void toggleEventCheck(`${eventId}:${key}`)};

 const pmsSource={state:pmsError?(pms?"LAST_CONFIRMED" as const:"UNAVAILABLE" as const):pms?"CURRENT" as const:"UNAVAILABLE" as const,value:pms,lastConfirmedValue:pms,lastConfirmedAt:pms?.sync?.syncedAt||null,lastAttemptAt:null,latestAttempt:pmsError?"FAILED" as const:pms?"SUCCESS" as const:pmsAttempted?"FAILED" as const:null,error:pmsError,loading:reading,refresh:()=>retrySources.current?.()};
 const readinessSource={...pmsSource,value:queue,lastConfirmedValue:queue,lastConfirmedAt:null,latestAttempt:queueError?"FAILED" as const:queue?"SUCCESS" as const:null,error:queueError};
 return <div className="page frontdesk311">
  <div className={`pagehead ${styles.pageHeader}`}><div><div className="eyebrow">Front Desk · live operating command</div><h1>Front Desk</h1></div><div className={styles.sourceStatus}>current bed actions → guest follow-ups → House context<br/>{state.operatingDate} · Saved bed work · {workSync.status} · Inspection · {inspectionLabel}</div></div>
  <ContextualHandover context="front-desk" compact/>
  {briefDate&&<DailyBriefNarrative mode="modal" audience="front-desk" date={briefDate} onClose={()=>setBriefDate(null)}/>}
  <div className={`fd-grid311 ${styles.commandGrid} ${profile&&hasPermission(profile,"HOUSE_STATE_VIEW")?'':todayStyles.partialHeader}`}>
   <FrontDeskSavedHouseContext key={conditionScope} scope={conditionScope}>
   <TodayContextPanel compactBirthday bookedBirthdays={projectedBirthday?.bookedBirthdays} bookedBirthdayFailed={birthdaySource.refreshFailed} birthdayNames={todayBirthdayNames} birthdayTomorrowNames={tomorrowBirthdayNames} birthdayNamesRetained={birthdaySource.phase==='EXPIRED'||birthdaySource.phase==='LAST_CONFIRMED'} birthdayHistory={todayBirthdayHistory} birthdayPhase={birthdaySource.phase} className={todayStyles.context} operatingDate={contextDate} dateLabelBasis="operating" birthdayCalendarDate={birthdayDate} birthdayAssessment={birthdayAssessment} frontDeskBirthdayCoverage={render=><FrontDeskDobCoverage compact source={birthdaySource} calendarDate={birthdayDate} render={render}/>} birthdayEvidenceMessage={birthdaySource.phase==="INCOMPLETE"?birthdaySource.message:undefined} pms={contextPms} pmsFailed={Boolean(pmsError)||Boolean(pms&&!contextPms)} weather={weather} weatherFailed={weatherFailed} guestIntel={contextGuests} guestIntelFailed={Boolean(guestIntelError)||Boolean(guestIntel&&!contextGuests)} workQueue={contextQueue} workQueueAttempted={Boolean(queueError)||Boolean(queue&&!contextQueue)} workState={work} blockedUnitIDs={blockedUnitIDs} onOpenBrief={profile&&hasPermission(profile,"DAILY_BRIEFING")?()=>setBriefDate(contextDate):undefined} frontDeskFlows={contextPms?.counts??null}/>
   <SourceFeedback source={pmsSource} label="Live house context"/>

   {toolsSync?.status==='LOADING'?<LoadingCard label="House programming" className={todayStyles.programming}/>:<HouseProgrammingPanel className={todayStyles.programming} tools={tools} operatingDate={contextDate} eventPreflight={state.eventPreflight} calendarAccess={Boolean(profile&&hasPermission(profile,"TOOLS_CALENDAR"))} eventsAccess={Boolean(profile&&hasPermission(profile,"EVENTS_VIEW"))}>{birthdaySource.phase!=='RESTRICTED'&&<TodayBirthdayProgramming evidenceMessage={birthdayAssessment.message} bookedBirthdays={projectedBirthday?.bookedBirthdays} bookedBirthdayFailed={birthdaySource.refreshFailed} date={birthdayDate} count={birthdayCountRetained?null:birthdayAssessment.counts.today} lastConfirmedCount={birthdayAssessment.lastConfirmed?.today??(birthdayCountRetained?birthdayAssessment.counts.today:null)} names={todayBirthdayNames} state={birthdaySource.phase} confirmedAt={birthdayAssessment.asOf} history={todayBirthdayHistory}/>}<TomorrowLookAhead birthdayEntriesShownElsewhere={Boolean(projectedBirthday?.bookedBirthdays)} tools={tools} baseDate={contextDate} birthdayBaseDate={birthdayDate} birthdayIncomplete={birthdaySource.phase==="INCOMPLETE"} birthdayExpired={birthdaySource.phase==="EXPIRED"} lastConfirmedBirthdays={birthdayAssessment.lastConfirmed?.tomorrow??null} guestIntel={contextGuests} guestFailed={Boolean(guestIntelError)||Boolean(guestIntel&&!contextGuests)}/></HouseProgrammingPanel>}


   </FrontDeskSavedHouseContext>
   <section className={`card fd-verification311 ${styles.verificationCard}`}><div className="cardhead"><h3>Beds awaiting verification</h3><span>{inspectionReady?verificationBeds.length:inspectionLabel} FOR INSPECTION · {!inspectionReady?inspectionLoading?"READING SOURCE":"ACTIONS PAUSED":canVerifyBeds?`${state.role.toUpperCase()} AUTHORIZED`:canRejectBeds?"FAILURE REPORTING AUTHORIZED":"VIEW ONLY"}</span></div><p className="policy" data-testid="inspection-day-summary"><strong>{completedInspections===null?'Saved inspection count unavailable':`${completedInspections} ${completedInspections===1?'inspection':'inspections'} completed today`}</strong> · {progressCurrent?`${verificationBeds.length} awaiting inspection`:'Awaiting inspection count unconfirmed'}<br/>Operating day {state.operatingDate} · complete saved 12-check records, including beds now occupied or no longer in turnover. Current bed release still requires its own checks.</p><TurnoverTrainingNotice policy={queue?.turnoverTraining} onConfirmedChange={()=>retrySources.current?.()}/><p className="policy">Verification is by individual physical bed. In the regular workflow, Cleaning submits; Front Desk releases only after every VERIFIED READY criterion is physically checked. Blocking defects prevent release; non-blocking defects remain open in Maintenance and may coexist with READY only when the bed is otherwise safe, clean, functional and presentable.</p>{!inspectionReady&&<p role={inspectionLoading?"status":"alert"} className="policy">{inspectionLoading?"Reading the current inspection queue; unknown is not zero.":inspectionSource.restricted?'Inspection access unavailable.':'Inspection availability is unconfirmed.'} {queue?'Last confirmed beds and checklist input are retained below; saving is paused. Local checks can continue under unchanged access; they do not mark a bed Ready.':'Reading the current readiness queue; unknown is not zero.'} {queueError}</p>}{Object.values(inspectionAction.feedbacks).filter(feedback=>feedback.id===inspectionAction.feedback?.id||['SAVING','CHECKING','UNCONFIRMED'].includes(feedback.phase)).map(feedback=><p key={feedback.id} ref={feedback.id===inspectionAction.feedback?.id?feedbackRef:undefined} tabIndex={-1} role="status" data-testid="inspection-save-feedback" className={`${styles.inspectionFeedback} policy`}><strong>{feedback.title}</strong> · {feedback.message} {feedback.phase==='UNCONFIRMED'&&<button className="btn" onClick={()=>void inspectionAction.check(feedback.id)}>Check saved inspection</button>}{feedback.phase==='CONFIRMED'&&nextInspectionBed(feedback.id)&&<button className="btn" onClick={()=>focusNextInspection(feedback.id)}>Next bed</button>}</p>)} <div className={`fd-work-list311 ${styles.inspectionList}`} role="region" aria-label="Beds awaiting physical inspection" tabIndex={0}>{verificationBeds.map(item=>{const s=work[item.id]??defaultCloudbedsWorkState();const risk=workRisk(item,s.status);const wrongBedBlocked=Boolean(item.roomBlocked||item.roomID&&blockedUnitIDs.has(item.roomID));const maintenanceBlockers=activeBlockingTurnoverDefects(tools.maintenanceTickets,item.id);const maintenanceBlocked=maintenanceBlockers.length>0;const linkageIssue=turnoverGovernanceIssue(queue,item);const trainingLabel=trainingTurnoverLabel(item,s,trainingContextForQueue(queue),trainingAt,wrongBedBlocked);const blocked=wrongBedBlocked||maintenanceBlocked||Boolean(linkageIssue)||!inspectionReady||inspectionAction.blocked(item.id);const localBlocked=wrongBedBlocked||maintenanceBlocked||Boolean(linkageIssue)||!canStageInspection||inspectionAction.blocked(item.id);const phase=inspectionAction.feedbacks[item.id]?.phase;const pendingLabel=phase==='SAVING'?'Saving inspection…':phase==='CHECKING'?'Checking saved inspection…':phase==='UNCONFIRMED'?'Save unconfirmed · check original inspection':null;const accepted=bedAcceptance[item.id]??[];const missing=missingTurnoverAcceptanceCriteria(accepted);const expanded=(expandedInspection??verificationBeds[0]?.id)===item.id;return <details key={item.id} className={styles.inspectionDisclosure} open={expanded} onToggle={event=>{const open=event.currentTarget.open;setExpandedInspection(previous=>open?item.id:previous===item.id||previous===null&&verificationBeds[0]?.id===item.id?"":previous)}}><summary data-testid={"inspection-summary-"+item.id}><b>{workTitle(item)}</b><span>{pendingLabel||(!inspectionReady?"Readiness unconfirmed · checks retained, save paused":blocked?"Blocked · review exception":"Awaiting inspection")} · {accepted.length}/{TURNOVER_ACCEPTANCE_CRITERIA.length} checks</span></summary>{expanded&&<div className={`fd-work-row311 ${styles.verificationRow}`} id={"inspection-"+item.id} tabIndex={-1}><div><p>{workLocation(item)} · {item.nextGuest?`next ${item.nextGuest} · `:""}{item.dueAt}</p><small>{linkageIssue?"READINESS UNKNOWN · GOVERNED LINKAGE REQUIRED":wrongBedBlocked?"BLOCKED · WRONG-BED RECONCILIATION REQUIRED":maintenanceBlocked?`BLOCKED · MAINTENANCE · ${maintenanceBlockers.map(ticket=>ticket.title).join(" · ")}`:`${s.status==="REJECTED"?"NEEDS REWORK · ":trainingLabel==="AWAITING_INSPECTION"?"AWAITING INSPECTION · ":""}${item.readinessReason?.replaceAll("_"," ")||"DEPARTURE"} · ${risk.replaceAll("_"," ")} · ${item.priority.replaceAll("_"," ")}`}</small><div data-testid={`turnover-acceptance-${item.id}`} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(220px,100%),1fr))",gap:6,marginTop:12}}>{TURNOVER_ACCEPTANCE_CRITERIA.map(criterion=><label key={criterion.id} style={{display:"flex",alignItems:"flex-start",gap:8,fontSize:12,lineHeight:1.35,cursor:canStageInspection&&!localBlocked?"pointer":"default",opacity:canStageInspection&&!localBlocked?1:.55}}><input data-testid={`turnover-check-${item.id}-${criterion.id}`} type="checkbox" checked={accepted.includes(criterion.id)} disabled={!canStageInspection||localBlocked||savingBed===item.id} onChange={()=>toggleBedAcceptance(item.id,criterion.id)}/><span>{criterion.label}</span></label>)}</div></div><div className="fd-row-actions311"><button className="btn" disabled={savingBed!==null||inspectionAction.busy()||!canReportDefects||wrongBedBlocked||Boolean(linkageIssue)||inspectionAction.blocked(item.id)} onClick={()=>void reportDefect(item,"NON_BLOCKING")}>Non-blocking defect</button><button className="btn" disabled={savingBed!==null||inspectionAction.busy()||!canReportDefects||wrongBedBlocked||Boolean(linkageIssue)||inspectionAction.blocked(item.id)} onClick={()=>void reportDefect(item,"BLOCKING")}>Blocking defect</button><button className="btn" disabled={savingBed!==null||inspectionAction.busy()||!canRejectBeds||wrongBedBlocked||Boolean(linkageIssue)||inspectionAction.blocked(item.id)} onClick={()=>void bedNotClean(item)}>Bed not clean</button><button className="btn" disabled={savingBed!==null||inspectionAction.busy()||!canRejectBeds||wrongBedBlocked||Boolean(linkageIssue)||inspectionAction.blocked(item.id)} onClick={()=>void rejectBed(item)}>Other failure</button><div className={styles.verificationSubmit}><small role="status" data-testid={`turnover-check-count-${item.id}`}>{accepted.length}/{TURNOVER_ACCEPTANCE_CRITERIA.length} physical acceptance checks complete{missing.length?` · ${missing.length} remaining`:inspectionReady?" · ready for current release checks":" · local checks retained; fresh readiness required before saving"}</small><button data-testid={`turnover-verify-${item.id}`} className="btn primary" disabled={savingBed!==null||inspectionAction.busy()||!canVerifyBeds||blocked||missing.length>0} onClick={()=>void verifyBed(item)}>{savingBed===item.id?(phase==='CHECKING'?"Checking…":"Saving…"):!inspectionReady?"Readiness unconfirmed":blocked?"Blocked":"Verify ready"}</button></div></div></div>}</details>})}{!verificationBeds.length&&<p className="fd-empty311">{!inspectionReady?inspectionLoading?"Reading the inspection queue. No empty result is inferred.":"Inspection queue unavailable. No empty result is inferred.":"No eligible beds are currently awaiting inspection. Before 13:30 Mexico City, training checkout beds remain Turnover."}</p>}</div></section>
   <section className="card fd-guest-care311"><div className="cardhead"><h3>Guest care</h3><span>{guestCases.length} CASES NEEDING ATTENTION</span></div><div className={styles.guestAction}><GuestIssueCapture311 compact/></div><GuestCareSummaryRows rows={guestCases} context={arrivalContext} compactNarratives/><FrontDeskRoomMoveReconciliation queue={inspectionCurrent?queue:null} work={work} workRevision={workSync.revision}/><a className="fd-link311" href="/operations/guest-care">Open Guest Care →</a></section>

   <section className="card fd-coverage311"><div className="cardhead"><h3>Front Desk coverage</h3><div className={todayStyles.coverageMeta}><span>{frontDeskAssignments.length?`${frontDeskAssignments.length} published assignment${frontDeskAssignments.length===1?"":"s"} today`:"NO PUBLISHED FRONT DESK COVERAGE"}</span><FrontDeskPendingBalances operatingDate={state.operatingDate}/></div></div><div className="fd-coverage-grid311"><div className="fd-coverage-cell311 lead"><span>Responsible for Front Desk</span><b>{deskLead?deskLead.person:"Not assigned"}</b><small>{deskLead?`${deskLead.position} · ${deskLead.start}–${deskLead.end}${isActive(deskLead)?" · on shift now":""}`:"No published Front Desk assignment for today"}</small></div><div className="fd-coverage-cell311"><span>Team on shift now</span><b>{activeAssignments.length?activeAssignments.map(row=>row.person).join(" · "):"No one scheduled now"}</b><small>{activeAssignments.length?activeAssignments.map(row=>`${row.person} ${row.start}–${row.end}`).join(" · "):"No active Front Desk shift at this time"}</small></div><div className="fd-coverage-cell311"><span>Next coverage</span><b>{nextAssignment?nextAssignment.person:"—"}</b><small>{nextAssignment?`${nextAssignment.position} · ${nextAssignment.start}–${nextAssignment.end}`:"No later Front Desk assignment published today"}</small></div></div></section>

   {toolsSync?.status==='LOADING'?<LoadingCard label="House coverage"/>:<HouseCoverage definitionState={tools} operatingDate={birthdayDate} currentSource={toolsSync?.status==='SYNCED'} assignments={tools.scheduleAssignments} scheduleStatus={tools.scheduleStatus}/>}
   <SourceFeedback source={readinessSource} label="Bed readiness"/>
   <FrontDeskWorldGuestMap section={birthdaySource.countries}/>

   <TurnoverGovernanceNotice queue={queue}/>
   <section className="card turnover-progress311 turnover-progress-compact311 fd-turnover311">{queueError&&<p className="policy" role="alert">Current bed readiness is unavailable. Previous readiness is not current. {queueError}</p>}<div className="turnover-progress-head311"><div><span>Today · Housekeeping turnover progress</span><b>{queue&&progressCurrent?progress.total?`${progress.ready} / ${progress.total} READY · ${progress.percent===null?"UNKNOWN":progress.percent+"%"}`:"No bed-readiness work today":queueError?"Readiness unavailable":"Connecting to readiness queue"}</b></div><small>{queue&&progressCurrent?`${queue.date} · ${workSync.status} · departures + vacant dirty · same source as Overview + Housekeeping`:queueError||"Cloudbeds + House OS housekeeping queue"}</small></div><div className="turnover-progress-track311" role="progressbar" aria-label="Verified bed readiness progress" aria-valuemin={progressHasRange?0:undefined} aria-valuemax={progressHasRange?progress.total:undefined} aria-valuenow={progressHasRange?progress.ready:undefined} aria-valuetext={progressCurrent?progress.total?`${progress.ready} of ${progress.total} beds verified ready (${progress.percent}%)`:"No bed-readiness work today":"Current readiness is unconfirmed"}><div className="turnover-progress-fill311" style={{width:`${progressHasRange?progress.percent:0}%`}}/></div><div className="turnover-progress-stages311"><div><span>Waiting</span><b>{queue&&progressCurrent?progress.waiting:"—"}</b></div><div><span>Cleaning</span><b>{queue&&progressCurrent?progress.cleaning:"—"}</b></div><div className="ready"><span>Ready</span><b>{queue&&progressCurrent?progress.ready:"—"}</b></div><div><span>Inspection</span><b>{queue&&progressCurrent?progress.inspection:"—"}</b></div></div></section>

   <FrontDeskExceptionControls311/>

   {mapAllowed&&<section className={`card ${styles.mapCard}`}><div className="cardhead"><h3>House map</h3><span>{mapKnown}/{apapacho.rooms.length} room states · {rooftopKnown}/4 rooftop areas known</span></div><div className={styles.mapToolbar}><p>Open a room for individual beds and holds.</p><a href="/operations/rooms">Open living house →</a></div><div className={styles.floorStack}>{[1,2,3].map(floor=><div className={styles.floor} key={floor}><div className={styles.floorHead}><b>{floor}F</b><span>{floor===1?"Reception · rooms · bathrooms":floor===2?"Coworking · terrace · storage":"Rooms · bathrooms · storage"}</span></div><div className={styles.roomGrid}>{roomMap.filter(row=>row.room.floor===floor).map(({room,status,occupancyLabel,readinessLabel,beds})=><div className={`${styles.room} ${mapStyles.tile}`} key={room.id} data-room-id={room.id} title={`${room.name} · ${status.replaceAll("_"," ")} · ${occupancyLabel} · ${readinessLabel}`}><RoomBedSummary room={room} beds={beds} hold={status==="BLOCKED"?readinessLabel:undefined}/></div>)}</div></div>)}<div className={styles.floor}><div className={styles.floorHead}><b>4F</b><span>Rooftop bar · terrace · bathrooms · kitchen</span></div><div className={styles.rooftopGrid}>{rooftopMap.map(area=><div className={`${styles.room} ${mapStyles.tile}`} key={area.name} title={`${area.name} · ${area.status.replaceAll("_"," ")} · ${area.note}`}><div className={mapStyles.heading}><HouseMapStatusIcon status={area.status} area/><b className={mapStyles.roomName}>{area.name.toUpperCase()}</b></div><small className={mapStyles.detail}>{area.note}</small></div>)}</div></div></div></section>}

   <section className="card fd-guest-care311"><div className="cardhead"><h3>Upcoming birthdays</h3><small>Calendar · {birthdayDate} · CDMX</small><span>{projectedBirthday?.bookedBirthdays?`${bookedBirthdayRows(projectedBirthday.bookedBirthdays,birthdayDate,Date.now(),birthdaySource.refreshFailed,projectedBirthday.birthdayPresence).filter(g=>g.phase==='CURRENT').length} confirmed during booked stays`:birthdaySource.lastConfirmed?`LAST CONFIRMED · ${upcomingBirthdays.length}`:guestIntel?`${upcomingBirthdays.length} · NEXT ${guestIntel.birthdayHorizonDays} DAYS`:guestIntelError?"CLOUDBEDS DOB DATA UNAVAILABLE":"CONNECTING"}</span></div><div className="fd-guest-list311">{projectedBirthday?.bookedBirthdays?<BookedStayBirthdays rows={projectedBirthday.bookedBirthdays} date={birthdayDate} failed={birthdaySource.refreshFailed} presence={projectedBirthday.birthdayPresence}/>:upcomingBirthdays.slice(0,7).map(guest=>{const timing=guest.birthdayInDays===0?"TODAY":guest.birthdayInDays===1?"TOMORROW":`IN ${guest.birthdayInDays} DAYS`;return <div className={`fd-guest-row311 ${guest.birthdayInDays===0?"severity-high":""}`} key={`${guest.reservationID}-${guest.guestID||guest.guestName}-${guest.birthdayDate}`}><div><b>🎂 {guest.guestName}</b><p>{guest.birthdayDate} · stay {guest.checkIn||"?"} → {guest.checkOut||"?"}</p><small>{birthdaySource.phase==="EXPIRED"?"Last confirmed · verify current source before acting":guest.birthdayInDays===0?"Celebrate today":guest.birthdayInDays===1?"Prepare today for tomorrow":"Prepare before the birthday"} · confirmed from Cloudbeds DOB</small></div><span>{timing}</span></div>})}{!projectedBirthday?.bookedBirthdays&&guestIntel&&!upcomingBirthdays.length&&(birthdaySource.phase==="CURRENT"||birthdaySource.phase==="LAST_CONFIRMED")&&<p className="fd-empty311">No birthday occurs during a scheduled stay in the next {guestIntel.birthdayHorizonDays} days.</p>}{!projectedBirthday?.bookedBirthdays&&!guestIntel&&<p className="fd-empty311">{guestIntelError||"Reading upcoming reservations and guest DOB…"}</p>}</div><a className="fd-link311" href="/operations/guest-intelligence">Open Guest Intelligence →</a></section>
   <BirthdayPlanningPanel compactEvidence calendarDate={birthdayDate} data={guestIntel??birthdaySource.lastConfirmed??null} phase={birthdaySource.phase} message={birthdaySource.message}/>


   <section className="card fd-checklist311"><div className="cardhead"><h3>Front Desk checklist</h3><span>{taskVerified}/{frontDeskTasks.length} VERIFIED</span></div><div className="fd-mini-progress311"><i style={{width:`${taskCompletion}%`}}/></div><div className="fd-task-list311">{frontDeskTasks.slice(0,12).map(task=><div className={`fd-task-row311 ${task.status.toLowerCase()}`} key={task.id}><button className="fd-check311" disabled={task.status==="SUBMITTED"||task.status==="VERIFIED"} onClick={()=>actTask(task)}>{task.status==="VERIFIED"?"✓":task.status==="SUBMITTED"?"↗":task.status==="IN_PROGRESS"?"→":task.status==="REJECTED"?"!":""}</button><div><b>{task.dueAt} · {task.title}</b><p>{task.desiredOutcome}</p><small>{task.owner} · {task.status.replaceAll("_"," ")}</small></div><div className="fd-row-actions311">{task.status==="SUBMITTED"&&<><button className="btn" onClick={()=>rejectTask(task.id,"Acceptance criterion not achieved")}>Reject</button><button className="btn primary" onClick={()=>verifyTask(task.id)}>Verify</button></>}</div></div>)}{!frontDeskTasks.length&&<p className="fd-empty311">No Front Desk baseline checklist has been generated for today.</p>}</div></section>

   <section className="card fd-programming311"><div className="cardhead"><h3>Activities + events · Front Desk execution</h3><span>{programming.length} PUBLISHED TODAY · CHECKS {eventCheckStatus}</span></div>{eventCheckMessage&&<p role="status">{eventCheckMessage}</p>}<div className="fd-program-list311">{programming.map(item=>{const plan=tools.eventPlans.find(plan=>plan.eventId===item.id);return <div className="fd-program-card311" key={item.id}><div className="fd-program-head311"><div><span>{item.type}</span><b>{item.title}</b><small>{item.start}–{item.end} · {item.location} · owner {item.owner}</small></div><strong>{item.promise||plan?.guestPromise||"Guest promise not recorded"}</strong></div><div className="fd-program-checks311">{programmingChecklist.map(([key,label])=>{const checked=Boolean(eventChecks[`${item.id}:${key}`]);return <button type="button" className={checked?"done":""} disabled={eventCheckStatus!=="SYNCED"} onClick={()=>toggleProgrammingCheck(item.id,key)} key={key}><i>{checked?"✓":""}</i><span>{label}</span></button>})}</div></div>})}{!programming.length&&<p className="fd-empty311">No published Activity or Event today.</p>}</div><a className="fd-link311" href="/operations/events">Open Event Command →</a></section>

   <FrontDeskCleaningObstructions/>

   <section className="card fd-guest-issues311"><div className="cardhead"><h3>Guest issues / escalations</h3><span>{guestExceptions.length} UNRESOLVED</span></div><div className="fd-guest-list311">{guestExceptions.slice(0,8).map(item=><div className={`fd-guest-row311 severity-${item.severity.toLowerCase()}`} key={item.id}><div><b>{item.title}</b><p>{item.detail}</p><small>OWNER · {item.owner} · OUTCOME · {item.outcome} · DUE · {item.deadline}</small></div><span>{item.severity}</span></div>)}{!guestExceptions.length&&<p className="fd-empty311">No escalated guest exception is currently recorded.</p>}</div></section>
  </div>

 </div>;
}
