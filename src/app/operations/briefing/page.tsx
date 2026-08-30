"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {PageHeader} from "@/components/Primitives";
import {DailyBriefingWeather} from "@/components/DailyBriefingWeather";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import type {CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import type {CloudbedsGuestIntelligence} from "@/server/cloudbeds-guest-intelligence";
import {workRisk,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";

type Today={ok:true;counts:{arrivals:number;departures:number;pendingArrivalUnits:number;pendingDepartureUnits:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number;vacantDirtyUnits:number}};
const money=(v:number|null|undefined)=>v==null?NOT_AVAILABLE_YET:new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",maximumFractionDigits:0}).format(v);

type ActionItem={priority:"CRITICAL"|"HIGH"|"NORMAL";text:string;owner:string;href:string};
export default function Briefing(){
 const {state}=useHouseRuntime();const [today,setToday]=useState<Today|null>(null);const [finance,setFinance]=useState<CloudbedsFinancialPulse|null>(null);const [guests,setGuests]=useState<CloudbedsGuestIntelligence|null>(null);const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
 const sharedDate=queue?.date||state.operatingDate;const {work}=useCloudbedsWorkState(sharedDate);
 useEffect(()=>{let active=true;const load=()=>Promise.allSettled([
  fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(r=>r.json()),
  fetch("/api/integrations/cloudbeds/finance",{cache:"no-store"}).then(r=>r.json()),
  fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(r=>r.json()),
  fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(r=>r.json())
 ]).then(([a,b,c,d])=>{if(!active)return;if(a.status==="fulfilled"&&a.value.ok)setToday(a.value);if(b.status==="fulfilled"&&b.value.ok)setFinance(b.value);if(c.status==="fulfilled"&&c.value.ok)setGuests(c.value);if(d.status==="fulfilled"&&d.value.ok)setQueue(d.value)});void load();const t=setInterval(()=>void load(),60000);return()=>{active=false;clearInterval(t)}},[]);
 const openTasks=state.tasks.filter(t=>t.status!=="VERIFIED");const rejectedTasks=openTasks.filter(t=>t.status==="REJECTED");const openGuests=state.guestCases.filter(g=>g.status!=="RESOLVED");const urgentGuests=openGuests.filter(g=>g.severity==="critical"||g.severity==="high");const birthdays=guests?.birthdays??[];const revenue=finance?.revenueReporting.today.totalRevenue;
 const turnover=queue?.turnover.filter(x=>x.kind==="TURNOVER")??[];const status=(id:string)=>work[id]?.status??"OPEN";const atRisk=turnover.filter(item=>status(item.id)!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,status(item.id))));const inspectionDue=turnover.filter(item=>status(item.id)==="SUBMITTED");const unmapped=queue?.counts.unmappedTurnovers??null;
 const eventRisks=Object.entries(state.eventPreflight).filter(([,value])=>value!=="READY");const latestHandover=state.handovers[0]||null;const handoverAtRisk=Boolean(latestHandover?.facts.toLowerCase().startsWith("at risk"));
 const actionItems:ActionItem[]=[
  ...atRisk.map(item=>({priority:(workRisk(item,status(item.id))==="OVERDUE"||workRisk(item,status(item.id))==="CRITICAL"?"CRITICAL":"HIGH") as ActionItem["priority"],text:`Turnover readiness · ${item.roomName||item.houseRoomId||item.roomID||"unmapped unit"} · ${workRisk(item,status(item.id))}`,owner:"Cleaning / manager verification",href:"/operations/housekeeping"})),
  ...urgentGuests.map(g=>({priority:(g.severity==="critical"?"CRITICAL":"HIGH") as ActionItem["priority"],text:`Guest ${g.category} · ${g.guest} · ${g.status.replaceAll("_"," ")}`,owner:g.opsOwner,href:"/operations/guest-care"})),
  ...rejectedTasks.map(t=>({priority:"HIGH" as const,text:`Rejected outcome · ${t.title}`,owner:t.owner,href:"/app"})),
  ...eventRisks.map(([id,value])=>({priority:(value==="BLOCKER"?"CRITICAL":"HIGH") as ActionItem["priority"],text:`Event preflight · ${id.replaceAll("_"," ")} · ${value}`,owner:"Event owner",href:"/operations/events"})),
  ...(handoverAtRisk&&latestHandover?[{priority:"HIGH" as const,text:`Incoming handover is at risk · ${latestHandover.facts}`,owner:"Manager on duty",href:"/operations/handover"}]:[]),
  ...inspectionDue.map(item=>({priority:"NORMAL" as const,text:`Inspection due · ${item.roomName||item.houseRoomId||item.roomID||"unit"}`,owner:"Manager / verifier",href:"/operations/housekeeping"})),
  ...birthdays.map(g=>({priority:"NORMAL" as const,text:`Birthday in the House · ${g.guestName}`,owner:"Reception / Guest Experience",href:"/operations/guest-intelligence"})),
  ...(unmapped&&unmapped>0?[{priority:"HIGH" as const,text:`${unmapped} Cloudbeds turnover unit(s) are unmapped`,owner:"Front Desk / management",href:"/operations/rooms"}]:[])
 ].sort((a,b)=>({CRITICAL:3,HIGH:2,NORMAL:1}[b.priority]-{CRITICAL:3,HIGH:2,NORMAL:1}[a.priority]));
 return <div className="page overview311"><PageHeader eyebrow="Management intelligence · LIVE BRIEFING" title="Daily briefing" right={<>what is happening → what matters → who acts<br/>authoritative sources only · refresh 60s</>}/><div className="grid">
  <section className="card briefing311"><DailyBriefingWeather/><div className="brief-list311">
   <div className="brief-item311"><div className="label">01 · House pressure</div><b>{today?`${today.counts.departures} departures → ${today.counts.arrivals} arrivals`:NOT_AVAILABLE_YET}</b><p>{today?`${today.counts.pendingDepartureUnits} departure units pending · ${today.counts.pendingArrivalUnits} arrival units pending · ${today.counts.vacantDirtyUnits} vacant dirty.`:"Cloudbeds PMS unavailable."}</p></div>
   <div className="brief-item311"><div className="label">02 · Readiness</div><b>{queue?`${atRisk.length} at risk · ${inspectionDue.length} inspection due`:NOT_AVAILABLE_YET}</b><p>{queue?`${unmapped??0} unmapped turnover units · exact physical mapping only.`:"Cloudbeds work queue unavailable."}</p></div>
   <div className="brief-item311"><div className="label">03 · Occupancy</div><b>{today?`${today.counts.occupancyPct}%`:NOT_AVAILABLE_YET}</b><p>{today?`${today.counts.bookedUnits} booked / ${today.counts.availableUnits} physical units · ${today.counts.occupiedUnits} occupied now.`:"Cloudbeds PMS unavailable."}</p></div>
   <div className="brief-item311"><div className="label">04 · Financial pulse</div><b>{money(revenue)}</b><p>Total revenue today · Cloudbeds reporting. <Link href="/operations/cloudbeds/finance">Open full pulse</Link></p></div>
   <div className="brief-item311"><div className="label">05 · Guest attention</div><b>{openGuests.length} open · {urgentGuests.length} high priority</b><p>{guests?`${birthdays.length} birthday signal(s) today.`:"Guest identity source unavailable."}</p></div>
   <div className="brief-item311"><div className="label">06 · Event readiness</div><b>{eventRisks.length?`${eventRisks.length} exception(s)`:"No recorded blocker"}</b><p>House OS preflight records only; unconnected event systems are not inferred.</p></div>
  </div></section>

  <section className="card attention311"><div className="cardhead"><h3>Requires action today</h3><span>{actionItems.length} LIVE / RECORDED SIGNALS</span></div>{actionItems.length?actionItems.slice(0,12).map((item,i)=><div className="row" key={`${i}-${item.text}`}><div><b>{item.text}</b><p>OWNER · {item.owner}</p></div><Link className={`tag ${item.priority==="CRITICAL"?"bad":item.priority==="HIGH"?"warn":"blue"}`} href={item.href}>{item.priority}</Link></div>):<div className="empty-state">No action is currently generated from connected sources or recorded House OS outcomes. This is not a claim that unconnected systems are clear.</div>}</section>

  <section className="card"><div className="cardhead"><h3>Shift continuity</h3><span>OWNERSHIP SURVIVES THE SHIFT</span></div>{latestHandover?<><p><b>{latestHandover.facts}</b></p><p className="policy">Exceptions: {latestHandover.exceptions}<br/>Next action: {latestHandover.nextAction}</p></>:<p className="policy">No handover has been submitted yet. House OS does not create a fictional prior-shift narrative.</p>}<div className="divider311"/><p className="policy">{openTasks.length} open task outcomes · {openGuests.length} open guest outcomes · {state.exceptions.filter(x=>x.status!=="RESOLVED").length} open operational exceptions.</p><div className="actions"><Link className="btn primary" href="/operations/handover">Open handover</Link><Link className="btn" href="/operations">Open command center</Link></div></section>
 </div></div>;
}
