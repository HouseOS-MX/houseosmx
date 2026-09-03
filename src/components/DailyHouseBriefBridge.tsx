"use client";

import {useEffect,useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";

const MEXICO_TZ="America/Mexico_City";
const BRIEF_REFRESH_MS=5*60_000;

type TodayResponse={
 ok:true;date:string;counts:{arrivals:number;departures:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseReservations:number;inHouseGuests:number;occupancyPct:number};
};
type TurnoverPlan={ok:true;date:string;scheduledUnits:number;plannedUnits:number;releasedUnits:number;pendingDepartureUnits:number;extendedUnits:number};
type BirthdayGuest={reservationID:string;guestID:string|null;guestName:string;checkIn:string|null;checkOut:string|null;birthdayDate:string|null;birthdayInDays:number|null};
type BirthdayCompanion={guestName:string;contactAvailable:boolean};
type BirthdayPlanning={reservationID:string;partySize:number|null;travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";companionCount:number|null;companions:BirthdayCompanion[]};
type GuestIntel={
 ok:true;date:string;birthdayHorizonDays:number;upcomingBirthdays:BirthdayGuest[];birthdayPlanning?:Record<string,BirthdayPlanning>;
 nationalities:{countries:{code:string|null;name:string;count:number}[];representedGuests:number;unknownGuests:number;totalGuests:number};
 guestDataCoverage?:{expectedGuests:number;dobKnown:number;dobUnknown:number|null;dobCoverageStatus:"AVAILABLE"|"UNAVAILABLE"};
};

type LoadState={today:TodayResponse|null;turnover:TurnoverPlan|null;guests:GuestIntel|null};
type BriefSnapshot={version:1;date:string;generatedAt:string;refreshedAt:string;data:LoadState};

const blank:LoadState={today:null,turnover:null,guests:null};
const hasData=(value:LoadState)=>Boolean(value.today||value.turnover||value.guests);
const birthdayKey=(guest:BirthdayGuest)=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;
const dateOnly=(value:string|null|undefined)=>value?.slice(0,10)||null;
const fmtDate=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:MEXICO_TZ,weekday:"long",month:"long",day:"numeric",year:"numeric"}).format(new Date(`${date}T12:00:00-06:00`));
const lower=(value:string)=>value.trim().toLowerCase();

function compactGuest(body:GuestIntel):GuestIntel{
 return{ok:true,date:body.date,birthdayHorizonDays:body.birthdayHorizonDays,upcomingBirthdays:body.upcomingBirthdays||[],birthdayPlanning:body.birthdayPlanning,nationalities:body.nationalities,guestDataCoverage:body.guestDataCoverage};
}

async function readSnapshot(date:string):Promise<BriefSnapshot|null>{
 const response=await fetch(`/api/operations/daily-brief?date=${encodeURIComponent(date)}`,{cache:"no-store"});
 if(!response.ok)return null;
 const body=await response.json() as {ok?:boolean;snapshot?:BriefSnapshot|null};
 return body.ok&&body.snapshot?.date===date?body.snapshot:null;
}

async function refreshSources(base:LoadState):Promise<LoadState>{
 const results=await Promise.allSettled([
  fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async r=>{const body=await r.json();if(!r.ok||!body.ok)throw new Error("today");return body as TodayResponse;}),
  fetch("/api/integrations/cloudbeds/turnover-plan",{cache:"no-store"}).then(async r=>{const body=await r.json();if(!r.ok||!body.ok)throw new Error("turnover");return body as TurnoverPlan;}),
  fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(async r=>{const body=await r.json();if(!r.ok||!body.ok)throw new Error("guests");return compactGuest(body as GuestIntel);}),
 ]);
 return{
  today:results[0].status==="fulfilled"?results[0].value:base.today,
  turnover:results[1].status==="fulfilled"?results[1].value:base.turnover,
  guests:results[2].status==="fulfilled"?results[2].value:base.guests,
 };
}

async function persistSnapshot(date:string,data:LoadState){
 const response=await fetch("/api/operations/daily-brief",{method:"PUT",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({date,data})});
 if(!response.ok)return null;
 const body=await response.json() as {ok?:boolean;snapshot?:BriefSnapshot};
 return body.ok&&body.snapshot?body.snapshot:null;
}

function findDateCell(){
 const labels=Array.from(document.querySelectorAll<HTMLElement>("span"));
 const label=labels.find(node=>lower(node.textContent||"")==="date");
 return label?.parentElement instanceof HTMLElement?label.parentElement:null;
}

function partySentence(guest:BirthdayGuest,planning:BirthdayPlanning|undefined){
 const party=planning?.travelParty??"UNKNOWN";
 if(party==="SOLO")return "Cloudbeds currently shows the reservation as solo.";
 if(party==="PAIR")return `Cloudbeds currently shows a pair reservation${planning?.companionCount?` with ${planning.companionCount} companion`:""}.`;
 if(party==="GROUP")return `Cloudbeds currently shows a group reservation${planning?.partySize?` of ${planning.partySize}`:""}.`;
 return "Cloudbeds does not yet give us a reliable travel-party classification for this reservation.";
}

function arrivalSentence(guest:BirthdayGuest,date:string){
 const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut);
 if(checkIn===date)return `${guest.guestName} checks in today`;
 if(checkIn&&checkIn<date&&(!checkOut||checkOut>=date))return `${guest.guestName} is already in house`;
 if(checkIn&&checkIn>date)return `${guest.guestName} arrives on ${checkIn}`;
 return `${guest.guestName} is connected to an active/upcoming stay`;
}

function Section({title,children}:{title:string;children:React.ReactNode}){
 return <section style={{padding:"18px 0",borderTop:"1px solid var(--line,#d2cdc4)"}}><div style={{font:"700 9px var(--mono)",letterSpacing:".1em",textTransform:"uppercase",marginBottom:10,opacity:.58}}>{title}</div><div style={{fontSize:14,lineHeight:1.65}}>{children}</div></section>;
}

function DailyBriefDialog({date,data,loading,error,onClose}:{date:string;data:LoadState;loading:boolean;error:string|null;onClose:()=>void}){
 const {state}=useHouseRuntime();
 const {state:tools}=useToolsRuntime();
 const assignments=useMemo(()=>tools.scheduleAssignments.filter(row=>row.date===date&&row.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start)),[tools.scheduleAssignments,date]);
 const programming=useMemo(()=>tools.calendarEvents.filter(row=>row.date===date&&row.status==="PUBLISHED"&&(row.type==="ACTIVITY"||row.type==="EVENT")).sort((a,b)=>a.start.localeCompare(b.start)),[tools.calendarEvents,date]);
 const meaningfulExceptions=useMemo(()=>state.exceptions.filter(row=>row.status!=="RESOLVED"&&(row.severity==="HIGH"||row.severity==="CRITICAL")),[state.exceptions]);
 const maintenance=useMemo(()=>tools.maintenanceTickets.filter(row=>!["VERIFIED","CLOSED"].includes(row.status)&&(row.severity==="CRITICAL"||row.severity==="URGENT")),[tools.maintenanceTickets]);
 const guestRisks=useMemo(()=>state.guestCases.filter(row=>row.status!=="RESOLVED"&&(row.severity==="high"||row.severity==="critical")),[state.guestCases]);
 const totalRisks=meaningfulExceptions.length+maintenance.length+guestRisks.length;
 const houseLead=assignments.find(row=>/house lead|manager on duty|house manager|\bmod\b/i.test(row.position))||assignments.find(row=>row.function==="Management");
 const fdLead=assignments.find(row=>row.function==="Front Desk"&&/lead|manager/i.test(row.position));
 const birthdayOwner=fdLead?.person||"ASSIGN DURING BRIEF";
 const byFunction=(fn:string)=>{const rows=assignments.filter(row=>row.function===fn);return rows.length?rows.map(row=>`${row.person} ${row.start}–${row.end}`).join(" · "):"Not assigned";};
 const tomorrowBirthdays=(data.guests?.upcomingBirthdays??[]).filter(row=>row.birthdayInDays===1);
 const unknownCountries=data.guests?.nationalities.unknownGuests;
 const dobMissing=data.guests?.guestDataCoverage?.dobUnknown;
 const countryCount=data.guests?.nationalities.countries.length;
 const today=data.today;
 const turnover=data.turnover;
 const allRiskRows=[
  ...meaningfulExceptions.map(row=>({title:row.title,owner:row.owner,outcome:row.outcome,due:row.deadline})),
  ...maintenance.map(row=>({title:row.title,owner:row.assignedPersonName||row.owner,outcome:row.requiredOutcome||`${row.title} corrected and verified`,due:row.assignmentDue||row.due})),
  ...guestRisks.map(row=>({title:`${row.category} · ${row.guest}`,owner:row.opsOwner,outcome:row.immediateAction||"Guest outcome stabilized and operational issue resolved",due:row.followUpDue||"Today"})),
 ];

 return createPortal(<div role="presentation" onMouseDown={event=>{if(event.currentTarget===event.target)onClose()}} style={{position:"fixed",inset:0,zIndex:12000,background:"rgba(20,20,17,.48)",display:"grid",placeItems:"center",padding:14}}>
  <article role="dialog" aria-modal="true" aria-labelledby="daily-house-brief-title" style={{width:"min(920px,100%)",maxHeight:"90vh",overflow:"auto",background:"var(--paper,#f7f4ee)",color:"var(--ink,#191915)",border:"1px solid var(--line,#c8c3b9)",borderRadius:18,boxShadow:"0 24px 80px rgba(0,0,0,.22)"}}>
   <header style={{position:"sticky",top:0,zIndex:2,background:"var(--paper,#f7f4ee)",padding:"18px 20px 15px",borderBottom:"1px solid var(--line,#c8c3b9)",display:"flex",justifyContent:"space-between",gap:18,alignItems:"flex-start"}}>
    <div><div style={{font:"700 8px var(--mono)",letterSpacing:".12em",textTransform:"uppercase",opacity:.55}}>HOUSE OS · MANAGER MORNING BRIEF</div><h2 id="daily-house-brief-title" style={{fontSize:28,lineHeight:1.05,letterSpacing:"-.035em",margin:"5px 0 4px"}}>{fmtDate(date)}</h2><div style={{font:"8px var(--mono)",textTransform:"uppercase",opacity:.55}}>Saved operating brief + live House OS context · operating date {date}</div></div>
    <button type="button" onClick={onClose} aria-label="Close Daily House Brief" style={{border:"1px solid var(--line,#c8c3b9)",background:"transparent",borderRadius:999,width:38,height:38,fontSize:18,cursor:"pointer",color:"inherit",flex:"0 0 auto"}}>×</button>
   </header>
   <div style={{padding:"2px 20px 24px"}}>
    {loading?<div style={{padding:"32px 0",font:"10px var(--mono)",textTransform:"uppercase"}}>Generating today’s Daily Brief for the first time…</div>:error?<div style={{padding:"24px 0",color:"var(--red,#b83a32)",fontSize:12}}>{error}</div>:<>
     <div style={{padding:"22px 0 18px",fontSize:15,lineHeight:1.7}}><p style={{margin:"0 0 12px"}}><strong>Good morning. Quick house brief for today.</strong></p><p style={{margin:0}}>The objective is simple: everyone leaves knowing <strong>what kind of day we have, what needs attention, and what they own.</strong></p></div>

     <Section title="First, the house">
      <p>We have <strong>{today?.counts.inHouseGuests??"—"} guests in house</strong>. Today we have <strong>{today?.counts.arrivals??"—"} scheduled arrivals</strong> and <strong>{today?.counts.departures??"—"} scheduled departures</strong>, and Housekeeping has <strong>{turnover?.plannedUnits??"—"} planned turnovers</strong>. Of those, <strong>{turnover?.pendingDepartureUnits??"—"} beds are still in house</strong>, <strong>{turnover?.releasedUnits??"—"} have been released to Cleaning</strong>, and <strong>{turnover?.extendedUnits??"—"} have extended</strong>.</p>
      <p>Cleaning: please plan against the <strong>full expected turnover load</strong>, not only the rooms already released. As guests depart, House OS will release those beds into the cleaning queue.</p>
      <p>If anything is likely to prevent a bed from being ready, I want that raised <strong>before it becomes late, not after.</strong></p>
     </Section>

     <Section title="Guest intelligence">
      <p>We have <strong>{countryCount??"—"} nationalities/countries represented</strong> in the house, with <strong>{unknownCountries??"—"} guest profiles still missing country information</strong> and <strong>{dobMissing??"—"} missing dates of birth</strong>.</p>
      <p>Front Desk: when you are already interacting with those guests, please close those information gaps naturally. We are not interrogating people for data; we are improving the guest profile as part of normal hospitality.</p>
      {tomorrowBirthdays.length?tomorrowBirthdays.map(guest=>{const planning=data.guests?.birthdayPlanning?.[birthdayKey(guest)];return <div key={birthdayKey(guest)} style={{margin:"18px 0 0",padding:"14px 15px",borderLeft:"3px solid var(--red,#b83a32)",background:"rgba(184,58,50,.045)"}}>
       <p style={{marginTop:0}}>There is one guest I specifically want us to pay attention to today: <strong>{guest.guestName}</strong>.</p>
       <p><strong>{arrivalSentence(guest,date)} and their birthday is tomorrow.</strong></p>
       <p>{partySentence(guest,planning)} That tells us how the booking is structured; it does <strong>not necessarily tell us how the guest is actually traveling, who they connect with in the house, or what kind of experience they would enjoy.</strong></p>
       <p><strong>So today we have an observation task.</strong></p>
       <p>Front Desk, when {guest.guestName.split(" ")[0]} arrives or when you interact with them, pay attention to the context. Did they actually arrive alone? Are they meeting friends here? Do they already know other guests? Are they quiet and private, or do they immediately engage with people?</p>
       <p>Activities and Bar: if you interact with them later, do the same.</p>
       <p>By this evening I want us to be able to answer: <strong>What kind of birthday would {guest.guestName.split(" ")[0]} actually enjoy?</strong></p>
       <p>Quiet recognition? A drink and a small cake? A social celebration? Piñata? A poster? Getting other guests involved?</p>
       <p>Do not promise anything. The point is to <strong>understand first and design the surprise around the person</strong>, not around our assumption of what birthdays should look like.</p>
       <p>If we decide a personalized poster would be good, find a natural way to get a photo <strong>with the guest’s permission</strong> today. Do not take or use a candid picture without them knowing.</p>
       <p><strong>Owner for birthday preparation: {birthdayOwner}.</strong></p>
       <p style={{marginBottom:0}}>I want a recommendation by <strong>TIME TO BE SET IN THIS BRIEF</strong>:<br/><strong>FACT:</strong> what we observed.<br/><strong>RECOMMENDATION:</strong> what celebration fits the guest.<br/><strong>PLAN:</strong> what we need tonight.<br/><strong>OWNER:</strong> who is doing each piece.<br/><strong>READY BY:</strong> tomorrow before the agreed celebration time.</p>
      </div>}):<p><strong>No birthday preparation observation is currently due for tomorrow.</strong> The birthday engine continues scanning the next {data.guests?.birthdayHorizonDays??7} days.</p>}
     </Section>

     <Section title="Programming today">
      {programming.length?programming.map(item=>{const standard=item.activityStandardId?tools.standards.find(row=>row.id===item.activityStandardId):undefined;const place=item.location?` at ${item.location}`:"";return <div key={item.id} style={{marginBottom:18}}>
       <p><strong>{Number(item.start.slice(0,2))>=17?"Tonight":"Today"} we have {item.title}{place} · {item.start}–{item.end}.</strong></p>
       {item.type==="ACTIVITY"?<><p>This is a <strong>standard Activity{standard?` · ${standard.title} v${standard.version}`:""}</strong>, so we are not redesigning it today. We execute the approved Activity Standard.</p><p>Activities: confirm host and setup. Bar: confirm anything required by the standard. Front Desk: make sure arriving and in-house guests know it is happening. Marketing: confirm whatever the published standard requires is live.</p><p>If something in the {item.title} standard cannot be executed, bring me the <strong>exception and your recommendation</strong>, not just the problem.</p></>:<><p>This is an <strong>Event</strong>. Execute the published plan for this specific date, including its departmental requirements and readiness checks.</p><p>If the plan cannot be executed as published, raise the exception with a recommendation before it becomes a guest-facing failure.</p></>}
       <p><strong>Owner: {item.owner||"Not assigned"}.</strong></p>
      </div>}):<p><strong>No Activity or Event is currently published for today.</strong> If that is incorrect, House Calendar must be corrected before the brief ends.</p>}
     </Section>

     <Section title="Coverage">
      <p>Today’s House Lead is <strong>{houseLead?.person||"NOT ASSIGNED"}</strong>.</p>
      <p><strong>Front Desk:</strong> {byFunction("Front Desk")}<br/><strong>Cleaning:</strong> {byFunction("Cleaning")}<br/><strong>Activities:</strong> {byFunction("Activities")}<br/><strong>Bar:</strong> {byFunction("Bar")}<br/><strong>Night:</strong> {byFunction("Night")}</p>
      <p>If there is any uncovered period or anything incorrect in House OS, <strong>say it now.</strong></p>
     </Section>

     <Section title="Known exceptions and risks">
      <p>We currently have <strong>{totalRisks} meaningful item{totalRisks===1?"":"s"} requiring attention</strong>.</p>
      {allRiskRows.length?allRiskRows.slice(0,6).map((row,index)=><p key={`${row.title}-${index}`}><strong>{row.title}</strong> — Owner: {row.owner||"Not assigned"}. Outcome: {row.outcome}. Due: {row.due||"Not set"}.</p>):<p>No high/critical operating exception, urgent/critical maintenance item, or high/critical guest case is currently open.</p>}
      {allRiskRows.length>6&&<p>+ {allRiskRows.length-6} additional meaningful item{allRiskRows.length-6===1?"":"s"} in House OS.</p>}
      <p><strong>I don’t need the story unless something is preventing the outcome.</strong></p>
     </Section>

     <Section title="Before we finish, commitments">
      {tomorrowBirthdays.map(guest=><p key={`commit-${birthdayKey(guest)}`}><strong>{guest.guestName} birthday observation and recommendation</strong> — {birthdayOwner}, recommendation time to be set now.</p>)}
      {programming.map(item=><p key={`program-${item.id}`}><strong>{item.title} ready</strong> — {item.owner||"Assign now"}, before {item.start}.</p>)}
      <p><strong>Turnovers / exceptions</strong> — Cleaning + named exception owners, through today’s operating deadlines.</p>
      <p>If something changes during the day, <strong>update House OS.</strong> Don’t wait for tomorrow’s meeting to tell us today’s reality changed.</p>
      <div style={{marginTop:20,padding:"16px",border:"1px solid var(--ink,#191915)",borderRadius:10}}><strong style={{fontSize:16}}>Anything that makes today’s plan impossible?</strong><p style={{margin:"6px 0 0"}}>If not, that’s the day. Thank you.</p></div>
     </Section>
    </>}
   </div>
  </article>
 </div>,document.body);
}

export function DailyHouseBriefBridge(){
 const pathname=usePathname();
 const {state}=useHouseRuntime();
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const [open,setOpen]=useState(false);
 const [data,setData]=useState<LoadState>(blank);
 const [snapshotDate,setSnapshotDate]=useState<string|null>(null);
 const [snapshotRefreshedAt,setSnapshotRefreshedAt]=useState<string|null>(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState<string|null>(null);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setTarget(null);setOpen(false);return;}
  let frame=0;
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setTarget(findDateCell()));};
  locate();
  const observer=new MutationObserver(locate);observer.observe(document.body,{childList:true,subtree:true});
  return()=>{cancelAnimationFrame(frame);observer.disconnect();};
 },[pathname]);

 useEffect(()=>{
  if(pathname!=="/operations/overview")return;
  const date=state.operatingDate;let active=true;
  setSnapshotDate(null);setSnapshotRefreshedAt(null);setData(blank);
  readSnapshot(date).then(saved=>{if(!active)return;setSnapshotDate(date);if(saved){setData(saved.data);setSnapshotRefreshedAt(saved.refreshedAt);}}).catch(()=>{if(active)setSnapshotDate(date)});
  return()=>{active=false};
 },[pathname,state.operatingDate]);

 useEffect(()=>{
  if(!target)return;
  const small=target.querySelector<HTMLElement>("small");
  const previousSmall=small?.textContent||"";
  const previousCursor=target.style.cursor;
  const previousOutline=target.style.outline;
  const previousTab=target.getAttribute("tabindex");
  const previousRole=target.getAttribute("role");
  const activate=()=>setOpen(true);
  const key=(event:KeyboardEvent)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();activate();}};
  target.style.cursor="pointer";target.style.outline="none";target.setAttribute("role","button");target.setAttribute("tabindex","0");target.setAttribute("aria-label","Open Daily House Brief");
  if(small&&!small.textContent?.includes("Open Daily Brief"))small.textContent=`${previousSmall} · Open Daily Brief →`;
  target.addEventListener("click",activate);target.addEventListener("keydown",key);
  return()=>{target.removeEventListener("click",activate);target.removeEventListener("keydown",key);target.style.cursor=previousCursor;target.style.outline=previousOutline;if(small)small.textContent=previousSmall;if(previousTab===null)target.removeAttribute("tabindex");else target.setAttribute("tabindex",previousTab);if(previousRole===null)target.removeAttribute("role");else target.setAttribute("role",previousRole);target.removeAttribute("aria-label");};
 },[target]);

 useEffect(()=>{
  if(!open)return;
  const date=state.operatingDate;let active=true;
  const run=async()=>{
   setError(null);
   let base=snapshotDate===date?data:blank;
   let refreshedAt=snapshotDate===date?snapshotRefreshedAt:null;

   if(!hasData(base)){
    setLoading(true);
    try{
     const saved=await readSnapshot(date);
     if(!active)return;
     setSnapshotDate(date);
     if(saved){base=saved.data;refreshedAt=saved.refreshedAt;setData(saved.data);setSnapshotRefreshedAt(saved.refreshedAt);setLoading(false);}
    }catch{/* A missing snapshot is expected on the first generation. */}
   }else setLoading(false);

   const age=refreshedAt?Date.now()-Date.parse(refreshedAt):Number.POSITIVE_INFINITY;
   if(hasData(base)&&Number.isFinite(age)&&age<BRIEF_REFRESH_MS)return;

   const next=await refreshSources(base);
   if(!active)return;
   if(!hasData(next)){
    if(!hasData(base))setError("Daily Brief sources are unavailable. House OS will not invent the missing operating facts.");
    setLoading(false);return;
   }
   setData(next);setLoading(false);
   try{
    const saved=await persistSnapshot(date,next);
    if(active&&saved){setSnapshotDate(date);setSnapshotRefreshedAt(saved.refreshedAt);setData(saved.data);}
   }catch{/* The brief remains usable even if persistence is temporarily unavailable. */}
  };
  void run();
  return()=>{active=false};
 },[open,state.operatingDate]);

 useEffect(()=>{if(!open)return;const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey)},[open]);

 return open?<DailyBriefDialog date={data.today?.date||state.operatingDate} data={data} loading={loading} error={error} onClose={()=>setOpen(false)}/>:null;
}