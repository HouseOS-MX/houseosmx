"use client";
import {GuestScreeningLink} from '@/components/GuestScreeningSlots';
import {staleTime} from '@/domain/cloudbeds-display';
import {selectedHouseActivity} from '@/domain/coverage-activity-owner';
import {BookedStayBirthdays,BookedBirthdayConfirmations} from './BookedStayBirthdays';
import {CurrentWeatherIcon} from './CurrentWeatherIcon';
import {currentWeatherPresentation} from '@/domain/current-weather-presentation';
import {bookedBirthdayRows,hasUnexpiredBookedBirthday,type BookedBirthday} from '@/domain/booked-birthdays';
import {dobGapSummary} from '@/domain/dob-unresolved-positions';
import panel from './HouseTodayPanels.module.css';
import birthdayStyles from './BirthdayPresentation.module.css';
import {birthdayHistoryLabel} from './TodayBirthdayProgramming';
import {useEffect,useMemo,useState,type KeyboardEvent,type ReactNode} from "react";
import {CanonicalBirthdayCoverage} from './CanonicalBirthdayCoverage';
import {hasActiveBirthday} from './BirthdayCoverageBridge';
import {Card} from "@/components/Primitives";
import {birthdayCountsLabel,type assessBirthdaySource} from '@/domain/birthday-source';
import type {StaffContext,StaffProgramming,StaffSourceState} from '@/domain/staff-overview';
import type {ToolsState} from "@/domain/tools";
import {workRisk,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {effectiveCloudbedsWorkStatus} from "@/domain/cloudbeds-readiness";
import styles from "@/app/operations/overview/overview.module.css";

export type TodayForecast={current?:{temperature_2m:number;weather_code:number;is_day?:number};daily?:{precipitation_probability_max:number[];temperature_2m_max:number[];temperature_2m_min:number[]};hourly?:{time:string[];precipitation_probability:number[];precipitation:number[]}};
export type TodayBirthday={guestName:string;birthDate:string|null;checkIn:string|null;checkOut:string|null;status:string;birthdayDate:string|null;birthdayInDays:number|null};
export type TodayGuests={retained?:boolean;date:string;birthdays:TodayBirthday[];upcomingBirthdays:TodayBirthday[];birthdayHorizonDays:number;dobSync?:{status:"COMPLETE"|"PARTIAL"|"FAILED";lastConfirmedAt:string|null}};
const hourLabel=(hour:number)=>hour===24?"24:00":`${String(hour).padStart(2,"0")}:00`;

export function todayTurnoverStats(workQueue:CloudbedsWorkQueue|null,workState:Record<string,CloudbedsWorkState>,blockedUnitIDs:ReadonlySet<string>){
 const turnoverUnits=(workQueue?.turnover??[]).filter(i=>i.kind==="TURNOVER");
 const effectiveTurnoverStatus=(item:typeof turnoverUnits[number])=>effectiveCloudbedsWorkStatus(item,workState[item.id]?.status??"OPEN",Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)));
 const verifiedTurnovers=turnoverUnits.filter(i=>effectiveTurnoverStatus(i)==="VERIFIED").length,remainingTurnovers=Math.max(0,turnoverUnits.length-verifiedTurnovers);
 const inspectionDue=turnoverUnits.filter(i=>effectiveTurnoverStatus(i)==="SUBMITTED").length,atRiskTurnovers=turnoverUnits.filter(i=>{const status=effectiveTurnoverStatus(i);return Boolean(i.roomID&&blockedUnitIDs.has(i.roomID))||status!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(i,status))}).length;
 return{turnoverUnits,verifiedTurnovers,remainingTurnovers,inspectionDue,atRiskTurnovers};
}

const mexicoCityTime=new Intl.DateTimeFormat("en-GB",{
 timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
});

function MexicoCityClock(){
 const [time,setTime]=useState(()=>mexicoCityTime.format(Date.now()));
 useEffect(()=>{
  let timer:ReturnType<typeof setTimeout>;
  const sync=()=>{
   clearTimeout(timer);
   const now=Date.now();
   setTime(mexicoCityTime.format(now));
   timer=setTimeout(sync,60_000-now%60_000);
  };
  sync();
  if(typeof document!=="undefined")document.addEventListener?.("visibilitychange",sync);
  return ()=>{
   clearTimeout(timer);
   if(typeof document!=="undefined")document.removeEventListener?.("visibilitychange",sync);
  };
 },[]);
 return <time dateTime={time} suppressHydrationWarning>Mexico City · {time}</time>;
}

/** The Overview's exact presentation and calculation, reused by Front Desk. */
export function TodayContextPanel({operatingDate,contextState,pmsFailed,weather,weatherFailed,guestIntel,guestIntelFailed,workQueue,workQueueAttempted,workState,blockedUnitIDs,className="",onOpenBrief,frontDeskFlows,flowAsOf,dateLabelBasis="calendar",evidence,requirements,children,weatherAllowed=true,canonicalEvidence=false,birthdayAllowed=true,onOpenDobDetails,birthdayCalendarDate,birthdayEvidenceMessage,frontDeskBirthdayCoverage,birthdayAssessment,compactBirthday=false,birthdayPhase,birthdayNames,birthdayTomorrowNames,birthdayNamesRetained=false,birthdayHistory,birthdayVerification,bookedBirthdays,bookedBirthdayFailed=false}:{operatingDate:string;contextState?:StaffSourceState;pms:{asOf:string}|null;pmsFailed:boolean;weather:TodayForecast|null;weatherFailed:boolean;guestIntel:TodayGuests|null;guestIntelFailed:boolean;workQueue:CloudbedsWorkQueue|null;workQueueAttempted:boolean;workState:Record<string,CloudbedsWorkState>;blockedUnitIDs:ReadonlySet<string>;className?:string;onOpenBrief?:()=>void;flowAsOf?:string;frontDeskFlows?:{arrivals:number;pendingArrivalUnits:number;departures:number;pendingDepartureUnits:number}|null;dateLabelBasis?:"calendar"|"operating";evidence?:StaffContext|null;requirements?:ReactNode;children?:ReactNode;weatherAllowed?:boolean;canonicalEvidence?:boolean;birthdayAllowed?:boolean;onOpenDobDetails?:()=>void;birthdayCalendarDate?:string;birthdayEvidenceMessage?:string;frontDeskBirthdayCoverage?:ReactNode|((render:(indicator:ReactNode,details?:ReactNode)=>ReactNode)=>ReactNode);birthdayAssessment?:ReturnType<typeof assessBirthdaySource>;compactBirthday?:boolean;birthdayPhase?:string;birthdayNames?:string[];birthdayTomorrowNames?:string[];birthdayVerification?:string[]|null;bookedBirthdays?:BookedBirthday[];bookedBirthdayFailed?:boolean;birthdayNamesRetained?:boolean;birthdayHistory?:Array<{name:string;reason:string}>}){
 const {turnoverUnits,verifiedTurnovers,remainingTurnovers,inspectionDue,atRiskTurnovers}=todayTurnoverStats(workQueue,workState,blockedUnitIDs);
 const workQueueSource={latestAttempt:workQueueAttempted};
 const displayDate=(operatingDate&&!/^\d{4}-\d{2}-\d{2}$/.test(operatingDate))||(dateLabelBasis==='operating'&&!operatingDate)
  ?null:dateLabelBasis==='operating'?new Date(`${operatingDate}T12:00:00-06:00`):new Date();
 const parts=displayDate&&Number.isFinite(displayDate.getTime())
  ?new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",day:"2-digit",month:"long",year:"numeric"}).formatToParts(displayDate):null;
 const part=(type:string)=>parts?.find(item=>item.type===type)?.value;
 const todayLabel=parts?<b className={panel.date}>
  <span className={panel.fullDate}>{parts.map(item=>item.value).join("").toUpperCase()}</span>
  <span aria-hidden="true" className={panel.day}>{part("day")}</span>
  <span aria-hidden="true" className={panel.weekday}>{part("weekday")}</span>
  <span aria-hidden="true" className={panel.month}>{part("month")} {part("year")}</span>
 </b>:<b>Operating date unavailable</b>;
 const rain=weather?.daily?.precipitation_probability_max?.[0],high=weather?.daily?.temperature_2m_max?.[0],low=weather?.daily?.temperature_2m_min?.[0];
 const rainWindow=useMemo(()=>{const hourly=weather?.hourly;if(!hourly?.time?.length)return null;const nowHour=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",hourCycle:"h23"}).format(new Date()));const rows=hourly.time.map((time,index)=>({hour:Number(time.slice(11,13)),probability:hourly.precipitation_probability?.[index]??0,amount:hourly.precipitation?.[index]??0})),qualifies=(row:{probability:number;amount:number})=>row.amount>=.1||row.probability>=40,startIndex=rows.findIndex(row=>row.hour>=nowHour&&qualifies(row));if(startIndex<0)return null;let endIndex=startIndex;while(endIndex+1<rows.length&&rows[endIndex+1].hour===rows[endIndex].hour+1&&qualifies(rows[endIndex+1]))endIndex++;const window=rows.slice(startIndex,endIndex+1);return{start:hourLabel(rows[startIndex].hour),end:hourLabel(Math.min(24,rows[endIndex].hour+1)),peak:Math.max(...window.map(r=>r.probability)),amount:window.reduce((sum,r)=>sum+r.amount,0)}},[weather]);
 const currentWeather=!weatherFailed&&weather?.current&&Number.isFinite(weather.current.temperature_2m)?weather.current:null;
 const weatherValue=weatherFailed?"Weather unavailable":weather?currentWeather?`${Math.round(currentWeather.temperature_2m)}°C · ${currentWeatherPresentation(currentWeather.weather_code).label}`:"Weather unavailable":"Loading weather",weatherMeta=weather?rainWindow?`Rain expected ${rainWindow.start}–${rainWindow.end} · peak ${rainWindow.peak}% · ~${rainWindow.amount.toFixed(1)} mm · High ${high==null?"—":Math.round(high)+"°"} / Low ${low==null?"—":Math.round(low)+"°"}`:`High ${high==null?"—":Math.round(high)+"°"} / Low ${low==null?"—":Math.round(low)+"°"}${rain==null?"":" · "+rain+"% rain"}`:weatherFailed?"Manual weather check required":"Open-Meteo · CDMX";
 let birthdayKnown=Array.isArray(guestIntel?.birthdays),birthdaysToday=guestIntel?.birthdays??[],upcomingBirthdays=guestIntel?.upcomingBirthdays??birthdaysToday,birthdaysTomorrow=upcomingBirthdays.filter(g=>g.birthdayInDays===1),laterBirthdays=upcomingBirthdays.filter(g=>(g.birthdayInDays??-1)>1),birthdayValue=birthdayKnown?birthdaysToday.length?`${birthdaysToday.length} birthday${birthdaysToday.length===1?"":"s"} today`:birthdaysTomorrow.length?`${birthdaysTomorrow.length} birthday${birthdaysTomorrow.length===1?"":"s"} tomorrow`:laterBirthdays.length?`${laterBirthdays.length} upcoming birthday${laterBirthdays.length===1?"":"s"}`:"No birthday alert":guestIntelFailed?"Birthday data unavailable":"Checking birthdays",dobConfirmedLabel=guestIntel?.dobSync?.lastConfirmedAt?new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"}).format(new Date(guestIntel.dobSync.lastConfirmedAt)):null,dobFreshnessMeta=guestIntelFailed&&guestIntel?"Last confirmed · latest refresh unavailable":guestIntel?.retained?`Last confirmed ${dobConfirmedLabel??"time unavailable"} · refreshing${guestIntel.dobSync?.status!=="COMPLETE"?" · latest refresh incomplete":""}`:guestIntel?.dobSync?.status==="COMPLETE"?`${dobConfirmedLabel?`Confirmed ${dobConfirmedLabel} · `:""}DOB refresh complete`:guestIntel?.dobSync?`${dobConfirmedLabel?`Last confirmed ${dobConfirmedLabel} · `:""}latest DOB refresh incomplete`:guestIntelFailed?"DOB freshness unavailable":"DOB freshness pending",birthdayDetail=birthdayKnown&&guestIntel?birthdaysToday.length?`${birthdaysToday.slice(0,3).map(g=>g.guestName).join(" · ")}${birthdaysToday.length>3?` · +${birthdaysToday.length-3} more`:""}${birthdaysTomorrow.length?` · ${birthdaysTomorrow.length} tomorrow`:""} · Cloudbeds DOB`:birthdaysTomorrow.length?`${birthdaysTomorrow.slice(0,3).map(g=>g.guestName).join(" · ")} · prepare today${laterBirthdays.length?` · ${laterBirthdays.length} later this week`:""}`:laterBirthdays.length?`${laterBirthdays[0].guestName} · in ${laterBirthdays[0].birthdayInDays} days${laterBirthdays.length>1?` · +${laterBirthdays.length-1} later`:""} · ${guestIntel.birthdayHorizonDays}-day scan`:`No birthday during stay in the next ${guestIntel.birthdayHorizonDays} days`:guestIntelFailed?"Guest Intelligence permission or Cloudbeds profile data unavailable":"Cloudbeds Guest Intelligence",birthdayMeta=`${birthdayDetail} · ${dobFreshnessMeta}`;
 if(evidence||birthdayAssessment){
  const restricted=evidence?.birthdayEvidence?.state==='RESTRICTED';
  const counts=birthdayAssessment?.counts??{today:evidence?.birthdays??null,tomorrow:evidence?.birthdaysTomorrow??null,later:evidence?.laterBirthdays??null,upcoming:null};
  const last=birthdayAssessment&&(birthdayAssessment.phase==='EXPIRED'||birthdayAssessment.phase==='LAST_CONFIRMED')?birthdayAssessment.lastConfirmed:evidence?.birthdayLastConfirmed;
  birthdayValue=restricted?'Restricted':last?'Last confirmed · '+birthdayCountsLabel(last):birthdayCountsLabel(counts);
  birthdayMeta=restricted?'Birthday information is restricted.':birthdayAssessment?.message||evidence?.birthdayEvidence?.detail||'Birthday source evidence unavailable';
  if(!restricted&&!last&&counts.today===null&&counts.tomorrow===null&&counts.later===null){
   const phase=birthdayAssessment?.phase??evidence?.birthdayEvidence?.state;
   birthdayValue=phase==='EXPIRED'||birthdayMeta.includes('expired')?'Birthday check expired':birthdayMeta.includes('failed')?'Birthday check failed':phase==='INCOMPLETE'?'Birthday check incomplete':'Birthday data unavailable';
  }
  const asOf=birthdayAssessment?.asOf??evidence?.birthdayEvidence?.asOf;
  if(asOf&&!restricted)birthdayMeta+=' · confirmed '+asOf;
 }
 const names=birthdayAllowed?(birthdayNames??evidence?.birthdayNames??evidence?.birthdayLastConfirmedNames??[]):[];
 const tomorrowNames=birthdayAllowed?(birthdayTomorrowNames??evidence?.birthdayTomorrowNames??[]):[];
 const retainedNames=birthdayNamesRetained||birthdayAssessment?.phase==='LAST_CONFIRMED'||birthdayAssessment?.phase==='EXPIRED'||evidence?.birthdayEvidence?.state==='LAST_CONFIRMED'||Boolean(!evidence?.birthdayNames?.length&&evidence?.birthdayLastConfirmedNames?.length);
 const history=birthdayAllowed?(birthdayHistory??evidence?.birthdayHistory??[]):[];
 const countPhase=birthdayPhase??birthdayAssessment?.phase??evidence?.birthdayEvidence?.state;
 const retainedCount=countPhase==='EXPIRED'||countPhase==='LAST_CONFIRMED';
 const suppliedCount=birthdayAssessment?birthdayAssessment.counts.today:evidence?.birthdays;
 const todayCount=retainedCount?null:suppliedCount;
 const previousCounts=birthdayAssessment?.lastConfirmed??evidence?.birthdayLastConfirmed;
 const previousSummary=retainedCount&&previousCounts?'Last confirmed · '+birthdayCountsLabel(previousCounts):null;
 const previousCount=birthdayAssessment?.lastConfirmed?.today??evidence?.birthdayLastConfirmed?.today??(retainedCount?suppliedCount:null);
 const booked=birthdayAllowed?(bookedBirthdays??evidence?.bookedBirthdays):undefined;
 const visibleBooked=bookedBirthdayRows(booked,birthdayCalendarDate??evidence?.birthdayDate??'',Date.now(),bookedBirthdayFailed);
 const bookedCount=new Set(visibleBooked.map(g=>JSON.stringify([g.guestID,g.birthdayDate,g.stayStatus]))).size;
 if(booked&&birthdayAllowed)birthdayValue=bookedCount?`${bookedCount} birthday${bookedCount===1?'':'s'} during booked stays`:`In-house birthdays today: ${todayCount??'unknown'}`;
 const verifiedEmpty=birthdayAllowed&&countPhase==='CURRENT'&&todayCount===0&&
  (birthdayAssessment?.verifiedEmptyToday??evidence?.birthdayEvidence?.verifiedEmptyToday);
 if(verifiedEmpty&&!bookedCount)birthdayValue='No birthdays today';
 if(retainedCount&&birthdayAllowed&&!bookedCount)birthdayValue='In-house birthdays today: unknown';
 const dailyCountLine=booked&&!retainedCount?<small>In-house birthdays today: {todayCount??'unknown'}</small>:null;
 const verify=birthdayAllowed&&birthdayPhase!=='RESTRICTED'&&evidence?.birthdayEvidence?.state!=='RESTRICTED'?(birthdayVerification!==undefined?birthdayVerification:evidence?.birthdayVerification):undefined;
 const needsBirthdayVerification=Boolean(verify?.length);
 if(needsBirthdayVerification&&!visibleBooked.some(g=>g.phase==='CURRENT')&&!(todayCount&&todayCount>0))birthdayValue='Birthday today to verify';
 const nameLine=booked?<><BookedStayBirthdays arrivalFirst rows={booked} date={birthdayCalendarDate??evidence?.birthdayDate??''} failed={bookedBirthdayFailed} showDetails={false}/>{!compactBirthday&&dailyCountLine}</>:names.length||tomorrowNames.length?<p className={birthdayStyles.names} data-birthday-names>{retainedNames?'LAST CONFIRMED · ':''}{names.length?<>{names.join(' · ')} · Today</>:null}{names.length&&tomorrowNames.length?' · ':''}{tomorrowNames.length?<>{tomorrowNames.join(' · ')} · Tomorrow</>:null}</p>:compactBirthday&&todayCount===0?<small>No confirmed birthdays today.</small>:null;
 const partialCoverage=compactBirthday&&birthdayAllowed&&/partial.*coverage/i.test(birthdayMeta);
 const confirmation=birthdayAssessment?.asOf??evidence?.birthdayEvidence?.asOf;
 const dobCoverage=evidence?.dobCoverage??(evidence?.birthdayEvidence?.state!=='RESTRICTED'?evidence?.historicalDob:undefined);
 const past=evidence?.historicalTurnover;
 const turnoverRestricted=evidence?.turnoverEvidence?.state==='RESTRICTED';
 const retainedTurnover=!turnoverRestricted&&evidence?.turnovers==null&&past?.date===operatingDate?past:null;
 const turnoverCount=evidence?.turnovers??retainedTurnover?.count;
 const stale=frontDeskFlows!==undefined?staleTime(flowAsOf):turnoverRestricted?null:staleTime(retainedTurnover?.asOf??evidence?.turnoverEvidence?.asOf);
 const birthdayCopy=(indicator?:ReactNode,coverageDetails?:ReactNode)=><><div className={birthdayStyles.cardHeading} data-birthday-heading data-compact={compactBirthday}><div className={`${birthdayStyles.headline} ${panel.headline}`}><span>Birthday alert</span><b style={(canonicalEvidence||typeof frontDeskBirthdayCoverage==='function')&&hasActiveBirthday(birthdayValue)?{color:"var(--red)"}:undefined}>{birthdayValue}</b></div>{indicator&&<div className={`${birthdayStyles.indicator} ${panel.cake}`}>{indicator}</div>}</div>{nameLine}{verify===null?<small>Birthday verification unavailable.</small>:verify?.map(name=><p className={birthdayStyles.row} key={name}><b>{name}</b><span className={birthdayStyles.guestMeta}> · Birthday today in the Daily Brief · Verify guest profile</span></p>)}{retainedCount&&birthdayAllowed&&previousCount!=null&&<small className={birthdayStyles.freshness} data-birthday-last-confirmed-count>Last confirmed in-house birthdays today: {previousCount}</small>}{compactBirthday?<>
  <details className={birthdayStyles.details} data-birthday-explanation><summary>Birthday details</summary>
  {dailyCountLine}
  <small className={birthdayStyles.freshness} data-birthday-freshness>{birthdayPhase||birthdayAssessment?.phase||evidence?.birthdayEvidence?.state||'UNAVAILABLE'} · {confirmation?<>confirmed <time dateTime={confirmation}>{new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(confirmation))}</time></>:'confirmation unavailable'}{partialCoverage?' · Partial DOB coverage':''}</small>
  {previousSummary&&<p>{previousSummary}</p>}{birthdayCalendarDate&&<p>Birthday calendar date · {birthdayCalendarDate} · CDMX</p>}<p>{birthdayEvidenceMessage||birthdayAssessment?.message||birthdayMeta}</p>{partialCoverage&&<p data-birthday-coverage>Partial DOB coverage; missing DOBs or unidentified guest positions may hide additional birthdays.</p>}{booked&&<BookedBirthdayConfirmations rows={booked} date={birthdayCalendarDate??evidence?.birthdayDate??''} failed={bookedBirthdayFailed}/>} {coverageDetails}{canonicalEvidence&&birthdayAllowed&&<p data-birthday-dob-details>DOB coverage · {staleTime(dobCoverage?.populationAsOf)&&'STALE · '}{dobCoverage?.dobCoverageStatus==='AVAILABLE'?`${dobCoverage.dobKnown}/${dobCoverage.expectedGuests} DOBs · ${dobCoverage.coveragePct==null?'Rate unavailable':dobCoverage.coveragePct.toFixed(1)+'%'} · ${dobGapSummary(dobCoverage)}${!dobCoverage.populationComplete?' · incomplete profiles':''}`:'Current DOB coverage unavailable'} · In-house as of {dobCoverage?.populationAsOf??'unavailable'} · DOB evidence {dobCoverage?.dobEvidenceAsOf??'unavailable'}</p>}{history.map((h,i)=><p key={i}>Historical birthday · {h.name} · {birthdayHistoryLabel(h.reason)}</p>)}</details>
 </>:<small>{previousSummary&&<>{previousSummary} · </>}{birthdayCalendarDate&&<>Birthday calendar date · {birthdayCalendarDate} · CDMX<br/></>}{birthdayMeta}{birthdayEvidenceMessage&&<> · {birthdayEvidenceMessage}</>}</small>}</>;
 return ( <Card title="Today · context" meta={stale?`CLOUDBEDS STALE · ${stale} CDMX`:contextState&&contextState!=="CURRENT"?contextState.replaceAll("_"," "):pmsFailed?"PMS unavailable":"CDMX"} className={`${styles.context} ${className} ${panel.today}`}><div className={`${styles.contextGrid} ${panel.context}`} data-flows={frontDeskFlows!==undefined} data-source-state={contextState} data-overview-context-authority={canonicalEvidence?"CANONICAL_SERVER":undefined}><div className={styles.contextCell} {...(onOpenBrief?{role:"button",tabIndex:0,"aria-label":"Open Daily House Brief",onClick:onOpenBrief,onKeyDown:(event:KeyboardEvent<HTMLDivElement>)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();onOpenBrief();}},style:{cursor:"pointer"}}:{})}>{todayLabel}<small className={panel.brief}><MexicoCityClock/>{onOpenBrief&&<u>Open Daily Brief →</u>}</small></div><GuestScreeningLink place="today"/><div className={`${styles.contextCell} ${panel.weather}`}><span>Weather</span><b>{weatherAllowed?<><CurrentWeatherIcon code={currentWeather?.weather_code} isDay={currentWeather?.is_day}/>{weatherValue}</>:"Restricted"}</b><small>{weatherAllowed?weatherMeta:"Weather is restricted for this profile."}</small></div>
   {frontDeskFlows !== undefined ? (
    <div className={`${styles.contextFlows} ${panel.flows}`}>
     <div className={styles.contextCell}><span>Arrivals</span><b>{frontDeskFlows?frontDeskFlows.arrivals:"—"}</b><small>{frontDeskFlows?`${frontDeskFlows.pendingArrivalUnits} units pending`:"Cloudbeds"}</small></div>
     <div className={styles.contextCell}><span>Departures</span><b>{frontDeskFlows?frontDeskFlows.departures:"—"}</b><small>{frontDeskFlows?`${frontDeskFlows.pendingDepartureUnits} units still in house`:"Cloudbeds"}</small></div>
    </div>
   ) : (
    <div className={`${styles.contextCell} ${panel.turnover}`} data-numeric={evidence?evidence.turnoverEvidence?.state!=="RESTRICTED"&&typeof turnoverCount==="number":!!workQueue}><span>Turnover units</span><b>{evidence?evidence.turnoverEvidence?.state==='RESTRICTED'?'Restricted':turnoverCount==null?"Unavailable":String(turnoverCount):workQueue?String(turnoverUnits.length):workQueueSource.latestAttempt?"Unavailable":"Refreshing"}</b></div>
   )}
   {requirements&&<div className={panel.requirements} data-context-requirements>{requirements}</div>}
   <div data-frontdesk-birthday-cell={!canonicalEvidence&&frontDeskBirthdayCoverage?"true":undefined} className={`${styles.contextCell} ${(evidence?(evidence.birthdays??0)>0||(evidence.birthdaysTomorrow??0)>0:birthdaysToday.length||birthdaysTomorrow.length)?styles.birthdayAlert:""}`} data-birthday-card>{!canonicalEvidence&&typeof frontDeskBirthdayCoverage==='function'?frontDeskBirthdayCoverage((indicator,details)=><div className={birthdayStyles.card} data-birthday-copy="true">{birthdayCopy(indicator,details)}</div>):<div className={birthdayStyles.card} data-birthday-copy="true">{birthdayCopy(canonicalEvidence&&birthdayAllowed?<CanonicalBirthdayCoverage concise={compactBirthday} coverage={dobCoverage} birthdayToday={needsBirthdayVerification||(booked?hasUnexpiredBookedBirthday(booked,birthdayCalendarDate??evidence?.birthdayDate??''):evidence?.birthdayActive)} onOpen={onOpenDobDetails}/>:!canonicalEvidence&&typeof frontDeskBirthdayCoverage!=='function'?frontDeskBirthdayCoverage:undefined)}</div>}</div></div>{children}</Card>);
}

export function HouseProgrammingPanel({preflights,tools,operatingDate,eventPreflight,className="",calendarAccess=true,eventsAccess=false,children,rows}:{preflights?:import("@/domain/house-preflights").Preflight[];tools?:ToolsState;rows?:StaffProgramming[]|null;operatingDate:string;eventPreflight:Record<string,string>;className?:string;calendarAccess?:boolean;eventsAccess?:boolean;children?:ReactNode}){
 const todayCalendarItems=useMemo(()=>rows??(tools?.calendarEvents||[]).filter(i=>i.date===operatingDate&&!i.briefArchive&&!i.recurrenceArchived&&["EVENT","ACTIVITY"].includes(i.type)&&i.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start)),[rows,tools?.calendarEvents,operatingDate]);
 const activeActivity=selectedHouseActivity<(typeof todayCalendarItems)[number]>(todayCalendarItems),activeEvent=todayCalendarItems.find(i=>i.type==="EVENT"),activeEventPlan=activeEvent?tools?.eventPlans.find(p=>p.eventId===activeEvent.id&&p.status==="PUBLISHED"):undefined,extraCalendarItems=Math.max(0,todayCalendarItems.length-(activeActivity?1:0)-(activeEvent?1:0));
 const eventDescription=activeEvent&&(activeEventPlan?.guestPromise||('promise' in activeEvent?activeEvent.promise:undefined)||activeEventPlan?.intention);
 const activityLocation=activeActivity?.location?.trim()||'';
 const statusFor=(id:string)=>{
  const hold=rows?rows.find(row=>row.id===id)?.readiness:eventPreflight[id];
  if(hold&&hold!=='UNKNOWN'&&hold!=='READY')return hold.replaceAll('_',' ');
  const preflight=preflights?.find(item=>item.eventId===id);
  return preflight?(preflight.ready?'Ready':'Incomplete'):'Unconfirmed';
 };
 if(rows===null)return <section className={`card ${styles.eventCard} ${className} ${panel.program}`}><div className={styles.eventDay}>TODAY · HOUSE CALENDAR · ACTIVITY + EVENT</div><h2>House programming unavailable</h2><p>Published programming could not be established from the authorized source.</p>{children}</section>;
 return (
  <section className={`card ${styles.eventCard} ${className} ${panel.program}`}>
   <div className={panel.calendar} data-program-heading="TODAY · HOUSE CALENDAR · ACTIVITY + EVENT"><span>House calendar</span><span>{operatingDate}{extraCalendarItems?` · +${extraCalendarItems} MORE`:""}</span></div>
   <h2>{activeActivity||activeEvent?"Today’s house programming":"No published activity or event today"}</h2>
   <div className={panel.entry} data-program-item="activity">
    <span>Daily activity</span>
    {activeActivity?<><h3>{activeActivity.title}</h3>
     <b aria-label="Activity time">{activeActivity.start}–{activeActivity.end}</b>
     <div><span aria-label="Calendar location · as recorded">{activityLocation||"Not recorded"}</span> · <span aria-label="Activity owner · Calendar">{activeActivity.owner}</span>{preflights&&<> · {statusFor(activeActivity.id)}</>}</div>
    </>:<div>Not published</div>}
   </div>
   <div className={panel.entry} data-program-item="event">
    <span>Event</span>
    {activeEvent?<><h3>{activeEvent.title}</h3>
     <b aria-label="Event time">{activeEvent.start}–{activeEvent.end}</b>
     <div>{activeEvent.location} · <span aria-label="Event owner · readiness">{activeEvent.owner} · {statusFor(activeEvent.id)}</span></div>
     {eventDescription&&<p>{eventDescription}</p>}
    </>:<div>Not published</div>}
   </div>
   {children}
   {calendarAccess?<a className={panel.link} href="/tools/calendar">Open House Calendar →</a>:eventsAccess?<a className={panel.link} href="/operations/events">Open Event Command →</a>:<span className={panel.link}>House Calendar · access restricted</span>}
  </section>
 );
}
