"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import Link from "next/link";
import {DailyBriefingWeather} from "@/components/DailyBriefingWeather";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {useGuestMoments} from "@/lib/use-guest-moments";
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
type GuestBriefData={ok:true;date:string;asOf?:string;birthdayHorizonDays?:number;upcomingBirthdays:CloudbedsGuestIntelligence["upcomingBirthdays"];nationalities:CloudbedsGuestIntelligence["nationalities"];birthdayPlanning?:Record<string,PartyContext>;guestDataCoverage?:GuestCoverage};
type BriefSignals={ok:true;signals:Array<{id:string;domain:string;title:string;summary:string;severity:"INFO"|"WATCH"|"ATTENTION"|"CRITICAL";polarity:"RISK"|"STRENGTH"|"NEUTRAL";confidence:number|string|null;status:string;occurrenceCount:number;standard:string|null}>;counts:{active:number;critical:number;attention:number;watch:number}};
type ReputationPulse={ok:true;hostelworld:{rating:number;scale:number;reviewCount:number;asOf:string};reviews:{connected:boolean;newCount:number|null};signals:{active:number;attention:number;strongest:{title:string;severity:string;status:string}|null}};
type SourceState="CONNECTING"|"LIVE"|"SNAPSHOT"|"UNAVAILABLE";
type BriefSnapshot={version:1;date:string;generatedAt:string;refreshedAt:string;data:{today:Today|null;turnover:TurnoverPlan|null;guests:GuestBriefData|null}};

const dateOnly=(value:string|null|undefined)=>value?.slice(0,10)||null;
const firstName=(value:string)=>value.trim().split(/\s+/)[0]||value;
const fmtDate=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",month:"long",day:"numeric",year:"numeric"}).format(new Date(`${date}T12:00:00-06:00`));
const fmtTime=(value:string|null)=>{if(!value)return null;try{return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}).format(new Date(value));}catch{return null;}};
const partyText=(context:PartyContext|undefined,name:string)=>context?.travelParty==="SOLO"?`${name}’s reservation is for one person. Treat that as a clue, not the whole social picture; verify naturally how ${name} is actually moving through the house.`:context?.travelParty==="PAIR"?`${name} is on a two-person reservation. Learn naturally who they are traveling with and whether that person should be involved.`:context?.travelParty==="GROUP"?`${name} is on a group reservation${context.partySize?` of ${context.partySize}`:""}. Discreetly learn the real group dynamic from one appropriate person who knows ${name}.`:`We do not yet have reliable party context for ${name}. Learn it through normal hospitality.`;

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
    const live=c.value;guestRef.current=live;guestConfirmedAtRef.current=live.asOf||new Date().toISOString();setGuests(live);setGuestSource("LIVE");setGuestConfirmedAt(guestConfirmedAtRef.current);setGuestError(null);void persistGuestSnapshot(live.date||operatingDate,live);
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
 const knownCountryGuests=expectedGuests!==null&&countryUnknown!==null?Math.max(0,expectedGuests-countryUnknown):null;
 const guestSourceTime=fmtTime(guestConfirmedAt);
 const houseSourceTime=fmtTime(houseConfirmedAt);
 const guestSourceLabel=guestSource==="LIVE"?"live":guestSource==="SNAPSHOT"?`last confirmed${guestSourceTime?` ${guestSourceTime}`:""}`:guestSource==="UNAVAILABLE"?"unavailable":"connecting";
 const houseSourceLabel=houseSource==="LIVE"?"live":houseSource==="SNAPSHOT"?`last confirmed${houseSourceTime?` ${houseSourceTime}`:""}`:houseSource==="UNAVAILABLE"?"unavailable":"connecting";
 const commitments:Array<{label:string;owner:string;by:string}>=[];
 for(const guest of birthdayPrep){const key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),record=guestMoments[key];if(record?.decision)commitments.push({label:`${firstName(guest.guestName)} birthday plan`,owner:record.decision.owner,by:record.decision.readyBy});else commitments.push({label:`${firstName(guest.guestName)} birthday observation + recommendation`,owner:"Front Desk · name the person",by:"this evening"});}
 for(const item of programming)commitments.push({label:`${item.title} ready`,owner:item.owner,by:item.start});
 if(atRisk.length)commitments.push({label:`${atRisk.length} turnover risk${atRisk.length===1?"":"s"} cleared or escalated`,owner:"Cleaning / House Lead",by:"before the affected arrival deadline"});
 for(const item of meaningfulControls.slice(0,2))commitments.push({label:item.observation,owner:item.owner,by:item.deadline});

 const body=<article className={`${styles.sheet} ${mode==="modal"?styles.modalSheet:""}`}>
  <header className={styles.header}><div><div className={styles.eyebrow}>HOUSE OS · MORNING BRIEF</div><h1>{fmtDate(sharedDate)}</h1><div className={styles.meta}>Apapacho · what matters today</div></div>{mode==="modal"&&<button type="button" className={styles.close} onClick={onClose} aria-label="Close Daily Brief">×</button>}</header>
  <div className={styles.content}>
   <div className={styles.weather}><DailyBriefingWeather house={today} houseSource={houseSource} houseConfirmedAt={houseConfirmedAt} queue={queue} work={work}/></div>
   <div className={styles.intro}><p><strong>Good morning. Here is what matters today.</strong></p><p>We should leave this brief clear on the day, the few things that need attention, and who owns them.</p></div>

   <Section title="The house today">
    {today?<>
     {houseSource==="SNAPSHOT"&&<p>These are the last confirmed house numbers{houseSourceTime?` from ${houseSourceTime}`:""}. They are good enough to plan from, but Front Desk should verify any change that affects arrivals, departures or cleaning.</p>}
     <p><strong>Cleaning can start with {today.counts.vacantDirtyUnits} empty dirty bed{today.counts.vacantDirtyUnits===1?"":"s"} now.</strong> Plan for <strong>{turnoverPlan?.plannedUnits??today.counts.departureUnits} turnovers</strong> today; {turnoverPlan?.pendingDepartureUnits??today.counts.pendingDepartureUnits} departure{(turnoverPlan?.pendingDepartureUnits??today.counts.pendingDepartureUnits)===1?" is":"s are"} still in house.</p>
     <p>We are expecting <strong>{today.counts.arrivalUnits} arrivals</strong>. Work the beds that are already free first, then keep releasing the rest as departures happen. If a bed is likely to miss its arrival, raise it before it becomes late.</p>
     {atRisk.length>0?<p><strong>{atRisk.length} turnover{atRisk.length===1?" is":"s are"} already at risk.</strong> Give each one an owner and recovery path now.</p>:<p>No turnover is currently inside the immediate risk window.</p>}
    </>:<p>I do not have a reliable house count yet. Use the current cleaning queue and confirm arrivals and departures at Front Desk before assigning the day.</p>}
   </Section>

   <Section title="Guests to know today">
    {guestSource==="CONNECTING"?<p>Guest details are being prepared. Front Desk, keep using normal observation; this section will fill itself in as soon as the confirmed guest picture is ready.</p>:guestSource==="UNAVAILABLE"?<p>I do not have the guest-detail picture this morning. Front Desk, flag returning guests, birthdays, group dynamics and anything the next shift should know as you meet people.</p>:<>
     {guestSource==="SNAPSHOT"&&<p>I am using the last confirmed guest picture{guestSourceTime?` from ${guestSourceTime}`:""}. Verify anything time-sensitive through normal interaction.</p>}
     {expectedGuests!==null&&<p>We have profile context for today’s house. {knownCountryGuests!==null&&countryCount!==null?<><strong>Country is known for {knownCountryGuests} of {expectedGuests} guests</strong>, representing {countryCount} countries.</>:null}{countryUnknown!==null&&countryUnknown>0?` ${countryUnknown} still need country information.`:""}{profileCoverage?.dobKnown!==undefined?` DOB is known for ${profileCoverage.dobKnown} of ${expectedGuests}.`:profileCoverage?.dobUnknown!==null&&profileCoverage?.dobUnknown!==undefined?` ${profileCoverage.dobUnknown} still need a DOB.`:""}</p>}
     <p>Front Desk: close those gaps naturally when you are already talking with people. The point is better context, not collecting data for its own sake.</p>
     {reputation&&<p>Guest voice: Hostelworld is at <strong>{reputation.hostelworld.rating}/{reputation.hostelworld.scale}</strong>{reputation.reviews.connected?` · ${reputation.reviews.newCount??0} new review${reputation.reviews.newCount===1?"":"s"} in the current feed.`:"."}</p>}
    </>}
   </Section>

   {birthdayPrep.length>0&&<Section title="Guest moment to prepare">
    {birthdayPrep.map(guest=>{const name=firstName(guest.guestName),key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),context=guests?.birthdayPlanning?.[key],record=guestMoments[key];return <div className={styles.guestMoment} key={key}>
     <p><strong>{guest.guestName} has a birthday tomorrow.</strong> {dateOnly(guest.checkIn)===sharedDate?`${name} arrives today.`:`${name} is already in the house.`}{guestSource==="SNAPSHOT"?" Verify the stay context before acting.":""}</p>
     <p>{partyText(context,name)}</p>
     <p>Front Desk, pay attention to the real context. Is {name} alone in practice? Meeting friends here? Already connecting with other guests? Quiet and private, or immediately social? Activities and Bar, if you naturally interact later, do the same.</p>
     {(context?.travelParty==="PAIR"||context?.travelParty==="GROUP")&&<p>If {name} is with other people, speak discreetly with <strong>one appropriate person who knows {name}</strong>. Understand what would actually be enjoyed or disliked before involving everyone else.</p>}
     <p><strong>Do not promise anything.</strong> Understand the person first, then design the surprise around the person.</p>
     <p>If a personalized poster fits, get a natural photo today <strong>with the guest’s knowledge and permission</strong>. No candid image and no photo pulled from social media.</p>
     {record?.observations.length?<p>The team has already added <strong>{record.observations.length} observation{record.observations.length===1?"":"s"}</strong>. Keep adding only what we genuinely learn.</p>:<p>No human observation has been recorded yet. That is the job today.</p>}
     {record?.decision?<p><strong>Decision:</strong> {record.decision.recommendation}. Plan: {record.decision.plan}. Owner: {record.decision.owner}. Ready by {record.decision.readyBy}.</p>:<p>By this evening we should be able to answer: <strong>what kind of birthday would {name} actually enjoy?</strong> Then leave FACT, RECOMMENDATION, PLAN, OWNER and READY BY.</p>}
    </div>})}
   </Section>}

   <Section title="Today’s programming">
    {programming.length?programming.map(item=>{const standard=tools.standards.find(row=>row.id===item.activityStandardId&&row.status==="PUBLISHED");const workItems=standard?.activityDefinition?.departmentWork.filter(row=>["Activities","Bar","Front Desk","Marketing"].includes(row.department))??[];return <div className={styles.program} key={item.id}>
     <p><strong>{Number(item.start.slice(0,2))>=17?"Tonight":"Today"}: {item.title}</strong> · {item.start}–{item.end}{item.location?` · ${item.location}`:""}.</p>
     {standard?<p>Run the approved <strong>{standard.title}</strong> standard. We are executing today, not redesigning the activity.</p>:<p>{item.owner} owns confirming the plan before it starts.</p>}
     {workItems.length>0&&<p>{workItems.map(row=><span className={styles.departmentLine} key={`${item.id}-${row.department}`}><strong>{row.department}:</strong> {row.task}</span>)}</p>}
     <p>If something cannot be executed, bring the exception and your recommendation.</p>
    </div>}):<p>House Calendar is empty for today. If an activity is planned, add it before the brief ends so Front Desk, Activities and Bar are working from the same plan.</p>}
   </Section>

   <Section title="Who is carrying today">
    {roster.length?<>
     {houseLead?<p>House Lead: <strong>{houseLead.person}</strong> · {houseLead.start}–{houseLead.end}.</p>:<p><strong>House Lead is still missing.</strong> Name one person before the brief ends.</p>}
     {coverageFunctions.filter(fn=>coverageRows(fn).length>0).map(fn=><p className={styles.coverageLine} key={fn}><strong>{fn}:</strong> {coverageText(fn)}.</p>)}
     {missingCoverage.length>0&&<p><strong>Still missing:</strong> {missingCoverage.join(", ")}. Confirm the actual coverage before the brief ends.</p>}
    </>:<p>Today’s coverage has not been published. Before the brief ends, name the House Lead and confirm who is covering Front Desk, Cleaning, Activities, Bar and Night.</p>}
   </Section>

   <Section title="What needs attention">
    {meaningfulSignals.length?<><p>The patterns worth carrying today are:</p>{meaningfulSignals.map(signal=><p key={signal.id}><strong>{signal.title}.</strong> {signal.summary}</p>)}</>:<p>I do not have a recurring pattern that needs the room this morning. Keep watching the house; a quiet pattern list is not permission to ignore what people are actually seeing.</p>}
    {meaningfulControls.length?meaningfulControls.map(item=><p key={item.id}><strong>{item.observation}</strong> Owner: {item.owner}. Due: {item.deadline}.</p>):<p>No critical exception needs to be read aloud right now. Normal open work stays with its owner.</p>}
   </Section>

   <Section title="Before we break">
    {commitments.length?commitments.slice(0,7).map((item,index)=><p key={`${item.label}-${index}`}><strong>{item.label}</strong> — {item.owner}, by {item.by}.</p>):<p>We do not have explicit commitments yet. Name the few things that must be true by the end of the shift and put one owner and one time against each.</p>}
    <p>If today changes, update House OS when it changes. Do not wait for tomorrow to report today’s reality.</p>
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
