"use client";
import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useCallback,useEffect,useState,type ReactNode} from 'react';
import {chooseBirthdayProjection,nextBirthdayRefreshDelay,loadRetainedOverviewGuests,loadOverviewGuestIntelligence,OVERVIEW_DOB_REFRESH_MS} from '@/lib/overview-guest-intelligence-client';
import {COUNTRY_CONTEXT_CONFIRMED,type CountryContextGaps} from '@/domain/country-context-gaps';
import {staffOverviewAccess,type StaffSection} from '@/domain/staff-overview';
import type {WorldGuestMapSummary} from '@/components/WorldGuestMap';
import {OVERVIEW_DOB_DETAILS_OPEN} from '@/components/BirthdayCoverageBridge';
import type {OverviewOccupancy as OccupancySnapshot} from '@/domain/overview-occupancy';
import {FrontDeskAnnouncement} from '@/components/FrontDeskAnnouncement';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {PageHeader} from '@/components/Primitives';
import {useAccessSession} from '@/components/AccessGate';
import {canReadOverviewOccupancy} from '@/domain/overview-occupancy';
import {HouseGuestExperienceProvider} from '@/components/HouseGuestExperiencePulse';
import {OverviewOperationalSurface,useOperationalOverview} from '@/components/OverviewOperationalSurface';
import {OverviewFinancialPulses,OverviewHeroRevenuePulses,useOverviewFinancialPulse} from '@/components/OverviewFinancialPulses';
import {OverviewBarSalesToday} from '@/components/OverviewBarSalesToday';
import {OverviewKpiStatus,kpiStatusStyles} from '@/components/OverviewKpiStatus';
import {assessOverviewAccommodationKpis,assessClosedBarKpi,assessUntargetedOverviewMetric,type KpiAssessment,type KpiEvidence} from '@/domain/overview-kpi-performance';
import {netPrivateRevpar} from '@/domain/accommodation-performance';
import {accommodationOverviewMetrics,accommodationStatus} from '@/components/AccommodationPerformance';
import {overviewFinancialAccess} from '@/domain/overview-financial-access';
import {priorMoneyDate,moneyFieldView,moneyFieldLabel,unavailableMoneyField,validCollections,finiteMoney,validateOverviewFinance,type OverviewFinance,type CollectionTotals} from '@/domain/overview-money';
import {clientSecurityIdentity,isAuthorizationFailure} from '@/lib/client-security-context';
import {useOverviewSource,OVERVIEW_FINANCIAL_REFRESH_MS,OVERVIEW_OPERATIONAL_REFRESH_MS} from '@/lib/use-overview-source';
import {overviewFreshnessLabel,type OverviewSourceAttempt,type OverviewSourceResult} from '@/domain/overview-source-result';
import {openCountryContextGaps} from '@/domain/country-context-gaps';
import {NOT_AVAILABLE_YET} from '@/config/integrations/source-registry';
import styles from './overview.module.css';
import {OverviewMetricGroups as FinancialMetricGroups} from '@/components/OverviewMetricGroups';
import dynamic from 'next/dynamic';
import {canReadBusinessPlan} from '@/domain/business-plan';
const ContextualHandover=dynamic(()=>import('@/components/ContextualHandover'),{
 ssr:false,
 loading:({error,retry})=>error?<button className="btn" type="button" onClick={retry}>Retry loading handover</button>:<p role="status">Loading handover…</p>
});
const OverviewOccupancy=dynamic(()=>import('@/components/OverviewOccupancy').then(m=>m.OverviewOccupancy),{
 ssr:false,
 loading:({error,retry})=><div role="status" style={{minHeight:50,display:'flex',alignItems:'center'}}>
  {error?<button type="button" className="btn" onClick={retry}>Retry loading occupancy</button>:'Loading occupancy…'}
 </div>
});
const BusinessPlanCard=dynamic(()=>import('@/components/BusinessPlanCard').then(m=>m.BusinessPlanCard),{
 ssr:false,
 loading:({error,retry})=><section className="card" aria-label="Business plan and progress">
  <h2>Business plan &amp; progress</h2>
  {error?<button className="btn" type="button" onClick={retry}>Retry loading plan</button>:<p role="status">Loading plan…</p>}
 </section>
});
import {classifyOverviewSavedManagement,historicalRevenueLabel,managementFieldsAvailable,validateOverviewSavedManagement,type OverviewSavedManagement} from '@/domain/overview-historical-revenue';
type AccommodationPayload={ok:true;today:import('@/domain/accommodation-performance').AccommodationPerformance;yesterday:import('@/domain/accommodation-performance').AccommodationPerformance};
type ManagementView=OverviewSavedManagement;
type ParrotClosedDay={ok:true;source:"parrot";provisional?:boolean;date:string;asOf:string;freshness:"LIVE"|"STALE";summary:{revenue:number;finishedOrders:number};coverage?:{truncated:boolean}};
type Metric={label:string;value:string;meta:string;onClick?:()=>void;assessment?:KpiAssessment};
const formatMoney=(value:number|null|undefined,currency="MXN")=>value===null||value===undefined?NOT_AVAILABLE_YET:new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const validateOk=<T,>(value:unknown)=>{if(!value||typeof value!=="object"||(value as {ok?:boolean}).ok!==true)throw new Error("Overview source unavailable.");return value as T};
const classifyFreshness=<T,>(value:T,at:string):OverviewSourceAttempt<T>=>{const row=value as {asOf?:string;freshness?:string;sync?:{freshness?:string;syncedAt?:string}};return row.freshness==="STALE"||row.sync?.freshness==="STALE"?{outcome:"PARTIAL",at,value,confirmedAt:row.sync?.syncedAt||row.asOf,error:"Latest provider refresh did not establish current source truth."}:{outcome:"SUCCESS",at,value,confirmedAt:row.sync?.syncedAt||row.asOf||''}};
const sourceFailed=(source:OverviewSourceResult<unknown>)=>source.latestAttempt!==null&&source.state!=="CURRENT"&&source.state!=="PROVISIONAL";
const assessedMetrics=(items:Metric[],assessments:Record<string,KpiAssessment>)=>items.map(item=>({...item,assessment:assessments[item.label]}));
type GuestBirthday={reservationID:string;guestID:string|null;guestName:string;birthDate:string|null;checkIn:string|null;checkOut:string|null;status:string;birthdayDate:string|null;birthdayInDays:number|null};
type GuestNationality={code:string|null;name:string;count:number};
type GeographySummary={countries:GuestNationality[];representedGuests:number;unknownGuests:number;totalGuests:number};
type HouseMakeupSummary=GeographySummary&{uniqueCountries:number;fromExplicitNationality:number;fromResidenceFallback:number};
type TruthCounts={KNOWN:number;UNKNOWN:number;CONFLICT:number;INCOMPLETE:number;total:number};
type GuestIntelligence={birthdayPlanning?:import('@/components/TomorrowLookAheadBridge').LookAheadGuestIntel['birthdayPlanning'];retained?:boolean;ok:true;date:string;birthdays:GuestBirthday[];upcomingBirthdays:GuestBirthday[];birthdayHorizonDays:number;birthdayHorizonEnd:string;nationalities?:GeographySummary;nationalityConfirmedAt?:string;residenceCountries?:GeographySummary;guestCountriesRepresented?:HouseMakeupSummary;nationalityTruth?:TruthCounts;residenceCountryTruth?:TruthCounts;dobSync?:{status:"COMPLETE"|"PARTIAL"|"FAILED";lastAttemptAt:string;lastConfirmedAt:string|null;refreshMs:number;message:string}};
export default function OverviewPage(){
 const {profile,user,verification}=useAccessSession(),financialAccess=overviewFinancialAccess(profile),accessScope=clientSecurityIdentity(user,profile);
 const {source,weather,calendarDate}=useOperationalOverview('house'),data=source.value??undefined;
 // Start the saved read alongside House Condition, independent of the rings' UI chunk.
 const showOccupancy=verification==='AUTHENTICATED'&&canReadOverviewOccupancy(profile);
 const occupancy=useOverviewSource<OccupancySnapshot>({
  key:'overview-occupancy',url:'/api/operations/overview-occupancy',accessScope,
  primary:true,enabled:showOccupancy,refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS
 });
 const waiting=useDeferInitialDashboardRead();
 const guestAllowed=verification==='AUTHENTICATED'&&staffOverviewAccess(profile).countries;
 const [guestIntel,setGuestIntel]=useState<GuestIntelligence|null>(null),[guestIntelFailed,setGuestIntelFailed]=useState(false),[guestScope,setGuestScope]=useState(accessScope);
 useEffect(()=>{if(!guestAllowed||typeof window.addEventListener!=="function")return;const confirmed=(event:Event)=>{const {report,context}= (event as CustomEvent<Pick<CountryContextGaps,"report"|"context">>).detail;if(report.metadata.property.id!=="8335835769864192"||report.metadata.operatingDate!==calendarDate)return;setGuestIntel(previous=>previous?{...previous,guestCountriesRepresented:context,nationalityConfirmedAt:report.metadata.sourceConfirmedAt}:previous)};window.addEventListener(COUNTRY_CONTEXT_CONFIRMED,confirmed);return()=>window.removeEventListener(COUNTRY_CONTEXT_CONFIRMED,confirmed)},[guestAllowed,accessScope,calendarDate]);
 useEffect(()=>{
  setGuestScope(accessScope);setGuestIntel(null);setGuestIntelFailed(false);if(!guestAllowed||waiting)return;
  let active=true,inFlight=false,denied=false,timer:ReturnType<typeof setTimeout>;
  const accept=(body:GuestIntelligence)=>{if(!active||denied||!body.ok||body.date!==calendarDate)return;setGuestIntel(previous=>{
   const next=chooseBirthdayProjection(previous,body);
   return previous&&previous.date===body.date&&previous.nationalityConfirmedAt&&(body.nationalityConfirmedAt??'')<previous.nationalityConfirmedAt?{...next,guestCountriesRepresented:previous.guestCountriesRepresented,nationalityConfirmedAt:previous.nationalityConfirmedAt}:next;
  })};
  const fail=(reason:unknown)=>{if(!active)return;if(isAuthorizationFailure(reason)){denied=true;setGuestIntel(null);}setGuestIntelFailed(true)};
  const retained=()=>{if(active&&!denied)void loadRetainedOverviewGuests<GuestIntelligence>().then(accept).catch(fail)};
  const load=async()=>{
   if(!active||denied||inFlight)return;inFlight=true;let next=60_000;
   try{const body=await loadOverviewGuestIntelligence<GuestIntelligence>();if(active&&!denied){accept(body);setGuestIntelFailed(false);next=nextBirthdayRefreshDelay(body)}}
   catch(reason){fail(reason)}finally{inFlight=false;if(active&&!denied)timer=setTimeout(()=>void load(),next)}
  };
  retained();void load();const retainedTimer=window.setInterval(retained,60_000);
  return()=>{active=false;clearTimeout(timer);window.clearInterval(retainedTimer)};
 },[guestAllowed,accessScope,calendarDate,waiting]);
 const visibleGuests=guestAllowed&&guestScope===accessScope&&guestIntel?.date===calendarDate?guestIntel:null;
 const countryTime=visibleGuests?.nationalityConfirmedAt?Date.parse(visibleGuests.nationalityConfirmedAt):NaN,countryAge=Date.now()-countryTime,serverCountryTime=data?.countries.asOf?Date.parse(data.countries.asOf):NaN;
 const countrySection:StaffSection<WorldGuestMapSummary>|undefined=data?.countries.data&&(!visibleGuests?.guestCountriesRepresented||Number.isFinite(serverCountryTime)&&(!Number.isFinite(countryTime)||serverCountryTime>=countryTime))?data.countries:visibleGuests?.guestCountriesRepresented?{data:visibleGuests.guestCountriesRepresented,state:guestIntelFailed||visibleGuests.retained||!Number.isFinite(countryAge)||countryAge<0||countryAge>120_000?'LAST_CONFIRMED':'CURRENT',asOf:visibleGuests.nationalityConfirmedAt||null,source:'Canonical represented-country aggregates'}:undefined;
 const accommodationDate=calendarDate,accommodationYesterday=priorMoneyDate(calendarDate);
 const accommodationSource=useOverviewSource<AccommodationPayload>({key:`overview-accommodation:${user.id}:${calendarDate}`,url:"/api/reports/accommodation-performance",refreshMs:OVERVIEW_FINANCIAL_REFRESH_MS,validate:validateOk,enabled:financialAccess.finance,accessScope});
 const validateFinance=useCallback((value:unknown)=>validateOverviewFinance(value,calendarDate),[calendarDate]);
 const financeSource=useOverviewSource<OverviewFinance>({key:`overview-finance:${calendarDate}`,url:"/api/integrations/cloudbeds/finance?view=overview",refreshMs:OVERVIEW_FINANCIAL_REFRESH_MS,validate:validateFinance,enabled:financialAccess.finance,accessScope});
 const validateManagement=useCallback((value:unknown)=>validateOverviewSavedManagement(value,calendarDate),[calendarDate]);
 const managementSource=useOverviewSource<ManagementView>({key:`overview-management:${calendarDate}`,url:"/api/integrations/cloudbeds/management?view=overview",refreshMs:OVERVIEW_FINANCIAL_REFRESH_MS,validate:validateManagement,classify:classifyOverviewSavedManagement,enabled:financialAccess.management,accessScope});
 const parrotYesterdaySource=useOverviewSource<ParrotClosedDay>({key:`overview-parrot-yesterday:${calendarDate}`,url:"/api/integrations/parrot/yesterday",refreshMs:OVERVIEW_FINANCIAL_REFRESH_MS,validate:validateOk,classify:classifyFreshness,enabled:financialAccess.closedBar,accessScope});
 const financialPulse=useOverviewFinancialPulse();
 const finance=financeSource.value,financeFailed=sourceFailed(financeSource),management=managementSource.value?.yesterday.date===accommodationYesterday?managementSource.value:undefined,managementFailed=sourceFailed(managementSource),parrotYesterday=parrotYesterdaySource.value?.date===accommodationYesterday?parrotYesterdaySource.value:undefined,parrotYesterdayFailed=sourceFailed(parrotYesterdaySource);
 const currentManagement=management&&managementFieldsAvailable(management);
 const savedRevenue=management?.historicalRevenue.totalRevenue;
 const historicalRevenue=savedRevenue&&!currentManagement&&!savedRevenue.snapshotAt?{...savedRevenue,value:null,state:'UNAVAILABLE' as const,reason:'Current management expired; no independently confirmed dated revenue is available.'}:savedRevenue;
 const currency=management?.currency||finance?.currency||'MXN',closed=management?(currentManagement?management.yesterday:{...management.yesterday,collected:null,refunds:null,adr:null,revpar:null,occupancyPct:null,totalRevenue:historicalRevenue?.value??null,roomRevenue:management.historicalRevenue.roomRevenue.snapshotAt?management.historicalRevenue.roomRevenue.value:null}):undefined;
 const managementFreshness=management&&!currentManagement?'Unavailable · current management source expired or unavailable':overviewFreshnessLabel(managementSource),parrotFreshness=overviewFreshnessLabel(parrotYesterdaySource);
 const priorModel=accommodationSource.value?.yesterday;
 const priorAccommodation=priorModel?.startDate===accommodationYesterday&&priorModel.endDate===accommodationYesterday&&priorModel.serviceState==='CLOSED'?priorModel:undefined;
 const cash=finance?.date===accommodationDate?moneyFieldView(finance.collections,'TRANSACTION_WINDOW',accommodationDate,(value):value is CollectionTotals=>validCollections(value,currency)):unavailableMoneyField<CollectionTotals>('TRANSACTION_WINDOW',accommodationDate);
 const forecast=finance?.date===accommodationDate?moneyFieldView(finance.forecast,'DATED_ROOM_FORECAST',accommodationDate,finiteMoney):unavailableMoneyField<number>('DATED_ROOM_FORECAST',accommodationDate);
 const historicalCash=management?.historicalCollections;
 const ledger=historicalCash?.date===accommodationYesterday?moneyFieldView(historicalCash,'SERVICE_DATE_LEDGER',accommodationYesterday,(value):value is CollectionTotals=>validCollections(value,currency),true):undefined;
 const collected=historicalCash?ledger?.value?.collected:closed?.collected,collectionRefunds=historicalCash?ledger?.value?.refunds:closed?.refunds;
 const qualify=<T,>(field:import('@/domain/overview-money').MoneyFieldView<T>)=>sourceFailed(financeSource)&&field.value!==null?{...field,state:'LAST_CONFIRMED' as const,reason:field.reason||'The latest saved read was unavailable; the original confirmation is retained.'}:field;
 const cashLabel=moneyFieldLabel(qualify(cash)),forecastLabel=moneyFieldLabel(qualify(forecast));
 const forecastAmount=forecast.value,forecastAvailable=finiteMoney(forecastAmount);
 const forecastMissingReason=forecast.reason||"The saved Cloudbeds snapshot contains no usable room-revenue forecast for this date.";
 const todayFinancialMetrics:Metric[]=[...accommodationOverviewMetrics(accommodationSource.value?.today,accommodationDate,currency,sourceFailed(accommodationSource)),{label:"Money collected",value:cash.value?formatMoney(cash.value.collected,currency):finance||financeFailed?NOT_AVAILABLE_YET:"Connecting",meta:cash.value?`${formatMoney(cash.value.netCollected,currency)} net after ${formatMoney(cash.value.refunds,currency)} refunds · ${cashLabel}`:`Cloudbeds Accounting · transaction window · ${cashLabel}`},{label:"Expected revenue",value:forecastAvailable?formatMoney(forecastAmount,currency):finance||financeFailed?NOT_AVAILABLE_YET:"Connecting",meta:forecastAvailable?`Forecast room revenue · Cloudbeds 14-day forecast · ${forecastLabel}`:`Forecast room revenue unavailable · Cloudbeds 14-day forecast · ${forecastLabel}`}];
 const yesterdayMetrics:Metric[]=[...accommodationOverviewMetrics(priorAccommodation,accommodationYesterday,currency,sourceFailed(accommodationSource)),{label:"Money collected",value:closed||historicalCash?formatMoney(collected,currency):managementFailed?NOT_AVAILABLE_YET:"Connecting",meta:historicalCash?`Cloudbeds Accounting · service-date ledger · ${ledger?moneyFieldLabel(ledger):'UNAVAILABLE · source service date does not match'} · finalization not established`:collectionRefunds?`${formatMoney(collectionRefunds,currency)} refunds recorded · ${managementFreshness}`:`Cloudbeds Accounting · transaction-time collections · ${managementFreshness}`},{label:"Revenue",value:closed?formatMoney(closed.totalRevenue,currency):managementFailed?NOT_AVAILABLE_YET:"Connecting",meta:management?historicalRevenueLabel(closed!.date,historicalRevenue!):`Cloudbeds Daily Financial · total revenue · ${managementFreshness}`},{label:"Bar sales",value:parrotYesterday?formatMoney(parrotYesterday.summary.revenue,"MXN"):parrotYesterdayFailed?NOT_AVAILABLE_YET:"Connecting",meta:parrotYesterday?`Parrot POS · ${parrotYesterday.summary.finishedOrders} finished orders · ${parrotYesterday.date} · ${parrotYesterday.provisional?'Provisional · awaiting archive':parrotFreshness}`:"Parrot POS · closed-day sales"}];
 const todayEvidence:KpiEvidence={source:"Cloudbeds Accounting transaction window",date:finance?.collections.date??finance?.date??null,asOf:cash.confirmedAt,freshness:qualify(cash).state,complete:cash.value!==null,phase:"OPEN"};
 const revenueEvidence:KpiEvidence={source:"Cloudbeds Daily Financial · retained dated evidence",date:closed?.date??null,asOf:historicalRevenue?.snapshotAt??null,freshness:historicalRevenue?.state??"UNAVAILABLE",complete:false,phase:"PROVISIONAL"};
 const yesterdayEvidence:KpiEvidence={source:"Cloudbeds closed-day reporting",date:closed?.date??null,asOf:managementSource.lastConfirmedAt,freshness:managementSource.state,complete:Boolean(closed&&["COMPLETE","CLOSED"].includes(closed.status)),phase:"CLOSED"};
 const forecastAssessment=assessUntargetedOverviewMetric("Expected revenue",accommodationDate,forecastAvailable?forecastAmount:null,{source:'Cloudbeds exact-date room forecast',date:finance?.forecast.date??finance?.date??null,asOf:forecast.confirmedAt,freshness:qualify(forecast).state,complete:forecastAvailable,phase:"PROVISIONAL"});
 const todayAssessments={...assessOverviewAccommodationKpis(accommodationSource.value?.today,accommodationDate,accommodationSource.state,"TODAY"),"Money collected":assessUntargetedOverviewMetric("Money collected",accommodationDate,cash.value?.collected,todayEvidence),"Expected revenue":finance&&!forecastAvailable?{...forecastAssessment,reason:forecastMissingReason}:forecastAssessment};
 const yesterdayAssessments={...assessOverviewAccommodationKpis(priorAccommodation,accommodationYesterday,accommodationSource.state,"YESTERDAY"),"Money collected":assessUntargetedOverviewMetric("Money collected",accommodationYesterday,collected,historicalCash?{source:'Cloudbeds Accounting service-date ledger',date:historicalCash.date,asOf:ledger?.confirmedAt??null,freshness:ledger?.state??'UNAVAILABLE',complete:ledger?.value!==null&&ledger?.value!==undefined,phase:'CLOSED'}:yesterdayEvidence),"Revenue":assessUntargetedOverviewMetric("Revenue",accommodationYesterday,closed?.totalRevenue,revenueEvidence),"Bar sales":assessClosedBarKpi(parrotYesterday??null,accommodationYesterday,parrotYesterdaySource.state)};
 const assessedTodayFinancialMetrics=assessedMetrics(todayFinancialMetrics,todayAssessments),assessedYesterdayMetrics=assessedMetrics(yesterdayMetrics,yesterdayAssessments);
 return <HouseGuestExperienceProvider><div className="page overview311"><PageHeader eyebrow="" title="House overview" right={<>TODAY = OPERATE · YESTERDAY = LEARN<br/>Cloudbeds + House OS + House Calendar · {data?.operatingDateConfirmed?data.operatingDate:source.latestAttempt===null?'Loading operating date…':'Operating date unavailable'}</>}/><OverviewOperationalSurface tomorrowGuestIntel={visibleGuests} onOpenDobDetails={staffOverviewAccess(profile).birthdays?()=>window.dispatchEvent(new Event(OVERVIEW_DOB_DETAILS_OPEN)):undefined} countrySection={countrySection} data={data} source={source} weather={weather}
 announcement={verification==='AUTHENTICATED'&&canAccessProductionPath(profile,'/operations/overview')?<FrontDeskAnnouncement key={accessScope}/>:null}
 occupancy={showOccupancy?<OverviewOccupancy key={accessScope} source={occupancy}/>:null}
 heroFinancial={financialAccess.any?<OverviewHeroRevenuePulses {...financialPulse}/>:undefined}
 businessPlan={verification==='AUTHENTICATED'&&canReadBusinessPlan(user,profile)?<BusinessPlanCard operatingDate={data?.operatingDateConfirmed?data.operatingDate:null}/>:null}
 financialPulses={<OverviewFinancialPulses showFinancial={financialAccess.any} attention={[]} {...financialPulse}/>}
 todayFinancial={financialAccess.any?< ><div className={styles.financialHeading}><span>Today · money</span><a href="/operations/money">Open Money →</a></div>{financialAccess.any&&<FinancialMetricGroups financial items={assessedTodayFinancialMetrics} barSales={<OverviewBarSalesToday paceSource={financialPulse.barSource}/>}/>}<details><summary>Cloudbeds property comparison</summary><p className={styles.periodIntro}>Net private RevPAR after adjustments: {formatMoney(netPrivateRevpar(accommodationSource.value?.today?.startDate===accommodationDate?accommodationSource.value.today:null),currency)} · Cloudbeds Blended ADR: {formatMoney(finance?.comparison.adr,currency)} · Blended Property RevPAR: {formatMoney(finance?.comparison.revpar,currency)} · {finance?.comparison.confirmedAt?`Read confirmed ${finance.comparison.confirmedAt}`:"Comparison unavailable"}. {accommodationSource.value?accommodationStatus(sourceFailed(accommodationSource)?{...accommodationSource.value.today,freshness:"LAST_CONFIRMED"}:accommodationSource.value.today):"Category evidence unavailable"} · as of {accommodationSource.value?.today.asOf??"unavailable"}.</p></details></>:undefined}
 yesterdayFinancial={financialAccess.any?< >{financialAccess.any&&<FinancialMetricGroups financial items={assessedYesterdayMetrics}/>}<details><summary>Cloudbeds property comparison</summary><p className={styles.periodIntro}>Net private RevPAR after adjustments: {formatMoney(netPrivateRevpar(priorAccommodation),currency)} · Cloudbeds Blended ADR: {formatMoney(closed?.adr,currency)} · Blended Property RevPAR: {formatMoney(closed?.revpar,currency)} · {managementFreshness}. {priorAccommodation?accommodationStatus(sourceFailed(accommodationSource)?{...priorAccommodation,freshness:"LAST_CONFIRMED"}:priorAccommodation):"Category evidence unavailable"} · as of {priorAccommodation?.asOf??"unavailable"}.</p></details></>:undefined}
 onViewCountryGaps={()=>{if(countrySection?.data||data?.countries.data)openCountryContextGaps((countrySection?.data||data!.countries.data)!)}}
 /><ContextualHandover context="house"/></div></HouseGuestExperienceProvider>;
}
