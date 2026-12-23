"use client";
import {useDeeperHouseRisk,type DeeperHouseRisk} from '@/lib/use-deeper-house-risk';
import {OverviewCardSlot} from './OverviewCardSlot';
import {HOUSEKEEPING_ALERTS_PAUSED} from '@/domain/housekeeping-alerts';
import {TodayBirthdayProgramming} from './TodayBirthdayProgramming';
import {LoadingCard,SourceFeedback} from './LoadingFeedback';

import {Fragment,useEffect,useRef,useState,type ReactNode} from 'react';
import {DailyBriefNarrative} from './DailyBriefNarrative';
import Link from 'next/link';
import {useAccessSession} from './AccessGate';
import {Card} from './Primitives';
import {HouseConditionCard} from './HouseConditionCard';
import {TodayContextPanel,HouseProgrammingPanel,type TodayForecast} from './HouseTodayPanels';
import {PublishedHouseTeam} from './PublishedHouseTeam';
import {DeferredWorldGuestMap as WorldGuestMap} from './DeferredWorldGuestMap';
import {TomorrowLookAhead,type LookAheadGuestIntel} from './TomorrowLookAheadBridge';
import {TurnoverProgressCard} from './TurnoverProgressCard';
import {OverviewMetricGroups} from './OverviewMetricGroups';
import {OverviewKpiStatus,kpiStatusStyles} from './OverviewKpiStatus';
import {HouseGuestSignals} from './HouseGuestExperiencePulse';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {apapacho} from '@/config/properties/apapacho';
import {useTurnoverTrainingClock} from '@/lib/use-turnover-training-clock';
import dynamic from 'next/dynamic';
import {roomMapConfirmationValid} from '@/domain/overview-room-map';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {retainOverviewDisplay,CONTROL_CONFIRMATION_MAX_MS} from '@/domain/overview-display-continuity';
import {currentOverviewGuestFacts} from '@/domain/overview-guest-date';
import {OVERVIEW_DOB_REFRESH_MS} from '@/lib/overview-guest-intelligence-client';
import {staffOverviewAccess,staffContextSourceState,type StaffOverview,type StaffSection,type OperatingPicture,type StaffSourceState} from '@/domain/staff-overview';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useFrontDeskMilestone} from '@/lib/front-desk-startup';
import {useOverviewSource,OVERVIEW_OPERATIONAL_REFRESH_MS} from '@/lib/use-overview-source';
import {readOperationalOverview,mergeOperationalProgress} from '@/lib/overview-operational-response';
import {OVERVIEW_DOB_CONFIRMED,confirmedOverviewDob,withConfirmedOverviewDob,type OverviewDobConfirmation} from '@/domain/overview-dob-confirmation';
import type {OverviewSourceResult} from '@/domain/overview-source-result';
import styles from '@/app/operations/overview/overview.module.css';
import layout from './OverviewOperationalSurface.module.css';
import attentionStyles from './OverviewAttention.module.css';

const HouseInventoryMap=dynamic(()=>import('./OverviewInventoryMap'),{
 loading:()=><section aria-label="House inventory map"><p role="status">Current unit evidence is unconfirmed. Loading map…</p></section>,
});
const OverviewMapSubscription=dynamic(()=>import('./OverviewMapSubscription'),{ssr:false,loading:()=>null});

const WEATHER='https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,weather_code&hourly=precipitation_probability,precipitation&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1';
const label=(value:string)=>value.replaceAll('_',' ');

/** Both pages read the same server allowlist; Staff never mounts Owner source hooks. */
export function useOperationalOverview(surface:'house'|'staff'){
 const {profile,user,verification}=useAccessSession(),access=staffOverviewAccess(profile,surface),scope=clientSecurityIdentity(user,profile);
 const allowed=verification==='AUTHENTICATED'&&(surface==='staff'?access.page:Boolean(profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW')));
 const [calendarDate,setCalendarDate]=useState(()=>birthdayCalendarDate(new Date().toISOString())),[,expire]=useState(0);
 useEffect(()=>{let timer:ReturnType<typeof setTimeout>;const tick=()=>{clearTimeout(timer);const now=new Date(),date=birthdayCalendarDate(now.toISOString());setCalendarDate(date);timer=setTimeout(tick,Math.max(1,Date.parse(`${date}T00:00:00-06:00`)+86400000-now.getTime()))};tick();window.addEventListener?.('focus',tick);return()=>{clearTimeout(timer);window.removeEventListener?.('focus',tick)}},[]);
 const rawSource=useOverviewSource<StaffOverview>({primary:true,key:`overview-operational:${surface}:${calendarDate}`,url:`/api/operations/staff-overview${surface==='house'?'?surface=house&sections=condition':'?sections=1'}`,refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,enabled:allowed,accessScope:scope,decodeResponse:readOperationalOverview,mergeProgress:mergeOperationalProgress});
 useFrontDeskMilestone('condition',surface==='house'&&(!allowed||rawSource.latestAttempt==='FAILED'||Boolean(rawSource.value&&!rawSource.value.pendingSections?.includes('condition'))));
 const lifetime=JSON.stringify([scope,surface,calendarDate,allowed]),previous=useRef<{lifetime:string;value:StaffOverview}|null>(null);
 const [dobConfirmation,setDobConfirmation]=useState<{lifetime:string;value:OverviewDobConfirmation}|null>(null);
 useEffect(()=>{if(surface!=='house'||!allowed||!access.birthdays)return;const confirmed=(event:Event)=>{const value=(event as CustomEvent<OverviewDobConfirmation>).detail;if(confirmedOverviewDob(value,scope,calendarDate,Date.now()))setDobConfirmation({lifetime,value});};window.addEventListener(OVERVIEW_DOB_CONFIRMED,confirmed);return()=>window.removeEventListener(OVERVIEW_DOB_CONFIRMED,confirmed);},[surface,allowed,access.birthdays,scope,calendarDate,lifetime]);
 const latest=dobConfirmation?.lifetime===lifetime?withConfirmedOverviewDob(rawSource.value,dobConfirmation.value,scope,calendarDate,Date.now()):rawSource.value;
 const display=latest?retainOverviewDisplay(previous.current?.lifetime===lifetime?previous.current.value:null,latest,calendarDate,Date.now(),rawSource.latestAttempt==='FAILED'):null;
 const value=display?currentOverviewGuestFacts(display,calendarDate,Date.now()):display;
 useEffect(()=>{previous.current=allowed&&value?{lifetime,value}:null},[lifetime,value,allowed]);
 const bookedTimes=JSON.stringify(value?.context.data?.bookedBirthdays?.map(g=>g.confirmedAt)??[]);
 const confirmedAt=value?.context.data?.birthdayEvidence?.asOf,populationAt=value?.context.data?.dobCoverage?.populationAsOf,controlsAt=value?.condition.asOf,mapAt=value?.map.asOf;
 useEffect(()=>{const now=Date.now(),timers=[[confirmedAt,OVERVIEW_DOB_REFRESH_MS],[populationAt,OVERVIEW_DOB_REFRESH_MS],[controlsAt,CONTROL_CONFIRMATION_MAX_MS],[mapAt,CONTROL_CONFIRMATION_MAX_MS],...JSON.parse(bookedTimes).map((at:string)=>[at,OVERVIEW_DOB_REFRESH_MS])].map(([at,limit])=>Date.parse(String(at||''))+Number(limit)+1).filter(at=>Number.isFinite(at)&&at>=now).map(at=>setTimeout(()=>expire(n=>n+1),at-now));return()=>timers.forEach(clearTimeout)},[confirmedAt,populationAt,controlsAt,mapAt,bookedTimes,scope,calendarDate,allowed]);
 const source={...rawSource,value};
 const weather=useOverviewSource<TodayForecast>({key:'overview-weather',url:WEATHER,refreshMs:60*60_000,enabled:allowed&&access.weather,accessScope:scope});
 return {source,weather,allowed,calendarDate};
}

export function OverviewSectionState({section,compact=false}:{section:StaffSection<unknown>|undefined;compact?:boolean}){
 if(!section)return <p className={layout.source}>Reading authorized operational sources…</p>;
 if(compact)return section.state==='CURRENT'?null:<p className={layout.source} data-source-state={section.state}>{label(section.state)}{section.asOf?` · ${section.asOf}`:''}{section.state==='UNAVAILABLE'?' · Coverage unavailable.':''}</p>;
 const evidence=<p className={layout.source} data-source-state={section.state}>{label(section.state)} · {section.source}{section.asOf?` · confirmed ${section.asOf}`:''}{section.state==='UNAVAILABLE'?' · Complete source evidence is unavailable.':''}</p>;
 return section.state==='CURRENT'?<details className={layout.source}><summary>Source details</summary>{evidence}</details>:evidence;
}

function AuthorizedLink({href,children,className}:{href:string;children:ReactNode;className?:string}){
 const {profile}=useAccessSession();
 return canAccessProductionPath(profile,href==='/operations/automation#exceptions'?'/operations':href)?<Link href={href} prefetch={false} className={className}>{children}</Link>:<div className={className}>{children}</div>;
}

type OperatingRow={label:string;value:string;meta:string;assessment?:import('@/domain/overview-kpi-performance').KpiAssessment};
export function OperatingMetricGrid({picture,hideOverall=false}:{picture:OperatingPicture|null|undefined;hideOverall?:boolean}){
 const original:OperatingRow[]=picture?.metrics??(picture?[
  {label:'Occupancy',value:picture.occupancyPct==null?'Unavailable':`${picture.occupancyPct}%`,meta:picture.occupiedUnits==null?'Unit evidence unavailable':`Cloudbeds dashboard · ${picture.occupiedUnits} occupied/booked units`},
  ...([['Guests in house',picture.guests],['Arrivals today',picture.arrivals],['Departures today',picture.departures]] as const).map(([name,value])=>({label:name,value:value==null?'Unavailable':String(value),meta:'Canonical Cloudbeds PMS'})),
 ]:[]);
 const rows=hideOverall?original.filter(row=>row.label!=='Occupancy'):original;
 if(!rows.length)return null;
 return <div className={hideOverall?`${styles.metricGrid} ${styles.guestCounts}`:styles.metricGrid}>{rows.map(row=><div className={`${styles.metric} ${'assessment' in row?kpiStatusStyles.metric:''}`} data-kpi-status={'assessment' in row?row.assessment?.status:undefined} key={row.label}><span className={styles.metricLabel}>{row.label}</span><b className={styles.metricValue}>{row.value}</b><small className={styles.metricMeta}>{row.meta}</small>{'assessment' in row&&row.assessment&&<OverviewKpiStatus assessment={row.assessment}/>}</div>)}</div>;
}

/** Count-only operational indicators. Free-form management/financial records stay out. */
export function OperationalAttention({data,deeperRisk}:{data:StaffOverview|undefined;deeperRisk?:DeeperHouseRisk}){
 const controls=data?.condition.data?.controls,context=data?.context.data,priorities=data?.priorities;
 const visiblePriorities=priorities&&priorities.state!=='RESTRICTED'?priorities:null;
 const eligible=visiblePriorities?.state==='UNAVAILABLE'?null:visiblePriorities?.data;
 const summary=eligible?.alertCounts??(HOUSEKEEPING_ALERTS_PAUSED?null:eligible);
 const atRisk=deeperRisk?deeperRisk.count:summary?.atRisk;
 let alertCoverage='';
 if(visiblePriorities){
  if(!summary||atRisk==null)alertCoverage='Current Requirement alert count unavailable.';
  else if(deeperRisk?.lastConfirmed||visiblePriorities.state==='LAST_CONFIRMED')alertCoverage='Requirement alert counts are last confirmed.';
  else if(visiblePriorities.state==='INCOMPLETE'||eligible?.population==='INCOMPLETE')alertCoverage='Requirement alert counts have partial coverage.';
 }
 if(!controls&&!visiblePriorities&&!context)return null;
 const rows:Array<{label:string;title:string;detail:string;href:string}>=[];
 const blockCount=controls?.cloudbedsBlockedBeds;
 const blockSource=data?.condition.state;
 if(controls&&blockSource!=='RESTRICTED'){
  const known=blockCount!=null&&blockSource!=='UNAVAILABLE';
  if(!known||blockCount>0||blockSource==='LAST_CONFIRMED'){
   const title=known?`${blockCount} ${blockCount===1?'bed':'beds'} blocked in Cloudbeds${blockSource==='LAST_CONFIRMED'?' · last confirmed':''}`:'Cloudbeds bed-block count unavailable';
   rows.push({label:'Cloudbeds inventory',title,detail:'Counts distinct units flagged as blocked in the Cloudbeds housekeeping inventory. READY must not be inferred from assignment or routing alone.',href:'/operations/rooms'});
  }
 }
 if(!HOUSEKEEPING_ALERTS_PAUSED&&controls?.unconfirmedBeds)rows.push({label:'Physical readiness',title:`${controls.unconfirmedBeds} units with unconfirmed readiness`,detail:'Current physical readiness is not established. Cleaning and independent verification remain required.',href:'/operations/housekeeping'});
 if(!HOUSEKEEPING_ALERTS_PAUSED&&(controls?.turnover.atRisk||controls?.turnover.inspectionDue))rows.push({label:'Housekeeping readiness',title:`${controls.turnover.atRisk} turnovers at risk · ${controls.turnover.inspectionDue} awaiting verification`,detail:context?.verificationEvidence?.detail||'Independent verification is required.',href:'/operations/housekeeping'});
 if(controls?.exceptions.active)rows.push({label:'Operational exceptions',title:`${controls.exceptions.active} material exceptions`,detail:`${controls.exceptions.critical} critical · canonical operational follow-up required.`,href:'/operations/automation#exceptions'});
 if(controls?.maintenance.active)rows.push({label:'Maintenance',title:`${controls.maintenance.active} urgent or critical maintenance items`,detail:`${controls.maintenance.critical} critical · recorded operational controls.`,href:'/tools/maintenance'});
 if(summary&&(atRisk||summary.verificationRequired))rows.push({label:'Operational Requirements',title:atRisk==null?'Requirements at risk unavailable':`${atRisk} Requirements at risk`,detail:`${summary.verificationRequired} awaiting verification · ${summary.escalated} escalated · ${summary.overdue} overdue`,href:'/operations/automation'});
 if(context?.verificationEvidence?.state==='INCOMPLETE'||context?.verificationEvidence?.state==='UNAVAILABLE')rows.push({label:'Work evidence',title:'Housekeeping completion is not established',detail:context.verificationEvidence.detail,href:'/operations/housekeeping'});
 const primaryRows=rows.filter(row=>row.label!=='Work evidence');
 return <section className={`card ${attentionStyles.surface}`} data-overview-section="operational-attention"><div className={`cardhead ${attentionStyles.heading}`}><h3>Team operating work</h3></div><div className={attentionStyles.metrics}>{primaryRows.map(row=><AuthorizedLink href={row.href} key={row.label}><span><strong>{row.title}</strong><small>{row.label}</small></span><span className={attentionStyles.metricArrow} aria-hidden="true">→</span></AuthorizedLink>)}</div>{!HOUSEKEEPING_ALERTS_PAUSED&&rows.some(row=>row.label==='Work evidence')&&<div className={attentionStyles.coverage}><b>{context!.verificationEvidence!.state}</b><span>Housekeeping completion is not established</span></div>}{alertCoverage&&<p className={attentionStyles.footnote}>{alertCoverage}</p>}{!primaryRows.length&&!alertCoverage&&<p className={attentionStyles.clear}>No additional operating alerts to show.</p>}<details className={attentionStyles.details}><summary>Work &amp; source details</summary>{primaryRows.length>1&&<p className={attentionStyles.footnote}>Related counts may overlap; they are not separate incidents.</p>}<div className={attentionStyles.explanation}>{rows.map(row=><div className={attentionStyles.detailRow} key={row.label}><h4>{row.title}</h4><p>{row.label}{row.label==='Work evidence'?` · ${context!.verificationEvidence!.state}`:''}</p><p>{row.detail}</p><AuthorizedLink href={row.href}>Review source →</AuthorizedLink></div>)}<p>These counts do not establish completed or verified work. Recorded assignment, evidence and outcomes remain in the linked operating areas.</p></div></details></section>;
}

/** Shared presentation; only House Overview supplies authorized financial data. */
export function OverviewOperationalSurface({data,source,weather,announcement,heroFinancial,financialPulses,businessPlan,todayFinancial,yesterdayFinancial,onViewCountryGaps,countrySection,onOpenDobDetails,tomorrowGuestIntel,surface='house'}:{data:StaffOverview|undefined;source:OverviewSourceResult<StaffOverview>&{loading?:boolean;refresh?:()=>void};weather:OverviewSourceResult<TodayForecast>;announcement?:ReactNode;heroFinancial?:ReactNode;financialPulses?:ReactNode;businessPlan?:ReactNode;todayFinancial?:ReactNode;yesterdayFinancial?:ReactNode;onViewCountryGaps?:()=>void;countrySection?:StaffOverview['countries'];onOpenDobDetails?:()=>void;tomorrowGuestIntel?:LookAheadGuestIntel|null;surface?:'house'|'staff'}){
 const [briefDate,setBriefDate]=useState<string|null>(null);
 const risk=useDeeperHouseRisk(surface==='house');
 const deeperRisk=surface==='house'?risk:undefined;
 const trainingNow=useTurnoverTrainingClock();
 const {profile,user}=useAccessSession(),access=staffOverviewAccess(profile,surface),visible=(section:StaffSection<unknown>|undefined)=>section?.state!=='RESTRICTED';
 const pending=(key:keyof Omit<StaffOverview,'pendingSections'>)=>source.latestAttempt!=='FAILED'&&(!data||Boolean(data.pendingSections?.includes(key)));
 const condition=data?.condition.data,context=data?.context.data,summary=data?.priorities.data,controls=condition?.controls;
 const birthdayCountRetained=context?.birthdayEvidence?.state==='LAST_CONFIRMED';
 const contextStates:StaffSourceState[]=[data?.context.state??'UNAVAILABLE',data?.operatingDateConfirmed?'CURRENT':'UNAVAILABLE',...(source.state==='LAST_CONFIRMED'?['LAST_CONFIRMED' as const]:[])];
 if(access.turnover)contextStates.push(context?.turnoverEvidence?.state??(context?.turnovers==null?'UNAVAILABLE':'INCOMPLETE'),context?.verificationEvidence?.state??(context?.awaitingVerification==null?'UNAVAILABLE':'INCOMPLETE'));
 if(access.birthdays)contextStates.push(context?.birthdayEvidence?.state??(context?.birthdays==null?'UNAVAILABLE':'INCOMPLETE'));
 if(access.weather)contextStates.push(weather.value&&weather.state==='CURRENT'?'CURRENT':weather.value?'LAST_CONFIRMED':'UNAVAILABLE');
 const contextSection=data?.context?{...data.context,state:staffContextSourceState(contextStates)}:undefined;
 const countries=countrySection??data?.countries,country=countries?.data;
 const meta=!country?'Country population unavailable':surface==='staff'?
  `${country.representedGuests} / ${country.totalGuests} guests represented · ${country.uniqueCountries} countr${country.uniqueCountries===1?'y':'ies'} · ${country.unknownGuests} unresolved${countries?.state==='LAST_CONFIRMED'?' · Last confirmed':''}`:undefined;
 const date=data?.operatingDateConfirmed?data.operatingDate:'Operating date unavailable';
 const previousCalendarDate=new Date(Date.parse(birthdayCalendarDate(new Date().toISOString())+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 const houseYesterday=surface==='house'&&data?.yesterday.data?.date===previousCalendarDate?data.yesterday:undefined;
 const mapSource=data?.propertyId==='8335835769864192'?data.map:undefined;
 const mapSection=mapSource&&['CURRENT','LAST_CONFIRMED'].includes(mapSource.state)&&!roomMapConfirmationValid(mapSource,Date.now())?{...mapSource,state:'UNAVAILABLE' as const}:mapSource;
 const roof=data?.rooftop?.data,partialHeader=!access.condition||!(access.weather||access.turnover||access.birthdays)||!access.programming;
 const inventoryMap=visible(data?.map)&&access.map&&<OverviewCardSlot name="map" busy={pending('map')}> <Card title="House map" meta="Physical inventory · exact-unit evidence" className={styles.houseMap}><div data-overview-section="map"><HouseInventoryMap key={profile?clientSecurityIdentity(user,profile):'unavailable'} recoverReadiness={mapSection?.readinessUnavailable===true} map={source.latestAttempt==='FAILED'&&mapSection?.inventory?{...mapSection.inventory,current:false}:mapSection?.inventory} now={trainingNow} rooftop={roof}/><OverviewSectionState section={mapSection}/></div></Card> </OverviewCardSlot>;
 // Operational and financial readers settle independently; never gate ready sources on a slow sibling.
 return <>
 {access.map&&!mapSection?.readinessUnavailable&&mapSection?.workRevision!==undefined&&source.refresh&&profile&&(hasPermission(profile,'HOUSEKEEPING_VIEW')||hasPermission(profile,'FRONT_DESK_VIEW')&&hasPermission(profile,'BED_READY_VERIFY'))&&<OverviewMapSubscription identity={clientSecurityIdentity(user,profile)} map={mapSection} current={source.state==='CURRENT'} loading={Boolean(source.loading)} refresh={source.refresh}/>}
 {briefDate&&<DailyBriefNarrative mode="modal" date={briefDate} onClose={()=>setBriefDate(null)}/>}
 <div className={layout.overviewStatus}><SourceFeedback source={source} label="Operational overview"/>{source.latestAttempt!=='FAILED'&&!source.loading&&(surface==='staff'||!data||source.state==='LAST_CONFIRMED')&&<p role="status">{source.state==='LAST_CONFIRMED'?'LAST CONFIRMED · Retained information belongs only to this authorized session; original confirmation times remain in force.':data?'Saved operational sources loaded · original confirmation times shown on each card.':'Reading authorized saved operational sources…'}</p>}</div>
 <div key="overview-grid" data-overview-authority="CANONICAL_SERVER" className={`grid ${styles.overviewGrid} ${layout.grid} ${partialHeader?layout.partialHeader:''}`}>
 {access.condition&&visible(data?.condition)&&<OverviewCardSlot name="condition" busy={pending('condition')}><HouseConditionCard preflights={data?.preflights} preflightFailed={source.latestAttempt==='FAILED'} deeperRisk={deeperRisk} showUnconfirmedInstrument surface={surface} condition={data?.condition} priorities={data?.priorities} verificationDetail={context?.verificationEvidence?.detail} heroFinancial={heroFinancial} experienceAllowed={visible(data?.experience)&&access.experience}/></OverviewCardSlot>}
 {visible(data?.context)&&(access.weather||access.turnover||access.birthdays)&&<OverviewCardSlot name="context" busy={pending('context')}> <TodayContextPanel compactBirthday bookedBirthdayFailed={source.latestAttempt==='FAILED'} operatingDate={data?.operatingDate||''} dateLabelBasis="operating" pms={data?.today.asOf?{asOf:data.today.asOf}:null} pmsFailed={data?.today.state==='UNAVAILABLE'} weather={access.weather?weather.value:null} weatherFailed={access.weather&&weather.state!=='CURRENT'&&Boolean(weather.latestAttempt)} guestIntel={null} guestIntelFailed={true} workQueue={null} workQueueAttempted={true} workState={{}} blockedUnitIDs={new Set()} evidence={context} canonicalEvidence birthdayAllowed={access.birthdays} onOpenDobDetails={onOpenDobDetails} weatherAllowed={access.weather} className={layout.context} onOpenBrief={data?.operatingDateConfirmed&&canAccessProductionPath(profile,'/operations/briefing')?()=>setBriefDate(data.operatingDate):undefined}><OverviewSectionState section={contextSection}/></TodayContextPanel> </OverviewCardSlot>}
 {visible(data?.programming)&&access.programming&&<OverviewCardSlot name="programming" busy={pending('programming')}> <HouseProgrammingPanel className={layout.programming} operatingDate={data?.operatingDate||''} eventPreflight={{}} rows={data?.programming.data??null} calendarAccess={canAccessProductionPath(profile,'/tools/calendar')} eventsAccess={canAccessProductionPath(profile,'/operations/events')}>{access.birthdays&&<TodayBirthdayProgramming verifiedEmptyToday={context?.birthdayEvidence?.verifiedEmptyToday} evidenceMessage={context?.birthdayEvidence?.detail} bookedBirthdays={context?.bookedBirthdays} bookedBirthdayFailed={source.latestAttempt==='FAILED'} date={context?.birthdayDate??data?.calendarDate??''} count={birthdayCountRetained?null:context?.birthdays??null} lastConfirmedCount={context?.birthdayLastConfirmed?.today??(birthdayCountRetained?context?.birthdays??null:null)} names={context?.birthdayNames??context?.birthdayLastConfirmedNames} state={context?.birthdayEvidence?.state??'UNAVAILABLE'} confirmedAt={context?.birthdayEvidence?.asOf} history={context?.birthdayHistory}/>} {data?.tomorrow?.data&&<TomorrowLookAhead birthdayEntriesShownElsewhere={Boolean(context?.bookedBirthdays)} baseDate={data.operatingDate} projection={data.tomorrow.data} guestIntel={context?.birthdaysTomorrow!=null?tomorrowGuestIntel??null:null} guestFailed={data.tomorrow.data.birthdays==null}/>}<OverviewSectionState section={data?.programming}/></HouseProgrammingPanel> </OverviewCardSlot>}
 {announcement}
 {visible(data?.experience)&&access.experience&&<OverviewCardSlot name="signals" busy={pending('experience')}> <HouseGuestSignals/> </OverviewCardSlot>}
 {visible(data?.coverage)&&access.schedule&&<OverviewCardSlot name="coverage" busy={pending('coverage')}><PublishedHouseTeam data={data} surface={surface} loading={pending('coverage')} programmingPending={pending('programming')} showProgramming={access.programming} failed={source.latestAttempt==='FAILED'}><OverviewSectionState compact section={data?.coverage}/></PublishedHouseTeam></OverviewCardSlot>}
 {visible(countries)&&access.countries&&<OverviewCardSlot name="countries" busy={pending('countries')}> <Card title="House makeup · countries represented" meta={meta} className={styles.coverage}><div data-overview-section="countries"><WorldGuestMap sourcePresentation={pending('countries')&&!country?{state:'LOADING',label:'Reading saved country context',detail:'Authorized country information will fill this map when its saved source is available.'}:undefined} summary={country??undefined} retained={countries?.state==='LAST_CONFIRMED'} failed={countries?.state==='UNAVAILABLE'} confirmedAt={countries?.asOf||undefined} onViewGaps={onViewCountryGaps}/><OverviewSectionState section={countries}/></div></Card> </OverviewCardSlot>}
 {surface==='house'&&inventoryMap}
 {surface==='house'&&businessPlan}
 <Fragment key="financial-pulses">{financialPulses}</Fragment><OverviewCardSlot name="attention" busy={pending('priorities')}>{pending('priorities')?<LoadingCard label="Operational attention"/>:<OperationalAttention data={data} deeperRisk={deeperRisk}/>}</OverviewCardSlot>
 {visible(data?.today)&&access.picture&&<OverviewCardSlot name="today" busy={pending('today')}> <Card key="today" title="Today" meta={`${date} · refresh 60s`} className={styles.today}><div data-overview-section="today"><p className={styles.periodIntro}><strong>Live operating pulse.</strong> The Overview keeps the numbers needed to orient the house; detailed analysis stays in the source modules.</p><OperatingMetricGrid picture={data?.today.data} hideOverall={surface==='house'}/><OverviewSectionState section={data?.today}/><Fragment key="today-financial">{todayFinancial??(data?.categoryOccupancy?.today.data?<><OverviewMetricGroups items={data.categoryOccupancy.today.data}/><OverviewSectionState section={data.categoryOccupancy.today}/></>:null)}</Fragment></div></Card> </OverviewCardSlot>}
 {visible(data?.yesterday)&&access.picture&&<OverviewCardSlot name="yesterday" busy={pending('yesterday')}> <Card title="Yesterday" meta={surface==='house'?previousCalendarDate:data?.yesterday.data?.date||'Previous operating date'} className={styles.yesterday}><div data-overview-section="yesterday">{surface==='house'?<><p className={styles.periodIntro}>Previous calendar day · Mexico City. Pending figures are awaiting confirmation.</p><OperatingMetricGrid picture={houseYesterday?.data} hideOverall/><OverviewSectionState section={houseYesterday}/></>:<><p className={styles.periodIntro}><strong>Retained operating comparison.</strong> Observed counts at the displayed confirmation time; not full-day totals.</p><OperatingMetricGrid picture={data?.yesterday.data}/><OverviewSectionState section={data?.yesterday}/></>}{yesterdayFinancial??(data?.categoryOccupancy?.yesterday.data?<><OverviewMetricGroups items={data.categoryOccupancy.yesterday.data}/><OverviewSectionState section={data.categoryOccupancy.yesterday}/></>:null)}</div></Card> </OverviewCardSlot>}
 {access.turnover&&<OverviewCardSlot name="turnover" busy={pending('inspections')}> <div className={layout.turnover} data-overview-section="turnover-progress"><TurnoverProgressCard now={trainingNow} inspections={data?.inspections} inspectionDate={data?.operatingDateConfirmed?data.operatingDate:undefined} inspectionPending={pending('inspections')} retained={source.latestAttempt==='FAILED'} stats={data?.turnoverProgress?.data?.stats??{total:0,waiting:0,cleaning:0,inspection:0,ready:0,atRisk:0,sameDay:0,percent:null}} date={data?.turnoverProgress?.data?.date} sourceState={data?.turnoverProgress?.state||'UNAVAILABLE'} loading={!data?.turnoverProgress?.data} failed={data?.turnoverProgress?.state==='UNAVAILABLE'} invalidatedVerified={data?.turnoverProgress?.data?.invalidatedVerified}/></div> </OverviewCardSlot>}
 {surface==='staff'&&inventoryMap}
 <OverviewCardSlot name="note"> <div className={styles.sourceNote}><span>Sources · canonical Cloudbeds PMS + Guest Intelligence + House OS readiness + House Schedule + House Calendar + Open-Meteo</span><span>Existing property and data permissions apply</span></div></OverviewCardSlot>
 </div></>;
}
