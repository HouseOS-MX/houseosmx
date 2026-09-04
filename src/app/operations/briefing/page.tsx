"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {PageHeader} from "@/components/Primitives";
import {DailyBriefingWeather} from "@/components/DailyBriefingWeather";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import type {CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import type {CloudbedsGuestIntelligence} from "@/server/cloudbeds-guest-intelligence";
import {workRisk,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import type {ControlQueue} from "@/server/control-engine";

type Today={ok:true;counts:{arrivals:number;departures:number;arrivalUnits:number;departureUnits:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number;vacantDirtyUnits:number}};
type PartyContext={partySize:number|null;travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";formalGroupBooking:boolean};
type GuestCoverage={expectedGuests:number;profileMissing:number;countryUnknown:number;dobUnknown:number|null;};
type GuestIntelligence=CloudbedsGuestIntelligence&{birthdayPlanning?:Record<string,PartyContext>;guestDataCoverage?:GuestCoverage};
type BriefSignals={ok:true;signals:Array<{id:string;domain:string;title:string;summary:string;severity:"INFO"|"WATCH"|"ATTENTION"|"CRITICAL";polarity:"RISK"|"STRENGTH"|"NEUTRAL";confidence:number|string|null;status:string;occurrenceCount:number;standard:string|null}>;counts:{active:number;critical:number;attention:number;watch:number}};
type ReputationPulse={ok:true;hostelworld:{rating:number;scale:number;reviewCount:number;asOf:string};reviews:{connected:boolean;newCount:number|null};signals:{active:number;attention:number;strongest:{title:string;severity:string;status:string}|null}};

const money=(v:number|null|undefined,c="MXN")=>v==null?NOT_AVAILABLE_YET:new Intl.NumberFormat("es-MX",{style:"currency",currency:c,maximumFractionDigits:0}).format(v);
const dateOnly=(value:string|null|undefined)=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(0,10):null;
const controlHref=(source:string)=>source==="GUEST"?"/operations/guest-care":source==="HOUSEKEEPING"?"/operations/housekeeping":source==="EVENT"?"/operations/events":source==="HANDOVER"?"/operations/handover":source==="STANDARD"?"/operations/standards":"/operations";
const pct=(value:number|string|null)=>value==null?null:Math.round(Number(value)*100);
const firstName=(value:string)=>value.trim().split(/\s+/)[0]||value;

export default function Briefing(){
 const {state}=useHouseRuntime();
 const {state:tools}=useToolsRuntime();
 const [today,setToday]=useState<Today|null>(null),[finance,setFinance]=useState<CloudbedsFinancialPulse|null>(null),[guests,setGuests]=useState<GuestIntelligence|null>(null),[queue,setQueue]=useState<CloudbedsWorkQueue|null>(null),[control,setControl]=useState<ControlQueue|null>(null),[signals,setSignals]=useState<BriefSignals|null>(null),[reputation,setReputation]=useState<ReputationPulse|null>(null),[ackBusy,setAckBusy]=useState("");
 const sharedDate=queue?.date||state.operatingDate;
 const {work}=useCloudbedsWorkState(sharedDate);
 const load=()=>Promise.allSettled([
   fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(r=>r.json()),
   fetch("/api/integrations/cloudbeds/finance",{cache:"no-store"}).then(r=>r.json()),
   fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(r=>r.json()),
   fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(r=>r.json()),
   fetch("/api/control/queue",{cache:"no-store"}).then(r=>r.json()),
   fetch("/api/operations/brief-signals",{cache:"no-store"}).then(r=>r.json()),
   fetch("/api/operations/guest-experience-pulse",{cache:"no-store"}).then(r=>r.json()),
 ]).then(([a,b,c,d,e,f,g])=>{
   if(a.status==="fulfilled"&&a.value.ok)setToday(a.value);
   if(b.status==="fulfilled"&&b.value.ok)setFinance(b.value);
   if(c.status==="fulfilled"&&c.value.ok)setGuests(c.value);
   if(d.status==="fulfilled"&&d.value.ok)setQueue(d.value);
   if(e.status==="fulfilled"&&e.value.ok)setControl(e.value);
   if(f.status==="fulfilled"&&f.value.ok)setSignals(f.value);
   if(g.status==="fulfilled"&&g.value.ok)setReputation(g.value);
 });
 useEffect(()=>{let active=true;const refresh=()=>load().catch(()=>{});if(active)void refresh();const t=setInterval(()=>{if(active)void refresh()},60000);return()=>{active=false;clearInterval(t)}},[]);
 const acknowledge=async(id:string)=>{setAckBusy(id);try{const r=await fetch("/api/control/queue",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({controlId:id})});if(r.ok)await load();}finally{setAckBusy("")}};

 const turnover=queue?.turnover.filter(x=>x.kind==="TURNOVER")??[];
 const status=(id:string)=>work[id]?.status??"OPEN";
 const atRisk=turnover.filter(item=>status(item.id)!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,status(item.id))));
 const inspectionDue=turnover.filter(item=>status(item.id)==="SUBMITTED");
 const unmapped=queue?.counts.unmappedTurnovers??0;
 const eventRisks=Object.entries(state.eventPreflight).filter(([,value])=>value!=="READY");
 const latestHandover=state.handovers[0]||null;
 const revenue=finance?.revenueReporting.today.totalRevenue;
 const birthdayPrep=(guests?.upcomingBirthdays??[]).filter(guest=>guest.birthdayInDays===1&&dateOnly(guest.checkIn)===guests?.date);
 const programming=tools.calendarEvents.filter(item=>item.date===sharedDate&&["ACTIVITY","EVENT"].includes(item.type)&&item.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start));
 const publishedSchedule=tools.scheduleAssignments.filter(item=>item.date===sharedDate&&item.status==="PUBLISHED");
 const snapshotSchedule=state.publishedRoster?.assignments.filter(item=>item.date===sharedDate)??[];
 const roster=publishedSchedule.length?publishedSchedule:snapshotSchedule;
 const houseLead=roster.find(item=>item.function==="Management"||/house lead|manager|mod/i.test(item.position));
 const coverage=(fn:string)=>roster.filter(item=>item.function===fn).map(item=>`${item.person} · ${item.start}–${item.end}`).join(" / ")||"not recorded";
 const coverageFunctions=["Front Desk","Cleaning","Activities","Bar","Night"];
 const meaningfulControls=(control?.items??[]).filter(item=>item.priority==="CRITICAL"||item.priority==="HIGH"||item.escalation.level!=="NONE").slice(0,6);
 const countryCount=guests?.nationalities.countries.length??null;
 const profileCoverage=guests?.guestDataCoverage??null;
 const birthdayControl=(guestName:string)=>(control?.items??[]).find(item=>item.source==="GUEST"&&item.observation.startsWith("Birthday preparation")&&item.observation.includes(guestName));
 const partyContext=(guest:GuestIntelligence["upcomingBirthdays"][number])=>guests?.birthdayPlanning?.[`${guest.reservationID}:${guest.guestID||guest.guestName}`];

 const commitments:Array<{label:string;owner:string;by:string}>=[];
 for(const guest of birthdayPrep){const item=birthdayControl(guest.guestName);commitments.push({label:`${firstName(guest.guestName)} birthday observation + recommendation`,owner:item?.owner||"Front Desk · name person today",by:item?.deadline&&item.deadline!=="Not configured"?item.deadline:"this evening · exact time to be named"});}
 for(const item of programming)commitments.push({label:`${item.title} ready`,owner:item.owner,by:item.start});
 if(atRisk.length)commitments.push({label:`${atRisk.length} turnover risk${atRisk.length===1?"":"s"} cleared or escalated`,owner:"Cleaning / House Lead",by:"before affected arrival deadline"});
 for(const item of meaningfulControls.slice(0,2))commitments.push({label:item.observation,owner:item.owner,by:item.deadline});

 return <div className="page overview311">
  <PageHeader eyebrow="Management intelligence · DAILY HOUSE BRIEF" title="Daily briefing" right={<>what kind of day → what matters → who owns it<br/>shared state + human verification · refresh 60s</>}/>
  <div className="grid">
   <section className="card briefing311">
    <DailyBriefingWeather/>
    <div className="divider311"/>
    <p><b>Good morning. Quick house brief for today.</b></p>
    <p>The objective is simple: everyone leaves knowing what kind of day we have, what needs attention, and what they own.</p>
   </section>

   <section className="card">
    <div className="cardhead"><h3>First, the house</h3><span>{today?`${today.counts.inHouseGuests} GUESTS IN HOUSE`:`CONNECTING`}</span></div>
    {today?<>
      <p>We have <b>{today.counts.inHouseGuests} guests in house</b>. Today we have <b>{today.counts.arrivals} arrivals</b> and <b>{today.counts.departures} departures</b>. Housekeeping is planning against {today.counts.departureUnits} departure unit{today.counts.departureUnits===1?"":"s"}; {today.counts.pendingDepartureUnits} are still waiting on confirmed departure and {queue?.counts.turnoverItems??0} have entered the turnover queue.</p>
      <p>Cleaning: plan against the full expected turnover load, not only the beds already released. As Cloudbeds confirms a departure, House OS releases that physical unit into the cleaning workflow.</p>
      <p><b>If anything is likely to prevent a bed from being ready, raise it before it becomes late, not after.</b></p>
      <p className="policy">Occupancy: {today.counts.occupancyPct}% · {today.counts.bookedUnits} booked / {today.counts.availableUnits} physical units · {atRisk.length} turnover risk{atRisk.length===1?"":"s"} · {inspectionDue.length} inspection due · {unmapped} assignment reconciliation{unmapped===1?"":"s"}.</p>
      {revenue!=null&&<p className="policy">Cloudbeds currently reports {money(revenue)} in total revenue today. Treat that as context, not a conclusion by itself; if a meaningful pattern forms, House OS should surface it as a Signal.</p>}
    </>:<p>Cloudbeds is not available yet. Do not substitute yesterday's numbers for today's house condition.</p>}
   </section>

   <section className="card">
    <div className="cardhead"><h3>Guest intelligence</h3><span>{countryCount!=null?`${countryCount} NATIONALITIES`:`CONNECTING`}</span></div>
    {guests?<>
      <p>We have <b>{countryCount??0} nationalities represented in the house</b>{profileCoverage?`, with ${profileCoverage.countryUnknown} guest profile${profileCoverage.countryUnknown===1?"":"s"} still missing country information${profileCoverage.dobUnknown===null?" and DOB coverage still being verified":` and ${profileCoverage.dobUnknown} missing date${profileCoverage.dobUnknown===1?"":"s"} of birth`}`:""}.</p>
      <p>Front Desk: when you are already interacting with those guests, close the information gaps naturally. We are not interrogating people for data; we are improving the guest profile as part of normal hospitality.</p>
      {guests.returningGuests!==null&&<p className="policy">House OS currently confirms {guests.returningGuests} returning guest{guests.returningGuests===1?"":"s"}. Arrival balance: {money(guests.arrivalOutstanding,guests.currency||"MXN")}.</p>}
      {reputation&&<p className="policy">Guest voice: Hostelworld is currently a {reputation.hostelworld.rating}/{reputation.hostelworld.scale} rating snapshot. {reputation.reviews.connected?`${reputation.reviews.newCount??0} new review${reputation.reviews.newCount===1?"":"s"} are in the live feed.`:"The live review feed is not connected yet, so this brief will not pretend we saw new review activity."}</p>}
    </>:<p>Guest identity intelligence is not available yet. Front Desk should not assume missing data means there is nothing to notice.</p>}
   </section>

   {birthdayPrep.length>0&&<section className="card attention311">
    <div className="cardhead"><h3>One guest I specifically want us to pay attention to today</h3><span>{birthdayPrep.length} BIRTHDAY PREPARATION</span></div>
    {birthdayPrep.map(guest=>{const name=firstName(guest.guestName),context=partyContext(guest),owner=birthdayControl(guest.guestName)?.owner||"Front Desk · name person today";const source=context?.travelParty==="SOLO"?`Cloudbeds currently shows ${name}'s reservation as solo. That tells us how ${name} booked; it does not necessarily tell us how ${name} is traveling or what kind of experience would feel right.`:context?.travelParty==="PAIR"?`Cloudbeds currently shows ${name}'s reservation as a pair. Treat that as useful source context, then verify what the real social situation is on arrival.`:context?.travelParty==="GROUP"?`Cloudbeds currently shows ${name}'s reservation as a group${context.partySize?` of ${context.partySize}`:""}. Treat that as useful source context, then verify the real group dynamic on arrival.`:`Cloudbeds does not currently give us a reliable party-size answer for ${name}. Learn the real context on arrival.`;return <div key={`${guest.reservationID}-${guest.guestID||guest.guestName}`}>
      <p><b>{guest.guestName} checks in today and has a birthday tomorrow.</b></p>
      <p>{source}</p>
      <p>So today we have an observation task. Front Desk, when {name} arrives, pay attention to the context. Does {name} actually arrive alone? Meet friends here? Already know other guests? Seem quiet and private, or immediately engage with people?</p>
      <p>Activities and Bar, if you interact later, do the same. If {name} is with a group, discreetly speak with <b>one appropriate person who knows the birthday guest</b>, away from the guest if possible. Learn what would actually be enjoyed or disliked. Do not recruit the whole group before we understand the person.</p>
      <p><b>Do not promise anything.</b> The point is to understand first and design the surprise around the person, not around our assumption of what birthdays should look like.</p>
      <p>If a personalized poster would be good, get a natural photo today <b>with the guest's knowledge and permission</b>. A group photo is fine if that is more natural and everyone pictured knows it is being taken. Do not use a candid photo or pull an image from social media. Also note the preferred name, language, useful personal detail or tone, who should sign it, where it will go, print size, who will design/print it, and when it must be ready.</p>
      <p className="policy"><b>Owner for {name}'s birthday preparation: {owner}.</b><br/>By this evening I want: FACT · what we observed. RECOMMENDATION · what celebration fits. PLAN · what we need tonight. OWNER · who is doing each piece. READY BY · tomorrow before the agreed celebration time.</p>
      <div className="actions"><Link className="btn primary" href="/operations/guest-care">Open guest care</Link></div>
     </div>})}
   </section>}

   <section className="card">
    <div className="cardhead"><h3>Programming today</h3><span>{programming.length?`${programming.length} PUBLISHED`:`NONE PUBLISHED`}</span></div>
    {programming.length?programming.map(item=>{const standard=tools.standards.find(row=>row.id===item.activityStandardId&&row.status==="PUBLISHED");const workItems=standard?.activityDefinition?.departmentWork.filter(row=>["Activities","Bar","Front Desk","Marketing"].includes(row.department))??[];return <div className="row" key={item.id}><div>
      <b>{item.title} · {item.start}–{item.end} · {item.location}</b>
      {standard?<p>This is a standard {item.type==="ACTIVITY"?"Activity":"Event"}, so we are not redesigning {item.title} today. Execute the approved <b>{standard.title}</b> standard.</p>:<p>No published Activity standard is attached to this item. {item.owner} owns confirming the operating plan before start.</p>}
      {workItems.length>0&&<small>{workItems.map(row=>`${row.department}: ${row.task}`).join(" · ")}</small>}
      <p className="policy">If something in the standard cannot be executed, bring the exception and a recommendation, not just the problem.{item.type==="EVENT"&&eventRisks.length?` House OS currently records ${eventRisks.length} event readiness exception${eventRisks.length===1?"":"s"}; confirm whether any affect this event.`:""}</p>
     </div><div className="actions" style={{margin:0}}><Link className="tag blue" href="/tools/calendar">OPEN</Link></div></div>}):<p>No published Activity or Event is recorded for today. If something is actually happening, correct House OS before this brief ends.</p>}
   </section>

   <section className="card">
    <div className="cardhead"><h3>Coverage</h3><span>{houseLead?`HOUSE LEAD · ${houseLead.person}`:`HOUSE LEAD NOT RECORDED`}</span></div>
    <p>Today's House Lead is <b>{houseLead?.person||"not recorded in House OS"}</b>{houseLead?` · ${houseLead.start}–${houseLead.end}`:". Name the person before this brief ends"}.</p>
    {coverageFunctions.map(fn=><p key={fn}><b>{fn}:</b> {coverage(fn)}.</p>)}
    <p><b>If there is any uncovered period or anything incorrect in House OS, say it now.</b></p>
   </section>

   <section className="card attention311">
    <div className="cardhead"><h3>Known exceptions and risks</h3><span>{signals?`${signals.counts.active} SIGNAL${signals.counts.active===1?"":"S"}`:`SIGNALS CONNECTING`}</span></div>
    {latestHandover&&<p className="policy">From the last handover: {latestHandover.facts} {latestHandover.exceptions?`Exceptions: ${latestHandover.exceptions}. `:""}Next action: {latestHandover.nextAction}.</p>}
    {signals?.signals.length?<>
      <p>House OS is currently watching {signals.signals.length} interpreted Signal{signals.signals.length===1?"":"s"}. These are not automatically tasks; they are what the evidence says deserves attention.</p>
      {signals.signals.slice(0,5).map(signal=><div className="row" key={signal.id}><div><b>{signal.title}</b><p>{signal.summary}</p><small>{signal.domain} · {signal.severity}{pct(signal.confidence)!==null?` · confidence ${pct(signal.confidence)}%`:""}{signal.standard?` · STANDARD · ${signal.standard}`:""}</small></div><div className="actions" style={{margin:0}}><Link className={`tag ${signal.severity==="CRITICAL"?"bad":signal.severity==="ATTENTION"||signal.severity==="WATCH"?"warn":"blue"}`} href="/operations/signals">{signal.severity}</Link></div></div>)}
    </>:<p>{signals?"No active interpreted Signal is currently recorded.":"House OS is still reading the Signals layer."}</p>}
    <div className="divider311"/>
    <p>We currently have {meaningfulControls.length} critical, high-priority, or escalated control item{meaningfulControls.length===1?"":"s"} worth naming in this brief. I don't need the story unless something is preventing the outcome.</p>
    {meaningfulControls.length?meaningfulControls.map(item=><div className="row" key={item.id}><div><b>{item.observation}</b><p>Owner: {item.owner}. Outcome: {item.requiredOutcome}</p><small>DUE · {item.deadline} · {item.source}{item.escalation.reason?` · ${item.escalation.reason}`:""}</small></div><div className="actions" style={{margin:0}}><Link className={`tag ${item.priority==="CRITICAL"||item.escalation.level==="OWNER"?"bad":"warn"}`} href={controlHref(item.source)}>{item.escalation.level==="NONE"?item.priority:item.escalation.level}</Link>{item.escalation.level!=="NONE"&&!item.escalation.acknowledged&&<button className="btn" disabled={ackBusy===item.id} onClick={()=>void acknowledge(item.id)}>{ackBusy===item.id?"…":"Acknowledge"}</button>}</div></div>):<p className="policy">No critical/high/escalated control exception is currently recorded. Normal open work stays in the work queue and does not need to be read aloud here.</p>}
   </section>

   <section className="card">
    <div className="cardhead"><h3>Before we finish, commitments</h3><span>{commitments.length} TODAY</span></div>
    {commitments.length?commitments.slice(0,8).map((item,index)=><p key={`${item.label}-${index}`}><b>{item.label}</b> — {item.owner}, by {item.by}.</p>):<p>No explicit commitment has been generated yet. That is a planning gap, not proof that nothing needs ownership.</p>}
    <div className="divider311"/>
    <p>If something changes during the day, update House OS. Don't wait for tomorrow's meeting to tell us today's reality changed.</p>
    <p><b>Anything that makes today's plan impossible?</b></p>
    <p>If not, that's the day. Thank you.</p>
    <div className="actions"><Link className="btn primary" href="/operations">Open command center</Link><Link className="btn" href="/operations/handover">Open handover</Link><Link className="btn" href="/operations/integrations">Integration health</Link></div>
   </section>
  </div>
 </div>;
}
