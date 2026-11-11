"use client";
import Link from "next/link";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission} from '@/config/access/permissions';

const tools=[
  ["00","People","Who is this person in House OS?","One identity for profile + roster + access + training","/tools/people"],
  ["01","Schedule","Who is working, where, and when?","Published roster + operating capacity","/tools/schedule"],
  ["02","House Calendar","What is happening across the house?","One authoritative timeline","/tools/calendar"],
  ["03","Event Builder","How will this event actually work?","Event plan + dependencies + contingencies","/tools/events"],
  ["04","Marketing Workspace","What should we promote, prepare and capture?","Briefs + content + operational promise control","/tools/marketing"],
  ["05","Checklist Builder","What repeatable work must produce what outcome?","Versioned checklist templates","/tools/checklists"],
  ["06","Standard Builder","What does correct actually mean?","Standards + evidence + verification rules","/tools/standards"],
  ["07","Reports","What happened, why, and what should change?","Recorded operating + management reports","/tools/reports"],
  ["08","Training Center","Who is actually competent to perform the work?","Knowledge + scenarios + observed shifts + certification","/tools/training"],
  ["09","Message Library","What approved language should we use and when?","Guest / staff communication templates + triggers","/tools/messages"],
  ["10","Property Brain","What does House OS know about Apapacho?","Source-derived areas + assets + rhythm + operating knowledge","/tools/property"],
  ["11","Maintenance","What failed, who owns it, and was it really fixed?","SLA + evidence + verification + recurring-problem memory","/tools/maintenance"],
];
export default function ToolsHome(){
  const {state}=useToolsRuntime();
  const {user,profile}=useAccessSession();
  const publishedEvents=state.calendarEvents.filter(e=>e.status==="PUBLISHED").length;
  const certified=state.trainingProgress.filter(x=>x.status==="CERTIFIED").length;
  const openMaintenance=state.maintenanceTickets.filter(x=>x.status!=="CLOSED").length;
  return <div className="page tools-page"><PageHeader eyebrow="House OS / creation + system layer" title="Tools" right={<>design · schedule · prepare · communicate · train · learn<br/>reference material is separated from live transactional records</>}/><ToolsNav/>
    <div className="tools-home">
      {profile&&user.role==='Owner'&&hasPermission(profile,'SYSTEM_CONFIG_EDIT')&&<section className="card tool-full"><h2>Commissioning</h2><p>Review and reset eligible obsolete generated backlog during DEVELOPMENT before go-live. Real sources and work evidence are protected.</p><Link className="btn" href="/tools/commissioning-reset" prefetch={false}>Reset commissioning backlog</Link></section>}
      <section className="card foundation-card"><div className="cardhead"><h3>Shared Tools foundation</h3><span>real records + explicit standards</span></div><p className="policy" style={{color:"#aaa79e",maxWidth:880}}>House OS separates source-derived property knowledge and authored templates from transactional operating records. Schedules, events, campaigns, maintenance tickets and exports begin empty unless someone actually creates or imports them.</p><div className="foundation-flow"><div><span>01</span><b>FACTS</b></div><div><span>02</span><b>RULES</b></div><div><span>03</span><b>WORK</b></div><div><span>04</span><b>VERIFY</b></div><div><span>05</span><b>LEARN / CHANGE</b></div></div></section>
      {tools.map(([no,title,q,outcome,href])=><section className="card tool-card" key={title}><div><div className="tool-no">TOOLS / {no}</div><h2>{title}</h2><p><b>{q}</b><br/><br/>{outcome}</p></div><div className="tool-foot"><span className="tool-status published">AVAILABLE</span><Link className="btn primary" href={href}>Open tool</Link></div></section>)}
      <section className="card tool-full"><div className="cardhead"><h3>Current shared data</h3><span>recorded + source-derived references</span></div><div className="report-kpis"><div className="report-kpi"><b>{state.people.length}</b><span>canonical people</span></div><div className="report-kpi"><b>{publishedEvents}</b><span>actually published calendar items</span></div><div className="report-kpi"><b>{state.messageTemplates.length}</b><span>approved message templates</span></div><div className="report-kpi"><b>{openMaintenance}</b><span>recorded open maintenance</span></div></div><div className="report-kpis" style={{marginTop:7}}><div className="report-kpi"><b>{state.checklists.length}</b><span>authored checklist templates</span></div><div className="report-kpi"><b>{state.standards.length}</b><span>authored standards</span></div><div className="report-kpi"><b>{state.trainingPrograms.length}</b><span>authored training programs</span></div><div className="report-kpi"><b>{certified}</b><span>recorded certified modules</span></div></div></section>
    </div>
  </div>;
}
