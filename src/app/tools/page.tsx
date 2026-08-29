"use client";
import Link from "next/link";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";

const tools=[
  ["01","Schedule","Who is working, where, and when?","Published staffing plan + operating capacity","/tools/schedule"],
  ["02","House Calendar","What is happening across the house?","One authoritative timeline","/tools/calendar"],
  ["03","Event Builder","How will this event actually work?","Event plan + dependencies + contingencies","/tools/events"],
  ["04","Marketing Workspace","What should we promote, prepare and capture?","Briefs + content + operational promise control","/tools/marketing"],
  ["05","Checklist Builder","What repeatable work must produce what outcome?","Versioned checklist templates","/tools/checklists"],
  ["06","Standard Builder","What does correct actually mean?","Standards + evidence + verification rules","/tools/standards"],
  ["07","Reports","What happened, why, and what should change?","Operating + management + learning reports","/tools/reports"],
];
export default function ToolsHome(){
  const {state}=useToolsRuntime();
  const publishedEvents=state.calendarEvents.filter(e=>e.status==="PUBLISHED").length;
  return <div className="page tools-page"><PageHeader eyebrow="House OS / creation layer" title="Tools" right={<>design · schedule · prepare · publish · learn<br/>operate runs today · tools prepares what comes next</>}/><ToolsNav/>
    <div className="tools-home">
      <section className="card foundation-card"><div className="cardhead"><h3>Shared Tools foundation</h3><span>one operating model · many consequences</span></div><p className="policy" style={{color:"#aaa79e",maxWidth:880}}>Every tool uses the same lifecycle and should reference the same people, events, standards, schedules and operating objects. Draft work does not change the live house until it is published.</p><div className="foundation-flow"><div><span>01</span><b>DRAFT</b></div><div><span>02</span><b>IN REVIEW</b></div><div><span>03</span><b>PUBLISHED</b></div><div><span>04</span><b>OPERATING USE</b></div><div><span>05</span><b>ARCHIVED / LEARNED</b></div></div></section>
      {tools.map(([no,title,q,outcome,href])=><section className="card tool-card" key={title}><div><div className="tool-no">TOOLS / {no}</div><h2>{title}</h2><p><b>{q}</b><br/><br/>{outcome}</p></div><div className="tool-foot"><span className="tool-status published">Ready</span><Link className="btn primary" href={href}>Open tool</Link></div></section>)}
      <section className="card tool-full"><div className="cardhead"><h3>Current shared data</h3><span>live prototype state</span></div><div className="report-kpis"><div className="report-kpi"><b>{state.scheduleAssignments.length}</b><span>schedule assignments</span></div><div className="report-kpi"><b>{publishedEvents}</b><span>published calendar items</span></div><div className="report-kpi"><b>{state.checklists.length}</b><span>checklist templates</span></div><div className="report-kpi"><b>{state.standards.length}</b><span>standards</span></div></div></section>
    </div>
  </div>;
}
