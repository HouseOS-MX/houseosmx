"use client";
import {scheduleTimeLabel} from "@/domain/schedule-roster";

import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {guestMomentKey,type GuestMomentRecord} from "@/domain/guest-moments";
import type {PublishedDailyHouseBrief} from "@/server/published-daily-house-brief";
import styles from "./DailyBriefNarrative.module.css";
import {tomorrowBirthdayObservationAssignment} from "@/domain/daily-brief-birthday-assignment";

type PartyContext={partySize:number|null;travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN"};
type BirthdayBriefGuest={reservationID:string;guestID:string|null;guestName:string;checkIn:string|null;checkOut:string|null;birthdayDate:string|null;birthdayInDays:number|null};

const dateOnly=(value:string|null|undefined)=>value?.slice(0,10)||null;
const firstName=(value:string)=>value.trim().split(/\s+/)[0]||value;
const fmtDate=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",month:"long",day:"numeric",year:"numeric"}).format(new Date(`${date}T12:00:00-06:00`));
const fmtPublished=(value:string)=>{try{return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}).format(new Date(value));}catch{return"07:00";}};
const addDays=(date:string,days:number)=>{const value=new Date(`${date}T00:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};

function Section({title,children}:{title:string;children:React.ReactNode}){return <section className={styles.section}><div className={styles.sectionTitle}>{title}</div><div className={styles.sectionBody}>{children}</div></section>;}

function partyText(context:PartyContext|undefined,name:string){
 if(context?.travelParty==="SOLO")return `Cloudbeds currently shows ${name}’s reservation as solo. That tells us how ${name} booked; it does not necessarily tell us how ${name} is traveling or what kind of birthday ${name} would enjoy.`;
 if(context?.travelParty==="PAIR")return `Cloudbeds currently shows ${name} on a two-person reservation. That gives us useful context, but it does not tell us the real social dynamic. We still need to understand who ${name} is with and what kind of birthday ${name} would enjoy.`;
 if(context?.travelParty==="GROUP")return `Cloudbeds currently shows ${name} on a group reservation${context.partySize?` of ${context.partySize}`:""}. Use that as context, then discreetly learn the real group dynamic from one appropriate person who knows ${name}.`;
 return `Cloudbeds did not give us reliable reservation-party context for ${name} in the 07:00 brief. Use normal hospitality to understand the real situation before deciding anything.`;
}

function observationText(record:GuestMomentRecord){
 return record.observations.map(row=>({id:row.id,label:`${row.sourceFunction}: ${row.note||`${row.actualContext.replaceAll("_"," ").toLowerCase()} · ${row.socialContext.toLowerCase()}`}`}));
}

export function DailyBriefNarrative({mode="page",onClose}:{mode?:"page"|"modal";onClose?:()=>void}){
 const {state}=useHouseRuntime();
 const [brief,setBrief]=useState<PublishedDailyHouseBrief|null>(null);
 const [loaded,setLoaded]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const date=state.operatingDate;

 useEffect(()=>{
  let active=true;
  setLoaded(false);setError(null);
  fetch(`/api/operations/daily-brief/published?date=${encodeURIComponent(date)}`,{cache:"no-store"})
   .then(async response=>{const body=await response.json() as {ok?:boolean;brief?:PublishedDailyHouseBrief|null;error?:string};if(!response.ok||body.ok!==true)throw new Error(body.error||"Daily Brief unavailable.");return body.brief??null;})
   .then(value=>{if(active)setBrief(value);})
   .catch(reason=>{if(active){setBrief(null);setError(reason instanceof Error?reason.message:"Daily Brief unavailable.");}})
   .finally(()=>{if(active)setLoaded(true);});
  return()=>{active=false};
 },[date]);

 const data=brief?.data;
 const today=data?.today??null;
 const turnover=data?.turnover??null;
 const guests=data?.guests??null;
 const programming=data?.programming??[];
 const roster=data?.coverage??[];
 const exceptions=data?.exceptions??[];
 const guestMoments=data?.guestMoments??{};
 const birthdayMoments=useMemo(()=>{
  if(!brief)return[] as BirthdayBriefGuest[];
  const nextDate=addDays(brief.date,1);
  const map=new Map<string,BirthdayBriefGuest>();
  for(const guest of brief.data.guests?.upcomingBirthdays??[]){
   if(guest.birthdayInDays!==0&&guest.birthdayInDays!==1)continue;
   const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut);
   if(checkIn&&checkIn>brief.date)continue;
   if(checkOut&&checkOut<brief.date)continue;
   map.set(guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),guest);
  }
  for(const record of Object.values(brief.data.guestMoments)){
   if(record.kind!=="BIRTHDAY")continue;
   const birthdayDate=dateOnly(record.birthdayDate);
   if(birthdayDate!==brief.date&&birthdayDate!==nextDate)continue;
   const key=guestMomentKey(record.reservationID,record.guestID,record.guestName);
   if(map.has(key))continue;
   map.set(key,{reservationID:record.reservationID,guestID:record.guestID,guestName:record.guestName,checkIn:null,checkOut:null,birthdayDate,birthdayInDays:birthdayDate===brief.date?0:1});
  }
  return[...map.values()].sort((a,b)=>(a.birthdayInDays??9)-(b.birthdayInDays??9)||a.guestName.localeCompare(b.guestName));
 },[brief]);
 const returningGuests=guests?.returningGuests??[];
 const returningGuestsStatus=guests?.returningGuestsStatus??"UNAVAILABLE";
 const returningGuestNames=returningGuests.slice(0,5).map(row=>row.guestName).join(", ");
 const nationalityCount=guests?.nationalities.countries.length??0;
 const houseMakeup=guests?.guestCountriesRepresented;
 const nationalityUnknown=guests?.guestDataCoverage.nationalityUnresolved??guests?.nationalities.unknownGuests??null;
 const residenceCountryUnknown=guests?.guestDataCoverage.residenceCountryUnknown??null;
 const dobUnknown=guests?.guestDataCoverage.dobUnknown??null;
 const coverageFunctions=["Front Desk","Cleaning","Activities","Bar","Night"] as const;
 const houseLead=roster.find(item=>item.function==="Management"||/house lead|manager on duty|house manager|\bmod\b/i.test(item.position));
 const rowsFor=(fn:string)=>roster.filter(item=>item.function===fn);
 const coverageText=(fn:string)=>rowsFor(fn).map(item=>`${item.person} · ${scheduleTimeLabel(item)}`).join(" / ");
 const missingCoverage=coverageFunctions.filter(fn=>rowsFor(fn).length===0);
 const commitments:Array<{label:string;owner:string;by:string}>=[];
 for(const guest of birthdayMoments){
  const key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),record=guestMoments[key],name=firstName(guest.guestName);
  if(guest.birthdayInDays===0){
   if(record?.decision)commitments.push({label:`${name} birthday plan executed`,owner:record.decision.owner,by:record.decision.readyBy});
   else commitments.push({label:`${name} birthday plan decided`,owner:"House Lead + Front Desk",by:"before this brief ends"});
  }else if(record?.decision)commitments.push({label:`${name} birthday plan`,owner:record.decision.owner,by:record.decision.readyBy});
  else commitments.push(tomorrowBirthdayObservationAssignment(guest.guestName));
 }
 for(const item of programming)commitments.push({label:`${item.title} ready`,owner:item.owner,by:item.start});
 for(const item of exceptions.filter(item=>item.kind==="CONTROL").slice(0,2))commitments.push({label:item.title,owner:item.owner||"House Lead",by:item.deadline||"today"});

 const body=<article className={`${styles.sheet} ${mode==="modal"?styles.modalSheet:""}`}>
  <header className={styles.header}><div><div className={styles.eyebrow}>HOUSE OS · MORNING BRIEF · 07:00</div><h1>{fmtDate(date)}</h1><div className={styles.meta}>Apapacho · one shared brief</div></div>{mode==="modal"&&<button type="button" className={styles.close} onClick={onClose} aria-label="Close Daily Brief">×</button>}</header>
  <div className={styles.content}>
   {!loaded?<div className={styles.intro}><p><strong>Opening the published 07:00 brief…</strong></p></div>:!brief?<div className={styles.intro}><p><strong>Today’s 07:00 brief has not been published yet.</strong></p><p>{error||"The morning brief becomes one shared record at 07:00 Mexico City. Until then, use the live House Overview."}</p></div>:<>
    <div className={styles.intro}><p><strong>Good morning. Quick house brief for today.</strong></p><p>The objective is simple: everyone leaves knowing what kind of day we have, what needs attention, and what they own.</p></div>

    <Section title="First, the house.">
     {today?<>
      <p>We have <strong>{today.counts.inHouseGuests} guests in house</strong>. Today we have <strong>{today.counts.arrivalUnits} scheduled arrivals</strong> and <strong>{today.counts.departureUnits} scheduled departures</strong>, and Housekeeping has <strong>{turnover?.plannedUnits??today.counts.departureUnits} planned turnovers</strong>. Of today’s planned departures, <strong>{turnover?.pendingDepartureUnits??today.counts.pendingDepartureUnits} are still in house</strong>, <strong>{turnover?.releasedUnits??0} have been released to cleaning</strong>{turnover?`, and ${turnover.extendedUnits} ${turnover.extendedUnits===1?"has":"have"} extended`:""}.</p>
      <p>Cleaning: please plan against the full expected turnover load, not only today’s departures that have already released. Separately, <strong>{today.counts.vacantDirtyUnits} vacant-dirty bed{today.counts.vacantDirtyUnits===1?" is":"s are"} already available to work</strong>. As the remaining guests depart, House OS will release those beds into the cleaning queue.</p>
      <p>If anything is likely to prevent a bed from being ready, I want that raised before it becomes late, not after.</p>
     </>:<p>The 07:00 brief did not have a reliable house count. Front Desk, confirm arrivals and departures; Cleaning, work from the physical beds already released until the house count is confirmed.</p>}
    </Section>

    <Section title="Guest intelligence.">
     {guests?<>
      <p><strong>What should we know about the humans in the house today?</strong> Guest Intelligence exists to turn what House OS knows into better hospitality, not to collect data for its own sake.</p>
      {returningGuests.length>0?<p><strong>People to know:</strong> House OS has positively identified <strong>{returningGuests.length} returning guest{returningGuests.length===1?"":"s"}</strong> in today’s guest picture: {returningGuestNames}{returningGuests.length>5?` and ${returningGuests.length-5} more`:""}.{returningGuestsStatus==="PARTIAL"?" History coverage is partial, so this is not necessarily the complete returning-guest list.":""}</p>:<p><strong>People to know:</strong> no returning guest has been positively identified in the published morning picture{returningGuestsStatus==="PARTIAL"?"; history coverage is partial, so this should not be read as proof that there are none":""}.</p>}
      {birthdayMoments.length>0?<p><strong>Guest moments:</strong> {birthdayMoments.length} birthday-related moment{birthdayMoments.length===1?"":"s"} need observation, a decision or execution today. The specific human context is called out below.</p>:<p><strong>Guest moments:</strong> no birthday observation or execution task is due today or tomorrow.</p>}
      {houseMakeup?<p><strong>House makeup:</strong> {houseMakeup.representedGuests} of {houseMakeup.totalGuests} guests have country context across <strong>{houseMakeup.uniqueCountries} countr{houseMakeup.uniqueCountries===1?"y":"ies"}</strong>. This social view uses explicit nationality first and residence country only as fallback.</p>:<p><strong>Nationality data quality:</strong> we have {nationalityCount} explicit nationalities represented in the house. Residence country remains a separate profile fact.</p>}
      {(nationalityUnknown!==null||residenceCountryUnknown!==null||dobUnknown!==null)&&<p><strong>Profile gaps:</strong>{nationalityUnknown!==null?` ${nationalityUnknown} guest nationalit${nationalityUnknown===1?"y is":"ies are"} unresolved`:""}{residenceCountryUnknown!==null?`; ${residenceCountryUnknown} residence countr${residenceCountryUnknown===1?"y is":"ies are"} unknown`:""}{dobUnknown!==null?`; ${dobUnknown} date${dobUnknown===1?"":"s"} of birth are still missing`:""}.</p>}
      <p><strong>Action for Front Desk:</strong> when you are already interacting with guests, close useful information gaps naturally and record anything that helps us understand the person better — returning-guest context, group dynamics, preferences, or a meaningful observation. We are not interrogating people for data.</p>
     </>:<><p><strong>What should we know about the humans in the house today?</strong></p><p>The 07:00 brief did not have a reliable guest-intelligence picture. Front Desk, use normal hospitality and record anything meaningful you learn about returning guests, birthdays, group dynamics or guest context.</p></>}
    </Section>

    {birthdayMoments.length>0&&<Section title="Guest moments.">
     {birthdayMoments.map(guest=>{const name=firstName(guest.guestName),key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),context=guests?.birthdayPlanning?.[key] as PartyContext|undefined,record=guestMoments[key],observations=record?observationText(record):[];return <div className={styles.guestMoment} key={key}>
      {guest.birthdayInDays===0?<>
       <p><strong>Today is {guest.guestName}’s birthday.</strong></p>
       {observations.length>0?<><p>Yesterday the team recorded <strong>{observations.length} observation{observations.length===1?"":"s"}</strong> to understand what would actually fit {name}.</p>{observations.map(row=><p key={row.id}>{row.label}</p>)}</>:<p>We reached the birthday without a human observation recorded. Do not compensate for that by guessing what {name} wants.</p>}
       {record?.decision?<>
        <p><strong>The observation phase is over. Today we execute the plan the team agreed.</strong></p>
        <p><strong>FACT:</strong> {record.decision.fact}</p>
        <p><strong>RECOMMENDATION:</strong> {record.decision.recommendation}</p>
        <p><strong>PLAN:</strong> {record.decision.plan}</p>
        <p><strong>OWNER:</strong> {record.decision.owner}</p>
        <p><strong>READY BY:</strong> {record.decision.readyBy}</p>
        {record.decision.work.length>0&&<p>{record.decision.work.map(row=><span className={styles.departmentLine} key={`${key}-${row.function}`}><strong>{row.function}:</strong> {row.outcome} · {row.owner}</span>)}</p>}
        <p>House Lead: verify readiness before the agreed celebration time. If any piece is not going to be ready, raise the exception early enough to recover it.</p>
       </>:<>
        <p><strong>We have not recorded an approved birthday plan.</strong> House OS should not invent a surprise and present it as a decision.</p>
        <p>House Lead and Front Desk: use the observations we do have, decide what fits {name}, assign the work, and confirm the ready-by time <strong>before this brief ends</strong>.</p>
       </>}
      </>:<>
       <p><strong>There is one guest I specifically want us to pay attention to today: {guest.guestName}.</strong></p>
       <p>{dateOnly(guest.checkIn)===brief.date?`${name} checks in today`:`${name} is already in the house`} and the birthday is tomorrow.</p>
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
       {observations.length?<><p>At 07:00 the team had already recorded <strong>{observations.length} human observation{observations.length===1?"":"s"}</strong>.</p>{observations.map(row=><p key={row.id}>{row.label}</p>)}</>:<p>We do not have a human observation recorded yet.</p>}
       {record?.decision?<p>Owner for {name}’s birthday preparation: <strong>{record.decision.owner}</strong>.</p>:<p>Owner for {name}’s birthday observation: <strong>Front Desk</strong>. Recommendation due <strong>this evening</strong>.</p>}
       {record?.decision?<><p>The recommendation has already been decided: <strong>{record.decision.recommendation}</strong></p><p><strong>FACT:</strong> {record.decision.fact}</p><p><strong>RECOMMENDATION:</strong> {record.decision.recommendation}</p><p><strong>PLAN:</strong> {record.decision.plan}</p><p><strong>OWNER:</strong> {record.decision.owner}</p><p><strong>READY BY:</strong> {record.decision.readyBy}</p></>:<><p>I want a recommendation by <strong>this evening</strong>:</p><p><strong>FACT:</strong> what we observed.<br/><strong>RECOMMENDATION:</strong> what celebration fits the guest.<br/><strong>PLAN:</strong> what we need tonight.<br/><strong>OWNER:</strong> who is doing each piece.<br/><strong>READY BY:</strong> tomorrow before the agreed time.</p></>}
      </>}
     </div>})}
    </Section>}

    <Section title="Programming today.">
     {programming.length?programming.map(item=><div className={styles.program} key={item.id}>
      <p><strong>{Number(item.start.slice(0,2))>=17?"Tonight":"Today"} we have {item.title}</strong>{item.location?` at ${item.location}`:""}.</p>
      {item.standardTitle?<p>This is a standard Activity, so we are not redesigning it today. We execute the approved <strong>{item.standardTitle}</strong> standard.</p>:<p>There is no approved standard attached yet. <strong>{item.owner}</strong> owns confirming the operating plan before it starts.</p>}
      {item.departmentWork.length>0&&<p>{item.departmentWork.map(row=><span className={styles.departmentLine} key={`${item.id}-${row.department}-${row.task}`}><strong>{row.department}:</strong> {row.task}</span>)}</p>}
      <p>If something in the standard cannot be executed, bring me the exception and your recommendation, not just the problem.</p>
     </div>):<p>I do not have an activity published for today. If something is actually happening, say it now and put it into House OS before we finish. Front Desk, Activities and Bar should leave this brief working from the same plan.</p>}
    </Section>

    <Section title="Coverage.">
     {roster.length?<>
      {houseLead?<p>Today’s House Lead is <strong>{houseLead.person}</strong> · {houseLead.start}–{houseLead.end}.</p>:<p><strong>We still need today’s House Lead.</strong> Name one person before this brief ends.</p>}
      {coverageFunctions.filter(fn=>rowsFor(fn).length>0).map(fn=><p className={styles.coverageLine} key={fn}><strong>{fn}:</strong> {coverageText(fn)}.</p>)}
      {missingCoverage.length>0&&<p><strong>Coverage still to confirm:</strong> {missingCoverage.join(", ")}.</p>}
      <p>If there is any uncovered period or anything incorrect in House OS, say it now.</p>
     </>:<><p>Today’s coverage has not been published.</p><p>Before we finish, I need one House Lead and the actual coverage for Front Desk, Cleaning, Activities, Bar and Night.</p><p>If there is any uncovered period or anything incorrect in House OS, say it now.</p></>}
    </Section>

    <Section title="Known exceptions and risks.">
     {exceptions.length?<>
      <p>We currently have <strong>{exceptions.length} item{exceptions.length===1?"":"s"} requiring attention</strong>.</p>
      {exceptions.map(item=><p key={`${item.kind}-${item.id}`}><strong>{item.title}.</strong>{item.summary?` ${item.summary}`:""}{item.owner?` Owner: ${item.owner}.`:""}{item.deadline?` Expected outcome due: ${item.deadline}.`:""}</p>)}
      <p>I do not need the story unless something is preventing the outcome.</p>
     </>:<p>There is nothing significant I need to read out here this morning. Normal open work stays with its owner.</p>}
    </Section>

    <Section title="Before we finish, commitments.">
     {commitments.length?commitments.slice(0,7).map((item,index)=><p key={`${item.label}-${index}`}><strong>{item.label}</strong> — {item.owner}, by {item.by}.</p>):<p>Before we finish, name the few things that must be true by the end of the shift and put one owner and one time against each.</p>}
     <p>If something changes during the day, update House OS. Do not wait for tomorrow’s meeting to tell us today’s reality changed.</p>
     <p className={styles.finalQuestion}><strong>Anything that makes today’s plan impossible?</strong></p>
     <p>If not, that is the day. Thank you.</p>
    </Section>

    <details className={styles.evidence}><summary>Brief record</summary><div><p>Published Daily Brief · 07:00 Mexico City · shared unchanged with every House OS user.</p><p>Published at {fmtPublished(brief.generatedAt)}. Later changes in the house do not rewrite this morning record.</p></div></details>
   </>}
  </div>
 </article>;

 if(mode==="modal")return <div className={styles.backdrop} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose?.();}}>{body}</div>;
 return <div className={styles.pageWrap}>{body}</div>;
}
