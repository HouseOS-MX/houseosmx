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

type Today={ok:true;date:string;counts:{arrivals:number;departures:number;arrivalUnits:number;departureUnits:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number;vacantDirtyUnits:number}};
type TurnoverPlan={ok:true;date:string;scheduledUnits:number;plannedUnits:number;releasedUnits:number;pendingDepartureUnits:number;extendedUnits:number};
type PartyContext={partySize:number|null;travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";formalGroupBooking:boolean};
type GuestCoverage={expectedGuests:number;profileMissing?:number;countryUnknown?:number;dobKnown?:number;dobUnknown:number|null;dobCoverageStatus?:"AVAILABLE"|"UNAVAILABLE";};
type GuestBriefData={ok:true;date:string;asOf?:string;birthdayHorizonDays?:number;upcomingBirthdays:CloudbedsGuestIntelligence["upcomingBirthdays"];nationalities:CloudbedsGuestIntelligence["nationalities"];birthdayPlanning?:Record<string,PartyContext>;guestDataCoverage?:GuestCoverage};
type BriefSignals={ok:true;signals:Array<{id:string;domain:string;title:string;summary:string;severity:"INFO"|"WATCH"|"ATTENTION"|"CRITICAL";polarity:"RISK"|"STRENGTH"|"NEUTRAL";confidence:number|string|null;status:string;occurrenceCount:number;standard:string|null}>;counts:{active:number;critical:number;attention:number;watch:number}};
type ReputationPulse={ok:true;hostelworld:{rating:number;scale:number;reviewCount:number;asOf:string};reviews:{connected:boolean;newCount:number|null};signals:{active:number;attention:number;strongest:{title:string;severity:string;status:string}|null}};
type GuestSourceState="CONNECTING"|"LIVE"|"SNAPSHOT"|"UNAVAILABLE";
type BriefSnapshot={version:1;date:string;generatedAt:string;refreshedAt:string;data:{today:unknown|null;turnover:unknown|null;guests:GuestBriefData|null}};

const dateOnly=(value:string|null|undefined)=>value?.slice(0,10)||null;
const firstName=(value:string)=>value.trim().split(/\s+/)[0]||value;
const fmtDate=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",month:"long",day:"numeric",year:"numeric"}).format(new Date(`${date}T12:00:00-06:00`));
const fmtTime=(value:string|null)=>{if(!value)return null;try{return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}).format(new Date(value));}catch{return null;}};
const partyText=(context:PartyContext|undefined,name:string)=>context?.travelParty==="SOLO"?`According to Cloudbeds, ${name} has a solo reservation. That tells us how the reservation was made; the human part of the operation still verifies the real situation.`:context?.travelParty==="PAIR"?`According to Cloudbeds, ${name} is on a pair reservation. Use that as context, then verify who is actually traveling together and what the relationship means for the birthday.`:context?.travelParty==="GROUP"?`According to Cloudbeds, ${name} is on a group reservation${context.partySize?` of ${context.partySize}`:""}. Use that as context, then discreetly learn the real group dynamic from one appropriate person who knows the guest.`:`Cloudbeds does not yet give us a reliable party-size answer for ${name}. Learn the real context through normal hospitality.`;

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

export function DailyBriefNarrative({mode="page",onClose}:{mode?:"page"|"modal";onClose?:()=>void}){
 const {state}=useHouseRuntime();
 const {state:tools}=useToolsRuntime();
 const {state:guestMoments}=useGuestMoments();
 const [today,setToday]=useState<Today|null>(null);
 const [turnoverPlan,setTurnoverPlan]=useState<TurnoverPlan|null>(null);
 const [guests,setGuests]=useState<GuestBriefData|null>(null);
 const [guestSource,setGuestSource]=useState<GuestSourceState>("CONNECTING");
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
  fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(r=>r.json()),
  fetch("/api/integrations/cloudbeds/turnover-plan",{cache:"no-store"}).then(r=>r.json()),
  fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(async r=>{const body=await r.json();if(!r.ok||body?.ok!==true)throw new Error(body?.error||`Guest intelligence unavailable (${r.status}).`);return body as GuestBriefData;}),
  fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(r=>r.json()),
  fetch("/api/control/queue",{cache:"no-store"}).then(r=>r.json()),
  fetch("/api/operations/brief-signals",{cache:"no-store"}).then(r=>r.json()),
  fetch("/api/operations/guest-experience-pulse",{cache:"no-store"}).then(r=>r.json()),
 ]).then(async results=>{
   if(!active)return;
   const [a,b,c,d,e,f,g]=results;
   if(a.status==="fulfilled"&&a.value?.ok)setToday(a.value);
   if(b.status==="fulfilled"&&b.value?.ok)setTurnoverPlan(b.value);
   const operatingDate=a.status==="fulfilled"&&a.value?.ok&&typeof a.value.date==="string"?a.value.date:state.operatingDate;
   if(c.status==="fulfilled"){
    const live=c.value;
    guestRef.current=live;guestConfirmedAtRef.current=live.asOf||new Date().toISOString();setGuests(live);setGuestSource("LIVE");setGuestConfirmedAt(guestConfirmedAtRef.current);setGuestError(null);void persistGuestSnapshot(live.date||operatingDate,live);
   }else{
    const reason=c.reason instanceof Error?c.reason.message:"Guest intelligence is unavailable.";
    setGuestError(reason);
    if(guestRef.current){setGuests(guestRef.current);setGuestSource("SNAPSHOT");setGuestConfirmedAt(guestConfirmedAtRef.current);}
    else{
     const snapshot=await readBriefSnapshot(operatingDate);if(!active)return;const fallback=snapshotGuest(snapshot?.data.guests??null);
     if(fallback){guestRef.current=fallback;guestConfirmedAtRef.current=snapshot?.refreshedAt??null;setGuests(fallback);setGuestSource("SNAPSHOT");setGuestConfirmedAt(snapshot?.refreshedAt??null);}
     else{setGuests(null);setGuestSource("UNAVAILABLE");setGuestConfirmedAt(null);}
    }
   }
   if(d.status==="fulfilled"&&d.value?.ok)setQueue(d.value);
   if(e.status==="fulfilled"&&e.value?.ok)setControl(e.value);
   if(f.status==="fulfilled"&&f.value?.ok)setSignals(f.value);
   if(g.status==="fulfilled"&&g.value?.ok)setReputation(g.value);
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
 const coverage=(fn:string)=>roster.filter(item=>item.function===fn).map(item=>`${item.person} · ${item.start}–${item.end}`).join(" / ")||"not recorded";
 const meaningfulControls=(control?.items??[]).filter(item=>item.priority==="CRITICAL"||item.priority==="HIGH"||item.escalation.level!=="NONE").slice(0,5);
 const meaningfulSignals=(signals?.signals??[]).filter(item=>item.severity==="ATTENTION"||item.severity==="CRITICAL"||item.polarity==="STRENGTH").slice(0,3);
 const birthdayPrep=(guests?.upcomingBirthdays??[]).filter(guest=>{if(guest.birthdayInDays!==1)return false;const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut);return Boolean(checkIn&&checkIn<=sharedDate&&(!checkOut||checkOut>=sharedDate));});
 const countryCount=guests?.nationalities.countries.length??null;
 const profileCoverage=guests?.guestDataCoverage??null;
 const countryUnknown=profileCoverage?.countryUnknown??guests?.nationalities.unknownGuests??null;
 const guestSourceTime=fmtTime(guestConfirmedAt);
 const guestSourceLabel=guestSource==="LIVE"?"live":guestSource==="SNAPSHOT"?`last confirmed${guestSourceTime?` ${guestSourceTime}`:""}`:guestSource==="UNAVAILABLE"?"unavailable":"connecting";
 const commitments:Array<{label:string;owner:string;by:string}>=[];
 for(const guest of birthdayPrep){const key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),record=guestMoments[key];if(record?.decision)commitments.push({label:`${firstName(guest.guestName)} birthday plan`,owner:record.decision.owner,by:record.decision.readyBy});else commitments.push({label:`${firstName(guest.guestName)} birthday observation + recommendation`,owner:"Front Desk · name the person",by:"this evening"});}
 for(const item of programming)commitments.push({label:`${item.title} ready`,owner:item.owner,by:item.start});
 if(atRisk.length)commitments.push({label:`${atRisk.length} turnover risk${atRisk.length===1?"":"s"} cleared or escalated`,owner:"Cleaning / House Lead",by:"before the affected arrival deadline"});
 for(const item of meaningfulControls.slice(0,2))commitments.push({label:item.observation,owner:item.owner,by:item.deadline});

 const body=<article className={`${styles.sheet} ${mode==="modal"?styles.modalSheet:""}`}>
  <header className={styles.header}><div><div className={styles.eyebrow}>HOUSE OS · MANAGER MORNING BRIEF</div><h1>{fmtDate(sharedDate)}</h1><div className={styles.meta}>Operating date {sharedDate} · live sources + human verification</div></div>{mode==="modal"&&<button type="button" className={styles.close} onClick={onClose} aria-label="Close Daily Brief">×</button>}</header>
  <div className={styles.content}>
   <div className={styles.weather}><DailyBriefingWeather/></div>
   <div className={styles.intro}><p><strong>Good morning. Quick house brief for today.</strong></p><p>The objective is simple: everyone leaves knowing what kind of day we have, what needs attention, and what they own.</p></div>

   <Section title="First, the house">
    {today?<><p>We have <strong>{today.counts.inHouseGuests} guests in house</strong>. Today we have <strong>{today.counts.arrivals} arrivals</strong> and <strong>{today.counts.departures} departures</strong>. Housekeeping should plan against <strong>{turnoverPlan?.plannedUnits??today.counts.departureUnits} expected turnovers</strong>; {turnoverPlan?.releasedUnits??queue?.counts.turnoverItems??0} are already released into the cleaning flow and {turnoverPlan?.pendingDepartureUnits??today.counts.pendingDepartureUnits} are still waiting on departure.</p><p>Cleaning: plan against the full expected load, not only the beds already released. As guests leave, House OS will move the physical units into the cleaning queue.</p><p><strong>If anything is likely to prevent a bed from being ready, raise it before it becomes late, not after.</strong></p>{atRisk.length>0&&<p>Right now, {atRisk.length} turnover{atRisk.length===1?" is":"s are"} already at risk. Those are not end-of-shift stories; they need an owner and a recovery path now.</p>}</>:<><p>Cloudbeds is still connecting, so I don&apos;t want us making decisions from stale house counts. Use the live work we do have, and confirm the house numbers as soon as the feed returns.</p>{queue&&<p>Cleaning can still work from the current readiness queue: {queue.counts.turnoverItems} turnover item{queue.counts.turnoverItems===1?"":"s"} are recorded, with {inspectionDue.length} waiting for inspection.</p>}</>}
   </Section>

   <Section title="Guest intelligence">
    {guestSource==="CONNECTING"?<p>Guest intelligence is connecting. Front Desk, keep using normal observation while House OS catches up; I&apos;ll replace this with confirmed guest context as soon as the source returns.</p>:guestSource==="UNAVAILABLE"?<p>Guest intelligence isn&apos;t available right now. Front Desk, use normal observation until the source comes back. If you notice a returning guest, birthday, group dynamic, or anything meaningful, record it in House OS. We&apos;re retrying the source.</p>:<>
     {guestSource==="SNAPSHOT"&&<p><strong>Guest intelligence is temporarily unavailable.</strong> I&apos;m using the last confirmed guest snapshot{guestSourceTime?` from ${guestSourceTime}`:""} as context, not current truth. Front Desk, verify anything that matters through normal interaction while House OS retries the live source.</p>}
     <p>We have <strong>{countryCount??0} countries represented</strong> in the {guestSource==="LIVE"?"guest profile data":"last confirmed guest profile data"}{countryUnknown!==null?`, with ${countryUnknown} guest profile${countryUnknown===1?"":"s"} still missing country information`:""}{profileCoverage?profileCoverage.dobUnknown===null?" and DOB coverage still being verified":` and ${profileCoverage.dobUnknown} missing date${profileCoverage.dobUnknown===1?"":"s"} of birth`:""}.</p><p>Front Desk: when you are already interacting with those guests, close those gaps naturally. We are not interrogating people for data; we are improving the guest profile as part of normal hospitality.</p>{reputation&&<p>Guest voice: Hostelworld is currently at <strong>{reputation.hostelworld.rating}/{reputation.hostelworld.scale}</strong>. {reputation.reviews.connected?`${reputation.reviews.newCount??0} new review${reputation.reviews.newCount===1?" is":"s are"} in the live feed.`:"The live review feed is not connected yet, so I am not going to pretend we heard something new from guests overnight."}</p>}</>}
   </Section>

   {birthdayPrep.length>0&&<Section title="Guest Moments">
    {guestSource==="SNAPSHOT"&&<p><strong>The guest moments below come from the last confirmed guest snapshot, not a live Cloudbeds read.</strong> Verify the stay context before acting; the human observation remains the deciding truth.</p>}
    {birthdayPrep.map(guest=>{const name=firstName(guest.guestName),key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),context=guests?.birthdayPlanning?.[key],record=guestMoments[key];return <div className={styles.guestMoment} key={key}><p><strong>There is one guest I specifically want us to pay attention to today: {guest.guestName}.</strong> {dateOnly(guest.checkIn)===sharedDate?`${name} checks in today`:`${name} is already in house`} and the birthday is tomorrow.</p><p>{partyText(context,name)}</p><p>Front Desk, pay attention to the real context. Is {name} actually alone? Meeting friends here? Already connecting with other guests? Quiet and private, or immediately social? Activities and Bar, if you naturally interact later, do the same.</p>{(context?.travelParty==="PAIR"||context?.travelParty==="GROUP")&&<p>If {name} is with a group, speak discreetly with <strong>one appropriate person who knows {name}</strong>. Understand what would actually be enjoyed or disliked before involving everyone else.</p>}<p><strong>Do not promise anything.</strong> Understand the person first, then design the surprise around the person.</p><p>If a personalized poster fits, get a natural photo today <strong>with the guest&apos;s knowledge and permission</strong>. No candid image and no photo pulled from social media.</p>{record?.observations.length?<p>So far the team has added <strong>{record.observations.length} shared observation{record.observations.length===1?"":"s"}</strong>. Keep adding only what we genuinely learn.</p>:<p>We do not have a human observation recorded yet. That is the job today.</p>}{record?.decision?<p><strong>The recommendation is decided:</strong> {record.decision.recommendation}. Plan: {record.decision.plan}. Owner: {record.decision.owner}. Ready by {record.decision.readyBy}.</p>:<p>By this evening I want us to be able to answer: <strong>what kind of birthday would {name} actually enjoy?</strong> Then give me FACT, RECOMMENDATION, PLAN, OWNER and READY BY.</p>}</div>})}
   </Section>}

   <Section title="Programming today">
    {programming.length?programming.map(item=>{const standard=tools.standards.find(row=>row.id===item.activityStandardId&&row.status==="PUBLISHED");const workItems=standard?.activityDefinition?.departmentWork.filter(row=>["Activities","Bar","Front Desk","Marketing"].includes(row.department))??[];return <div className={styles.program} key={item.id}><p><strong>{Number(item.start.slice(0,2))>=17?"Tonight":"Today"} we have {item.title}</strong> · {item.start}–{item.end}{item.location?` · ${item.location}`:""}.</p>{standard?<p>This is a standard {item.type==="ACTIVITY"?"Activity":"Event"}, so we are not redesigning it today. Execute the approved <strong>{standard.title}</strong> standard.</p>:<p>There is no published standard attached to this item, so {item.owner} owns confirming the operating plan before it starts.</p>}{workItems.length>0&&<p>{workItems.map(row=><span className={styles.departmentLine} key={`${item.id}-${row.department}`}><strong>{row.department}:</strong> {row.task}</span>)}</p>}<p>If something in the standard cannot be executed, bring the exception and your recommendation, not just the problem.</p></div>}):<p>Nothing is currently published for today. If something is actually happening, we need to correct House Calendar now rather than run an activity the house does not know about.</p>}
   </Section>

   <Section title="Coverage">
    {houseLead?<p>Today&apos;s House Lead is <strong>{houseLead.person}</strong> · {houseLead.start}–{houseLead.end}.</p>:<p>I don&apos;t have a House Lead recorded. Before this brief ends, we need <strong>one name</strong> responsible for the house.</p>}
    {(["Front Desk","Cleaning","Activities","Bar","Night"] as const).map(fn=><p className={styles.coverageLine} key={fn}><strong>{fn}:</strong> {coverage(fn)}.</p>)}
    <p><strong>If there is any uncovered period or anything incorrect in House OS, say it now.</strong></p>
   </Section>

   <Section title="Known exceptions and risks">
    {!signals?<p>The Signals layer is still loading. Don&apos;t interpret a quiet screen as proof that nothing matters; use the known operating exceptions while House OS catches up.</p>:meaningfulSignals.length?<><p>House OS has {signals.counts.active} active Signal{signals.counts.active===1?"":"s"}. The ones worth saying out loud this morning are:</p>{meaningfulSignals.map(signal=><p key={signal.id}><strong>{signal.title}.</strong> {signal.summary}</p>)}</>:<p>I don&apos;t have a high-priority Signal that needs the room this morning. That means no interpreted pattern has crossed that threshold; it does not mean we stop paying attention.</p>}
    {meaningfulControls.length?meaningfulControls.map(item=><p key={item.id}><strong>{item.observation}</strong> Owner: {item.owner}. Due: {item.deadline}.</p>):<p>There is no critical, high-priority, or escalated control item worth reading aloud right now. Normal open work stays in the work queues.</p>}
    <p>I don&apos;t need the story unless something is preventing the outcome.</p>
   </Section>

   <Section title="Before we finish, commitments">
    {commitments.length?commitments.slice(0,7).map((item,index)=><p key={`${item.label}-${index}`}><strong>{item.label}</strong> — {item.owner}, by {item.by}.</p>):<p>We do not have explicit commitments yet. Before we finish, name the few things that must be true by the end of the shift and put an owner and a time against them.</p>}
    <p>If something changes during the day, update House OS. Don&apos;t wait for tomorrow&apos;s meeting to tell us today&apos;s reality changed.</p>
    <p className={styles.finalQuestion}><strong>Anything that makes today&apos;s plan impossible?</strong></p>
    <p>If not, that&apos;s the day. Thank you.</p>
   </Section>

   <details className={styles.evidence}><summary>Supporting evidence and source state</summary><div><p>Cloudbeds house: {today?"live":"connecting"} · turnover plan: {turnoverPlan?"live":"connecting"} · guest intelligence: {guestSourceLabel} · Signals: {signals?"live":"connecting"}.</p>{guestSource==="UNAVAILABLE"&&guestError&&<p>Guest Intelligence source error: {guestError}</p>}<p>Readiness: {queue?`${queue.counts.turnoverItems} turnover items · ${inspectionDue.length} inspection due · ${atRisk.length} at risk`:"connecting"}. Guest Moments use Cloudbeds as source context and human observations as verification.</p>{!loaded&&<p>House OS is still collecting today&apos;s sources.</p>}<p><Link href="/operations/overview">Return to House Overview →</Link></p></div></details>
  </div>
 </article>;

 if(mode==="modal")return <div className={styles.backdrop} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose?.();}}>{body}</div>;
 return <div className={styles.pageWrap}>{body}</div>;
}
