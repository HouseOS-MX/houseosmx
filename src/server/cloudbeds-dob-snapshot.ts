import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {liveSourceRefreshAllowed} from './live-source-policy';
import {cloudbedsBudgetActive} from './cloudbeds-request';
import {preserveCloudbedsDobInactiveHistory} from './cloudbeds-dob-history';
import {birthdayDateWithinStay,type GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {isCurrentDobGuest,reconcileCurrentDobProfiles} from "@/server/cloudbeds-dob-population";
import {dobGuestKey,type DobDiagnostics,type DobEvidence} from "@/server/cloudbeds-dob";
import {getCloudbedsBirthdayHorizon} from "@/server/cloudbeds-birthday-horizon";
import {getCloudbedsInHouseGuestRoster} from "@/server/cloudbeds-inhouse-guest-roster";
import {captureSupportingRefresh,retainSupportingFailures,supportingRefreshFailed,sanitizeSupportingFailures,supportingFailureFromError,unknownSupportingFailure,type SupportingFailureSummary,type SupportingFailureOrigin} from './supporting-refresh-outcome';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import type {DobReportedPopulation} from './dob-reported-population';
import {publishedBirthdaySource,checkKnownBirthdays} from './known-birthday-check';
import {collectCompanionDobs,type CompanionDob} from './shared-dob-capture';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export const DOB_REFRESH_MS=10*60*1000;
const DOB_PRODUCER_INTERVAL_MS=5*60*1000;
const dayMs=86_400_000;

export type DobRefreshStatus="COMPLETE"|"PARTIAL"|"FAILED";
export type DobQuality={status:"COMPLETE"|"PARTIAL";expectedPopulation:number|null;observedPopulation:number;confirmedDobs:number;unresolved:number;populationComplete:boolean};
export type DobSlice={excludedMembershipGuestKeys?:string[];membershipObservedAt?:string;verifiedMembershipGuestKeys?:string[];guests:GuestSignal[];quality:DobQuality;diagnostics:DobDiagnostics;confirmedAt:string|null;departedGuestKeys?:string[];evidence?:Record<string,DobEvidence>;attemptEvidence?:Record<string,DobEvidence>;attemptStatus?:DobRefreshStatus;observedAt?:string;observedAtByGuest?:Record<string,string>;attemptedAtByGuest?:Record<string,string>;lookupCompletedAtByGuest?:Record<string,string>;inactiveEvidence?:Record<string,{guest:GuestSignal;evidence:DobEvidence;observedAt:string|null;confirmedAt:string|null}>};
export type BirthdaySlice=DobSlice&{upcomingBirthdays:GuestSignal[]};
export type TodayBirthdayCheck={date:string;lastAttemptAt:string;confirmedAt:string|null;status:'COMPLETE'|'INCOMPLETE'|'FAILED';partialCoverage:boolean;birthdays:GuestSignal[];scope?:'VERIFIED_CURRENT_GUESTS';upcomingBirthdays?:GuestSignal[]};
export type CloudbedsDobSnapshot={
 schemaVersion:1;
 date:string;
 horizonEnd:string;
 lastAttemptAt:string;
 status:DobRefreshStatus;
 refreshSucceeded?:boolean;
 refreshFailureDiagnostics?:SupportingFailureSummary;
 message:string;
 reportedPopulation?:DobReportedPopulation;
 companionDobs?:CompanionDob[];
 roster:DobSlice;
 birthdays:BirthdaySlice;
 todayCheck?:TodayBirthdayCheck;
};

type RefreshInput={date:string;horizonEnd:string;fallbackGuests:GuestSignal[];expectedGuests:number;membership?:CloudbedsTodaySnapshot;reportProfile?:{date:string;asOf:string}};
export type DobHorizonPhase={run?:()=>Promise<CloudbedsDobSnapshot|null>};
type RosterOutcome=PromiseSettledResult<Awaited<ReturnType<typeof getCloudbedsInHouseGuestRoster>>&{refreshSucceeded:boolean}>;
type HorizonOutcome=PromiseSettledResult<Awaited<ReturnType<typeof getCloudbedsBirthdayHorizon>>&{refreshSucceeded:boolean}>;
type DeferredHorizon=(run:(checkpoint:CloudbedsDobSnapshot)=>Promise<CloudbedsDobSnapshot>)=>void;
type MergeInput={prior:GuestSignal[];current:GuestSignal[];evidence:Record<string,DobEvidence>;populationComplete:boolean;date:string;horizonEnd:string;mode:"ROSTER"|"BIRTHDAY";departedGuestKeys?:string[]};

const inFlight=new Map<string,Promise<CloudbedsDobSnapshot>>();
const daysBetween=(from:string,to:string)=>Math.round((new Date(`${to}T00:00:00Z`).getTime()-new Date(`${from}T00:00:00Z`).getTime())/dayMs);
const scopeFor=(date:string)=>`canonical:${PROPERTY_ID}:guest-dob-birthdays-${date}-v1`;
const currentScope=`canonical:${PROPERTY_ID}:guest-dob-current-v1`;
const age=(stamp:string)=>Math.max(0,Date.now()-new Date(stamp).getTime());
const emptyDiagnostics=():DobDiagnostics=>({candidates:0,profileLookups:0,profileSuccesses:0,datesFound:0,lookupFailures:0,sourceObserved:false,unresolved:0,complete:false});

function stored(value:unknown):CloudbedsDobSnapshot|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const row=value as Partial<CloudbedsDobSnapshot>;
 return row.schemaVersion===1&&typeof row.date==="string"&&typeof row.lastAttemptAt==="string"&&row.roster&&row.birthdays?row as CloudbedsDobSnapshot:null;
}

function relevant(guest:GuestSignal,date:string,horizonEnd:string,mode:MergeInput["mode"]){
 if(mode==="ROSTER")return isCurrentDobGuest(guest);
 return birthdayDateWithinStay(guest.birthDate,guest.checkIn,guest.checkOut,date,horizonEnd)!==null;
}

/**
 * Merge one source attempt with confirmed state. Confirmed positives survive only
 * where the latest attempt lacks affirmative evidence. A complete population can
 * remove departed guests; a confirmed null DOB can remove a corrected DOB.
 */
export function reconcileDobGuests(input:MergeInput){
 const mergeKey=(guest:GuestSignal)=>input.mode==='BIRTHDAY'?JSON.stringify([guest.reservationID,dobGuestKey(guest)]):dobGuestKey(guest);
 const prior=new Map(input.prior.map(guest=>[mergeKey(guest),guest] as const));
 const priorExtensions=new Map<string,GuestSignal[]>();
 if(input.mode==="ROSTER")for(const guest of input.prior){
  const name=guest.guestName.trim().toLowerCase().replace(/\s+/g," ");
  const boundary=guest.checkOut?.slice(0,10);
  if(!name||!boundary)continue;
  const key=`${name}:${boundary}`,matches=priorExtensions.get(key)??[];
  matches.push(guest);priorExtensions.set(key,matches);
 }
 const merged=new Map<string,GuestSignal>();
 const supersededPrior=new Set<string>();
 const current=input.mode==="ROSTER"?reconcileCurrentDobProfiles(input.current):input.current;
 // An explicit current checkout is authoritative even in a partial refresh.
 const departed=new Set(input.mode==="ROSTER"?[...(input.departedGuestKeys??[]),...input.current.filter(guest=>!isCurrentDobGuest(guest)).map(dobGuestKey)]:[]);
 for(const observed of current){
  const key=mergeKey(observed),direct=prior.get(key);
  const extensionKey=`${observed.guestName.trim().toLowerCase().replace(/\s+/g," ")}:${observed.checkIn?.slice(0,10)??""}`;
  const extensionMatches=direct?[]:priorExtensions.get(extensionKey)??[];
  // Cloudbeds may issue a new reservation-scoped guest ID for an extension.
  // Transfer confirmed DOB evidence only across an unambiguous same-name,
  // same-day handoff; ambiguous names remain unresolved.
  // Preserve the existing same-profile extension continuity without joining
  // distinct future/terminal stays or inferring identity from a name.
  const sameSegment=input.mode==='BIRTHDAY'&&!direct&&observed.guestID?[...prior.values()].filter(g=>g.guestID===observed.guestID&&g.checkIn===observed.checkIn&&isCurrentDobGuest(g)&&isCurrentDobGuest(observed)):[];
  const previous=direct??(sameSegment.length===1?sameSegment[0]:extensionMatches.length===1?extensionMatches[0]:undefined),evidence=input.evidence[dobGuestKey(observed)]??"UNCONFIRMED";
  if(sameSegment.length===1)supersededPrior.add(mergeKey(sameSegment[0]));
  if(input.mode==="ROSTER"&&previous&&dobGuestKey(previous)!==key)supersededPrior.add(dobGuestKey(previous));
  const birthDate=evidence==="UNCONFIRMED"&&!observed.birthDate?previous?.birthDate??null:observed.birthDate;
  const birthdayDate=input.mode==="BIRTHDAY"?birthdayDateWithinStay(birthDate,observed.checkIn,observed.checkOut,input.date,input.horizonEnd):null;
  merged.set(key,{...previous,...observed,birthDate,birthdayDate,birthdayToday:birthdayDate===input.date,birthdayInDays:birthdayDate?daysBetween(input.date,birthdayDate):null});
 }
 if(!input.populationComplete){
  for(const previous of input.prior){const key=mergeKey(previous);if(!merged.has(key)&&!departed.has(key)&&!supersededPrior.has(key)&&relevant(previous,input.date,input.horizonEnd,input.mode))merged.set(key,previous)}
 }
 return input.mode==="ROSTER"?reconcileCurrentDobProfiles([...merged.values()]):[...merged.values()];
}

function quality(guests:GuestSignal[],expectedPopulation:number|null,populationComplete:boolean,evidence:Record<string,DobEvidence>):DobQuality{
 const unresolved=guests.filter(guest=>(evidence[dobGuestKey(guest)]??(guest.birthDate?"DOB_PRESENT":"UNCONFIRMED"))==="UNCONFIRMED").length;
 const complete=populationComplete&&unresolved===0;
 return{status:complete?"COMPLETE":"PARTIAL",expectedPopulation,observedPopulation:guests.length,confirmedDobs:guests.filter(guest=>Boolean(guest.birthDate)).length,unresolved,populationComplete};
}

function upcoming(guests:GuestSignal[],date:string,horizonEnd:string){return guests.map(guest=>{const birthdayDate=birthdayDateWithinStay(guest.birthDate,guest.checkIn,guest.checkOut,date,horizonEnd);return{...guest,birthdayDate,birthdayToday:birthdayDate===date,birthdayInDays:birthdayDate?daysBetween(date,birthdayDate):null}}).filter(guest=>guest.birthdayDate!==null).sort((a,b)=>(a.birthdayDate||"").localeCompare(b.birthdayDate||"")||a.guestName.localeCompare(b.guestName));}

function retainedEvidence(guests:GuestSignal[],prior:Record<string,DobEvidence>|undefined,current:Record<string,DobEvidence>){
 return Object.fromEntries(guests.map(guest=>{const key=dobGuestKey(guest),observed=current[key];return[key,guest.birthDate?'DOB_PRESENT':observed&&observed!=='UNCONFIRMED'?observed:prior?.[key]??'UNCONFIRMED'] satisfies [string,DobEvidence]}));
}

function mergeAfterConflict(latest:CloudbedsDobSnapshot,candidate:CloudbedsDobSnapshot){
 const rosterEvidence=candidate.roster.attemptEvidence??candidate.roster.evidence??Object.fromEntries(candidate.roster.guests.map(guest=>[dobGuestKey(guest),guest.birthDate?"DOB_PRESENT":"UNCONFIRMED"] satisfies [string,DobEvidence]));
 // A retained candidate positive is not a new source observation. Rebase it on
 // the accepted evidence when another writer corrected the DOB during this read.
 const candidateGuests=candidate.roster.guests.map(guest=>candidate.roster.attemptEvidence&&(rosterEvidence[dobGuestKey(guest)]??'UNCONFIRMED')==='UNCONFIRMED'&&latest.roster.evidence?.[dobGuestKey(guest)]==='DOB_ABSENT_CONFIRMED'?{...guest,birthDate:null}:guest);
 const birthdayEvidence=Object.fromEntries(candidate.birthdays.guests.map(guest=>[dobGuestKey(guest),guest.birthDate?"DOB_PRESENT":"UNCONFIRMED"] satisfies [string,DobEvidence]));
 const rosterGuests=reconcileDobGuests({prior:latest.roster.guests,current:candidateGuests,evidence:rosterEvidence,populationComplete:candidate.roster.quality.populationComplete,departedGuestKeys:candidate.roster.departedGuestKeys,date:candidate.date,horizonEnd:candidate.horizonEnd,mode:"ROSTER"});
 const birthdayGuests=reconcileDobGuests({prior:latest.birthdays.guests,current:candidate.birthdays.guests,evidence:birthdayEvidence,populationComplete:candidate.birthdays.quality.status==="COMPLETE",date:candidate.date,horizonEnd:candidate.horizonEnd,mode:"BIRTHDAY"});
 const notWithdrawn=(g:GuestSignal)=>(rosterEvidence[dobGuestKey(g)]??'UNCONFIRMED')!=='UNCONFIRMED'||latest.roster.evidence?.[dobGuestKey(g)]!=='DOB_ABSENT_CONFIRMED';
 const todayCheck=candidate.todayCheck?{...candidate.todayCheck,birthdays:candidate.todayCheck.birthdays.filter(notWithdrawn),...(candidate.todayCheck.upcomingBirthdays?{upcomingBirthdays:candidate.todayCheck.upcomingBirthdays.filter(notWithdrawn)}:{})}:undefined;
 return{...candidate,...(todayCheck?{todayCheck}:{}),roster:{...candidate.roster,guests:rosterGuests,inactiveEvidence:retireEvidence(latest.roster,rosterGuests,candidate.roster.inactiveEvidence),evidence:retainedEvidence(rosterGuests,latest.roster.evidence,rosterEvidence),confirmedAt:candidate.roster.confirmedAt||latest.roster.confirmedAt},birthdays:{...candidate.birthdays,guests:birthdayGuests,upcomingBirthdays:upcoming(birthdayGuests,candidate.date,candidate.horizonEnd),confirmedAt:candidate.birthdays.confirmedAt||latest.birthdays.confirmedAt}};
}

function retireEvidence(prior:DobSlice|undefined,current:GuestSignal[],retained:DobSlice['inactiveEvidence']={}){
 const history={...prior?.inactiveEvidence,...retained},keys=new Set(current.map(dobGuestKey));
 for(const guest of prior?.guests??[])if(!keys.has(dobGuestKey(guest)))history[JSON.stringify([dobGuestKey(guest),guest.reservationID,guest.checkIn,guest.checkOut])]={guest,evidence:prior?.evidence?.[dobGuestKey(guest)]??(guest.birthDate?'DOB_PRESENT':'UNCONFIRMED'),observedAt:prior?.observedAtByGuest?.[dobGuestKey(guest)]??prior?.observedAt??null,confirmedAt:prior?.confirmedAt??null};
 return history;
}
const confirmationTime=(guests:GuestSignal[],times:Record<string,string>|undefined,fallback:string)=>guests.reduce((at,g)=>{const observed=times?.[dobGuestKey(g)];return observed&&observed<at?observed:at;},fallback);

/** Assess saved observations for identified current occupants, independently of
 * unresolved population positions. This never changes the coverage denominator. */
function checkedCurrentSubset(input:RefreshInput,source:(Awaited<ReturnType<typeof getCloudbedsInHouseGuestRoster>>&{refreshSucceeded:boolean})|null,prior:CloudbedsDobSnapshot|null,attemptAt:string):TodayBirthdayCheck{
 const membership=input.membership!,now=Date.now(),age=now-Date.parse(membership.asOf);
 const membershipCurrent=membership.property?.id===PROPERTY_ID&&membership.date===input.date&&Array.isArray(membership.inHouse)&&Number.isFinite(age)&&age>=0&&age<=DOB_REFRESH_MS&&birthdayCalendarDate(new Date(now).toISOString())===input.date;
 const day=(value:string|null)=>{const d=value?.slice(0,10);return d&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T12:00:00Z'))&&new Date(d+'T12:00:00Z').toISOString().slice(0,10)===d?d:null;};
 const coversToday=(g:{checkIn:string|null;checkOut:string|null})=>{const start=day(g.checkIn),end=day(g.checkOut);return start!==null&&end!==null&&start<=input.date&&end>=input.date;};
 const rows=membershipCurrent?membership.inHouse:[],copies=new Map<string,number>();
 for(const stay of rows)copies.set(stay.reservationID,(copies.get(stay.reservationID)??0)+1);
 const stays=new Map(rows.filter(s=>copies.get(s.reservationID)===1&&isCurrentDobGuest(s)&&!s.guestCountEstimated&&coversToday(s)).map(s=>[s.reservationID,s]));
 const active=(source?.guests??[]).filter(g=>isCurrentDobGuest(g)&&g.guestID&&g.guestName&&g.guestName!=='Guest'&&!/^Guest \d+$/.test(g.guestName));
 const counts=new Map<string,number>();for(const g of active)counts.set(g.reservationID,(counts.get(g.reservationID)??0)+1);
 const departed=new Set(source?.departedGuestKeys??[]);
 const previous=prior?.todayCheck?.date===input.date?prior.todayCheck:undefined,explicit=new Set(source?.verifiedMembershipGuestKeys??[]);
 const previouslyVerified=new Set(previous?.scope==='VERIFIED_CURRENT_GUESTS'?(previous.upcomingBirthdays??previous.birthdays).map(g=>JSON.stringify([dobGuestKey(g),g.reservationID])):[]);
 const verified=(g:GuestSignal,retained=false)=>Boolean((explicit.has(JSON.stringify([g.reservationID,dobGuestKey(g)]))||retained&&!source?.refreshSucceeded&&previouslyVerified.has(JSON.stringify([dobGuestKey(g),g.reservationID])))&&stays.has(g.reservationID)&&g.guestID&&isCurrentDobGuest(g)&&!departed.has(dobGuestKey(g))&&coversToday(g)&&(counts.get(g.reservationID)??0)<=stays.get(g.reservationID)!.guestCount);
 const current=active.filter(g=>verified(g)),times=source?.observedAt??{},evidence=source?.evidence??{};
 const checked=current.filter(g=>{const at=times[dobGuestKey(g)],elapsed=now-Date.parse(at??'');return evidence[dobGuestKey(g)]!=='UNCONFIRMED'&&evidence[dobGuestKey(g)]!=null&&Number.isFinite(elapsed)&&elapsed>=0&&elapsed<=DOB_REFRESH_MS&&birthdayCalendarDate(at)===input.date;});
 const matches=new Map(upcoming(checked.filter(g=>evidence[dobGuestKey(g)]==='DOB_PRESENT'),input.date,input.horizonEnd).filter(g=>(g.birthdayInDays??-1)<=1).map(g=>[dobGuestKey(g),g]));
 // A membership lookup cannot renew an older DOB confirmation (or vice versa).
 const stamps=checked.flatMap(g=>[times[dobGuestKey(g)],source?.birthdayMembershipObservedAt?.[JSON.stringify([g.reservationID,dobGuestKey(g)])]].filter((at):at is string=>Boolean(at)));
 // An unfinished check cannot erase an existing positive. An explicit removal,
 // departure or unverified membership still takes precedence; no time is renewed.
 for(const g of previous?.upcomingBirthdays??previous?.birthdays??[]){const key=dobGuestKey(g);if(verified(g,true)&&!matches.has(key)&&(!evidence[key]||evidence[key]==='UNCONFIRMED')){matches.set(key,g);if(previous?.confirmedAt)stamps.push(previous.confirmedAt);}}
 const verifiedEmpty=membershipCurrent&&input.expectedGuests===0&&rows.length===0&&source?.populationComplete===true;
 const complete=Boolean(source?.refreshSucceeded&&membershipCurrent&&!source?.unresolvedBirthdayMembership?.length&&(checked.length>0||verifiedEmpty));
 const upcomingBirthdays=[...matches.values()];
 return{date:input.date,lastAttemptAt:attemptAt,scope:'VERIFIED_CURRENT_GUESTS',status:!source?.refreshSucceeded?'FAILED':complete?'COMPLETE':'INCOMPLETE',partialCoverage:!source?.populationComplete||current.length!==input.expectedGuests||checked.length<current.length||checked.some(g=>!g.birthDate),confirmedAt:stamps.sort()[0]??(verifiedEmpty&&complete?attemptAt:previous?.confirmedAt??null),birthdays:upcomingBirthdays.filter(g=>g.birthdayInDays===0),upcomingBirthdays};
}

async function refresh(input:RefreshInput,prior:CloudbedsDobSnapshot|null,attemptAt:string,deferHorizon?:DeferredHorizon,completedWork?:[RosterOutcome,HorizonOutcome]):Promise<CloudbedsDobSnapshot>{
 const slice=async<T>(run:()=>Promise<T>)=>{try{const r=await captureSupportingRefresh(run);retainSupportingFailures(r);if(!r.succeeded)supportingRefreshFailed();return{...r.value,refreshSucceeded:r.succeeded};}catch(error){retainSupportingFailures(supportingFailureFromError(error));supportingRefreshFailed();throw error;}};
 // Finish current membership/DOB work before spending the remaining budget on
 // the wider horizon. Both outcomes are still retained and independently gated.
 const brief=deferHorizon&&input.membership?.property?.id===PROPERTY_ID&&input.membership.date===input.date
  ? publishedBirthdaySource(input.date,PROPERTY_ID).catch(()=>null):null;
 const rosterWork=()=>slice(()=>getCloudbedsInHouseGuestRoster(input.fallbackGuests,input.date,input.expectedGuests,{revalidateCurrent:cloudbedsBudgetActive(),prior:prior?{guests:prior.roster.guests,evidence:prior.roster.evidence,observedAt:prior.roster.observedAtByGuest,attemptedAt:prior.roster.attemptedAtByGuest,lookupCompletedAt:prior.roster.lookupCompletedAtByGuest}:undefined}));
 const birthdayWork=(previous=prior,directOnly=false)=>slice(()=>getCloudbedsBirthdayHorizon(input.date,input.horizonEnd,{directOnly,revalidateCurrent:cloudbedsBudgetActive(),prior:previous?{guests:previous.birthdays.guests,evidence:previous.birthdays.evidence,observedAt:previous.birthdays.observedAtByGuest,attemptedAt:previous.birthdays.attemptedAtByGuest,lookupCompletedAt:previous.birthdays.lookupCompletedAtByGuest}:undefined}));
 const [rosterResult,birthdayResult]=completedWork??(cloudbedsBudgetActive()
  ? [...await Promise.allSettled([rosterWork()]),...await Promise.allSettled([birthdayWork(prior,Boolean(deferHorizon))])] as [RosterOutcome,HorizonOutcome]
  : await Promise.allSettled([rosterWork(),birthdayWork()]));
 if(deferHorizon)deferHorizon(async checkpoint=>{
  const horizon=(await Promise.allSettled([birthdayWork(checkpoint)]))[0];
  const next=await refresh(input,checkpoint,attemptAt,undefined,[rosterResult,horizon]);
  // Later horizon work never manufactures a new current-roster/check clock.
  return{...next,companionDobs:checkpoint.companionDobs,roster:checkpoint.roster,todayCheck:checkpoint.todayCheck,lastAttemptAt:checkpoint.lastAttemptAt};
 });
 if(rosterResult.status==="rejected"&&birthdayResult.status==="rejected"&&!prior)throw new Error("Cloudbeds DOB refresh failed before any confirmed state existed.");

 let roster=prior?.roster;
 if(rosterResult.status==="fulfilled"){
  // A complete, identity-bound current reservation roster is membership evidence
  // even when later profile enrichment fails. That failure still blocks activation.
  const source=rosterResult.value,populationComplete=source.populationComplete;
  const guests=reconcileDobGuests({prior:prior?.roster.guests??[],current:source.guests,evidence:source.evidence,populationComplete,departedGuestKeys:source.departedGuestKeys,date:input.date,horizonEnd:input.horizonEnd,mode:"ROSTER"});
  const currentQuality=quality(source.guests,input.expectedGuests,populationComplete,source.evidence);
  if(!source.refreshSucceeded)currentQuality.status='PARTIAL';
  roster={guests,membershipObservedAt:source.reservationObservedAt,verifiedMembershipGuestKeys:source.verifiedMembershipGuestKeys,excludedMembershipGuestKeys:source.excludedMembershipGuestKeys,quality:currentQuality,inactiveEvidence:retireEvidence(prior?.roster,guests),observedAtByGuest:source.observedAt,attemptedAtByGuest:{...prior?.roster.attemptedAtByGuest,...source.attemptedAt},lookupCompletedAtByGuest:source.lookupCompletedAt,evidence:retainedEvidence(guests,prior?.roster.evidence,source.evidence),attemptEvidence:source.evidence,attemptStatus:currentQuality.status,observedAt:attemptAt,diagnostics:source.diagnostics.dob,confirmedAt:source.refreshSucceeded&&currentQuality.status==="COMPLETE"?confirmationTime(source.guests,source.observedAt,attemptAt):prior?.roster.confirmedAt??null,departedGuestKeys:source.departedGuestKeys};
 }
 else if(roster)roster={...roster,attemptStatus:'FAILED',attemptEvidence:{}};
 if(!roster)roster={guests:[],quality:{status:"PARTIAL",expectedPopulation:input.expectedGuests,observedPopulation:0,confirmedDobs:0,unresolved:input.expectedGuests,populationComplete:false},diagnostics:emptyDiagnostics(),confirmedAt:null};

 let birthdays=prior?.birthdays;
 if(birthdayResult.status==="fulfilled"){
  const source=birthdayResult.value,populationComplete=source.refreshSucceeded&&source.populationComplete===true,evidence=source.evidence??Object.fromEntries(source.guests.map(guest=>[dobGuestKey(guest),guest.birthDate?"DOB_PRESENT":"UNCONFIRMED"] satisfies [string,DobEvidence]));
  const guests=reconcileDobGuests({prior:prior?.birthdays.guests??[],current:source.guests,evidence,populationComplete,date:input.date,horizonEnd:input.horizonEnd,mode:"BIRTHDAY"});
  const upcomingBirthdays=upcoming(guests,input.date,input.horizonEnd),currentQuality=quality(source.guests,null,populationComplete,evidence);
  const everyActiveAlertObserved=upcomingBirthdays.length>0&&upcomingBirthdays.every(guest=>evidence[dobGuestKey(guest)]==="DOB_PRESENT");
  birthdays={guests,upcomingBirthdays,membershipObservedAt:source.reservationObservedAt,quality:currentQuality,evidence:retainedEvidence(guests,prior?.birthdays.evidence,evidence),observedAtByGuest:{...prior?.birthdays.observedAtByGuest,...source.observedAt},attemptedAtByGuest:{...prior?.birthdays.attemptedAtByGuest,...source.attemptedAt},lookupCompletedAtByGuest:{...prior?.birthdays.lookupCompletedAtByGuest,...source.lookupCompletedAt},diagnostics:source.diagnostics,confirmedAt:source.refreshSucceeded&&(currentQuality.status==="COMPLETE"||everyActiveAlertObserved)?confirmationTime(currentQuality.status==='COMPLETE'?source.guests:upcomingBirthdays,source.observedAt,attemptAt):prior?.birthdays.confirmedAt??null};
 }
 if(!birthdays)birthdays={guests:[],upcomingBirthdays:[],quality:{status:"PARTIAL",expectedPopulation:null,observedPopulation:0,confirmedDobs:0,unresolved:0,populationComplete:false},diagnostics:emptyDiagnostics(),confirmedAt:null};

 const failed=Number(rosterResult.status==="rejected")+Number(birthdayResult.status==="rejected");
 if(failed)supportingRefreshFailed();
 const complete=failed===0&&roster.quality.status==="COMPLETE"&&birthdays.quality.status==="COMPLETE";
 const status:DobRefreshStatus=failed===2?"FAILED":complete?"COMPLETE":"PARTIAL";
 const detail=status==="COMPLETE"?"Cloudbeds DOB refresh complete.":status==="FAILED"?"Latest Cloudbeds DOB refresh failed; last confirmed values retained.":"Latest Cloudbeds DOB refresh incomplete; confirmed values retained where current evidence was unavailable.";
 // A checked missing DOB is coverage, not an unperformed birthday check. Only
 // current-run, identity-bound observations can establish today's empty result.
 // Future-horizon progress has its own quality/clock and cannot expire today.
 let todayCheck:TodayBirthdayCheck|undefined;
 if(cloudbedsBudgetActive()){
  const source=rosterResult.status==='fulfilled'?rosterResult.value:null;
  const horizon=birthdayResult.status==='fulfilled'?birthdayResult.value:null;
  // Include today's arrivals as before. Only enrichment for later dates may
  // remain unfinished; incomplete membership must never certify today's zero.
  const current=new Map<string,GuestSignal>(),times:Record<string,string>={},observations:Record<string,DobEvidence>={};
  const departed=new Set(source?.departedGuestKeys??[]);
  for(const part of [horizon,source])for(const g of part?.guests??[]){
   const key=dobGuestKey(g),at=part?.observedAt?.[key];
   if(part===horizon&&(!g.checkIn||g.checkIn.slice(0,10)>input.date||!g.checkOut||g.checkOut.slice(0,10)<input.date||['checked_out','cancelled','canceled','no_show'].includes(g.status)||departed.has(key)))continue;
   if(current.has(key)&&times[key]&&(!at||at<times[key]))continue;
   current.set(key,g);if(at)times[key]=at;observations[key]=part?.evidence?.[key]??'UNCONFIRMED';
  }
  const currentGuests=[...current.values()];
  const checked=Boolean(source?.refreshSucceeded&&source.populationComplete&&horizon?.populationComplete&&currentGuests.every(g=>observations[dobGuestKey(g)]!=='UNCONFIRMED'&&times[dobGuestKey(g)]));
  const previous=prior?.todayCheck?.date===input.date?prior.todayCheck:undefined;
  const alerts=new Map(upcoming(currentGuests,input.date,input.date).filter(g=>observations[dobGuestKey(g)]==='DOB_PRESENT'&&times[dobGuestKey(g)]).map(g=>[dobGuestKey(g),g]));
  const alertTimes=[...alerts.keys()].map(k=>times[k]);
  if(!checked)for(const g of previous?.birthdays??[]){const key=dobGuestKey(g);if(!alerts.has(key)&&!departed.has(key)&&(!observations[key]||observations[key]==='UNCONFIRMED')){alerts.set(key,g);if(previous?.confirmedAt)alertTimes.push(previous.confirmedAt);}}
  todayCheck={date:input.date,lastAttemptAt:attemptAt,status:!source?.refreshSucceeded||!horizon||(!checked&&horizon.refreshSucceeded===false)?'FAILED':checked?'COMPLETE':'INCOMPLETE',partialCoverage:!checked||currentGuests.some(g=>!g.birthDate),confirmedAt:checked?(currentGuests.length?Object.values(times).sort()[0]:attemptAt):alertTimes.sort()[0]??previous?.confirmedAt??null,birthdays:[...alerts.values()]};
  if(input.membership)todayCheck=checkedCurrentSubset(input,source,prior,attemptAt);
 }
 const membership=input.membership;
 const companionDobs=!completedWork&&rosterResult.status==='fulfilled'&&membership?.property?.id===PROPERTY_ID&&membership.date===input.date&&Array.isArray(membership.inHouse)
  ?await collectCompanionDobs(membership,input.fallbackGuests,rosterResult.value.guests,roster.excludedMembershipGuestKeys??[],prior?.companionDobs):undefined;
 if(brief&&birthdayResult.status==='fulfilled'&&birthdays.membershipObservedAt){
  birthdays=await checkKnownBirthdays(input.date,input.horizonEnd,birthdays,roster,await brief);
 }
 return{schemaVersion:1,date:input.date,horizonEnd:input.horizonEnd,lastAttemptAt:attemptAt,status,message:detail,roster,birthdays,...(companionDobs?.length?{companionDobs}:{}),...(todayCheck?{todayCheck}:{})};
}

/** Durable read only: never waits for provider enrichment or changes Three-S state. */
export async function readCloudbedsDobSnapshot(date:string):Promise<CloudbedsDobSnapshot|null>{
 const current=stored((await getSharedDocument(currentScope))?.state);
 if(current&&current.date>date)return stored((await getSharedDocument(scopeFor(date)))?.state);
 let snapshot=current;
 if(!snapshot){
  const previous=new Date(`${date}T00:00:00Z`);previous.setUTCDate(previous.getUTCDate()-1);
  const [latestDocument,previousDocument]=await Promise.all([getSharedDocument(scopeFor(date)),getSharedDocument(scopeFor(previous.toISOString().slice(0,10)))]);
  const latest=stored(latestDocument?.state),prior=stored(previousDocument?.state);
  snapshot=latest??prior;
  if(latest&&prior){
   const evidence=latest.roster.evidence??Object.fromEntries(latest.roster.guests.map(guest=>[dobGuestKey(guest),guest.birthDate?'DOB_PRESENT':latest.roster.quality.status==='COMPLETE'?'DOB_ABSENT_CONFIRMED':'UNCONFIRMED'] as const));
   const guests=reconcileDobGuests({prior:prior.roster.guests,current:latest.roster.guests,evidence,populationComplete:false,departedGuestKeys:latest.roster.departedGuestKeys,date,horizonEnd:latest.horizonEnd,mode:'ROSTER'});
   snapshot={...latest,roster:{...latest.roster,guests,evidence:retainedEvidence(guests,prior.roster.evidence,evidence)}};
  }
 }
 if(!snapshot||snapshot.date===date)return snapshot;
 // Only birthday occurrence calculations follow the operating date. Current
 // guest DOB evidence never starts empty merely because midnight has passed.
 const end=new Date(`${date}T00:00:00Z`);end.setUTCDate(end.getUTCDate()+6);
 const horizonEnd=end.toISOString().slice(0,10);
 return{...snapshot,date,horizonEnd,birthdays:{...snapshot.birthdays,upcomingBirthdays:upcoming(snapshot.birthdays.guests,date,horizonEnd)}};
}

function withFailureOrigin(snapshot:CloudbedsDobSnapshot,origin:SupportingFailureOrigin){
 if(snapshot.refreshSucceeded!==false&&!snapshot.refreshFailureDiagnostics)return snapshot;
 const summary=sanitizeSupportingFailures(snapshot.refreshFailureDiagnostics,origin);
 return{...snapshot,refreshFailureDiagnostics:summary.failures.length||summary.truncated?summary:unknownSupportingFailure(origin)};
}
export async function getCloudbedsDobSnapshot(input:RefreshInput,force=false,options:{requireRefreshOutcome?:boolean;deferHorizon?:DobHorizonPhase}={}):Promise<CloudbedsDobSnapshot>{
 const scope=currentScope,initial=await getSharedDocument(scope),persisted=stored(initial?.state),current=persisted??await readCloudbedsDobSnapshot(input.date);
 if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID)){
  const retained=await readCloudbedsDobSnapshot(input.date);
  if(!retained)throw new Error('Saved DOB source is unavailable. The shared refresh must establish it.');
  return retained;
 }
 if(persisted&&persisted.date>input.date){const history=await readCloudbedsDobSnapshot(input.date);if(!history)throw new Error('Historical DOB state unavailable.');return history;}
 const sameProducerInterval=Math.floor(Date.parse(persisted?.lastAttemptAt??'')/DOB_PRODUCER_INTERVAL_MS)===Math.floor(Date.now()/DOB_PRODUCER_INTERVAL_MS);
 if(persisted?.date===input.date&&!force&&(!cloudbedsBudgetActive()||sameProducerInterval)&&age(persisted.lastAttemptAt)<DOB_REFRESH_MS&&(!options.requireRefreshOutcome||typeof persisted.refreshSucceeded==='boolean'))return options.requireRefreshOutcome?withFailureOrigin(persisted,'CACHED'):persisted;
 const pending=inFlight.get(scope);if(pending)return pending.then(snapshot=>snapshot.date===input.date?(options.requireRefreshOutcome?withFailureOrigin(snapshot,'COALESCED'):snapshot):getCloudbedsDobSnapshot(input,force,options));
 const work=(async()=>{const attemptAt=new Date().toISOString();let candidate:CloudbedsDobSnapshot,completeHorizon:((checkpoint:CloudbedsDobSnapshot)=>Promise<CloudbedsDobSnapshot>)|undefined;
  const defer=options.deferHorizon?(run:(checkpoint:CloudbedsDobSnapshot)=>Promise<CloudbedsDobSnapshot>)=>{completeHorizon=run;}:undefined;
  // Copy retained evidence before awaiting providers; a delayed legacy writer
  // can replace v1, but cannot replace this independent append-only scope.
  await preserveCloudbedsDobInactiveHistory(current?.roster.inactiveEvidence);
  if(persisted&&persisted.date<input.date){const history=await getSharedDocument(scopeFor(persisted.date));if((stored(history?.state)?.lastAttemptAt??'')<=persisted.lastAttemptAt){const archived=await saveSharedDocument(scopeFor(persisted.date),persisted,history?.revision||0,'SYSTEM · Cloudbeds DOB history');if(!archived.ok)throw new Error('DOB history changed during rollover.');}}
  try{if(options.requireRefreshOutcome){const execution=await captureSupportingRefresh(()=>refresh(input,current,attemptAt,defer));candidate={...execution.value,refreshSucceeded:execution.succeeded,...(execution.failures.length||execution.truncated?{refreshFailureDiagnostics:sanitizeSupportingFailures(execution)}:!execution.succeeded?{refreshFailureDiagnostics:unknownSupportingFailure('FRESH')}:{})};}else candidate=await refresh(input,current,attemptAt,defer)}catch(error){
   if(!current)throw error;
    candidate={...current,...(current.todayCheck?{todayCheck:{...current.todayCheck,status:"FAILED",lastAttemptAt:attemptAt}}:{}),date:input.date,horizonEnd:input.horizonEnd,birthdays:{...current.birthdays,upcomingBirthdays:upcoming(current.birthdays.guests,input.date,input.horizonEnd)},lastAttemptAt:attemptAt,status:"FAILED",message:"Latest Cloudbeds DOB refresh failed; last confirmed values retained.",...(options.requireRefreshOutcome?{refreshSucceeded:false,refreshFailureDiagnostics:supportingFailureFromError(error)??unknownSupportingFailure('FRESH')}:{})};
  }
  // Lazy pure projection avoids a reader/writer module-initialization cycle.
  // Reuse the producer's loaded inputs and existing CAS; no additional reads,
  // provider work, document, or source confirmation is created here.
  const report=input.reportProfile||current?.reportedPopulation?await import('./dob-reported-population'):null;
  if(report)candidate={...candidate,reportedPopulation:report.latestDobReportedPopulation([report.captureDobReportedPopulation({propertyId:PROPERTY_ID,today:input.membership,snapshot:candidate,profiles:input.fallbackGuests,profile:input.reportProfile}),current?.reportedPopulation],candidate.date,PROPERTY_ID)};
  let expectedRevision=initial?.revision||0;
  for(let attempt=0;attempt<4;attempt++){
   const latestDocument=await getSharedDocument(scope),latest=stored(latestDocument?.state);
   // Reject a response that began before a newer accepted attempt.
   if(latest&&latest.lastAttemptAt>attemptAt)return latest;
   if(latest&&latestDocument?.revision!==expectedRevision)candidate=mergeAfterConflict(latest,candidate);
   if(report)candidate={...candidate,reportedPopulation:report.latestDobReportedPopulation([candidate.reportedPopulation,latest?.reportedPopulation],candidate.date,PROPERTY_ID)};
   await preserveCloudbedsDobInactiveHistory(candidate.roster.inactiveEvidence);
   const saved=await saveSharedDocument(scope,candidate,latestDocument?.revision||0,"SYSTEM · Cloudbeds DOB continuity");
   if(saved.ok){
    const checkpoint=stored(saved.document.state)??candidate;
    if(options.deferHorizon&&completeHorizon&&(latestDocument?.revision??0)===(initial?.revision??0)){
     const finish=completeHorizon,revision=saved.document.revision;let used=false;
     const eligible=()=>liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID)&&input.membership?.property.id===PROPERTY_ID&&birthdayCalendarDate(new Date().toISOString())===input.date&&checkpoint.date===input.date&&checkpoint.horizonEnd===input.horizonEnd&&checkpoint.todayCheck?.status==='COMPLETE'&&checkpoint.todayCheck.scope==='VERIFIED_CURRENT_GUESTS'&&Number.isFinite(Date.parse(checkpoint.todayCheck.confirmedAt??''))&&Date.now()-Date.parse(checkpoint.todayCheck.confirmedAt!)>=0&&Date.now()-Date.parse(checkpoint.todayCheck.confirmedAt!)<=DOB_REFRESH_MS;
     options.deferHorizon.run=async()=>{
      if(used||!eligible())return null;used=true;
      const execution=await captureSupportingRefresh(()=>finish(checkpoint));
      if(!eligible())return null;
      const next={...execution.value,...(checkpoint.reportedPopulation?{reportedPopulation:checkpoint.reportedPopulation}:{}),refreshSucceeded:checkpoint.refreshSucceeded!==false&&execution.succeeded,...(execution.failures.length||execution.truncated?{refreshFailureDiagnostics:sanitizeSupportingFailures(execution)}:{})};
      // Same original revision is mandatory. Never retry a late horizon into
      // newer current membership, a withdrawal, checkout or calendar date.
      const committed=await saveSharedDocument(scope,next,revision,'SYSTEM · Cloudbeds DOB horizon');
      return committed.ok?(stored(committed.document.state)??next):null;
     };
    }
    return checkpoint;
   }
   expectedRevision=latestDocument?.revision||0;
  }
  throw new Error("Cloudbeds DOB state changed during synchronization.");
 })();
 inFlight.set(scope,work);try{return await work}finally{if(inFlight.get(scope)===work)inFlight.delete(scope)}
}
