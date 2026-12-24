import {readHistoricalPms} from './cloudbeds-display';
import {historicalDob} from '@/domain/cloudbeds-display';
import {closedDayPicture,guestDayDomain} from './overview-closed-day';
import {isActiveUrgentRepair} from '@/domain/maintenance-archive';
import {overnightBedRead} from '@/domain/housekeeping-day-view';
import {readBirthdayDeskVerification} from '@/server/birthday-desk-verification';
import {GUEST_JOURNEYS_DOMAIN,GUEST_JOURNEYS_SOURCE,readGuestJourneys} from '@/domain/guest-journeys';
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import {workAfterCleaningClearance,cleaningObstructionViews} from '@/domain/cleaning-obstruction';
import type {AccessProfile} from '@/config/access/permissions';
import {programPreflights,birthdayPreflights} from '@/domain/house-preflights';
import {programmingScope} from '@/domain/frontdesk-programming';
import {withBirthdayReadiness} from './house-preflights';
import {getSharedDocumentRaw,getSharedDocument,type StoredUser} from './house-store';
import {LIVE_REFRESH_MS} from './live-source-policy';
import {readCanonicalDataMany,type CanonicalResult} from './canonical-data';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {readTurnoverTrainingPolicy} from './turnover-training';
import {TURNOVER_TRAINING_START_DATE,trainingContextForQueue,trainingTurnoverLabel} from '@/domain/turnover-training';
import {buildCloudbedsOperationsQueue} from './cloudbeds-operations';
import {getCloudbedsRoomMoveLedger} from './room-move-store';
import {roomMovesForOperatingDate} from '@/domain/room-move';
import {lateCheckoutScope} from '@/domain/late-checkout';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord,cloudbedsRequirementSourceRef,workRisk} from '@/domain/cloudbeds-work';
import {effectiveCloudbedsWorkState} from '@/domain/cloudbeds-readiness';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {commissioningUnconfirmedUnitIds} from '@/domain/commissioning-room-move';
import {overviewRoomMap,overviewRooftopMap} from '@/domain/overview-room-map';
import {readTurnoverRoomMap} from './turnover-room-map';
import {projectHouseInventoryMap} from './house-inventory-map';
import {getCurrentRequirementPopulation} from './current-requirement-demand';
import {listRequirementLifecycleControls} from './requirement-lifecycle-store';
import {isHousekeepingAlertPaused} from '@/domain/housekeeping-alerts';
import {summarizeOverviewRequirements,deriveOverviewHouseCondition} from '@/domain/overview-house-condition';
import {evaluateRequirementEscalation} from './requirement-engine';
import {readDailyBriefSnapshot,mexicoOperatingDate} from './daily-house-brief-snapshot';
import {projectToolsState,toolsActorScope} from './scoped-tools-access';
import {scheduleTouchesDate,scheduleActiveAt} from '@/domain/schedule-roster';
import {readHostelworldReputation} from './hostelworld-reputation';
import {getThreeSOverview,readStaffGuestSignals} from './three-s-read';
import {signalAuthority} from '@/domain/manual-signals';
import {readStaffOverviewDocument,readStaffCategoryOccupancy} from './staff-overview-sources';
import {compareReviewCounts,projectGuestSignals} from '@/domain/guest-experience-pulse';
import {getCanonicalCloudbedsToday,reconcileGuestCountriesRepresented} from './cloudbeds-sync';
import {staffOverviewAccess,staffContextSourceState,STAFF_OVERVIEW_PROPERTY,type OperatingPicture,type StaffOverview,type StaffSection,type StaffContext,type StaffContextEvidence} from '@/domain/staff-overview';
import type {ToolsState,ScheduleAssignment} from '@/domain/tools';
import type {RuntimeState} from '@/domain/types';
import type {CloudbedsGuestIntelligence,GuestCountriesRepresented} from './cloudbeds-guest-intelligence';
import {readCloudbedsDobSnapshot,DOB_REFRESH_MS} from './cloudbeds-dob-snapshot';
import {measureHouseControl} from '@/domain/house-control';
import {exceptionAffectsHouseState} from '@/domain/exception-lifecycle';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {dobPopulationFromToday} from '@/server/cloudbeds-dob-population';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {completedBedInspections,awaitingBedInspections} from '@/domain/inspection-day-summary';
import {turnoverProgressStats} from '@/domain/turnover-progress';
import {governedRequirement,incompleteTurnoverGovernance,degradedTurnoverGovernance} from '@/server/turnover-three-s';
import {listRequirementsBySourceRefs,listAllRequirements,readDashboardCandidates} from '@/server/binding-store';
import {overviewFinancialAccess} from '@/domain/overview-financial-access';
import {accommodationOverviewMetrics} from '@/components/AccommodationPerformance';
import {assessOverviewAccommodationKpis} from '@/domain/overview-kpi-performance';
import type {AccommodationPerformance} from '@/domain/accommodation-performance';
import {overviewOperatingMetrics} from '@/domain/overview-operating-metrics';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {assessBirthdaySource} from '@/domain/birthday-source';
import {canonicalBirthdayProjection} from './overview-retained-guests';
import {coverageSchedule} from '@/domain/house-coverage';
import {publishedActivityBriefOwner} from '@/domain/activity-brief-owner';
import {measureActionPhase} from './action-timing';
import type {OperationalOverviewSection} from '@/lib/overview-operational-response';

const section=<T>(allowed:boolean,data:T|null,asOf:string|null,source:string,current=true):StaffSection<T>=>({state:!allowed?'RESTRICTED':data===null?'UNAVAILABLE':current?'CURRENT':'LAST_CONFIRMED',asOf:allowed?asOf:null,source,data:allowed?data:null});
const settled=async<T>(load:()=>Promise<T>):Promise<T|null>=>{try{return await load()}catch{return null}};
const finite=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?n:null;
const currentDate=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date);
type Nationalities={date:string;currentMembershipKey?:string;guestCountriesRepresented?:GuestCountriesRepresented};
function picture(today:CloudbedsTodaySnapshot,current=false,period:'TODAY'|'YESTERDAY'='TODAY'):OperatingPicture{
 return {date:today.date,occupancyPct:finite(today.counts.occupancyPct),occupiedUnits:finite(today.counts.bookedUnits),guests:finite(today.activity?.inHouseGuests),arrivals:finite(today.activity?.arrivalGuests),departures:finite(today.activity?.departureGuests),metrics:overviewOperatingMetrics(today,current,period)};
}


function projectOverviewPlanning(access:ReturnType<typeof staffOverviewAccess>,tools:Partial<ToolsState>|undefined,house:Partial<RuntimeState>|undefined,profile:AccessProfile,user:StoredUser,houseSurface:boolean,operatingDate:string,calendarDate:string){
 const programming=access.programming&&tools?tools.calendarEvents?.filter(e=>e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&['ACTIVITY','EVENT'].includes(e.type)&&e.date===operatingDate).sort((a,b)=>a.start.localeCompare(b.start)).map(e=>{
  const activityBrief=publishedActivityBriefOwner(e,profile,user,tools.people===undefined?[]:tools.people,houseSurface?'house':'staff');
  return{id:e.id,type:e.type as 'ACTIVITY'|'EVENT',title:e.title,start:e.start,end:e.end,location:e.location,owner:e.owner,readiness:house?.eventPreflight?.[e.id]||'UNKNOWN',...activityBrief?{activityBrief}:{}};
 })||[]:null;
 const scopedTools=tools?(houseSurface?projectToolsState(tools,profile,user):tools) as Partial<ToolsState>:undefined;
 const actorScope=tools?toolsActorScope(tools,profile,user):null;
 const coverage=access.schedule&&scopedTools?{scope:!houseSurface||actorScope?.propertySchedule?'PROPERTY' as const:actorScope?.departmentSchedule?'DEPARTMENT' as const:'OWN' as const,scheduleStatus:tools?.scheduleStatus||'UNAVAILABLE',...coverageSchedule(scopedTools,calendarDate,Boolean(actorScope?.propertySchedule))}:null;

 return {programming,coverage};
}


function journeyProgress(value:ReturnType<typeof readGuestJourneys>|undefined){
 return value?{guestJourneys:value}:value===undefined?{guestJourneysPending:true}:{};
}
function initialOverviewSections(input:{journeys?:ReturnType<typeof readGuestJourneys>;houseDocument:Awaited<ReturnType<typeof getSharedDocument>>;toolsDocument?:Awaited<ReturnType<typeof getSharedDocument>>;retained?:CanonicalResult<CloudbedsTodaySnapshot>|null;access:ReturnType<typeof staffOverviewAccess>;profile:AccessProfile;user:StoredUser;houseSurface:boolean;asOf:string}):StaffOverview{
 const {houseDocument,toolsDocument,retained,access,profile,user,houseSurface,asOf}=input,house=houseDocument?.state as Partial<RuntimeState>|undefined,tools=toolsDocument?.state as Partial<ToolsState>|undefined;
 const date=house?.operatingDate&&currentDate(house.operatingDate)?house.operatingDate:mexicoOperatingDate(),confirmed=Boolean(house?.operatingDate&&currentDate(house.operatingDate)),planning=projectOverviewPlanning(access,tools,house,profile,user,houseSurface,date,birthdayCalendarDate(asOf));
 const pms=retained?.data.property?.id===STAFF_OVERVIEW_PROPERTY&&retained.data.date===date&&Array.isArray(retained.data.housekeeping)?retained:null,today=pms&&confirmed&&pms.sync.ageMs<=15*60_000?pms:null;
 const empty=(allowed:boolean)=>({state:allowed?'UNAVAILABLE' as const:'RESTRICTED' as const,data:null,asOf:null,source:'Reading saved operational source'});
 return {ok:true,propertyId:STAFF_OVERVIEW_PROPERTY,operatingDate:date,operatingDateConfirmed:confirmed,calendarDate:birthdayCalendarDate(asOf),asOf,weatherAllowed:access.weather,
  condition:{...empty(access.condition),...(houseSurface&&access.condition?journeyProgress(input.journeys):{})},context:empty(access.weather||access.turnover||access.birthdays),programming:section(access.programming,planning.programming,toolsDocument?.updatedAt||null,'Published House Calendar + recorded readiness'),coverage:{...section(access.schedule,planning.coverage,toolsDocument?.updatedAt||null,'Published canonical Schedule'),date:birthdayCalendarDate(asOf)},
  today:section(access.picture,today?picture(today.data,today.sync.freshness==='LIVE'&&Number.isFinite(Date.parse(today.sync.syncedAt))&&today.sync.ageMs<=30_000):null,today?.sync.syncedAt||null,'Canonical Cloudbeds PMS',Boolean(today&&today.sync.freshness==='LIVE'&&Number.isFinite(Date.parse(today.sync.syncedAt))&&today.sync.ageMs<=30_000)),
  countries:empty(access.countries),map:empty(access.map),yesterday:empty(access.picture),experience:empty(access.experience),priorities:empty(access.priorities),
  pendingSections:['condition','context','tomorrow','countries','map','rooftop','turnoverProgress','inspections','categoryOccupancy','yesterday','experience','priorities',...(toolsDocument===undefined?['programming','coverage'] as const:[]),...(retained===undefined?['today'] as const:[])]};
}

/** Front Desk uses the House Overview roster without requesting the other Overview sections. */
export async function loadFrontDeskHouseTeam(profile:AccessProfile,user:StoredUser){
 const access=staffOverviewAccess(profile,'house');
 const [houseDocument,toolsDocument]=await Promise.all([
  settled(()=>readStaffOverviewDocument('house')),
  readStaffOverviewDocument('tools'),
 ]);
 const {propertyId,operatingDate,operatingDateConfirmed,coverage,programming}=initialOverviewSections({
  houseDocument,toolsDocument,access,profile,user,houseSurface:true,asOf:new Date().toISOString(),
 });
 return {ok:true,propertyId,operatingDate,operatingDateConfirmed,coverage,programming};
}

/** Allowlist over existing canonical operational sources. No raw shared state,
 * guest rows, management Signal records or financial sources leave here.
 * PMS uses its normal governed refresh; no forced sync or parallel poller. */
type OverviewToday=CanonicalResult<CloudbedsTodaySnapshot>;
export async function loadStaffOverview(profile:AccessProfile,user:StoredUser,options:{surface?:'house'|'staff';conditionOnly?:boolean;canonicalToday?:OverviewToday|Promise<OverviewToday>|null;onCore?:(value:StaffOverview)=>Promise<void>;earlyCondition?:boolean;onSection?:(value:OperationalOverviewSection)=>Promise<void>;externalExperience?:boolean;externalCategoryOccupancy?:boolean}={}):Promise<StaffOverview>{
 const granted=staffOverviewAccess(profile,options.surface??'staff'),access=options.conditionOnly?{...granted,picture:false,experience:false,countries:false,birthdays:false,map:false,programming:false,schedule:false}:granted,houseAccess=options.surface==='house'&&hasPropertyAccess(profile,STAFF_OVERVIEW_PROPERTY)&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW');if(!(options.surface==='house'?houseAccess:access.page))throw Error('Overview access required.');
 const houseSurface=options.surface==='house';
 const asOf=new Date().toISOString(),birthdayDate=birthdayCalendarDate(asOf),birthdayTomorrow=new Date(Date.parse(birthdayDate+'T12:00:00Z')+86400000).toISOString().slice(0,10);
 const categoryAllowed=access.picture&&(!houseSurface||overviewFinancialAccess(profile).finance),categoryDate=birthdayDate,categoryYesterday=new Date(Date.parse(categoryDate+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 // House's progressive UI supplies its own authorized financial metric groups
 // from /api/reports/accommodation-performance. Do not load the same full reports
 // into this operational response when those groups already own their display.
 // Standalone House JSON and Staff retain their existing occupancy sources.
 const embeddedCategory=categoryAllowed&&!(houseSurface&&options.externalCategoryOccupancy);
 const journeysAllowed=access.condition&&(houseSurface||options.conditionOnly);
 // Start the tiny saved cohort alongside the House score. Do not hold the score
 // for it or read it again with the deferred reports.
 let earlyJourneys:ReturnType<typeof readGuestJourneys>|undefined;
 const journeyRead=journeysAllowed&&options.earlyCondition&&houseSurface
  ?settled(async()=>{
    const report=(await readCanonicalDataMany<unknown>([GUEST_JOURNEYS_DOMAIN],STAFF_OVERVIEW_PROPERTY)).get(GUEST_JOURNEYS_DOMAIN);
    return report?.sync.source===GUEST_JOURNEYS_SOURCE?readGuestJourneys(report.data,birthdayDate):null;
   }).then(value=>{earlyJourneys=value;return value})
  :null;
 const domains=[...(houseSurface&&access.picture?[`reporting-${categoryYesterday}`,guestDayDomain(categoryYesterday)]:[]),...(journeysAllowed&&!journeyRead?[GUEST_JOURNEYS_DOMAIN]:[]),...(access.countries?['guest-nationalities-current-v6']:[]),...(access.birthdays?['guests-current-v5']:[]),...(houseSurface&&embeddedCategory?[`accommodation-report-v2-${categoryDate}-${categoryDate}`,`accommodation-report-v2-${categoryYesterday}-${categoryYesterday}`]:[])];
 // Independent saved sources start together. Dated reads wait only for their actual date dependency.
 // Both surfaces consume only these operational fields. The saved projection
 // checks the exact operating day without loading historical/financial payloads
 // or starting rollover/reconciliation from an Overview read.
 const houseRead=settled(()=>measureActionPhase('overview_house',()=>readStaffOverviewDocument('house')));
 const toolsRead=settled(()=>measureActionPhase('overview_tools',()=>readStaffOverviewDocument('tools',options.conditionOnly)));
 // Start the narrow database snapshot now. The classifier still needs the confirmed
 // House date, PMS window, physical holds and controls before excluding history.
 const requirementsRead=access.priorities?Promise.allSettled([houseSurface||options.conditionOnly
  ?readDashboardCandidates(mexicoOperatingDate(),Boolean(options.conditionOnly))
  :Promise.all((['CLOUDBEDS','HOUSEKEEPING','MAINTENANCE','EVENT','GUEST'] as const).map(source=>listAllRequirements({propertyId:STAFF_OVERVIEW_PROPERTY,source,activeOnly:true}))).then(rows=>rows.flat())]):null;
 // Lifecycle controls are independent saved input, like the active rows above.
 // Start once here; classification and its fresh consistency proof still wait
 // for exact House/PMS/work context. Hold failures without inventing empty controls.
 const controlsRead=access.priorities?Promise.allSettled([measureActionPhase('overview_requirements_lifecycle',()=>listRequirementLifecycleControls())]):null;
 let releaseSupportingReads=()=>{};
 const scoreReady=options.earlyCondition?new Promise<void>(resolve=>{releaseSupportingReads=resolve}):null;
 const supportingRead=<T,>(load:()=>Promise<T>)=>scoreReady?scoreReady.then(load):load();
 const canonicalRead=supportingRead(()=>domains.length?settled(()=>measureActionPhase('overview_canonical',()=>readCanonicalDataMany<Nationalities|CloudbedsGuestIntelligence|AccommodationPerformance>(domains,STAFF_OVERVIEW_PROPERTY))):Promise.resolve(new Map()));
 const retainedRead=options.canonicalToday!==undefined?Promise.resolve(options.canonicalToday):access.pms?settled(()=>measureActionPhase('overview_pms',()=>getCanonicalCloudbedsToday())):Promise.resolve(null);
 const occupancyRead=!houseSurface&&categoryAllowed?Promise.all([categoryDate,categoryYesterday].map(date=>settled(()=>measureActionPhase('overview_occupancy',()=>readStaffCategoryOccupancy(date))))):Promise.resolve(null);
 const previousRead=supportingRead(()=>access.picture&&!houseSurface?houseRead.then(doc=>{const day=(doc?.state as Partial<RuntimeState>|undefined)?.operatingDate;const date=day&&currentDate(day)?day:mexicoOperatingDate();return settled(()=>measureActionPhase('overview_previous',()=>readDailyBriefSnapshot(new Date(Date.parse(date+'T12:00:00Z')-86400000).toISOString().slice(0,10))))}):Promise.resolve(null));
 // House's visible Guest Experience already has its own authorized reader; do not read the full Three S model twice.
 const experience=access.experience&&!options.externalExperience;
 const reputationRead=experience?settled(()=>measureActionPhase('overview_reputation',()=>readHostelworldReputation())):Promise.resolve(null);
 const signalsRead=experience&&houseSurface?settled(()=>measureActionPhase('overview_signals',()=>getThreeSOverview({manualDetails:false}))):Promise.resolve(null);
 const dobRead=supportingRead(()=>access.birthdays?settled(()=>measureActionPhase('overview_dob',()=>readCloudbedsDobSnapshot(birthdayDate))):Promise.resolve(null));
 const staffSignalsRead=experience&&!houseSurface?settled(()=>measureActionPhase('overview_staff_signals',()=>readStaffGuestSignals(signalAuthority(user.role,profile).read))):Promise.resolve(null);
 let coreError:unknown;
 const coreReads=options.onCore?Promise.all([
  Promise.all([houseRead,toolsRead]).then(([houseDocument,toolsDocument])=>options.onCore!(initialOverviewSections({journeys:earlyJourneys,houseDocument,toolsDocument,access,profile,user,houseSurface,asOf}))),
  Promise.all([houseRead,retainedRead]).then(([houseDocument,retained])=>options.onCore!(initialOverviewSections({journeys:earlyJourneys,houseDocument,retained,access,profile,user,houseSurface,asOf}))),
 ]).catch(error=>{coreError=error}):Promise.resolve();
 // These are saved reads. Start PMS-dependent sources once that snapshot arrives while the House fields
 // load, and start dated inspection work once House confirms its operating day.
 // Results below are still consumed only under the original PMS/day gates.
 const eligiblePms=retainedRead.then(p=>p&&p.data.property?.id===STAFF_OVERVIEW_PROPERTY&&currentDate(p.data.date)&&Array.isArray(p.data.housekeeping)&&p.sync.ageMs<=15*60_000?p:null);
 const ledgerRead=eligiblePms.then(p=>p?settled(()=>measureActionPhase('overview_room_moves',()=>getCloudbedsRoomMoveLedger())):null);
 const datedInspection=(date:string)=>settled(async()=>({document:await measureActionPhase('overview_work',()=>getSharedDocument(cloudbedsWorkScope(date)))}));
 const earlyInspection=access.turnover?houseRead.then(doc=>{const day=(doc?.state as Partial<RuntimeState>|undefined)?.operatingDate;return day&&currentDate(day)?datedInspection(day):null}):null;
 const earlyLate=eligiblePms.then(p=>p
  ?settled(async()=>({document:await measureActionPhase('overview_late_checkout',()=>getSharedDocument(lateCheckoutScope(p.data.date)))})):null);
 const [houseDocument,retained]=await measureActionPhase('overview_initial_join',()=>Promise.all([houseRead,retainedRead]));
 const house=houseDocument?.state as Partial<RuntimeState>|undefined;
 const operatingDate=house?.operatingDate&&currentDate(house.operatingDate)?house.operatingDate:mexicoOperatingDate(),operatingDateConfirmed=Boolean(house?.operatingDate&&currentDate(house.operatingDate));
 const sectionTarget={ok:true as const,propertyId:STAFF_OVERVIEW_PROPERTY,operatingDate,operatingDateConfirmed,calendarDate:birthdayDate,asOf};
 let sectionError:unknown;
 const sectionWrites:Promise<void>[]=[];
 const publishSection=(value:OperationalOverviewSection)=>{
  if(options.onSection)sectionWrites.push(Promise.resolve().then(()=>options.onSection!(value)).catch(error=>{sectionError=error}));
 };
 // Countries depend only on the already-started saved aggregate and exact PMS
 // membership. Compute once, independently of reputation/DOB/other supporting reads.
 const countriesRead=canonicalRead.then(canonical=>{
  const guestToday=retained?.data.property?.id===STAFF_OVERVIEW_PROPERTY&&retained.data.date===birthdayDate&&retained.sync.ageMs<=15*60_000?retained.data:null;
  const geography=canonical?.get('guest-nationalities-current-v6') as CanonicalResult<Nationalities>|undefined;
  let countries=null;
  if(access.countries&&guestToday&&geography?.data.date===birthdayDate&&geography.data.guestCountriesRepresented){try{const population=dobPopulationFromToday(guestToday),membership=JSON.parse(geography.data.currentMembershipKey||'null');if(!population?.authoritative||membership?.[0]!==birthdayDate||JSON.stringify(membership?.[1])!==JSON.stringify(population.stays.map(stay=>[stay.reservationID,stay.guestCount]).sort()))throw Error('Current country membership is not established');const v=reconcileGuestCountriesRepresented(geography.data.guestCountriesRepresented,population.expectedGuests);if(v.totalGuests!==geography.data.guestCountriesRepresented.totalGuests||v.unknownGuests!==geography.data.guestCountriesRepresented.unknownGuests)throw Error('Current country population differs');countries={countries:v.countries.map(c=>({code:c.code,name:c.name,count:c.count})),representedGuests:v.representedGuests,totalGuests:v.totalGuests,uniqueCountries:v.uniqueCountries,unknownGuests:v.unknownGuests}}catch{/* Incoherent population stays unavailable. */}}
  return {...section(access.countries,countries,geography?.sync.syncedAt||null,'Canonical represented-country aggregates',Boolean(geography&&geography.sync.freshness==='LIVE'&&geography.sync.ageMs>=0&&geography.sync.ageMs<=120_000)),date:geography?.data.date};
 });
 const countryProgress=countriesRead.then(value=>{if(access.countries)publishSection({...sectionTarget,key:'countries',section:value})}).catch(error=>{sectionError=error});
 const previousDate=new Date(Date.parse(operatingDate+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 const pms=retained?.data.property?.id===STAFF_OVERVIEW_PROPERTY&&retained.data.date===operatingDate&&Array.isArray(retained.data.housekeeping)?retained:null;
 // Keep the canonical PMS 30s cache boundary and its existing stale-if-error policy.
 const sourceCurrent=Boolean(pms&&pms.sync.freshness==='LIVE'&&Number.isFinite(Date.parse(pms.sync.syncedAt))&&pms.sync.ageMs<=30_000);
 const planningCurrent=Boolean(pms&&pms.sync.freshness==='LIVE'&&Number.isFinite(pms.sync.ageMs)&&pms.sync.ageMs>=0&&pms.sync.ageMs<=LIVE_REFRESH_MS);
 const today=pms&&operatingDateConfirmed&&pms.sync.ageMs<=15*60_000?pms.data:null;
 const sourceTime=today?pms!.sync.syncedAt:null;
 // PMS availability follows its own calendar source; dated work still requires the exact House day above.
 const availabilitySource=retained?.data.property?.id===STAFF_OVERVIEW_PROPERTY&&(retained.data.date===birthdayDate||retained.data.date===operatingDate)&&Array.isArray(retained.data.housekeeping)?retained:null;
 const confirmationAge=availabilitySource?Date.now()-Date.parse(availabilitySource.sync.syncedAt):NaN;
 const availablePms=availabilitySource&&Number.isFinite(confirmationAge)&&confirmationAge>=0&&confirmationAge<=15*60_000&&Number.isFinite(availabilitySource.sync.ageMs)&&availabilitySource.sync.ageMs>=0&&availabilitySource.sync.ageMs<=15*60_000?availabilitySource:null;
 const availabilityCurrent=Boolean(availablePms&&availablePms.sync.freshness==='LIVE'&&confirmationAge<=30_000&&availablePms.sync.ageMs<=30_000);
 const availabilityTime=availablePms?.sync.syncedAt??null;
 const conditionSource='House OS · nonfinancial operational controls'+(availablePms&&availablePms.data.date!==operatingDate?` · PMS service date ${availablePms.data.date}; House operating date ${operatingDate} · date-scoped work unavailable`:'');
 // A daily saved inspection fact does not depend on continued PMS turnover membership.
 // Reuse the same dated work read; only an authorized, confirmed House day may
 // read it independently when the current PMS queue is unavailable.
 const inspectionWorkRead=today||access.turnover&&operatingDateConfirmed?earlyInspection??datedInspection(operatingDate):Promise.resolve(null);
 const dependentRead=measureActionPhase('overview_dated_work',()=>Promise.all([
  today?inspectionWorkRead:null,
  today?earlyLate:null,
  today?ledgerRead:null,

 ]));
 const policyRead=today&&today.date>=TURNOVER_TRAINING_START_DATE&&(access.turnover||access.map)?readTurnoverTrainingPolicy():undefined;
 const [[workRead,lateCheckout,ledger],toolsDocument,trainingPolicy]=await measureActionPhase('overview_work_join',()=>Promise.all([dependentRead,toolsRead,policyRead]));
 const tools=toolsDocument?.state as Partial<ToolsState>|undefined,planning=projectOverviewPlanning(access,tools,house,profile,user,houseSurface,operatingDate,birthdayDate);
 const {programming,coverage}=planning;
 const showPreflights=houseSurface&&access.condition&&!options.conditionOnly;
 const checksRead=showPreflights&&access.programming&&hasPermission(profile,'EVENTS_VIEW')&&operatingDateConfirmed&&programming?.length
  ?settled(()=>getSharedDocumentRaw(programmingScope(operatingDate))):null;
 const workDocument=workRead?.document??null;
 const queue=today&&ledger&&lateCheckout!==null?buildCloudbedsOperationsQueue(today,{trainingPolicy,lateCheckoutState:lateCheckout.document?.state,roomMoves:roomMovesForOperatingDate(ledger,operatingDate),sourceConfirmation:{at:pms!.sync.syncedAt,current:planningCurrent}}):null;
 if(queue)queue.sourceFreshness=sourceCurrent?'LIVE':'STALE';
 const savedWork=normalizeCloudbedsWorkRecord(workDocument?.state);
 const work=workAfterCleaningClearance(queue?.turnover||[],savedWork,cleaningObstructionViews(house?.guestCases||[])),blocked=openBedBlockUnitIds(house?.guestCases||[],queue?roomMoveBlockContext(queue,work):undefined);
 if(trainingPolicy?.enabled&&trainingPolicy.available)for(const item of queue?.turnover||[])if(item.roomID&&(activeBlockingTurnoverDefects(tools?.maintenanceTickets||[],item.id).length||item.houseRoomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].some(hold=>house?.rooms?.[item.houseRoomId!]===hold||house?.roomControls?.[item.houseRoomId!]?.status===hold)))blocked.add(item.roomID);
 const mapPms=availablePms?.data.counts.housekeepingAvailable?availablePms:null;
 // Use the same saved work, linked Requirements and projection as the Front Desk queue.
 const mapSourcesAvailable=access.map&&queue&&mapPms&&houseDocument&&toolsDocument&&workRead;
 const exactMapRows=mapSourcesAvailable&&queue?listRequirementsBySourceRefs({propertyId:STAFF_OVERVIEW_PROPERTY,source:'CLOUDBEDS',sourceRefs:queue.turnover.map(cloudbedsRequirementSourceRef),fresh:true}):undefined;
 // The map already has its authorized, dated inputs. Overlap its inspection
 // history with the score instead of starting it alongside all secondary cards.
 // Neither the score nor its authorization waits for the map.
 const readMap=async()=>exactMapRows&&mapPms&&queue
  ?settled(()=>readTurnoverRoomMap({today:mapPms,queue:{...queue,sourceFreshness:mapPms.sync.freshness}},{
   house:Promise.resolve(houseDocument),tools:Promise.resolve(toolsDocument),work:Promise.resolve(workDocument),
   requirements:exactMapRows,
  })):null;
 const sharedMapRead=measureActionPhase('overview_map',readMap);
 const population=access.priorities&&house&&tools&&requirementsRead&&controlsRead?await settled(()=>measureActionPhase('overview_population',async()=>{
  const [controls]=await controlsRead;if(controls.status==='rejected')throw controls.reason;
  return getCurrentRequirementPopulation({requirements:requirementsRead.then(([result])=>{if(result.status==='rejected')throw result.reason;return result.value}),controls:controls.value,runtime:house,tools,queue,currentTurnoverRows:exactMapRows,today:pms?{...pms,sync:{...pms.sync,freshness:sourceCurrent?'LIVE':'STALE'}}:null,workDocument});
 })):null;
 const linkedRequirements=population?.retainedRequirements??(queue&&(access.turnover||access.map)?await settled(()=>measureActionPhase('overview_linked_fallback',()=>listRequirementsBySourceRefs({propertyId:STAFF_OVERVIEW_PROPERTY,source:'CLOUDBEDS',sourceRefs:queue.turnover.map(cloudbedsRequirementSourceRef),fresh:true}))):null);
 if(queue){const governance=linkedRequirements?incompleteTurnoverGovernance(queue,linkedRequirements):degradedTurnoverGovernance(queue,new Error('Requirement source unavailable'));if(governance.issues.length)queue.turnoverGovernance=governance;}
 // Only clearly operational sources; no financial/System/Standard commentary, evidence or titles.
 const requirements=population?.current.filter(r=>['CLOUDBEDS','HOUSEKEEPING','MAINTENANCE','EVENT','GUEST'].includes(r.source))??null;
 const riskRows=requirements?.map(r=>{const escalation=evaluateRequirementEscalation(r);return {pausedAlert:isHousekeepingAlertPaused(r),priority:r.priority,status:r.status,policySource:r.policy.source,escalated:escalation.level!=='NONE',overdue:(escalation.overdueMinutes??0)>0,creationIncomplete:Boolean(r.policy.creationIssue),deadlineIncomplete:Boolean(r.policy.deadlineIssue)}});
 const summary=riskRows?summarizeOverviewRequirements(riskRows,true):null;
 if(summary&&!population?.sourceEstablished)summary.population='INCOMPLETE';
 const prioritiesSection=section(access.priorities,summary,asOf,'Current nonfinancial Requirement population');
 if(access.priorities)publishSection({...sectionTarget,key:'priorities',section:prioritiesSection});
 // A stale, unlinked or physically invalid verification must never become green READY.
 const trustedWork={...work},unconfirmedWorkIds=new Set(queue?.turnoverGovernance?.issues.map(issue=>issue.workId)||[]);for(const item of queue?.turnover||[]){const state=effectiveCloudbedsWorkState(item,work[item.id]||{status:'OPEN',evidence:[]},Boolean(item.roomID&&blocked.has(item.roomID)));
  const linked=linkedRequirements?governedRequirement(item,linkedRequirements):null;
  if(state.status==='VERIFIED'&&(!planningCurrent||!state.acceptance||linked?.status!=='VERIFIED'||item.roomOccupied||item.roomBlocked||item.workReleased===false))unconfirmedWorkIds.add(item.id);
  trustedWork[item.id]=state;
 }
 // Physical occupancy is calendar-scoped; work remains on the exact House date above.
 const unconfirmed=commissioningUnconfirmedUnitIds(house?.guestCases||[],queue?.turnover||[],trustedWork,operatingDate);
 for(const item of queue?.turnover||[])if(item.roomID&&unconfirmedWorkIds.has(item.id))unconfirmed.add(item.roomID);
 const commissioningHistoryBeds=[...unconfirmed].filter(id=>!blocked.has(id)).length;
 // Map-only physical evidence keeps the existing five-minute source boundary;
 // the stricter thirty-second Overview label must not revive handled reminders.
 // Legacy Overview counts/action inputs above retain their original qualification.
 const inventoryHolds=openBedBlockUnitIds(house?.guestCases||[],queue?roomMoveBlockContext({...queue,sourceFreshness:planningCurrent?'LIVE':'STALE'},work):undefined);
 for(const item of queue?.turnover||[])if(item.roomID&&activeBlockingTurnoverDefects(tools?.maintenanceTickets||[],item.id).length)inventoryHolds.add(item.roomID);
 const activeExceptions=(house?.exceptions||[]).filter(i=>exceptionAffectsHouseState(i,operatingDate)&&['HIGH','CRITICAL'].includes(i.severity));
 const maintenance=(tools?.maintenanceTickets||[]).filter(isActiveUrgentRepair);
 const preflight=Object.values(house?.eventPreflight||{}),turnovers=(queue?.turnover||[]).filter(i=>i.kind==='TURNOVER');
 const atRiskTurnovers=turnovers.filter(i=>!i.roomBlocked&&!(i.roomID&&blocked.has(i.roomID))&&trustedWork[i.id]?.status!=='VERIFIED'&&['OVERDUE','CRITICAL','AT_RISK'].includes(workRisk(i,trustedWork[i.id]?.status||'OPEN'))).length;
 const inspectionDue=turnovers.filter(i=>!i.roomBlocked&&!(i.roomID&&blocked.has(i.roomID))&&(trustedWork[i.id]?.status==='SUBMITTED'||trainingTurnoverLabel(i,trustedWork[i.id]||{status:'OPEN',evidence:[]},trainingContextForQueue(queue),new Date(),Boolean(i.roomID&&blocked.has(i.roomID)))==='AWAITING_INSPECTION')).length;
 const blockUnits=mapPms?.data.date===birthdayDate?mapPms.data.housekeeping:undefined;
 const cloudbedsBlockedBeds=blockUnits?.length&&blockUnits.every(unit=>unit.roomID&&typeof unit.roomBlocked==='boolean')
  ?new Set(blockUnits.filter(unit=>unit.roomBlocked).map(unit=>unit.roomID)).size:null;
 const controls={cloudbedsBlockedBeds,pmsStatus:availablePms?'LIVE' as const:'FAILED' as const,exceptions:{active:activeExceptions.length,critical:activeExceptions.filter(i=>i.severity==='CRITICAL').length},maintenance:{active:maintenance.length,critical:maintenance.filter(i=>i.severity==='CRITICAL').length},event:{recorded:preflight.length,required:15,atRisk:preflight.filter(s=>s==='AT_RISK').length,blockers:preflight.filter(s=>s==='BLOCKER').length},turnover:{total:turnovers.length,atRisk:atRiskTurnovers,inspectionDue},blockedBeds:blocked.size,...(commissioningHistoryBeds?{commissioningHistoryBeds}:{})};
 const measurement=measureHouseControl(controls),failed=measurement.checks.filter(c=>c.level==='FAILED').length,watch=measurement.checks.filter(c=>c.level==='WATCH').length;
 const overall=summary?{...deriveOverviewHouseCondition({requirements:summary,controls:{failed,watch},requiredSources:[availablePms?availabilityCurrent?'CURRENT':'LAST_CONFIRMED':'UNAVAILABLE',queue&&workDocument?'CURRENT':'UNAVAILABLE']}),controls,tone:failed?'CRITICAL' as const:watch?'WATCH' as const:'CLEAR' as const,signalCount:activeExceptions.length+maintenance.length+preflight.filter(s=>s!=='READY').length+atRiskTurnovers+inspectionDue}:null;
 const conditionSection={...section(access.condition,overall,availabilityTime,conditionSource,availabilityCurrent),...(!availablePms&&access.condition?{state:'UNAVAILABLE' as const}:{})};
 if(options.earlyCondition&&options.surface==='house'&&access.condition&&overall){
  await options.onSection?.({...sectionTarget,key:'condition',section:{...conditionSection,...journeyProgress(earlyJourneys)}});
 }
 releaseSupportingReads();
 let sharedMap=await measureActionPhase('overview_map_wait',()=>sharedMapRead);
 // Recompute if the concurrent read crossed the five-minute freshness limit.
 if(options.earlyCondition&&sharedMap?.current&&Date.now()-Date.parse(sharedMap.asOf)>300_000){
  sharedMap=await readMap();
 }
 // Keep daily totals on the House day. Recover physical readiness through the
 // same authorized calendar map endpoint used when exact work is unavailable.
 const overnightMap=Boolean(access.map&&operatingDateConfirmed&&mapPms?.sync.freshness==='LIVE'&&
  overnightBedRead(operatingDate,mapPms.data.date,mapPms.data.asOf));
 // When dated work is unavailable only physical occupancy and active holds can be inferred.
 const inventory=sharedMap?.inventory??(access.map?await projectHouseInventoryMap({today:mapPms?.data??null,confirmedAt:mapPms?.sync.syncedAt??null,current:Boolean(mapPms&&mapPms.sync.freshness==='LIVE'),workCurrent:false,holds:inventoryHolds,holdsKnown:false,roomHolds:new Set([...Object.entries(house?.roomControls||{}).filter(([,v])=>['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(v.status)).map(([id])=>id),...Object.entries(house?.rooms||{}).filter(([,v])=>['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(v)).map(([id])=>id)]),turnover:[],work:{},requirementIds:new Map(),unconfirmed:new Set(),now:Date.now()}):undefined);
 const roomMap=access.map?overviewRoomMap(mapPms?.data??null,queue?.turnover??[],trustedWork,house?.roomControls||{},blocked,{inspectionDay:mapPms&&workRead&&mapPms.data.date===operatingDate?{date:operatingDate,work:savedWork}:undefined,readinessAvailable:Boolean(planningCurrent&&today&&queue&&workRead&&house&&(!trainingPolicy?.enabled||Array.isArray(tools?.maintenanceTickets))),verifiedOnly:true,unconfirmedUnitIds:unconfirmed,training:queue&&Array.isArray(tools?.maintenanceTickets)?trainingContextForQueue({...queue,sourceFreshness:pms!.sync.freshness}):null,trainingUnavailableWorkIds:unconfirmedWorkIds}):null;
 const [canonical,staffOccupancy,yesterday,reputation,signalsModel,dob,staffSignals,countriesSection]=await measureActionPhase('overview_supporting_join',()=>Promise.all([canonicalRead,occupancyRead,previousRead,reputationRead,signalsRead,dobRead,staffSignalsRead,countriesRead]));
 const journeyReport=journeysAllowed?canonical?.get(GUEST_JOURNEYS_DOMAIN):null;
 const guestJourneys=journeyRead?await journeyRead:journeyReport?.sync.source===GUEST_JOURNEYS_SOURCE?readGuestJourneys(journeyReport.data,birthdayDate):null;
 await countryProgress;await Promise.all(sectionWrites);if(sectionError)throw sectionError;
 await measureActionPhase('overview_core_join',()=>coreReads);if(coreError)throw coreError;
 const guestToday=retained?.data.property?.id===STAFF_OVERVIEW_PROPERTY&&retained.data.date===birthdayDate&&retained.sync.ageMs<=15*60_000?retained.data:null;
 const guestSignals=options.surface==='house'?(signalsModel?.propertyId===STAFF_OVERVIEW_PROPERTY?projectGuestSignals(signalsModel,false):null):staffSignals;
 if(guestSignals&&options.surface==='house'){const safe=(s:{title:string;severity:string;status:string})=>({title:s.title==='Management review required'?'Management review required':'Guest experience signal',severity:s.severity,status:s.status});guestSignals.strongest=guestSignals.strongest?safe(guestSignals.strongest):null;guestSignals.items=guestSignals.items?.map(safe);}
 const guestExperience=access.experience&&(reputation||guestSignals)?{reputation:reputation?{hostelworld:reputation.latest?{rating:reputation.latest.rating,scale:reputation.latest.scale,reviewCount:reputation.latest.reviewCount,asOf:reputation.latest.observedDate,sourceStatus:reputation.freshness}:null,reviewCountChange:compareReviewCounts(reputation.latest,reputation.previous)}:null,signals:guestSignals}:null;
 const turnoverEvidence:StaffContextEvidence={state:!access.turnover?'RESTRICTED':!queue?'UNAVAILABLE':sourceCurrent?'CURRENT':'LAST_CONFIRMED',asOf:access.turnover?sourceTime:null,detail:!access.turnover?'Turnover information is restricted.':queue?'Cloudbeds turnover demand; not completed Cleaning work.':'Cloudbeds turnover demand is unavailable.'};
 const workReadable=Boolean(workRead&&(!workDocument||workDocument.state&&typeof workDocument.state==='object'&&!Array.isArray(workDocument.state)));
 const verificationEvidence:StaffContextEvidence={state:!access.turnover?'RESTRICTED':!queue||!workReadable?'UNAVAILABLE':!workDocument?'INCOMPLETE':sourceCurrent?'CURRENT':'LAST_CONFIRMED',asOf:access.turnover&&queue&&workReadable?workDocument?.updatedAt||asOf:null,detail:!access.turnover?'Housekeeping submissions are restricted.':!queue||!workReadable?'Housekeeping work read unavailable; submitted work is not established.':!workDocument?`No saved Housekeeping work for ${operatingDate}; completion and verified readiness are not established.`:'Saved Housekeeping submissions only; independent verification is still required.'};
 // Reuse the existing saved-source batch, not Guest Intelligence enrichment or
 // a provider refresh. Both DOB readers need the same dated profile links and
 // original confirmation clock to reconcile duplicate reservation positions.
 const savedProfiles=canonical?.get('guests-current-v5') as CanonicalResult<CloudbedsGuestIntelligence>|undefined;
 // Expired PMS evidence is isolated from live membership, inspections, controls and preflights.
 const history=!retained&&!options.conditionOnly&&access.pms&&(access.turnover||access.birthdays)
  ?await settled(()=>readHistoricalPms(operatingDate,birthdayDate)) :null;
 const historicalTurnover=history&&access.turnover&&operatingDateConfirmed&&history.date===operatingDate
  ?await settled(async()=>{
    const [moves,late]=await Promise.all([getCloudbedsRoomMoveLedger(),getSharedDocumentRaw(lateCheckoutScope(operatingDate))]);
    const past=buildCloudbedsOperationsQueue(history,{lateCheckoutState:late?.state,roomMoves:roomMovesForOperatingDate(moves,operatingDate),
     sourceConfirmation:{at:history.asOf,current:false},at:new Date(history.asOf)});
    return {date:history.date,asOf:history.asOf,count:past.counts.turnoverItems};
  }):null;
 const historicalCoverage=history&&access.birthdays&&history.date===birthdayDate&&dob?.date===birthdayDate
  ?await settled(async()=>historicalDob(projectCurrentDobCoverage(history,dob,savedProfiles?.data.date===birthdayDate?savedProfiles.data.guests:[],savedProfiles?.sync.syncedAt??null).coverage,birthdayDate,Date.now())):null;
 const currentDob=access.birthdays&&guestToday&&dob?.date===birthdayDate?projectCurrentDobCoverage(guestToday,dob,savedProfiles?.data.date===birthdayDate?savedProfiles.data.guests:[],savedProfiles?.sync.syncedAt??null):null;
 const coverageProjection=currentDob?.coverage;
 const birthdayProjection=dob?canonicalBirthdayProjection(dob,retained,currentDob?.emptyTodayAsOf):null;
 const birthdaySlice=dob?.birthdays,rosterQuality=dob?.roster?.quality;
 const birthdayAge=birthdaySlice?.confirmedAt?Date.now()-Date.parse(birthdaySlice.confirmedAt):NaN;
 const birthdayRows=Array.isArray(birthdayProjection?.upcomingBirthdays)&&birthdayProjection.upcomingBirthdays.every(g=>g&&typeof g.birthdayToday==='boolean'&&Number.isInteger(g.birthdayInDays)&&(g.birthdayInDays??-1)>=0&&g.birthdayDate===new Date(Date.parse(birthdayDate+'T12:00:00Z')+(g.birthdayInDays??0)*86400000).toISOString().slice(0,10)&&g.birthdayToday===(g.birthdayInDays===0))?birthdayProjection.upcomingBirthdays:null;
 const birthdayCount=birthdayRows?birthdayRows.filter(g=>g.birthdayToday===true).length:null;
 const birthdayComplete=birthdaySlice?.quality?.status==='COMPLETE'&&birthdaySlice.quality.populationComplete===true&&birthdaySlice.quality.unresolved===0;
 const partialDobCoverage=!rosterQuality||rosterQuality.status!=='COMPLETE'||!rosterQuality.populationComplete||rosterQuality.confirmedDobs<rosterQuality.observedPopulation;
 const birthdayAssessment=assessBirthdaySource(access.birthdays&&dob&&birthdayRows?{date:dob.date,...birthdayProjection,guestDataCoverage:{birthdayAlertsComplete:!partialDobCoverage,populationComplete:rosterQuality?.populationComplete}}:null,birthdayDate,Date.now());
 const birthdayConfirmed=access.birthdays&&(birthdayAssessment.counts.today!==null||birthdayAssessment.counts.upcoming!==null);
 const birthdayUnavailable=!dob?'Birthday source unavailable.':dob.date!==birthdayDate?'Birthday calendar date is not established.':!Number.isFinite(birthdayAge)||birthdayAge<0?'Birthday confirmation time is missing or invalid.':birthdayAge>DOB_REFRESH_MS?'Birthday confirmation expired; current count unavailable.':!birthdayRows||!birthdaySlice?.quality?'Birthday source evidence is incomplete.':'Partial birthday source cannot establish a zero count.';
 const birthdayEvidence:StaffContextEvidence={verifiedEmptyToday:birthdayAssessment.verifiedEmptyToday,state:!access.birthdays?'RESTRICTED':birthdayAssessment.phase==='EXPIRED'?birthdayAssessment.lastConfirmed?'LAST_CONFIRMED':'UNAVAILABLE':birthdayAssessment.phase,asOf:access.birthdays?birthdayAssessment.asOf:null,detail:!access.birthdays?'Birthday information is restricted.':birthdayAssessment.message+` Birthday calendar date: ${birthdayDate}.`};
 const dobCoverage=coverageProjection?{expectedGuests:coverageProjection.expectedGuests,dobKnown:coverageProjection.dobKnown,dobUnknown:coverageProjection.dobUnknown,dobIdentifiedMissing:coverageProjection.dobIdentifiedMissing,dobUnresolved:coverageProjection.dobUnresolved,reservationGuestPositions:coverageProjection.reservationGuestPositions,duplicateGuestPositions:coverageProjection.duplicateGuestPositions,dobCoverageStatus:coverageProjection.dobCoverageStatus,coveragePct:coverageProjection.coveragePct,populationComplete:coverageProjection.populationComplete,populationAsOf:coverageProjection.populationAsOf,dobEvidenceAsOf:coverageProjection.dobEvidenceAsOf}:undefined;
 const birthdayActive=Boolean(access.birthdays&&(birthdayConfirmed||(birthdayAssessment.phase==='LAST_CONFIRMED'&&(birthdayAssessment.lastConfirmed?.today??0)>0))&&dob?.date===birthdayCalendarDate(new Date().toISOString())&&birthdayRows?.some(g=>g.birthdayToday===true&&g.birthdayInDays===0&&g.birthdayDate===dob.date&&/^\d{4}-\d{2}-\d{2}$/.test(g.birthDate??'')));
 const birthdayNames=access.birthdays&&birthdayConfirmed?birthdayRows?.filter(g=>g.birthdayInDays===0).map(g=>g.guestName):undefined;
 const birthdayTomorrowNames=access.birthdays&&(birthdayConfirmed||birthdayAssessment.lastConfirmed)?birthdayRows?.filter(g=>g.birthdayInDays===1).map(g=>g.guestName):undefined;
 const birthdayLastConfirmedNames=access.birthdays&&(birthdayAssessment.phase==='EXPIRED'||birthdayAssessment.phase==='LAST_CONFIRMED')&&birthdayAssessment.lastConfirmed?birthdayRows?.filter(g=>g.birthdayInDays===0).map(g=>g.guestName):undefined;
 const birthdayHistory=access.birthdays?birthdayProjection?.birthdayHistory?.filter(h=>h.guest.birthdayDate===birthdayDate).flatMap(h=>h.guest.guestName?[{name:h.guest.guestName,reason:h.reason}]:[]):undefined;
 const contextData:StaffContext={birthdayDate,
  ...(historicalTurnover?{historicalTurnover}:{}),...(historicalCoverage?{historicalDob:historicalCoverage}:{}),
  ...(access.birthdays?{birthdayCheckAttemptAt:dob?.todayCheck?.date===birthdayDate?dob.todayCheck.lastAttemptAt:undefined,birthdayNames,birthdayTomorrowNames,birthdayLastConfirmedNames,birthdayHistory,birthdayVerification:dob?await readBirthdayDeskVerification(dob):undefined,bookedBirthdays:birthdayProjection?.bookedBirthdays,dobCoverage,birthdayActive,...((birthdayAssessment.phase==='EXPIRED'||birthdayAssessment.phase==='LAST_CONFIRMED')&&birthdayAssessment.lastConfirmed?{birthdayLastConfirmed:birthdayAssessment.lastConfirmed}:{})}:{}),turnovers:access.turnover&&queue?queue.counts.turnoverItems:null,awaitingVerification:access.turnover&&queue&&workReadable?queue.turnover.filter(i=>trustedWork[i.id]?.status==='SUBMITTED').length:null,birthdays:birthdayConfirmed?birthdayAssessment.counts.today:null,verifiedTurnovers:access.turnover&&queue&&workReadable?turnovers.filter(i=>trustedWork[i.id]?.status==='VERIFIED').length:null,remainingTurnovers:access.turnover&&queue&&workReadable?turnovers.filter(i=>trustedWork[i.id]?.status!=='VERIFIED').length:null,atRiskTurnovers:access.turnover&&queue?atRiskTurnovers:null,birthdaysTomorrow:birthdayConfirmed?birthdayAssessment.counts.tomorrow:null,laterBirthdays:birthdayConfirmed?birthdayAssessment.counts.later:null,turnoverEvidence,verificationEvidence,birthdayEvidence};
 const categoryOccupancy=(date:string,period:'TODAY'|'YESTERDAY')=>{
  const read=canonical?.get(`accommodation-report-v2-${date}-${date}`) as CanonicalResult<AccommodationPerformance>|undefined,model=houseSurface?read?.data:staffOccupancy?.[period==='TODAY'?0:1]??undefined;
  const scoped=Boolean(model?.schemaVersion===2&&model.propertyId===STAFF_OVERVIEW_PROPERTY&&model.startDate===date&&model.endDate===date&&model.reportId===110);
  const age=model?.asOf?Date.now()-Date.parse(model.asOf):NaN,current=Boolean(scoped&&model?.freshness==='CURRENT'&&Number.isFinite(age)&&age>=0&&age<=30*60_000);
  const assessments=scoped?assessOverviewAccommodationKpis(model!,date,current?'CURRENT':'LAST_CONFIRMED',period):{};
  const rows=scoped?accommodationOverviewMetrics(model,date,model!.currency,!current).filter(row=>row.label==='Dorm occupancy'||row.label==='Private occupancy').map(row=>({label:row.label,value:row.value,meta:row.meta,assessment:assessments[row.label]})):null;
  return section(categoryAllowed,rows,scoped?model!.asOf:null,'Canonical Cloudbeds filtered category occupancy · existing report authority',current);
 };
 const inspectionRead=await inspectionWorkRead,inspectionDocument=inspectionRead?.document;
 const inspectionReadable=Boolean(operatingDateConfirmed&&inspectionRead&&(!inspectionDocument||inspectionDocument.scope===cloudbedsWorkScope(operatingDate)&&inspectionDocument.state&&typeof inspectionDocument.state==='object'&&!Array.isArray(inspectionDocument.state)));
 const completed=inspectionReadable?completedBedInspections(normalizeCloudbedsWorkRecord(inspectionDocument?.state),operatingDate,Date.parse(asOf)):null;
 const turnoverStats=queue&&linkedRequirements?turnoverProgressStats(queue,trustedWork,blocked):null;
 const awaiting=inspectionReadable&&turnoverStats&&!turnoverStats.unknown&&!unconfirmedWorkIds.size?awaitingBedInspections(queue?{...queue,sourceFreshness:pms?.sync.freshness}:null,trustedWork,blocked,operatingDate,Date.parse(asOf)):null;
 const inspections={date:operatingDate,completed:section(access.turnover,completed,inspectionDocument?.updatedAt??null,'Complete saved 12-check bed inspections for the House operating day'),awaiting:section(access.turnover,awaiting,queue?.asOf??null,'Current eligible inspection queue; same source rules as Front Desk')};
 const [checks,booked]=await Promise.all([checksRead,showPreflights&&access.birthdays?withBirthdayReadiness(birthdayProjection?.bookedBirthdays,birthdayDate,house?.tasks):undefined]);
 const preflights=showPreflights?{operatingDate,calendarDate:birthdayDate,items:[
  ...programPreflights(programming??[],checks?.state as Record<string,unknown>|null),
  ...birthdayPreflights(booked,birthdayDate,birthdayProjection?.dobSync?.status==='FAILED')
 ],partial:!!((access.programming&&(!operatingDateConfirmed||!programming))||(access.birthdays&&!booked&&!birthdayAssessment.verifiedEmptyToday))}:undefined;
 const contextAllowed=access.weather||access.turnover||access.birthdays;
 const contextState=staffContextSourceState([turnoverEvidence.state,verificationEvidence.state,birthdayEvidence.state,...(contextAllowed?[operatingDateConfirmed?'CURRENT' as const:'UNAVAILABLE' as const]:[])]);
 return {ok:true,propertyId:STAFF_OVERVIEW_PROPERTY,operatingDate,operatingDateConfirmed,calendarDate:birthdayDate,asOf,weatherAllowed:access.weather,
  ...(preflights?{preflights}:{}),
  condition:{...(guestJourneys?{guestJourneys}:{}),...conditionSection},
  context:{state:contextState,asOf:null,source:'Canonical Cloudbeds + House OS · individual metric evidence',data:contextAllowed?contextData:null},
  programming:section(access.programming,programming,toolsDocument?.updatedAt||null,'Published House Calendar + recorded readiness'),
  tomorrow:section(access.programming,tools?{date:new Date(Date.parse(operatingDate+'T12:00:00Z')+86400000).toISOString().slice(0,10),birthdayDate:birthdayTomorrow,birthdayNames:access.birthdays&&birthdayConfirmed?birthdayRows?.filter(g=>g.birthdayInDays===1).map(g=>g.guestName):undefined,items:(tools.calendarEvents||[]).filter(e=>e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&['ACTIVITY','EVENT'].includes(e.type)&&e.date===new Date(Date.parse(operatingDate+'T12:00:00Z')+86400000).toISOString().slice(0,10)).sort((a,b)=>a.start.localeCompare(b.start)).map(e=>({id:e.id,type:e.type as 'ACTIVITY'|'EVENT',title:e.title,start:e.start,end:e.end,location:e.location,owner:e.owner,readiness:house?.eventPreflight?.[e.id]||'UNKNOWN'})),birthdays:birthdayConfirmed?contextData.birthdaysTomorrow??null:null,lastConfirmedBirthdays:contextData.birthdayLastConfirmed?.tomorrow??null,birthdayEvidence}:null,toolsDocument?.updatedAt||null,'Published House Calendar + confirmed aggregate birthday evidence'),
  coverage:{...section(access.schedule,coverage,toolsDocument?.updatedAt||null,'Published canonical Schedule'),date:birthdayDate},
  countries:countriesSection,
  map:{...section(access.map,roomMap,mapPms?.sync.syncedAt??null,`Cloudbeds physical truth${mapPms?` · PMS date ${mapPms.data.date}`:''} · House work date ${operatingDate}${today&&queue?'':' · dated readiness unavailable'}`,availabilityCurrent),inventory,...(access.map&&(!inventory?.date||inventory.date===operatingDate||overnightMap)&&sharedMap?.current!==true?{readinessUnavailable:true}:{}),workRevision:sharedMap?.workRevision,verificationPending:sharedMap?.verificationPending,date:mapPms?.data.date,state:!access.map?'RESTRICTED':!mapPms?'UNAVAILABLE':availabilityCurrent?'CURRENT':'LAST_CONFIRMED'},
  rooftop:section(access.map,tools&&house?overviewRooftopMap({maintenanceTickets:tools.maintenanceTickets||[]},{eventPreflight:house.eventPreflight||{}}).map(r=>({id:r.id,name:r.name,status:r.status,note:r.note==='No live area state'?'No live area state':'Recorded operational area state'})):null,toolsDocument?.updatedAt||null,'House OS area readiness'),
  turnoverProgress:{...section(access.turnover,queue&&linkedRequirements?{date:operatingDate,stats:turnoverStats!,invalidatedVerified:queue.turnover.filter(i=>work[i.id]?.status==='VERIFIED'&&trustedWork[i.id]?.status!=='VERIFIED').length}:null,sourceTime,'Canonical governed turnover progress',sourceCurrent),state:!access.turnover?'RESTRICTED':!queue||!linkedRequirements?'UNAVAILABLE':queue.turnoverGovernance?.issues.length?'INCOMPLETE':sourceCurrent?'CURRENT':'LAST_CONFIRMED'},
  inspections,
  categoryOccupancy:{today:categoryOccupancy(categoryDate,'TODAY'),yesterday:categoryOccupancy(categoryYesterday,'YESTERDAY')},
  today:section(access.picture,today?picture(today,sourceCurrent):null,sourceTime,'Canonical Cloudbeds PMS',sourceCurrent),
  yesterday:houseSurface&&access.picture?closedDayPicture(categoryYesterday,STAFF_OVERVIEW_PROPERTY,canonical):section(access.picture,yesterday?.data.today?.property.id===STAFF_OVERVIEW_PROPERTY&&yesterday.data.today.date===previousDate?picture(yesterday.data.today,false,'YESTERDAY'):null,yesterday?.data.today?.asOf||null,'Retained Daily Brief source snapshot · not a full-day total',false),
  experience:section(access.experience,guestExperience,asOf,'Canonical reputation + redacted Guest Signals'),
  priorities:prioritiesSection,
 };
}
