import type {AccessProfile} from '@/config/access/permissions';
import {getSharedDocument,type StoredUser} from './house-store';
import {readCanonicalDataMany,type CanonicalResult} from './canonical-data';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {buildCloudbedsOperationsQueue} from './cloudbeds-operations';
import {getCloudbedsRoomMoveLedger} from './room-move-store';
import {roomMovesForOperatingDate} from '@/domain/room-move';
import {lateCheckoutScope} from '@/domain/late-checkout';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord,cloudbedsRequirementSourceRef,workRisk} from '@/domain/cloudbeds-work';
import {effectiveCloudbedsWorkState} from '@/domain/cloudbeds-readiness';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {overviewRoomMap,overviewRooftopMap} from '@/domain/overview-room-map';
import {getCurrentRequirementPopulation} from './current-requirement-demand';
import {summarizeOverviewRequirements,deriveOverviewHouseCondition} from '@/domain/overview-house-condition';
import {evaluateRequirementEscalation} from './requirement-engine';
import {readDailyBriefSnapshot,mexicoOperatingDate} from './daily-house-brief-snapshot';
import {projectToolsState,toolsActorScope} from './scoped-tools-access';
import {scheduleTouchesDate,scheduleActiveAt} from '@/domain/schedule-roster';
import {readHostelworldReputation} from './hostelworld-reputation';
import {getThreeSOverview} from './three-s-read';
import {compareReviewCounts,projectGuestSignals} from '@/domain/guest-experience-pulse';
import {getCanonicalCloudbedsToday,reconcileGuestCountriesRepresented} from './cloudbeds-sync';
import {staffOverviewAccess,staffContextSourceState,STAFF_OVERVIEW_PROPERTY,type OperatingPicture,type StaffOverview,type StaffSection,type StaffContext,type StaffContextEvidence} from '@/domain/staff-overview';
import type {ToolsState,ScheduleAssignment} from '@/domain/tools';
import type {RuntimeState} from '@/domain/types';
import type {GuestCountriesRepresented} from './cloudbeds-guest-intelligence';
import {readCloudbedsDobSnapshot,DOB_REFRESH_MS} from './cloudbeds-dob-snapshot';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {physicalOccupancyState} from '@/domain/room-physical-state';
import {measureHouseControl} from '@/domain/house-control';
import {exceptionAffectsHouseState} from '@/domain/exception-lifecycle';

const section=<T>(allowed:boolean,data:T|null,asOf:string|null,source:string,current=true):StaffSection<T>=>({state:!allowed?'RESTRICTED':data===null?'UNAVAILABLE':current?'CURRENT':'LAST_CONFIRMED',asOf:allowed?asOf:null,source,data:allowed?data:null});
const settled=async<T>(load:()=>Promise<T>):Promise<T|null>=>{try{return await load()}catch{return null}};
const finite=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?n:null;
const currentDate=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date);
type Nationalities={date:string;guestCountriesRepresented?:GuestCountriesRepresented};
function picture(today:CloudbedsTodaySnapshot):OperatingPicture{
 return {date:today.date,occupancyPct:finite(today.counts.occupancyPct),occupiedUnits:finite(today.counts.bookedUnits),guests:finite(today.activity?.inHouseGuests),arrivals:finite(today.activity?.arrivalGuests),departures:finite(today.activity?.departureGuests)};
}

/** Allowlist over existing canonical operational sources. No raw shared state,
 * guest rows, management Signal records or financial sources leave here.
 * PMS uses its normal governed refresh; no forced sync or parallel poller. */
export async function loadStaffOverview(profile:AccessProfile,user:StoredUser):Promise<StaffOverview>{
 const access=staffOverviewAccess(profile);if(!access.page)throw Error('Staff Overview access required.');
 const [houseDocument,toolsDocument]=await Promise.all([settled(()=>getSharedDocument('house')),settled(()=>getSharedDocument('tools'))]);
 const house=houseDocument?.state as Partial<RuntimeState>|undefined,tools=toolsDocument?.state as Partial<ToolsState>|undefined;
 const operatingDate=house?.operatingDate&&currentDate(house.operatingDate)?house.operatingDate:mexicoOperatingDate(),asOf=new Date().toISOString();
 const operatingDateConfirmed=Boolean(house?.operatingDate&&currentDate(house.operatingDate));
 const previousDate=new Date(Date.parse(operatingDate+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 const domains=access.countries?['guest-nationalities-current-v6']:[];
 const [canonical,retained]=await Promise.all([
  domains.length?settled(()=>readCanonicalDataMany<Nationalities>(domains,STAFF_OVERVIEW_PROPERTY)):Promise.resolve(new Map()),
  access.pms?settled(()=>getCanonicalCloudbedsToday()):null,
 ]);
 const pms=retained?.data.property?.id===STAFF_OVERVIEW_PROPERTY&&retained.data.date===operatingDate&&Array.isArray(retained.data.housekeeping)?retained:null;
 // Keep the canonical PMS 30s cache boundary and its existing stale-if-error policy.
 const sourceCurrent=Boolean(pms&&pms.sync.freshness==='LIVE'&&Number.isFinite(Date.parse(pms.sync.syncedAt))&&pms.sync.ageMs<=30_000);
 const today=pms&&operatingDateConfirmed&&pms.sync.ageMs<=15*60_000?pms.data:null;
 const sourceTime=today?pms!.sync.syncedAt:null;
 const [workRead,lateCheckout,ledger,yesterday,reputation,signalsModel,dob]=await Promise.all([
  today?settled(async()=>({document:await getSharedDocument(cloudbedsWorkScope(operatingDate))})):null,
  today?settled(async()=>({document:await getSharedDocument(lateCheckoutScope(operatingDate))})):null,
  today?settled(()=>getCloudbedsRoomMoveLedger()):null,
  access.picture?settled(()=>readDailyBriefSnapshot(previousDate)):null,
  access.experience?settled(()=>readHostelworldReputation()):null,
  access.experience?settled(()=>getThreeSOverview({manualDetails:false})):null,
  access.birthdays?settled(()=>readCloudbedsDobSnapshot(operatingDate)):null,
 ]);
 const workDocument=workRead?.document??null;
 const queue=today&&ledger&&lateCheckout!==null?buildCloudbedsOperationsQueue(today,{lateCheckoutState:lateCheckout.document?.state,roomMoves:roomMovesForOperatingDate(ledger,operatingDate)}):null;
 if(queue)queue.sourceFreshness=sourceCurrent?'LIVE':'STALE';
 const blocked=openBedBlockUnitIds(house?.guestCases||[]),work=normalizeCloudbedsWorkRecord(workDocument?.state);
 const population=access.priorities&&house&&tools?await settled(()=>getCurrentRequirementPopulation({runtime:house,tools,queue,today:pms?{...pms,sync:{...pms.sync,freshness:sourceCurrent?'LIVE':'STALE'}}:null,workDocument})):null;
 // Only clearly operational sources; no financial/System/Standard commentary, evidence or titles.
 const requirements=population?.current.filter(r=>['CLOUDBEDS','HOUSEKEEPING','MAINTENANCE','EVENT','GUEST'].includes(r.source))??null;
 const summary=requirements?summarizeOverviewRequirements(requirements.map(r=>{const escalation=evaluateRequirementEscalation(r);return {priority:r.priority,status:r.status,policySource:r.policy.source,escalated:escalation.level!=='NONE',overdue:(escalation.overdueMinutes??0)>0,creationIncomplete:Boolean(r.policy.creationIssue),deadlineIncomplete:Boolean(r.policy.deadlineIssue)}})):null;
 if(summary&&!population?.sourceEstablished)summary.population='INCOMPLETE';
 // A stale, unlinked or physically invalid verification must never become green READY.
 const trustedWork={...work};for(const item of queue?.turnover||[]){const state=effectiveCloudbedsWorkState(item,work[item.id]||{status:'OPEN',evidence:[]},Boolean(item.roomID&&blocked.has(item.roomID)));
  const linked=population?.retainedRequirements.find(r=>r.propertyId===STAFF_OVERVIEW_PROPERTY&&r.source==='CLOUDBEDS'&&r.sourceRef===cloudbedsRequirementSourceRef(item));
  trustedWork[item.id]=state.status==='VERIFIED'&&(!sourceCurrent||!state.acceptance||linked?.status!=='VERIFIED'||item.roomOccupied||item.roomBlocked||item.workReleased===false)?{status:'OPEN',evidence:[]}:state;
 }
 const roomMap=access.map&&today&&queue&&house?overviewRoomMap(today,queue.turnover,trustedWork,house.roomControls||{},blocked):null;
 // The Staff read model cannot turn a legacy manual READY flag into physical proof.
 for(const row of roomMap||[]){
  const units=(today?.housekeeping||[]).filter(u=>mapCloudbedsUnit(u.roomID,u.roomName).houseRoomId===row.room.id),items=queue?.turnover.filter(i=>i.houseRoomId===row.room.id)||[];
  if(units.some(u=>u.roomBlocked||blocked.has(u.roomID))){row.status='BLOCKED';row.readiness='BLOCKED';row.readinessLabel='Physical block · release prohibited';}
  else if(units.some(u=>physicalOccupancyState(u)==='OCCUPIED'))row.status='OCCUPIED';
  if(row.readiness==='READY'&&(!items.length||!items.every(i=>trustedWork[i.id]?.status==='VERIFIED'))){if(row.status==='READY')row.status='UNKNOWN';row.readiness='UNKNOWN';row.readinessLabel='Verified readiness unavailable';}
 }
 const activeExceptions=(house?.exceptions||[]).filter(i=>exceptionAffectsHouseState(i,operatingDate)&&['HIGH','CRITICAL'].includes(i.severity));
 const maintenance=(tools?.maintenanceTickets||[]).filter(i=>!['VERIFIED','CLOSED'].includes(i.status)&&['CRITICAL','URGENT'].includes(i.severity));
 const preflight=Object.values(house?.eventPreflight||{}),turnovers=(queue?.turnover||[]).filter(i=>i.kind==='TURNOVER');
 const atRiskTurnovers=turnovers.filter(i=>Boolean(i.roomID&&blocked.has(i.roomID))||trustedWork[i.id]?.status!=='VERIFIED'&&['OVERDUE','CRITICAL','AT_RISK'].includes(workRisk(i,trustedWork[i.id]?.status||'OPEN'))).length;
 const inspectionDue=turnovers.filter(i=>trustedWork[i.id]?.status==='SUBMITTED').length;
 const controls={pmsStatus:today?'LIVE' as const:'FAILED' as const,exceptions:{active:activeExceptions.length,critical:activeExceptions.filter(i=>i.severity==='CRITICAL').length},maintenance:{active:maintenance.length,critical:maintenance.filter(i=>i.severity==='CRITICAL').length},event:{recorded:preflight.length,required:15,atRisk:preflight.filter(s=>s==='AT_RISK').length,blockers:preflight.filter(s=>s==='BLOCKER').length},turnover:{total:turnovers.length,atRisk:atRiskTurnovers,inspectionDue},blockedBeds:blocked.size};
 const measurement=measureHouseControl(controls),failed=measurement.checks.filter(c=>c.level==='FAILED').length,watch=measurement.checks.filter(c=>c.level==='WATCH').length;
 const overall=summary?{...deriveOverviewHouseCondition({requirements:summary,controls:{failed,watch},requiredSources:[today?sourceCurrent?'CURRENT':'LAST_CONFIRMED':'UNAVAILABLE',queue&&workDocument?'CURRENT':'UNAVAILABLE']}),controls,tone:failed?'CRITICAL' as const:watch?'WATCH' as const:'CLEAR' as const,signalCount:activeExceptions.length+maintenance.length+preflight.filter(s=>s!=='READY').length+atRiskTurnovers+inspectionDue}:null;
 const programming=access.programming&&tools?tools.calendarEvents?.filter(e=>e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&['ACTIVITY','EVENT'].includes(e.type)&&e.date===operatingDate).sort((a,b)=>a.start.localeCompare(b.start)).map(e=>({id:e.id,type:e.type as 'ACTIVITY'|'EVENT',title:e.title,start:e.start,end:e.end,location:e.location,owner:e.owner,readiness:house?.eventPreflight?.[e.id]||'UNKNOWN'}))||[]:null;
 const scopedTools=access.coverage?tools:tools?projectToolsState(tools,profile,user) as Partial<ToolsState>:undefined;
 const actorScope=tools?toolsActorScope(tools,profile,user):null;
 const clock=new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()),minute=Number(clock.find(p=>p.type==='hour')?.value)*60+Number(clock.find(p=>p.type==='minute')?.value);
 const coverage=access.schedule&&scopedTools?{scope:access.coverage||actorScope?.propertySchedule?'PROPERTY' as const:actorScope?.departmentSchedule?'DEPARTMENT' as const:'OWN' as const,shifts:(scopedTools.scheduleAssignments||[]).filter((r:ScheduleAssignment)=>r.status==='PUBLISHED'&&scheduleTouchesDate(r,operatingDate)).sort((a,b)=>a.start.localeCompare(b.start)).map(r=>({id:r.id,personId:r.personId||null,person:r.person,function:r.function,position:r.position,start:r.start,end:r.end,...(r.endDate?{endDate:r.endDate}:{}),active:scheduleActiveAt(r,operatingDate,minute)}))}:null;
 const geography=canonical?.get('guest-nationalities-current-v6') as CanonicalResult<Nationalities>|undefined;
 let countries=null;
 if(access.countries&&today&&geography?.data.date===operatingDate&&geography.data.guestCountriesRepresented){try{const v=reconcileGuestCountriesRepresented(geography.data.guestCountriesRepresented,today.counts.inHouseGuests);countries={countries:v.countries.map(c=>({code:c.code,name:c.name,count:c.count})),representedGuests:v.representedGuests,totalGuests:v.totalGuests,uniqueCountries:v.uniqueCountries,unknownGuests:v.unknownGuests}}catch{/* Incoherent population stays unavailable. */}}
 const guestSignals=signalsModel?.propertyId===STAFF_OVERVIEW_PROPERTY?projectGuestSignals(signalsModel,false):null;
 if(guestSignals?.strongest)guestSignals.strongest={title:guestSignals.strongest.title==='Management review required'?'Management review required':'Guest experience signal',severity:guestSignals.strongest.severity,status:guestSignals.strongest.status};
 const guestExperience=access.experience&&(reputation||guestSignals)?{reputation:reputation?{hostelworld:reputation.latest?{rating:reputation.latest.rating,scale:reputation.latest.scale,reviewCount:reputation.latest.reviewCount,asOf:reputation.latest.observedDate,sourceStatus:reputation.freshness}:null,reviewCountChange:compareReviewCounts(reputation.latest,reputation.previous)}:null,signals:guestSignals}:null;
 const turnoverEvidence:StaffContextEvidence={state:!access.turnover?'RESTRICTED':!queue?'UNAVAILABLE':sourceCurrent?'CURRENT':'LAST_CONFIRMED',asOf:access.turnover?sourceTime:null,detail:!access.turnover?'Turnover information is restricted.':queue?'Cloudbeds turnover demand; not completed Cleaning work.':'Cloudbeds turnover demand is unavailable.'};
 const workReadable=Boolean(workRead&&(!workDocument||workDocument.state&&typeof workDocument.state==='object'&&!Array.isArray(workDocument.state)));
 const verificationEvidence:StaffContextEvidence={state:!access.turnover?'RESTRICTED':!queue||!workReadable?'UNAVAILABLE':!workDocument?'INCOMPLETE':sourceCurrent?'CURRENT':'LAST_CONFIRMED',asOf:access.turnover&&queue&&workReadable?workDocument?.updatedAt||asOf:null,detail:!access.turnover?'Housekeeping submissions are restricted.':!queue||!workReadable?'Housekeeping work read unavailable; submitted work is not established.':!workDocument?`No saved Housekeeping work for ${operatingDate}; completion and verified readiness are not established.`:'Saved Housekeeping submissions only; independent verification is still required.'};
 const birthdaySlice=dob?.birthdays,rosterQuality=dob?.roster?.quality;
 const birthdayAge=birthdaySlice?.confirmedAt?Date.now()-Date.parse(birthdaySlice.confirmedAt):NaN;
 const birthdayRows=Array.isArray(birthdaySlice?.upcomingBirthdays)&&birthdaySlice.upcomingBirthdays.every(g=>g&&typeof g.birthdayToday==='boolean')?birthdaySlice.upcomingBirthdays:null;
 const birthdayCount=birthdayRows?birthdayRows.filter(g=>g.birthdayToday===true).length:null;
 const birthdayComplete=birthdaySlice?.quality?.status==='COMPLETE'&&birthdaySlice.quality.populationComplete===true&&birthdaySlice.quality.unresolved===0;
 const birthdayConfirmed=Boolean(access.birthdays&&operatingDateConfirmed&&dob?.date===operatingDate&&birthdaySlice?.quality&&birthdayRows&&Number.isFinite(birthdayAge)&&birthdayAge>=0&&birthdayAge<=DOB_REFRESH_MS&&(birthdayComplete||(birthdayCount??0)>0));
 const partialDobCoverage=!rosterQuality||rosterQuality.status!=='COMPLETE'||!rosterQuality.populationComplete||rosterQuality.confirmedDobs<rosterQuality.observedPopulation;
 const birthdayUnavailable=!dob?'Birthday source unavailable.':dob.date!==operatingDate||!operatingDateConfirmed?'Birthday operating date is not established.':!Number.isFinite(birthdayAge)||birthdayAge<0?'Birthday confirmation time is missing or invalid.':birthdayAge>DOB_REFRESH_MS?'Birthday confirmation expired; current count unavailable.':!birthdayRows||!birthdaySlice?.quality?'Birthday source evidence is incomplete.':'Partial birthday source cannot establish a zero count.';
 const birthdayEvidence:StaffContextEvidence={state:!access.birthdays?'RESTRICTED':!birthdayConfirmed?'UNAVAILABLE':!birthdayComplete||partialDobCoverage?'INCOMPLETE':dob?.status==='FAILED'?'LAST_CONFIRMED':'CURRENT',asOf:access.birthdays&&dob?.date===operatingDate&&Number.isFinite(birthdayAge)&&birthdayAge>=0?birthdaySlice!.confirmedAt:null,detail:!access.birthdays?'Birthday information is restricted.':!birthdayConfirmed?birthdayUnavailable:`${birthdayComplete?'Complete birthday source':'Partial birthday source; additional birthdays may be unconfirmed'} · ${partialDobCoverage?'partial guest DOB coverage':'guest DOB coverage confirmed'}. Confirmed birthdays only; zero does not prove every guest DOB is known.${dob?.status==='FAILED'?' Latest source attempt failed; retained confirmation only.':''}`};
 const contextData:StaffContext={turnovers:access.turnover&&queue?queue.counts.turnoverItems:null,awaitingVerification:access.turnover&&queue&&workReadable?queue.turnover.filter(i=>trustedWork[i.id]?.status==='SUBMITTED').length:null,birthdays:birthdayConfirmed?birthdayCount:null,turnoverEvidence,verificationEvidence,birthdayEvidence};
 const contextAllowed=access.weather||access.turnover||access.birthdays;
 const contextState=staffContextSourceState([turnoverEvidence.state,verificationEvidence.state,birthdayEvidence.state,...(contextAllowed?[operatingDateConfirmed?'CURRENT' as const:'UNAVAILABLE' as const]:[])]);
 return {ok:true,propertyId:STAFF_OVERVIEW_PROPERTY,operatingDate,operatingDateConfirmed,asOf,weatherAllowed:access.weather,
  condition:section(access.condition,overall,sourceTime,'House OS · nonfinancial operational controls',sourceCurrent),
  context:{state:contextState,asOf:null,source:'Canonical Cloudbeds + House OS · individual metric evidence',data:contextAllowed?contextData:null},
  programming:section(access.programming,programming,toolsDocument?.updatedAt||null,'Published House Calendar + recorded readiness'),
  coverage:section(access.schedule,coverage,toolsDocument?.updatedAt||null,'Published canonical Schedule'),
  countries:section(access.countries,countries,geography?.sync.syncedAt||null,'Canonical represented-country aggregates',Boolean(geography&&geography.sync.ageMs<=120_000)),
  map:section(access.map,roomMap,sourceTime,'Cloudbeds physical truth + canonical House OS work',sourceCurrent),
  rooftop:section(access.map,tools&&house?overviewRooftopMap({maintenanceTickets:tools.maintenanceTickets||[]},{eventPreflight:house.eventPreflight||{}}).map(r=>({id:r.id,name:r.name,status:r.status,note:r.note==='No live area state'?'No live area state':'Recorded operational area state'})):null,toolsDocument?.updatedAt||null,'House OS area readiness'),
  today:section(access.picture,today?picture(today):null,sourceTime,'Canonical Cloudbeds PMS',sourceCurrent),
  yesterday:section(access.picture,yesterday?.data.today?.property.id===STAFF_OVERVIEW_PROPERTY&&yesterday.data.today.date===previousDate?picture(yesterday.data.today):null,yesterday?.data.today?.asOf||null,'Retained Daily Brief source snapshot · not a full-day total',false),
  experience:section(access.experience,guestExperience,asOf,'Canonical reputation + redacted Guest Signals'),
  priorities:section(access.priorities,summary,asOf,'Current nonfinancial Requirement population'),
 };
}
