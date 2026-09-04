"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import Link from "next/link";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {useGuestMoments} from "@/lib/use-guest-moments";
import {birthdayHorizonEnd,mergeBirthdayContinuity,mergeBirthdayPlanning} from "@/lib/guest-birthday-continuity";
import {guestMomentKey} from "@/domain/guest-moments";
import type {CloudbedsGuestIntelligence} from "@/server/cloudbeds-guest-intelligence";
import type {CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {workRisk} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import type {ControlQueue} from "@/server/control-engine";
import styles from "./DailyBriefNarrative.module.css";

type Today={ok:true;date:string;asOf?:string;counts:{arrivals:number;departures:number;arrivalUnits:number;departureUnits:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number;vacantDirtyUnits:number}};
type TurnoverPlan={ok:true;date:string;asOf?:string;scheduledUnits:number;plannedUnits:number;releasedUnits:number;pendingDepartureUnits:number;extendedUnits:number};
type PartyContext={partySize:number|null;travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";formalGroupBooking:boolean};
type GuestCoverage={expectedGuests:number;profileMissing?:number;countryUnknown?:number;dobKnown?:number;dobUnknown:number|null;dobCoverageStatus?:"AVAILABLE"|"UNAVAILABLE";};
type GuestBriefData={ok:true;date:string;asOf?:string;birthdayHorizonDays?:number;birthdayHorizonEnd?:string;guests?:CloudbedsGuestIntelligence["guests"];upcomingBirthdays:CloudbedsGuestIntelligence["upcomingBirthdays"];nationalities:CloudbedsGuestIntelligence["nationalities"];birthdayPlanning?:Record<string,PartyContext>;guestDataCoverage?:GuestCoverage};
type BriefSignals={ok:true;signals:Array<{id:string;domain:string;title:string;summary:string;severity:"INFO"|"WATCH"|"ATTENTION"|"CRITICAL";polarity:"RISK"|"STRENGTH"|"NEUTRAL";confidence:number|string|null;status:string;occurrenceCount:number;standard:string|null}>;counts:{active:number;critical:number;attention:number;watch:number}};
type ReputationPulse={ok:true;hostelworld:{rating:number;scale:number;reviewCount:number;asOf:string};reviews:{connected:boolean;newCount:number|null};signals:{active:number;attention:number;strongest:{title:string;severity:string;status:string}|null}};
type SourceState="CONNECTING"|"LIVE"|"SNAPSHOT"|"UNAVAILABLE";
type BriefSnapshot={version:1;date:string;generatedAt:string;refreshedAt:string;data:{today:Today|null;turnover:TurnoverPlan|null;guests:GuestBriefData|null}};

const dateOnly=(value:string|null|undefined)=>value?.slice(0,10)||null;
const firstName=(value:string)=>value.trim().split(/\s+/)[0]||value;
const fmtDate=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",month:"long",day:"numeric",year:"numeric"}).format(new Date(`${date}T12:00:00-06:00`));
const fmtTime=(value:string|null)=>{if(!value)return null;try{return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}).format(new Date(value));}catch{return null;}};
const partyText=(context:PartyContext|undefined,name:string)=>context?.travelParty==="SOLO"?`Cloudbeds currently shows ${name}’s reservation as solo. That tells us how the reservation was made; it does not necessarily tell us how ${name} is traveling or what kind of experience would be enjoyed.`:context?.travelParty==="PAIR"?`Cloudbeds currently shows ${name} on a two-person reservation. That gives us useful context, but the human part of the operation still needs to verify who is actually traveling together and whether that person should be involved.`:context?.travelParty==="GROUP"?`Cloudbeds currently shows ${name} on a group reservation${context.partySize?` of ${context.partySize}`:""}. Use that as context, then discreetly learn the real group dynamic from one appropriate person who knows ${name}.`:`Cloudbeds does not yet give us reliable party context for ${name}. The human part of the operation will need to learn the real situation through normal hospitality.`;

function Section({title,children}:{title:string;children:React.ReactNode}){return <section className={styles.section}><div className={styles.sectionTitle}>{title}</div><div className={styles.sectionBody}>{children}</div></section>;}

async function readBriefSnapshot(date:string):Promise<BriefSnapshot|null>{
 try{const response=await fetch(`/api/operations/daily-brief?date=${encodeURIComponent(date)}`,{cache:"no-store"});if(!response.ok)return null;const body=await response.json() as {ok?:boolean;snapshot?:BriefSnapshot|null};return body.ok&&body.snapshot?.date===date?body.snapshot:null;}catch{return null;}
}

function snapshotGuest(raw:GuestBriefData|null):GuestBriefData|null{
 if(!raw?.ok||!raw.date||!raw.nationalities||!Array.isArray(raw.upcomingBirthdays))return null;
 const coverage=raw.guestDataCoverage;
 return{...raw,guestDataCoverage:coverage?{...coverage,countryUnknown:coverage.countryUnknown??raw.nationalities.unknownGuests}:undefined};
}

async function persistGuestSnapshot(date:string,guest:GuestBriefData){
 try{
  const current=await readBriefSnapshot(date);
  const coverage=guest.guestDataCoverage;
  const expectedGuests=coverage?.expectedGuests??guest.nationalities.totalGuests;
  const dobUnknown=coverage?.dobUnknown??null;
  const dobKnown=coverage?.dobKnown??(dobUnknown===null?0:Math.max(0,expectedGuests-dobUnknown));
  const compactGuest={
   ok:true as const,
   date:guest.date,
   birthdayHorizonDays:guest.birthdayHorizonDays??7,
   upcomingBirthdays:guest.upcomingBirthdays,
   nationalities:guest.nationalities,
   birthdayPlanning:guest.birthdayPlanning,
   guestDataCoverage:{expectedGuests,dobKnown,dobUnknown,dobCoverageStatus:dobUnknown===null?"UNAVAILABLE" as const:"AVAILABLE" as const,countryUnknown:coverage?.countryUnknown??guest.nationalities.unknownGuests},
  };
  await fetch("/api/operations/daily-brief",{method:"PUT",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({date,data:{today:current?.data.today??null,turnover:current?.data.turnover??null,guests:compactGuest}})});
 }catch{}
}

async function strictJson<T>(url:string,label:string):Promise<T>{
 const response=await fetch(url,{cache:"no-store"});
 const body=await response.json();
 if(!response.ok||body?.ok!==true)throw new Error(body?.error||`${label} unavailable (${response.status}).`);
 return body as T;
}

export function DailyBriefNarrative({mode="page",onClose}:{mode?:"page"|"modal";onClose?:()=>void}){
 const {state}=useHouseRuntime();
 const {state:tools}=useToolsRuntime();
 const {state:guestMoments}=useGuestMoments();
 const [today,setToday]=useState<Today|null>(null);
 const [houseSource,setHouseSource]=useState<SourceState>("CONNECTING");
 const [houseConfirmedAt,setHouseConfirmedAt]=useState<string|null>(null);
 const [houseError,setHouseError]=useState<string|null>(null);
 const todayRef=useRef<Today|null>(null);
 const houseConfirmedAtRef=useRef<string|null>(null);
 const [turnoverPlan,setTurnoverPlan]=useState<TurnoverPlan|null>(null);
 const [turnoverSource,setTurnoverSource]=useState<SourceState>("CONNECTING");
 const turnoverRef=useRef<TurnoverPlan|null>(null);
 const [guests,setGuests]=useState<GuestBriefData|null>(null);
 const [guestSource,setGuestSource]=useState<SourceState>("CONNECTING");
 const [guestConfirmedAt,setGuestConfirmedAt]=useState<string|null>(null);
 const [guestError,setGuestError]=useState<string|null>(null);
 const guestRef=useRef<GuestBriefData|null>(null);
 const guestConfirmedAtRef=useRef<string|null>(null);
 const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
 const [control,setControl]=useState<ControlQueue|null>(null);
 const [signals,setSignals]=useState<BriefSignals|null>(null);
 const [reputation,setReputation]=useState<ReputationPulse|null>(null);
 const [loaded,setLoaded]=useState(false);
 const sharedDate=queue?.date||today?.date||guests?.date||state.operatingDate;
 const {work}=useCloudbedsWorkState(sharedDate);

 useEffect(()=>{let active=true;const load=()=>Promise.allSettled([
  strictJson<Today>("/api/integrations/cloudbeds/today","House state"),
  strictJson<TurnoverPlan>("/api/integrations/cloudbeds/turnover-plan","Turnover plan"),
  strictJson<GuestBriefData>("/api/integrations/cloudbeds/guest-intelligence","Guest details"),
  strictJson<CloudbedsWorkQueue>("/api/integrations/cloudbeds/operations","Readiness"),
  strictJson<ControlQueue>("/api/control/queue","Control queue"),
  strictJson<BriefSignals>("/api/operations/brief-signals","Signals"),
  strictJson<ReputationPulse>("/api/operations/guest-experience-pulse","Guest voice"),
 ]).then(async results=>{
   if(!active)return;
   const [a,b,c,d,e,f,g]=results;
   const operatingDate=a.status==="fulfilled"?a.value.date:state.operatingDate;
   let snapshotCache:BriefSnapshot|null|undefined;
   const snapshot=async()=>{if(snapshotCache===undefined)snapshotCache=await readBriefSnapshot(operatingDate);return snapshotCache;};

   if(a.status==="fulfilled"){
    todayRef.current=a.value;houseConfirmedAtRef.current=a.value.asOf||new Date().toISOString();setToday(a.value);setHouseSource("LIVE");setHouseConfirmedAt(houseConfirmedAtRef.current);setHouseError(null);
   }else{
    setHouseError(a.reason instanceof Error?a.reason.message:"House state unavailable.");
    if(todayRef.current){setToday(todayRef.current);setHouseSource("SNAPSHOT");setHouseConfirmedAt(houseConfirmedAtRef.current);}
    else{const saved=await snapshot();if(!active)return;const fallback=saved?.data.today?.ok&&saved.data.today.date===operatingDate?saved.data.today:null;if(fallback){todayRef.current=fallback;houseConfirmedAtRef.current=saved?.refreshedAt??fallback.asOf??null;setToday(fallback);setHouseSource("SNAPSHOT");setHouseConfirmedAt(houseConfirmedAtRef.current);}else{setToday(null);setHouseSource("UNAVAILABLE");setHouseConfirmedAt(null);}}
   }

   if(b.status==="fulfilled"){
    turnoverRef.current=b.value;setTurnoverPlan(b.value);setTurnoverSource("LIVE");
   }else if(turnoverRef.current){setTurnoverPlan(turnoverRef.current);setTurnoverSource("SNAPSHOT");}
   else{const saved=await snapshot();if(!active)return;const fallback=saved?.data.turnover?.ok&&saved.data.turnover.date===operatingDate?saved.data.turnover:null;if(fallback){turnoverRef.current=fallback;setTurnoverPlan(fallback);setTurnoverSource("SNAPSHOT");}else{setTurnoverPlan(null);setTurnoverSource("UNAVAILABLE");}}

   if(c.status==="fulfilled"){
    const live=c.value;
    const saved=await snapshot();if(!active)return;
    const prior=snapshotGuest(saved?.data.guests??null);
    const date=live.date||operatingDate;
    const mergedBirthdays=mergeBirthdayContinuity({liveBirthdays:live.upcomingBirthdays??[],liveGuests:live.guests??[],priorBirthdays:prior?.upcomingBirthdays??[],operatingDate:date,horizonEnd:live.birthdayHorizonEnd??birthdayHorizonEnd(date,live.birthdayHorizonDays)});
    const merged:GuestBriefData={...live,upcomingBirthdays:mergedBirthdays,birthdayPlanning:mergeBirthdayPlanning({live:live.birthdayPlanning,prior:prior?.birthdayPlanning,birthdays:mergedBirthdays})};
    guestRef.current=merged;guestConfirmedAtRef.current=live.asOf||new Date().toISOString();setGuests(merged);setGuestSource("LIVE");setGuestConfirmedAt(guestConfirmedAtRef.current);setGuestError(null);void persistGuestSnapshot(date,merged);
   }else{
    setGuestError(c.reason instanceof Error?c.reason.message:"Guest details unavailable.");
    if(guestRef.current){setGuests(guestRef.current);setGuestSource("SNAPSHOT");setGuestConfirmedAt(guestConfirmedAtRef.current);}
    else{const saved=await snapshot();if(!active)return;const fallback=snapshotGuest(saved?.data.guests??null);if(fallback&&fallback.date===operatingDate){guestRef.current=fallback;guestConfirmedAtRef.current=saved?.refreshedAt??null;setGuests(fallback);setGuestSource("SNAPSHOT");setGuestConfirmedAt(saved?.refreshedAt??null);}else{setGuests(null);setGuestSource("UNAVAILABLE");setGuestConfirmedAt(null);}}
   }

   if(d.status==="fulfilled")setQueue(d.value);
   if(e.status==="fulfilled")setControl(e.value);
   if(f.status==="fulfilled")setSignals(f.value);
   if(g.status==="fulfilled")setReputation(g.value);
   setLoaded(true);
  });void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer);};},[state.operatingDate]);

 const turnover=queue?.turnover.filter(item=>item.kind==="TURNOVER")??[];
 const status=(id:string)=>work[id]?.status??"OPEN";
 const atRisk=turnover.filter(item=>status(item.id)!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,status(item.id))));
 const inspectionDue=turnover.filter(item=>status(item.id)==="SUBMITTED");
 const programming=useMemo(()=>tools.calendarEvents.filter(item=>item.date===sharedDate&&item.status==="PUBLISHED"&&(item.type==="ACTIVITY"||item.type==="EVENT")).sort((a,b)=>a.start.localeCompare(b.start)),[tools.calendarEvents,sharedDate]);
 const publishedSchedule=tools.scheduleAssignments.filter(item=>item.date===sharedDate&&item.status==="PUBLISHED");
 const snapshotSchedule=state.publishedRoster?.assignments.filter(item=>item.date===sharedDate)??[];
 const roster=publishedSchedule.length?publishedSchedule:snapshotSchedule;
 const houseLead=roster.find(item=>item.function==="Management"||/house lead|manager on duty|house manager|\bmod\b/i.test(item.position));
 const coverageRows=(fn:string)=>roster.filter(item=>item.function===fn);
 const coverageText=(fn:string)=>coverageRows(fn).map(item=>`${item.person} · ${item.start}–${item.end}`).join(" / ");
 const coverageFunctions=["Front Desk","Cleaning","Activities","Bar","Night"] as const;
 const missingCoverage=coverageFunctions.filter(fn=>coverageRows(fn).length===0);
 const meaningfulControls=(control?.items??[]).filter(item=>item.priority==="CRITICAL"||item.priority==="HIGH"||item.escalation.level!=="NONE").slice(0,5);
 const meaningfulSignals=(signals?.signals??[]).filter(item=>item.severity==="ATTENTION"||item.severity==="CRITICAL"||item.polarity==="STRENGTH").slice(0,3);
 const birthdayPrep=(guests?.upcomingBirthdays??[]).filter(guest=>{if(guest.birthdayInDays!==1)return false;const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut);return Boolean(checkIn&&checkIn<=sharedDate&&(!checkOut||checkOut>=sharedDate));});
 const countryCount=guests?.nationalities.countries.length??null;
 const profileCoverage=guests?.guestDataCoverage??null;
 const expectedGuests=profileCoverage?.expectedGuests??guests?.nationalities.totalGuests??null;
 const countryUnknown=profileCoverage?.countryUnknown??guests?.nationalities.unknownGuests??null;
 const dobUnknown=profileCoverage?.dobUnknown??null;
 const guestSourceTime=fmtTime(guestConfirmedAt);
 const houseSourceTime=fmtTime(houseConfirmedAt);
 const guestSourceLabel=guestSource==="LIVE"?"live":guestSource==="SNAPSHOT"?`last confirmed${guestSourceTime?` ${guestSourceTime}`:""}`:guestSource==="UNAVAILABLE"?"unavailable":"connecting";
 const houseSourceLabel=houseSource==="LIVE"?"live":houseSource==="SNAPSHOT"?`last confirmed${houseSourceTime?` ${houseSourceTime}`:""}`:houseSource==="UNAVAILABLE"?"unavailable":"connecting";
 const commitments:Array<{label:string;owner:string;by:string}>=[];
 for(const guest of birthdayPrep){const key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),record=guestMoments[key];if(record?.decision)commitments.push({label:`${firstName(guest.guestName)} birthday plan`,owner:record.decision.owner,by:record.decision.readyBy});else commitments.push({label:`${firstName(guest.guestName)} birthday observation and recommendation`,owner:"Front Desk · assign one owner",by:"this evening"});}
 for(const item of programming)commitments.push({label:`${item.title} ready`,owner:item.owner,by:item.start});
 if(atRisk.length)commitments.push({label:`${atRisk.length} turnover risk${atRisk.length===1?"":"s"} cleared or escalated`,owner:"Cleaning / House Lead",by:"before the affected arrival"});
 for(const item of meaningfulControls.slice(0,2))commitments.push({label:item.observation,owner:item.owner,by:item.deadline});

 const body=<article className={`${styles.sheet} ${mode==="modal"?styles.modalSheet:""}`}>
  <header className={styles.header}><div><div className={styles.eyebrow}>HOUSE OS · MORNING BRIEF</div><h1>{fmtDate(sharedDate)}</h1><div className={styles.meta}>Apapacho</div></div>{mode==="modal"&&<button type="button" className={styles.close} onClick={onClose} aria-label="Close Daily Brief">×</button>}</header>
  <div className={styles.content}>
   <div className={styles.intro}><p><strong>Good morning. Quick house brief for today.</strong></p><p>The objective is simple: everyone leaves knowing what kind of day we have, what needs attention, and what they own.</p></div>

   <Section title="First, the house.">
    {today?<>
     {houseSource==="SNAPSHOT"&&<p>These are the last confirmed house numbers{houseSourceTime?` from ${houseSourceTime}`:""}. We can plan from them, but Front Desk should call out anything that has changed.</p>}
     <p>We have <strong>{today.counts.inHouseGuests} guests in house</strong>. Today we have <strong>{today.counts.arrivalUnits} scheduled arrivals</strong> and <strong>{today.counts.departureUnits} scheduled departures</strong>, and Housekeeping has <strong>{turnoverPlan?.plannedUnits??today.counts.departureUnits} planned turnovers</strong>. Of those, <strong>{turnoverPlan?.pendingDepartureUnits??today.counts.pendingDepartureUnits} departures are still in house</strong>, <strong>{turnoverPlan?.releasedUnits??0} have been released to cleaning</strong>{turnoverPlan?`, and ${turnoverPlan.extendedUnits} have extended`:""}.</p>
     <p>Cleaning: please plan against the full expected turnover load, not only the beds already released. As guests depart, House OS will release those beds into the cleaning queue. Right now, <strong>{today.counts.vacantDirtyUnits} empty dirty bed{today.counts.vacantDirtyUnits===1?" is":"s are"} available to work</strong>.</p>
     {atRisk.length>0?<p><strong>{atRisk.length} turnover{atRisk.length===1?" is":"s are"} already at risk.</strong> Give each one an owner and recovery path now. If anything else is likely to prevent a bed from being ready, I want that raised before it becomes late, not after.</p>:<p>If anything is likely to prevent a bed from being ready, I want that raised before it becomes late, not after.</p>}
    </>:<p>I do not have a reliable house count yet. Front Desk, confirm arrivals and departures; Cleaning, work from the physical beds already released until we have the full picture.</p>}
   </Section>

   <Section title="Guest intelligence.">
    {guestSource==="CONNECTING"?<p>I am still building the guest picture. Front Desk, keep using normal observation in the meantime; if you notice a returning guest, birthday, group dynamic or anything the next shift should know, put it into House OS.</p>:guestSource==="UNAVAILABLE"?<p>I do not have the guest-detail picture this morning. Front Desk, use normal hospitality and record anything meaningful you learn about returning guests, birthdays, group dynamics or guest context.</p>:<>
     {guestSource==="SNAPSHOT"&&<p>I am using the last confirmed guest picture{guestSourceTime?` from ${guestSourceTime}`:""}. Verify anything time-sensitive through normal interaction.</p>}
     <p>We have <strong>{countryCount??0} nationalities represented in the house</strong>{countryUnknown!==null?`, with ${countryUnknown} guest profile${countryUnknown===1?"":"s"} still missing country information`:""}{dobUnknown!==null?` and ${dobUnknown} missing date${dobUnknown===1?"":"s"} of birth`:""}.</p>
     <p>Front Desk: when you are already interacting with those guests, please close those information gaps naturally. We are not interrogating people for data; we are improving the guest profile as part of normal hospitality.</p>
     {reputation?.reviews.connected&&Number(reputation.reviews.newCount??0)>0&&<p>We also have <strong>{reputation.reviews.newCount} new guest review{reputation.reviews.newCount===1?"":"s"}</strong> to carry into today’s picture. Any recurring theme that matters belongs in the exceptions discussion below.</p>}
    </>}
   </Section>

   {birthdayPrep.length>0&&<Section title="Guest moments.">
    {birthdayPrep.map(guest=>{const name=firstName(guest.guestName),key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),context=guests?.birthdayPlanning?.[key],record=guestMoments[key];return <div className={styles.guestMoment} key={key}>
     <p><strong>There is one guest I specifically want us to pay attention to today: {guest.guestName}.</strong></p>
     <p>{dateOnly(guest.checkIn)===sharedDate?`${name} checks in today`:`${name} is already in the house`} and the birthday is tomorrow.</p>
     <p>{partyText(context,name)}</p>
     <p>So today we have an observation task.</p>
     <p>Front Desk, when you interact with {name}, pay attention to the context. Is {name} actually alone? Meeting friends here? Already connecting with other guests? Quiet and private, or immediately social?</p>
     <p>Activities and Bar, if you interact with {name} later, do the same.</p>
     {(context?.travelParty==="PAIR"||context?.travelParty==="GROUP")&&<p>If {name} is with other people, speak discreetly with <strong>one appropriate person in the group who knows {name}</strong>. Understand what would actually be enjoyed or disliked before involving everyone else.</p>}
     <p>By this evening I want us to be able to answer:</p>
     <p><strong>What kind of birthday would {name} actually enjoy?</strong></p>
     <p>Quiet recognition? A drink and a small cake? A social celebration? Piñata? A poster? Getting other guests involved? Something else entirely?</p>
     <p><strong>Do not promise anything.</strong> The point is to understand first and design the surprise around the person, not around our assumption of what birthdays should look like.</p>
     <p>If we decide a personalized poster would be good, find a natural way to get a photo with {name}’s permission today. Do not take or use a candid picture without {name} knowing.</p>
     {record?.observations.length?<p>The team has already added <strong>{record.observations.length} shared observation{record.observations.length===1?"":"s"}</strong>. Keep adding only what we genuinely learn.</p>:<p>We do not have a human observation recorded yet.</p>}
     <p>Owner for {name}’s birthday preparation: <strong>{record?.decision?.owner??"not assigned yet"}</strong>.</p>
     {record?.decision?<><p>The recommendation has been made: <strong>{record.decision.recommendation}</strong></p><p><strong>FACT:</strong> {record.decision.fact}</p><p><strong>RECOMMENDATION:</strong> {record.decision.recommendation}</p><p><strong>PLAN:</strong> {record.decision.plan}</p><p><strong>OWNER:</strong> {record.decision.owner}</p><p><strong>READY BY:</strong> {record.decision.readyBy}</p></>:<><p>I want a recommendation by <strong>this evening</strong>:</p><p><strong>FACT:</strong> what we observed.<br/><strong>RECOMMENDATION:</strong> what celebration fits the guest.<br/><strong>PLAN:</strong> what we need tonight.<br/><strong>OWNER:</strong> who is doing each piece.<br/><strong>READY BY:</strong> tomorrow before the agreed time.</p></>}
    </div>})}
   </Section>}

   <Section title="Programming today.">
    {programming.length?programming.map(item=>{const standard=tools.standards.find(row=>row.id===item.activityStandardId&&row.status==="PUBLISHED");const workItems=standard?.activityDefinition?.departmentWork.filter(row=>["Activities","Bar","Front Desk","Marketing"].includes(row.department))??[];return <div className={styles.program} key={item.id}>
     <p><strong>{Number(item.start.slice(0,2))>=17?"Tonight":"Today"} we have {item.title}</strong>{item.location?` at ${item.location}`:""}.</p>
     {standard?<p>This is a standard Activity, so we are not redesigning it today. We execute the approved <strong>{standard.title}</strong> standard.</p>:<p>There is no approved standard attached yet. <strong>{item.owner}</strong> owns confirming the operating plan before it starts.</p>}
     {workItems.length>0&&<p>{workItems.map(row=><span className={styles.departmentLine} key={`${item.id}-${row.department}`}><strong>{row.department}:</strong> {row.task}</span>)}</p>}
     <p>If something in the standard cannot be executed, bring me the exception and your recommendation, not just the problem.</p>
    </div>}):<p>I do not have an activity published for today. If something is actually happening, say it now and put it into House OS before we finish. Front Desk, Activities and Bar should leave this brief working from the same plan.</p>}
   </Section>

   <Section title="Coverage.">
    {roster.length?<>
     {houseLead?<p>Today’s House Lead is <strong>{houseLead.person}</strong> · {houseLead.start}–{houseLead.end}.</p>:<p><strong>We still need today’s House Lead.</strong> Name one person before this brief ends.</p>}
     {coverageFunctions.filter(fn=>coverageRows(fn).length>0).map(fn=><p className={styles.coverageLine} key={fn}><strong>{fn}:</strong> {coverageText(fn)}.</p>)}
     {missingCoverage.length>0&&<p><strong>Coverage still to confirm:</strong> {missingCoverage.join(", ")}.</p>}
     <p>If there is any uncovered period or anything incorrect in House OS, say it now.</p>
    </>:<><p>Today’s coverage has not been published.</p><p>Before we finish, I need one House Lead and the actual coverage for Front Desk, Cleaning, Activities, Bar and Night.</p><p>If there is any uncovered period or anything incorrect in House OS, say it now.</p></>}
   </Section>

   <Section title="Known exceptions and risks.">
    {meaningfulSignals.length||meaningfulControls.length?<>
     <p>We currently have <strong>{meaningfulSignals.length+meaningfulControls.length} item{meaningfulSignals.length+meaningfulControls.length===1?"":"s"} requiring attention</strong>.</p>
     {meaningfulSignals.map(signal=><p key={signal.id}><strong>{signal.title}.</strong> {signal.summary}</p>)}
     {meaningfulControls.map(item=><p key={item.id}><strong>{item.observation}</strong> Owner: {item.owner}. Expected outcome due: {item.deadline}.</p>)}
     <p>I do not need the story unless something is preventing the outcome.</p>
    </>:<p>There is nothing significant I need to read out here this morning. Normal open work stays with its owner.</p>}
   </Section>

   <Section title="Before we finish, commitments.">
    {commitments.length?commitments.slice(0,7).map((item,index)=><p key={`${item.label}-${index}`}><strong>{item.label}</strong> — {item.owner}, by {item.by}.</p>):<p>Before we finish, name the few things that must be true by the end of the shift and put one owner and one time against each.</p>}
    <p>If something changes during the day, update House OS. Do not wait for tomorrow’s meeting to tell us today’s reality changed.</p>
    <p className={styles.finalQuestion}><strong>Anything that makes today’s plan impossible?</strong></p>
    <p>If not, that is the day. Thank you.</p>
   </Section>

   <details className={styles.evidence}><summary>Source details</summary><div>
    <p>House state: {houseSourceLabel} · turnover: {turnoverSource==="LIVE"?"live":turnoverSource==="SNAPSHOT"?"last confirmed":turnoverSource==="UNAVAILABLE"?"unavailable":"connecting"} · guest details: {guestSourceLabel} · interpreted Signals: {signals?"available":"unavailable"}.</p>
    {houseSource==="UNAVAILABLE"&&houseError&&<p>House source error: {houseError}</p>}
    {guestSource==="UNAVAILABLE"&&guestError&&<p>Guest detail source error: {guestError}</p>}
    <p>Readiness: {queue?`${queue.counts.turnoverItems} turnover items · ${inspectionDue.length} waiting for inspection · ${atRisk.length} at risk`:"unavailable"}. Guest Moments use reservation context as a clue and human observation as verification.</p>
    <p>Review feed: {reputation?.reviews.connected?"connected":"not connected"}.</p>
    {!loaded&&<p>House OS is still collecting today’s sources.</p>}
    <p><Link href="/operations/overview">Return to House Overview →</Link></p>
   </div></details>
  </div>
 </article>;

 if(mode==="modal")return <div className={styles.backdrop} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose?.();}}>{body}</div>;
 return <div className={styles.pageWrap}>{body}</div>;
}
