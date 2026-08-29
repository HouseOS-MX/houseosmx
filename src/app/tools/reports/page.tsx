"use client";
import {useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {calculateCashReconciliation} from "@/domain/rules";
import type {ReportType} from "@/domain/tools";

const reportLabels:Record<ReportType,string>={DAILY_HOUSE:"Daily House Report",WEEKLY_HOUSE:"Weekly House Report",EVENT:"Event Report",STAFFING:"Staffing Report",GUEST_CARE:"Guest Care Report",MONEY:"Money Control Report",STANDARDS:"Standards Report",LEARNING:"Learning Report"};
const reportTypes=Object.keys(reportLabels) as ReportType[];
const q=(v:string|number)=>`"${String(v).replaceAll('"','""')}"`;
function download(name:string,content:string,type:string){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url)}
export default function ReportsTool(){
 const {state:tools,recordExport}=useToolsRuntime();
 const {state}=useHouseRuntime();
 const [reportType,setReportType]=useState<ReportType>("WEEKLY_HOUSE");
 const [period,setPeriod]=useState("10–16 Aug 2026");
 const verified=state.tasks.filter(t=>t.status==="VERIFIED").length;
 const openTasks=state.tasks.length-verified;
 const guestOpen=state.guestCases.filter(g=>g.status!=="RESOLVED").length;
 const req=state.cashRequests[0]; const rec=req?calculateCashReconciliation(req.cashReleased,req.receipts,req.cashReturned):{variance:0,released:0,receipts:0,returned:0,accounted:0};
 const standardsPassed=state.standardAudits.filter(a=>a.status==="PASSED").length;
 const standardsFailed=state.standardAudits.filter(a=>a.status==="FAILED").length;
 const reliability=state.tasks.length?Math.round(verified/state.tasks.length*100):100;
 const summary=useMemo(()=>[
   ["Report",reportLabels[reportType]],["Property","Apapacho"],["Period",period],["House health","89 / 100 · SIM"],["Outcome reliability",`${reliability}%`],["Open outcomes",openTasks],["Open guest cases",guestOpen],["Cash variance",`$${rec.variance} MXN`],["Published schedule assignments",tools.scheduleAssignments.filter(a=>a.status==="PUBLISHED").length],["Published calendar objects",tools.calendarEvents.filter(e=>e.status==="PUBLISHED").length],["Standards passed",standardsPassed],["Standards failed",standardsFailed]
 ],[reportType,period,reliability,openTasks,guestOpen,rec.variance,tools.scheduleAssignments,tools.calendarEvents,standardsPassed,standardsFailed]);
 const attention=[
   state.rooms["room-23"]!=="READY"?"Room 23 is not verified arrival-ready.":null,
   state.eventItems.some(i=>i.state==="BLOCKER")?"An event-critical dependency is blocked.":null,
   rec.variance?`Cash variance of $${rec.variance} MXN remains unresolved.`:null,
   guestOpen?`${guestOpen} guest-care case${guestOpen===1?"":"s"} remain open.`:null,
   standardsFailed?`${standardsFailed} standard audit${standardsFailed===1?"":"s"} failed and require corrective action.`:null,
 ].filter(Boolean) as string[];
 const learning=["Recurring Wi-Fi, payment-terminal and bathroom signals should remain linked across Operations, Guest Care and standards.","Friday event load is a conditional driver of bathroom verification and quiet-hours handover.","Activity completion should not close ownership until the intended outcome is verified."];
 const filename=`house-os-${reportType.toLowerCase().replaceAll("_","-")}-${period.replaceAll(" ","-").replaceAll("–","-")}`;
 const record=(format:string)=>recordExport({reportType,period,format,generatedBy:state.role,dataStatus:"SIM + shared prototype data"});
 const exportCsv=()=>{const rows=[["Metric","Value"],...summary,...attention.map((x,i)=>[`Attention ${i+1}`,x]),...learning.map((x,i)=>[`Learning ${i+1}`,x])];download(`${filename}.csv`,rows.map(r=>r.map(q).join(",")).join("\n"),"text/csv;charset=utf-8");record("CSV")};
 const exportJson=()=>{download(`${filename}.json`,JSON.stringify({metadata:{reportType,title:reportLabels[reportType],property:"Apapacho",period,generatedAt:new Date().toISOString(),generatedBy:state.role,dataStatus:"SIM + shared prototype data"},summary:Object.fromEntries(summary),attention,learning,sourceData:{tasks:state.tasks,guestCases:state.guestCases,payments:state.payments,cashRequests:state.cashRequests,standards:state.standardAudits,schedule:tools.scheduleAssignments,calendar:tools.calendarEvents,marketing:tools.marketingItems}},null,2),"application/json");record("JSON")};
 const printPdf=()=>{record("PRINT/PDF");window.print()};
 const copySummary=async()=>{await navigator.clipboard.writeText(`${reportLabels[reportType]} · Apapacho · ${period}\n\n${summary.map(([k,v])=>`${k}: ${v}`).join("\n")}\n\nAttention:\n${attention.map(x=>`- ${x}`).join("\n")}`);record("CLIPBOARD")};
 const share=async()=>{const payload={title:reportLabels[reportType],text:`${reportLabels[reportType]} · Apapacho · ${period}`,url:window.location.href};if(navigator.share){await navigator.share(payload)}else{await navigator.clipboard.writeText(window.location.href)}record("SHARE LINK")};
 const email=()=>{record("EMAIL");const body=encodeURIComponent(`${reportLabels[reportType]}\nApapacho · ${period}\n\n${summary.map(([k,v])=>`${k}: ${v}`).join("\n")}\n\nAttention:\n${attention.map(x=>`- ${x}`).join("\n")}`);window.location.href=`mailto:?subject=${encodeURIComponent(reportLabels[reportType]+" · Apapacho")}&body=${body}`};
 return <div className="page tools-page"><PageHeader eyebrow="Tools / 07" title="Reports" right={<>what happened → why → what changes next<br/>generate · review · export · distribute · archive</>}/><ToolsNav/>
   <div className="tool-grid">
    <section className="card tool-full no-print"><div className="tool-toolbar"><div className="tool-toolbar-left"><select value={reportType} onChange={e=>setReportType(e.target.value as ReportType)}>{reportTypes.map(t=><option value={t} key={t}>{reportLabels[t]}</option>)}</select><input value={period} onChange={e=>setPeriod(e.target.value)} aria-label="Reporting period"/></div><div className="tool-toolbar-right"><button className="btn" onClick={copySummary}>Copy summary</button><button className="btn primary" onClick={printPdf}>Print / Save PDF</button></div></div></section>
    <section className="card report-hero"><div><span>Report state</span><b>GENERATED</b><small style={{font:"7px var(--mono)",color:"#9a988f"}}>SIM + shared prototype data</small></div><div><span>House health</span><b>89</b><small>SIM</small></div><div><span>Outcome reliability</span><b>{reliability}%</b><small>{verified} verified</small></div><div><span>Open guest cases</span><b>{guestOpen}</b><small>guest care</small></div><div><span>Cash variance</span><b>${rec.variance}</b><small>MXN</small></div></section>
    <section className="card tool-main"><div className="cardhead"><h3>{reportLabels[reportType]}</h3><span>Apapacho · {period}</span></div><div className="report-section"><h4>Executive summary</h4><div className="report-kpis"><div className="report-kpi"><b>{state.simulation.occupiedBeds}</b><span>occupied beds · SIM</span></div><div className="report-kpi"><b>{openTasks}</b><span>open outcomes</span></div><div className="report-kpi"><b>{tools.calendarEvents.filter(e=>e.status==="PUBLISHED").length}</b><span>published calendar objects</span></div><div className="report-kpi"><b>{tools.scheduleAssignments.filter(a=>a.status==="PUBLISHED").length}</b><span>staff assignments</span></div></div></div><div className="report-section"><h4>Attention</h4><div className="rows">{attention.length?attention.map(x=><div className="row" key={x}><div><b>{x}</b><p>Included because it remains unresolved or materially affects the health of the house.</p></div><span className="mini-tag orange">attention</span></div>):<div className="row"><div><b>No material unresolved attention item in the current prototype state.</b></div></div>}</div></div><div className="report-section"><h4>Learning / system implications</h4><div className="rows">{learning.map(x=><div className="row" key={x}><div><b>{x}</b></div></div>)}</div></div><div className="report-section"><h4>Data note</h4><p className="policy">This report records the state available to House OS at generation time. Values marked SIM remain illustrative until source-system integrations are connected. Export metadata preserves property, report type, period, generation time, generator and data status.</p></div></section>
    <section className="card tool-side no-print"><div className="cardhead"><h3>Export + distribution</h3><span>working browser exports</span></div><div className="export-grid" style={{gridTemplateColumns:"1fr"}}><div className="export-option"><b>PDF</b><p>Use the browser print pipeline to produce a clean PDF snapshot.</p><button className="btn primary" onClick={printPdf}>Print / Save PDF</button></div><div className="export-option"><b>Excel / CSV</b><p>Export report metrics and findings as a spreadsheet-compatible CSV.</p><button className="btn" onClick={exportCsv}>Download CSV</button></div><div className="export-option"><b>Structured data</b><p>Export report metadata plus underlying House OS records as JSON.</p><button className="btn" onClick={exportJson}>Download JSON</button></div><div className="export-option"><b>Share</b><p>Share the report route or copy its link when native sharing is unavailable.</p><button className="btn" onClick={share}>Share link</button></div><div className="export-option"><b>Email</b><p>Open a prefilled email containing the report summary and attention items.</p><button className="btn" onClick={email}>Email summary</button></div></div></section>
    <section className="card tool-full no-print"><div className="cardhead"><h3>Export history</h3><span>{tools.exportHistory.length} generated distributions</span></div><div className="export-history"><table className="table"><thead><tr><th>Generated</th><th>Report</th><th>Period</th><th>Format</th><th>By</th><th>Data status</th></tr></thead><tbody>{tools.exportHistory.map(x=><tr key={x.id}><td>{new Date(x.generatedAt).toLocaleString()}</td><td>{reportLabels[x.reportType]}</td><td>{x.period}</td><td>{x.format}</td><td>{x.generatedBy}</td><td>{x.dataStatus}</td></tr>)}</tbody></table></div></section>
   </div>
  </div>;
}
