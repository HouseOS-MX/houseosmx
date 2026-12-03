"use client";
import {OverviewCardSlot} from './OverviewCardSlot';
import {HOUSEKEEPING_ALERTS_PAUSED} from '@/domain/housekeeping-alerts';
import {HouseMapStatusIcon,HouseMapLegend} from './HouseMapStatus';
import mapStyles from './HouseMapStatus.module.css';
import {TodayBirthdayProgramming} from './TodayBirthdayProgramming';
import {LoadingCard,SourceFeedback} from './LoadingFeedback';

import {Fragment,useEffect,useRef,useState,type ReactNode} from 'react';
import {DailyBriefNarrative} from './DailyBriefNarrative';
import Link from 'next/link';
import {useAccessSession} from './AccessGate';
import {Card} from './Primitives';
import {HouseConditionCard} from './HouseConditionCard';
import {TodayContextPanel,HouseProgrammingPanel,type TodayForecast} from './HouseTodayPanels';
import {HouseCoverage} from './HouseCoverage';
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
import {displayRoomMap,roomMapConfirmationValid} from '@/domain/overview-room-map';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {retainOverviewDisplay,CONTROL_CONFIRMATION_MAX_MS} from '@/domain/overview-display-continuity';
import {currentOverviewGuestFacts} from '@/domain/overview-guest-date';
import {OVERVIEW_DOB_REFRESH_MS} from '@/lib/overview-guest-intelligence-client';
import {staffOverviewAccess,staffContextSourceState,type StaffOverview,type StaffSection,type OperatingPicture,type StaffSourceState} from '@/domain/staff-overview';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useOverviewSource,OVERVIEW_OPERATIONAL_REFRESH_MS} from '@/lib/use-overview-source';
import {readOperationalOverview,mergeOperationalProgress} from '@/lib/overview-operational-response';
import {OVERVIEW_DOB_CONFIRMED,confirmedOverviewDob,withConfirmedOverviewDob,type OverviewDobConfirmation} from '@/domain/overview-dob-confirmation';
import type {OverviewSourceResult} from '@/domain/overview-source-result';
import styles from '@/app/operations/overview/overview.module.css';
import layout from './OverviewOperationalSurface.module.css';
import attentionStyles from './OverviewAttention.module.css';

const WEATHER='https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,weather_code&hourly=precipitation_probability,precipitation&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1';
const label=(value:string)=>value.replaceAll('_',' ');
const floorDescriptors:Record<number,string>={1:'Reception · rooms · bathrooms',2:'Coworking · terrace · storage',3:'Rooms · bathrooms · storage',4:'Rooftop bar · terrace · bathrooms · kitchen'};

/** Both pages read the same server allowlist; Staff never mounts Owner source hooks. */
export function useOperationalOverview(surface:'house'|'staff'){
 const {profile,user,verification}=useAccessSession(),access=staffOverviewAccess(profile,surface),scope=clientSecurityIdentity(user,profile);
 const allowed=verification==='AUTHENTICATED'&&(surface==='staff'?access.page:Boolean(profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW')));
 const [calendarDate,setCalendarDate]=useState(()=>birthdayCalendarDate(new Date().toISOString())),[,expire]=useState(0);
 useEffect(()=>{let timer:ReturnType<typeof setTimeout>;const tick=()=>{clearTimeout(timer);const now=new Date(),date=birthdayCalendarDate(now.toISOString());setCalendarDate(date);timer=setTimeout(tick,Math.max(1,Date.parse(`${date}T00:00:00-06:00`)+86400000-now.getTime()))};tick();window.addEventListener?.('focus',tick);return()=>{clearTimeout(timer);window.removeEventListener?.('focus',tick)}},[]);
 const rawSource=useOverviewSource<StaffOverview>({key:`overview-operational:${surface}:${calendarDate}`,url:`/api/operations/staff-overview${surface==='house'?'?surface=house':'?sections=1'}`,refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,enabled:allowed,accessScope:scope,decodeResponse:readOperationalOverview,mergeProgress:mergeOperationalProgress});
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
 return <p className={layout.source} data-source-state={section.state}>{label(section.state)} · {section.source}{section.asOf?` · confirmed ${section.asOf}`:''}{section.state==='UNAVAILABLE'?' · Complete source evidence is unavailable.':''}</p>;
}

function AuthorizedLink({href,children,className}:{href:string;children:ReactNode;className?:string}){
 const {profile}=useAccessSession();
 return canAccessProductionPath(profile,href)?<Link href={href} prefetch={false} className={className}>{children}</Link>:<div className={className}>{children}</div>;
}

export function OperatingMetricGrid({picture}:{picture:OperatingPicture|null|undefined}){
 const rows=picture?.metrics??(picture?[
  {label:'Occupancy',value:picture.occupancyPct==null?'Unavailable':`${picture.occupancyPct}%`,meta:picture.occupiedUnits==null?'Unit evidence unavailable':`Cloudbeds dashboard · ${picture.occupiedUnits} occupied/booked units`},
  ...([['Guests in house',picture.guests],['Arrivals today',picture.arrivals],['Departures today',picture.departures]] as const).map(([name,value])=>({label:name,value:value==null?'Unavailable':String(value),meta:'Canonical Cloudbeds PMS'})),
 ]:[]);
 return <div className={styles.metricGrid}>{rows.map(row=><div className={`${styles.metric} ${'assessment' in row?kpiStatusStyles.metric:''}`} data-kpi-status={'assessment' in row?row.assessment?.status:undefined} key={row.label}><span className={styles.metricLabel}>{row.label}</span><b className={styles.metricValue}>{row.value}</b><small className={styles.metricMeta}>{row.meta}</small>{'assessment' in row&&row.assessment&&<OverviewKpiStatus assessment={row.assessment}/>}</div>)}</div>;
}

/** Count-only operational indicators. Free-form management/financial records stay out. */
export function OperationalAttention({data}:{data:StaffOverview|undefined}){
 const controls=data?.condition.data?.controls,context=data?.context.data,priorities=data?.priorities;
 const visiblePriorities=priorities&&priorities.state!=='RESTRICTED'?priorities:null;
 const eligible=visiblePriorities?.state==='UNAVAILABLE'?null:visiblePriorities?.data;
 const summary=eligible?.alertCounts??(HOUSEKEEPING_ALERTS_PAUSED?null:eligible);
 let alertCoverage='';
 if(visiblePriorities){
  if(!summary)alertCoverage='Current Requirement alert count unavailable.';
  else if(visiblePriorities.state==='LAST_CONFIRMED')alertCoverage='Requirement alert counts are last confirmed.';
  else if(visiblePriorities.state==='INCOMPLETE'||eligible?.population==='INCOMPLETE')alertCoverage='Requirement alert counts have partial coverage.';
 }
 if(!controls&&!visiblePriorities&&!context)return null;
 const rows:Array<{label:string;title:string;detail:string;href:string}>=[];
 if(controls?.blockedBeds)rows.push({label:'Physical bed truth',title:`${controls.blockedBeds} beds with recorded blocks`,detail:'Review the underlying physical block and its required clearance in the source workflow. READY must not be inferred from assignment or routing alone.',href:'/operations/rooms'});
 if(!HOUSEKEEPING_ALERTS_PAUSED&&controls?.unconfirmedBeds)rows.push({label:'Physical readiness',title:`${controls.unconfirmedBeds} units with unconfirmed readiness`,detail:'Current physical readiness is not established. Cleaning and independent verification remain required.',href:'/operations/housekeeping'});
 if(!HOUSEKEEPING_ALERTS_PAUSED&&(controls?.turnover.atRisk||controls?.turnover.inspectionDue))rows.push({label:'Housekeeping readiness',title:`${controls.turnover.atRisk} turnovers at risk · ${controls.turnover.inspectionDue} awaiting verification`,detail:context?.verificationEvidence?.detail||'Independent verification is required.',href:'/operations/housekeeping'});
 if(controls?.exceptions.active)rows.push({label:'Operational exceptions',title:`${controls.exceptions.active} material exceptions`,detail:`${controls.exceptions.critical} critical · canonical operational follow-up required.`,href:'/operations'});
 if(controls?.maintenance.active)rows.push({label:'Maintenance',title:`${controls.maintenance.active} urgent or critical maintenance items`,detail:`${controls.maintenance.critical} critical · recorded operational controls.`,href:'/tools/maintenance'});
 if(summary?.atRisk||summary?.verificationRequired)rows.push({label:'Operational Requirements',title:`${summary.atRisk} Requirements at risk`,detail:`${summary.verificationRequired} awaiting verification · ${summary.escalated} escalated · ${summary.overdue} overdue`,href:'/operations/automation'});
 if(context?.verificationEvidence?.state==='INCOMPLETE'||context?.verificationEvidence?.state==='UNAVAILABLE')rows.push({label:'Work evidence',title:'Housekeeping completion is not established',detail:context.verificationEvidence.detail,href:'/operations/housekeeping'});
 const primaryRows=rows.filter(row=>row.label!=='Work evidence');
 return <section className={`card ${attentionStyles.surface}`} data-overview-section="operational-attention"><div className={`cardhead ${attentionStyles.heading}`}><h3>Team operating work</h3></div><div className={attentionStyles.metrics}>{primaryRows.map(row=><AuthorizedLink href={row.href} key={row.label}><span><strong>{row.title}</strong><small>{row.label}</small></span><span className={attentionStyles.metricArrow} aria-hidden="true">→</span></AuthorizedLink>)}</div>{!HOUSEKEEPING_ALERTS_PAUSED&&rows.some(row=>row.label==='Work evidence')&&<div className={attentionStyles.coverage}><b>{context!.verificationEvidence!.state}</b><span>Housekeeping completion is not established</span></div>}{primaryRows.length>1&&<p className={attentionStyles.footnote}>Related counts may overlap; they are not separate incidents.</p>}{alertCoverage&&<p className={attentionStyles.footnote}>{alertCoverage}</p>}{!primaryRows.length&&!alertCoverage&&<p className={attentionStyles.clear}>No additional operating alerts to show.</p>}<details className={attentionStyles.details}><summary>Work &amp; source details</summary><div className={attentionStyles.explanation}>{rows.map(row=><div className={attentionStyles.detailRow} key={row.label}><h4>{row.title}</h4><p>{row.label}{row.label==='Work evidence'?` · ${context!.verificationEvidence!.state}`:''}</p><p>{row.detail}</p><AuthorizedLink href={row.href}>Review source →</AuthorizedLink></div>)}<p>These counts do not establish completed or verified work. Recorded assignment, evidence and outcomes remain in the linked operating areas.</p></div></details></section>;
}

/** Shared presentation; only House Overview supplies authorized financial data. */
export function OverviewOperationalSurface({data,source,weather,heroFinancial,financialPulses,businessPlan,todayFinancial,yesterdayFinancial,onViewCountryGaps,countrySection,onOpenDobDetails,tomorrowGuestIntel,surface='house'}:{data:StaffOverview|undefined;source:OverviewSourceResult<StaffOverview>&{loading?:boolean;refresh?:()=>void};weather:OverviewSourceResult<TodayForecast>;heroFinancial?:ReactNode;financialPulses?:ReactNode;businessPlan?:ReactNode;todayFinancial?:ReactNode;yesterdayFinancial?:ReactNode;onViewCountryGaps?:()=>void;countrySection?:StaffOverview['countries'];onOpenDobDetails?:()=>void;tomorrowGuestIntel?:LookAheadGuestIntel|null;surface?:'house'|'staff'}){
 const [briefDate,setBriefDate]=useState<string|null>(null);
 const trainingNow=useTurnoverTrainingClock();
 const {profile}=useAccessSession(),access=staffOverviewAccess(profile,surface),visible=(section:StaffSection<unknown>|undefined)=>section?.state!=='RESTRICTED';
 const pending=(key:keyof Omit<StaffOverview,'pendingSections'>)=>source.latestAttempt!=='FAILED'&&(!data||Boolean(data.pendingSections?.includes(key)));
 const condition=data?.condition.data,context=data?.context.data,summary=data?.priorities.data,controls=condition?.controls;
 const birthdayCountRetained=context?.birthdayEvidence?.state==='LAST_CONFIRMED';
 const contextStates:StaffSourceState[]=[data?.context.state??'UNAVAILABLE',data?.operatingDateConfirmed?'CURRENT':'UNAVAILABLE',...(source.state==='LAST_CONFIRMED'?['LAST_CONFIRMED' as const]:[])];
 if(access.turnover)contextStates.push(context?.turnoverEvidence?.state??(context?.turnovers==null?'UNAVAILABLE':'INCOMPLETE'),context?.verificationEvidence?.state??(context?.awaitingVerification==null?'UNAVAILABLE':'INCOMPLETE'));
 if(access.birthdays)contextStates.push(context?.birthdayEvidence?.state??(context?.birthdays==null?'UNAVAILABLE':'INCOMPLETE'));
 if(access.weather)contextStates.push(weather.value&&weather.state==='CURRENT'?'CURRENT':weather.value?'LAST_CONFIRMED':'UNAVAILABLE');
 const contextSection=data?.context?{...data.context,state:staffContextSourceState(contextStates)}:undefined;
 const countries=countrySection??data?.countries,country=countries?.data,meta=country?`${country.representedGuests} / ${country.totalGuests} guests represented · ${country.uniqueCountries} countr${country.uniqueCountries===1?'y':'ies'} · ${country.unknownGuests} unresolved${countries?.state==='LAST_CONFIRMED'?' · Last confirmed':''}`:'Country population unavailable';
 const date=data?.operatingDateConfirmed?data.operatingDate:'Operating date unavailable';
 const mapSource=data?.propertyId==='8335835769864192'?data.map:undefined;
 const mapSection=mapSource&&['CURRENT','LAST_CONFIRMED'].includes(mapSource.state)&&!roomMapConfirmationValid(mapSource,Date.now())?{...mapSource,state:'UNAVAILABLE' as const}:mapSource;
 const rows=displayRoomMap(mapSection,trainingNow),roof=data?.rooftop?.data,partialHeader=!access.condition||!(access.weather||access.turnover||access.birthdays)||!access.programming;
 const coverageProgramming=data&&access.programming?{propertyId:data.propertyId,date:data.operatingDateConfirmed?data.operatingDate:'',pending:pending('programming'),section:data.programming?{...data.programming,state:source.latestAttempt==='FAILED'&&data.programming.state==='CURRENT'?'LAST_CONFIRMED' as const:data.programming.state}:undefined}:undefined;
 // Operational and financial readers settle independently; never gate ready sources on a slow sibling.
 return <>
 {briefDate&&<DailyBriefNarrative mode="modal" date={briefDate} onClose={()=>setBriefDate(null)}/>}
 <div className={layout.overviewStatus}><SourceFeedback source={source} label="Operational overview"/>{source.latestAttempt!=='FAILED'&&!source.loading&&<p role="status">{source.state==='LAST_CONFIRMED'?'LAST CONFIRMED · Retained information belongs only to this authorized session; original confirmation times remain in force.':data?'Saved operational sources loaded · original confirmation times shown on each card.':'Reading authorized saved operational sources…'}</p>}</div>
 <div key="overview-grid" data-overview-authority="CANONICAL_SERVER" className={`grid ${styles.overviewGrid} ${layout.grid} ${partialHeader?layout.partialHeader:''}`}>
 {access.condition&&visible(data?.condition)&&<OverviewCardSlot name="condition" busy={pending('condition')}><HouseConditionCard showUnconfirmedInstrument surface={surface} condition={data?.condition} priorities={data?.priorities} verificationDetail={context?.verificationEvidence?.detail} heroFinancial={heroFinancial} experienceAllowed={visible(data?.experience)&&access.experience}/></OverviewCardSlot>}
 {visible(data?.context)&&(access.weather||access.turnover||access.birthdays)&&<OverviewCardSlot name="context" busy={pending('context')}> <TodayContextPanel compactBirthday bookedBirthdayFailed={source.latestAttempt==='FAILED'} operatingDate={data?.operatingDate||''} dateLabelBasis="operating" pms={data?.today.asOf?{asOf:data.today.asOf}:null} pmsFailed={data?.today.state==='UNAVAILABLE'} weather={access.weather?weather.value:null} weatherFailed={access.weather&&weather.state!=='CURRENT'&&Boolean(weather.latestAttempt)} guestIntel={null} guestIntelFailed={true} workQueue={null} workQueueAttempted={true} workState={{}} blockedUnitIDs={new Set()} evidence={context} canonicalEvidence birthdayAllowed={access.birthdays} onOpenDobDetails={onOpenDobDetails} weatherAllowed={access.weather} className={layout.context} onOpenBrief={data?.operatingDateConfirmed&&canAccessProductionPath(profile,'/operations/briefing')?()=>setBriefDate(data.operatingDate):undefined}><OverviewSectionState section={contextSection}/></TodayContextPanel> </OverviewCardSlot>}
 {visible(data?.programming)&&access.programming&&<OverviewCardSlot name="programming" busy={pending('programming')}> <HouseProgrammingPanel className={layout.programming} operatingDate={data?.operatingDate||''} eventPreflight={{}} rows={data?.programming.data??null} calendarAccess={canAccessProductionPath(profile,'/tools/calendar')} eventsAccess={canAccessProductionPath(profile,'/operations/events')}>{access.birthdays&&<TodayBirthdayProgramming evidenceMessage={context?.birthdayEvidence?.detail} bookedBirthdays={context?.bookedBirthdays} bookedBirthdayFailed={source.latestAttempt==='FAILED'} date={context?.birthdayDate??data?.calendarDate??''} count={birthdayCountRetained?null:context?.birthdays??null} lastConfirmedCount={context?.birthdayLastConfirmed?.today??(birthdayCountRetained?context?.birthdays??null:null)} names={context?.birthdayNames??context?.birthdayLastConfirmedNames} state={context?.birthdayEvidence?.state??'UNAVAILABLE'} confirmedAt={context?.birthdayEvidence?.asOf} history={context?.birthdayHistory}/>} {data?.tomorrow?.data&&<TomorrowLookAhead birthdayEntriesShownElsewhere={Boolean(context?.bookedBirthdays)} baseDate={data.operatingDate} projection={data.tomorrow.data} guestIntel={context?.birthdaysTomorrow!=null?tomorrowGuestIntel??null:null} guestFailed={data.tomorrow.data.birthdays==null}/>}<OverviewSectionState section={data?.programming}/></HouseProgrammingPanel> </OverviewCardSlot>}
 {visible(data?.experience)&&access.experience&&<OverviewCardSlot name="signals" busy={pending('experience')}> <HouseGuestSignals/> </OverviewCardSlot>}
 {visible(data?.coverage)&&access.schedule&&<OverviewCardSlot name="coverage" busy={pending('coverage')}>{pending('coverage')?<LoadingCard label="House coverage"/>:data?.coverage.data?<HouseCoverage activitySource={coverageProgramming} surface={surface} projection={data?.coverage.data??undefined} operatingDate={data?.coverage.date||data?.operatingDate||''} currentSource={data.coverage.state==='CURRENT'&&source.latestAttempt!=='FAILED'} assignments={[]} scheduleStatus="DRAFT"><OverviewSectionState compact section={pending('coverage')?undefined:data?.coverage}/></HouseCoverage>:<Card title="House coverage"><p>Saved coverage is unavailable. No unassigned conclusion is drawn.</p></Card>}</OverviewCardSlot>}
 {visible(countries)&&access.countries&&<OverviewCardSlot name="countries" busy={pending('countries')}> <Card title="House makeup · countries represented" meta={meta} className={styles.coverage}><div data-overview-section="countries"><WorldGuestMap sourcePresentation={pending('countries')&&!country?{state:'LOADING',label:'Reading saved country context',detail:'Authorized country information will fill this map when its saved source is available.'}:undefined} summary={country??undefined} retained={countries?.state==='LAST_CONFIRMED'} failed={countries?.state==='UNAVAILABLE'} confirmedAt={countries?.asOf||undefined} onViewGaps={onViewCountryGaps}/><OverviewSectionState section={countries}/></div></Card> </OverviewCardSlot>}
 {surface==='house'&&businessPlan}
 <Fragment key="financial-pulses">{financialPulses}</Fragment><OverviewCardSlot name="attention" busy={pending('priorities')}>{pending('priorities')?<LoadingCard label="Operational attention"/>:<OperationalAttention data={data}/>}</OverviewCardSlot>
 {visible(data?.today)&&access.picture&&<OverviewCardSlot name="today" busy={pending('today')}> <Card key="today" title="Today" meta={`${date} · refresh 60s`} className={styles.today}><div data-overview-section="today"><p className={styles.periodIntro}><strong>Live operating pulse.</strong> The Overview keeps the numbers needed to orient the house; detailed analysis stays in the source modules.</p><OperatingMetricGrid picture={data?.today.data}/><OverviewSectionState section={data?.today}/><Fragment key="today-financial">{todayFinancial??(data?.categoryOccupancy?.today.data?<><OverviewMetricGroups items={data.categoryOccupancy.today.data}/><OverviewSectionState section={data.categoryOccupancy.today}/></>:null)}</Fragment></div></Card> </OverviewCardSlot>}
 {visible(data?.yesterday)&&access.picture&&<OverviewCardSlot name="yesterday" busy={pending('yesterday')}> <Card title="Yesterday" meta={data?.yesterday.data?.date||'Previous operating date'} className={styles.yesterday}><div data-overview-section="yesterday"><p className={styles.periodIntro}><strong>Retained operating comparison.</strong> Observed counts at the displayed confirmation time; not full-day totals.</p><OperatingMetricGrid picture={data?.yesterday.data}/><OverviewSectionState section={data?.yesterday}/>{yesterdayFinancial??(data?.categoryOccupancy?.yesterday.data?<><OverviewMetricGroups items={data.categoryOccupancy.yesterday.data}/><OverviewSectionState section={data.categoryOccupancy.yesterday}/></>:null)}</div></Card> </OverviewCardSlot>}
 {access.turnover&&<OverviewCardSlot name="turnover" busy={pending('turnoverProgress')}> <div className={layout.turnover} data-overview-section="turnover-progress"><TurnoverProgressCard stats={data?.turnoverProgress?.data?.stats??{total:0,waiting:0,cleaning:0,inspection:0,ready:0,atRisk:0,sameDay:0,percent:null}} date={data?.turnoverProgress?.data?.date} sourceState={data?.turnoverProgress?.state||'UNAVAILABLE'} loading={!data?.turnoverProgress?.data} failed={data?.turnoverProgress?.state==='UNAVAILABLE'} invalidatedVerified={data?.turnoverProgress?.data?.invalidatedVerified}/><OverviewSectionState section={data?.turnoverProgress}/></div> </OverviewCardSlot>}
 {visible(data?.map)&&access.map&&<OverviewCardSlot name="map" busy={pending('map')}> <Card title="House map" meta={`${rows?.filter(r=>r.status!=='UNKNOWN'||r.readiness!=='UNKNOWN').length??0}/${apapacho.rooms.length} room states · ${roof?.filter(r=>r.status!=='UNKNOWN').length??0}/4 rooftop areas known · ${controls?.blockedBeds??'Unknown'} House OS bed holds`} className={styles.houseMap}><div data-overview-section="map"><div className={styles.mapToolbar}><p>Cloudbeds supplies occupancy and physical blocks. House OS supplies turnover, cleaning, verification and READY. Cloudbeds housekeeping condition is informational only at Apapacho.</p><AuthorizedLink href="/operations/rooms">Open living house →</AuthorizedLink></div><div className={styles.floorStack}>{[1,2,3].map(floor=><section className={styles.floorPanel} key={floor}><div className={styles.floorHead}><b>{floor}F</b><span>{floorDescriptors[floor]}</span></div><div className={styles.roomGrid}>{rows?.filter(r=>r.room.floor===floor).map(({room,status,readiness,occupancyLabel,readinessLabel})=><div className={`${styles.roomTile} ${mapStyles.tile}`} title={`${room.name} · ${occupancyLabel} · ${label(readiness)} · ${readinessLabel}`} key={room.id} data-room-id={room.id}><div className={mapStyles.heading}><HouseMapStatusIcon status={status}/><b className={mapStyles.roomName}>{room.id.replace('room-','').padStart(2,'0')} - {room.name}</b></div><em className={`${styles.roomOperationalNote} ${mapStyles.detail}`}>{occupancyLabel} · {readinessLabel}</em></div>)}</div></section>)}<section className={`${styles.floorPanel} ${styles.floorPanelFour}`}><div className={styles.floorHead}><b>4F</b><span>{floorDescriptors[4]}</span></div><div className={styles.rooftopGrid}>{roof?.map(area=><div className={`${styles.roomTile} ${mapStyles.tile}`} title={`${area.name} · ${label(area.status)} · ${area.note}`} key={area.id}><div className={mapStyles.heading}><HouseMapStatusIcon status={area.status} area/><b className={mapStyles.roomName}>{area.name.toUpperCase()}</b></div><small className={mapStyles.detail}>{area.note}</small></div>)}</div></section></div><HouseMapLegend/><OverviewSectionState section={mapSection}/></div></Card> </OverviewCardSlot>}
 <OverviewCardSlot name="note"> <div className={styles.sourceNote}><span>Sources · canonical Cloudbeds PMS + Guest Intelligence + House OS readiness + House Schedule + House Calendar + Open-Meteo</span><span>Existing property and data permissions apply</span></div></OverviewCardSlot>
 </div></>;
}
