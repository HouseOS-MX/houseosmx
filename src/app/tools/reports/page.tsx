"use client";

import {useEffect,useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {BarHourlyMixChart} from "@/components/BarHourlyMixChart";
import {calculateCashReconciliation} from "@/domain/rules";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import type {DailyFinancialFact} from "@/domain/financial";
import type {ReportType} from "@/domain/tools";
import type {BarHourlyDrinkMix} from "@/domain/bar-drink-mix";

type BarSoldItem={name:string;category:string|null;quantity:number;revenue:number};
type BarItemsReport={ok:true;source:"parrot";date:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;summary:{distinctItems:number;quantity:number;lineRevenue:number};items:BarSoldItem[];hourlyMix:BarHourlyDrinkMix[];coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null}};
type BarItemsError={ok?:false;error?:string};

const reportLabels:Record<ReportType,string>={DAILY_HOUSE:"Daily House Report",WEEKLY_HOUSE:"Weekly House Report",FINANCIAL:"Financial Report",BAR:"Bar Report",EVENT:"Event Report",STAFFING:"Staffing Report",GUEST_CARE:"Guest Care Report",MONEY:"Money Control Report",STANDARDS:"Standards Report",LEARNING:"Learning Report"};
const reportTypes=Object.keys(reportLabels) as ReportType[];
const q=(v:string|number)=>`"${String(v).replaceAll('"','""')}"`;
function download(name:string,content:string,type:string){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();URL.revokeObjectURL(url)}
const money=(value:number|null|undefined,currency="MXN")=>value==null?NOT_AVAILABLE_YET:new Intl.NumberFormat("es-MX",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const percent=(value:number|null|undefined)=>value==null?NOT_AVAILABLE_YET:`${value.toFixed(1)}%`;
const count=(value:number|null|undefined)=>value==null?NOT_AVAILABLE_YET:String(value);
const validDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value);
const mexicoToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
function shiftDate(value:string,days:number){const [year,month,day]=value.split("-").map(Number);const date=new Date(Date.UTC(year,month-1,day+days,12));return date.toISOString().slice(0,10)}

export default function ReportsTool(){
 const {state:tools,recordExport}=useToolsRuntime();
 const {state}=useHouseRuntime();
 const [reportType,setReportType]=useState<ReportType>("DAILY_HOUSE");
 const [reportDate,setReportDate]=useState(state.operatingDate);
 const [financialFact,setFinancialFact]=useState<DailyFinancialFact|null>(null);
 const [financialLoading,setFinancialLoading]=useState(false);
 const [financialError,setFinancialError]=useState<string|null>(null);
 const [barItems,setBarItems]=useState<BarItemsReport|null>(null);
 const [barLoading,setBarLoading]=useState(false);
 const [barError,setBarError]=useState<string|null>(null);
 const isFinancial=reportType==="FINANCIAL";
 const isBar=reportType==="BAR";
 const usesReportDate=isFinancial||isBar;
 const today=mexicoToday();
 const period=usesReportDate?reportDate:state.operatingDate;
 const verified=state.tasks.filter(t=>t.status==="VERIFIED").length;
 const openTasks=state.tasks.filter(t=>t.status!=="VERIFIED").length;
 const guestOpen=state.guestCases.filter(g=>g.status!=="RESOLVED").length;
 const openExceptions=state.exceptions.filter(x=>x.status!=="RESOLVED").length;
 const cashVariance=state.cashRequests.reduce((sum,req)=>sum+Math.abs(calculateCashReconciliation(req.cashReleased,req.receipts,req.cashReturned).variance),0);
 const standardsPassed=state.standardAudits.filter(a=>a.status==="PASSED").length;
 const standardsFailed=state.standardAudits.filter(a=>a.status==="FAILED").length;
 const reliability=state.tasks.length?Math.round(verified/state.tasks.length*100):null;
 const publishedSchedule=tools.scheduleAssignments.filter(a=>a.status==="PUBLISHED").length;
 const publishedCalendar=tools.calendarEvents.filter(e=>e.status==="PUBLISHED").length;
 const chooseReportDate=(value:string)=>{if(!validDate(value))return;setReportDate(value>today?today:value)};
 const moveReportDate=(days:number)=>setReportDate(current=>{const next=shiftDate(current,days);return next>today?today:next});

 useEffect(()=>{
   if(!usesReportDate)return;
   let cancelled=false;
   setFinancialFact(null);setFinancialLoading(true);setFinancialError(null);
   fetch(`/api/reports/financial?date=${encodeURIComponent(period)}`,{cache:"no-store"}).then(async response=>{
     const payload=await response.json().catch(()=>null) as null|{ok?:boolean;fact?:DailyFinancialFact;error?:string};
     if(!response.ok||!payload?.ok||!payload.fact)throw new Error(payload?.error||`Financial report failed (${response.status}).`);
     if(!cancelled)setFinancialFact(payload.fact);
   }).catch(error=>{if(!cancelled){setFinancialFact(null);setFinancialError(error instanceof Error?error.message:"Financial report failed.")}}).finally(()=>{if(!cancelled)setFinancialLoading(false)});
   return()=>{cancelled=true};
 },[usesReportDate,period]);

 useEffect(()=>{
   if(!isBar)return;
   let cancelled=false;
   setBarItems(null);setBarLoading(true);setBarError(null);
   fetch(`/api/reports/bar-items?date=${encodeURIComponent(period)}`,{cache:"no-store"}).then(async response=>{
     const payload=await response.json().catch(()=>null) as BarItemsReport|BarItemsError|null;
     if(!response.ok||!payload?.ok||!("items" in payload))throw new Error(payload&&"error" in payload&&payload.error?payload.error:`Bar item report failed (${response.status}).`);
     if(!cancelled)setBarItems(payload);
   }).catch(error=>{if(!cancelled){setBarItems(null);setBarError(error instanceof Error?error.message:"Bar item report failed.")}}).finally(()=>{if(!cancelled)setBarLoading(false)});
   return()=>{cancelled=true};
 },[isBar,period]);

 const summary=useMemo<Array<[string,string|number]>>(()=>isFinancial?[
   ["Report",reportLabels[reportType]],["Property","Apapacho"],["Report date",period],["Financial completeness",financialFact?.completeness??(financialLoading?"LOADING":NOT_AVAILABLE_YET)],["House revenue",money(financialFact?.revenue.houseRevenue,financialFact?.currency)],["Room revenue",money(financialFact?.revenue.roomRevenue,financialFact?.currency)],["Bar revenue",money(financialFact?.revenue.barRevenue,financialFact?.currency)],["Occupancy",percent(financialFact?.rooms.occupancyPct)],["ADR",money(financialFact?.rooms.adr,financialFact?.currency)],["RevPAR",money(financialFact?.rooms.revpar,financialFact?.currency)],["Bar discounts",money(financialFact?.bar.discounts,financialFact?.currency)],["Bar orders",count(financialFact?.bar.orders)],["COGS","DEFERRED"]
 ]:isBar?[
   ["Report","Bar Report"],["Property","Apapacho"],["Report date",period],["Parrot item feed",barLoading?"LOADING":barItems?.freshness??NOT_AVAILABLE_YET],["Gross sales",money(financialFact?.bar.grossSales,financialFact?.currency)],["Discounts",money(financialFact?.bar.discounts,financialFact?.currency)],["Orders",count(financialFact?.bar.orders)],["Average order",money(financialFact?.bar.averageOrder,financialFact?.currency)],["Items sold",barItems?.summary.quantity??NOT_AVAILABLE_YET],["Distinct items",barItems?.summary.distinctItems??NOT_AVAILABLE_YET],["Item-line sales",money(barItems?.summary.lineRevenue,"MXN")],["COGS","DEFERRED"]
 ]:[
   ["Report",reportLabels[reportType]],["Property","Apapacho"],["Operating date",period],["Outcome reliability",reliability===null?NOT_AVAILABLE_YET:`${reliability}%`],["Recorded open outcomes",openTasks],["Recorded open exceptions",openExceptions],["Recorded open guest cases",guestOpen],["Recorded cash variance",`$${cashVariance} MXN`],["Published schedule assignments",publishedSchedule],["Published calendar objects",publishedCalendar],["Standards passed",standardsPassed],["Standards failed",standardsFailed]
 ],[isFinancial,isBar,reportType,period,financialFact,financialLoading,barItems,barLoading,reliability,openTasks,openExceptions,guestOpen,cashVariance,publishedSchedule,publishedCalendar,standardsPassed,standardsFailed]);

 const operationalAttention=[
   ...state.exceptions.filter(x=>x.status!=="RESOLVED").slice(0,8).map(x=>`${x.severity}: ${x.title} · ${x.owner} · ${x.deadline}`),
   cashVariance?`Recorded cash variance of $${cashVariance} MXN requires reconciliation.`:null,
   guestOpen?`${guestOpen} recorded guest-care case${guestOpen===1?"":"s"} remain open.`:null,
   standardsFailed?`${standardsFailed} recorded standard audit${standardsFailed===1?"":"s"} failed.`:null,
 ].filter(Boolean) as string[];
 const financialAttention=[
   financialError,
   financialFact&&financialFact.completeness!=="COMPLETE"?`Financial fact is ${financialFact.completeness.toLowerCase()}; House revenue is withheld unless both room and bar revenue are verified.`:null,
   financialFact&&!["LIVE","PARTIAL"].includes(financialFact.sources.cloudbeds.status)?`Cloudbeds financial source: ${financialFact.sources.cloudbeds.status} · ${financialFact.sources.cloudbeds.message}`:null,
   financialFact&&financialFact.sources.parrot.status!=="LIVE"?`Parrot financial source: ${financialFact.sources.parrot.status} · ${financialFact.sources.parrot.message}`:null,
 ].filter(Boolean) as string[];
 const barAttention=[
   barError,
   barItems?.warning||null,
   barItems?.coverage.truncated?"Parrot pagination limit was reached. The sold-item list may be incomplete.":null,
   financialError?`Bar KPI feed: ${financialError}`:null,
   financialFact&&financialFact.sources.parrot.status!=="LIVE"?`Parrot financial source: ${financialFact.sources.parrot.status} · ${financialFact.sources.parrot.message}`:null,
 ].filter(Boolean) as string[];
 const attention=isFinancial?financialAttention:isBar?barAttention:operationalAttention;
 const filename=`house-os-${reportType.toLowerCase().replaceAll("_","-")}-${period}`;
 const dataStatus=isFinancial?"Canonical Cloudbeds + Parrot source data; COGS intentionally deferred":isBar?"Parrot finished orders + active sold-item lines; COGS intentionally deferred":"House OS recorded data only; no simulated values";
 const record=(format:string)=>recordExport({reportType,period,format,generatedBy:state.role,dataStatus});
 const exportCsv=()=>{const rows:Array<Array<string|number>>=[["Metric","Value"],...summary,...attention.map((x,i)=>[`Attention ${i+1}`,x])];if(isBar){rows.push([], ["Hour","Beer","Everything else"],...(barItems?.hourlyMix||[]).map(row=>[row.hour,row.beer,row.other]),[], ["Item","Category","Quantity sold","Item-line sales (MXN)"],...(barItems?.items||[]).map(item=>[item.name,item.category||"Uncategorized",item.quantity,item.revenue]));}download(`${filename}.csv`,rows.map(r=>r.map(q).join(",")).join("\n"),"text/csv;charset=utf-8");record("CSV")};
 const exportJson=()=>{download(`${filename}.json`,JSON.stringify({metadata:{reportType,title:reportLabels[reportType],property:"Apapacho",period,generatedAt:new Date().toISOString(),generatedBy:state.role,dataStatus},summary:Object.fromEntries(summary),attention,financialFact:isFinancial?financialFact:null,bar:isBar?{financial:financialFact,items:barItems}:null,sourceData:isFinancial?{financialFact}:isBar?{financialFact,barItems}:{tasks:state.tasks,exceptions:state.exceptions,guestCases:state.guestCases,payments:state.payments,cashRequests:state.cashRequests,standards:state.standardAudits,schedule:tools.scheduleAssignments,calendar:tools.calendarEvents,marketing:tools.marketingItems}},null,2),"application/json");record("JSON")};
 const printPdf=()=>{record("PRINT/PDF");window.print()};
 const copySummary=async()=>{await navigator.clipboard.writeText(`${reportLabels[reportType]} · Apapacho · ${period}\n\n${summary.map(([k,v])=>`${k}: ${v}`).join("\n")}\n\nAttention:\n${attention.length?attention.map(x=>`- ${x}`).join("\n"):"No recorded attention items."}`);record("CLIPBOARD")};

 return <div className="page tools-page"><PageHeader eyebrow="Tools / 07 · REAL RECORDED DATA ONLY" title="Reports" right={<>current House OS records → review → export<br/>financial facts use Cloudbeds + Parrot; Bar Report uses Parrot sold-item truth</>}/><ToolsNav/>
   <div className="tool-grid">
    <section className="card tool-full no-print"><div className="tool-toolbar"><div className="tool-toolbar-left"><select value={reportType} onChange={e=>setReportType(e.target.value as ReportType)}>{reportTypes.map(t=><option value={t} key={t}>{reportLabels[t]}</option>)}</select>{usesReportDate?<><button className="btn" type="button" aria-label="Previous report date" onClick={()=>moveReportDate(-1)}>←</button><label className="policy">Report date <input type="date" value={reportDate} max={today} onChange={e=>chooseReportDate(e.target.value)} aria-label={`${isBar?"Bar":"Financial"} report date`}/></label><button className="btn" type="button" aria-label="Next report date" disabled={reportDate>=today} onClick={()=>moveReportDate(1)}>→</button><button className="btn" type="button" disabled={reportDate===today} onClick={()=>setReportDate(today)}>Today</button></>:<span className="policy">Operating date: {period}</span>}</div><div className="tool-toolbar-right"><button className="btn" onClick={copySummary}>Copy summary</button><button className="btn primary" onClick={printPdf}>Print / Save PDF</button></div></div></section>

    {isFinancial?<section className="card report-hero"><div><span>Financial state</span><b>{financialLoading?"LOADING":financialFact?.completeness||"UNAVAILABLE"}</b><small>source completeness</small></div><div><span>House revenue</span><b>{money(financialFact?.revenue.houseRevenue,financialFact?.currency)}</b><small>rooms + Parrot bar only when both verified</small></div><div><span>Room revenue</span><b>{money(financialFact?.revenue.roomRevenue,financialFact?.currency)}</b><small>Cloudbeds Daily Financial</small></div><div><span>Bar revenue</span><b>{money(financialFact?.revenue.barRevenue,financialFact?.currency)}</b><small>Parrot finished orders</small></div><div><span>Occupancy</span><b>{percent(financialFact?.rooms.occupancyPct)}</b><small>Cloudbeds reporting</small></div></section>:isBar?<section className="card report-hero"><div><span>Bar state</span><b>{barLoading?"LOADING":barItems?.freshness||financialFact?.sources.parrot.status||"UNAVAILABLE"}</b><small>Parrot source state</small></div><div><span>Gross sales</span><b>{money(financialFact?.bar.grossSales,financialFact?.currency)}</b><small>Parrot finished orders</small></div><div><span>Orders</span><b>{count(financialFact?.bar.orders)}</b><small>finished orders</small></div><div><span>Items sold</span><b>{barItems?.summary.quantity??NOT_AVAILABLE_YET}</b><small>active sold-item quantity</small></div><div><span>Distinct items</span><b>{barItems?.summary.distinctItems??NOT_AVAILABLE_YET}</b><small>complete item list below</small></div></section>:<section className="card report-hero"><div><span>Report state</span><b>RECORDED</b><small style={{font:"7px var(--mono)",color:"#9a988f"}}>NO SIMULATED VALUES</small></div><div><span>Outcome reliability</span><b>{reliability===null?NOT_AVAILABLE_YET:`${reliability}%`}</b><small>{verified} verified records</small></div><div><span>Open outcomes</span><b>{openTasks}</b><small>House OS records</small></div><div><span>Open guest cases</span><b>{guestOpen}</b><small>House OS records</small></div><div><span>Cash variance</span><b>${cashVariance}</b><small>recorded advances only</small></div></section>}

    {isFinancial?<section className="card tool-main"><div className="cardhead"><h3>Financial Report</h3><span>Apapacho · {period}</span></div>{financialLoading&&!financialFact?<div className="report-section"><h4>Loading financial truth</h4><p className="policy">Reading canonical Cloudbeds Daily Financial reporting and Parrot POS sales for this service date.</p></div>:financialError&&!financialFact?<div className="report-section"><h4>Financial data unavailable</h4><p className="policy">{financialError}</p></div>:financialFact?<><div className="report-section"><h4>Revenue</h4><div className="report-kpis"><div className="report-kpi"><b>{money(financialFact.revenue.houseRevenue,financialFact.currency)}</b><span>House revenue</span></div><div className="report-kpi"><b>{money(financialFact.revenue.roomRevenue,financialFact.currency)}</b><span>room revenue</span></div><div className="report-kpi"><b>{money(financialFact.revenue.barRevenue,financialFact.currency)}</b><span>bar revenue</span></div><div className="report-kpi"><b>{financialFact.revenue.roomSharePct==null?NOT_AVAILABLE_YET:`${financialFact.revenue.roomSharePct}% / ${financialFact.revenue.barSharePct}%`}</b><span>rooms / bar mix</span></div></div></div><div className="report-section"><h4>Rooms</h4><div className="rows"><div className="row"><div><b>Occupancy · {percent(financialFact.rooms.occupancyPct)}</b><p>Cloudbeds reporting for the selected service date.</p></div><span className="mini-tag">Cloudbeds</span></div><div className="row"><div><b>ADR · {money(financialFact.rooms.adr,financialFact.currency)}</b><p>Cloudbeds production reporting; House OS does not recalculate ADR from ledger transactions.</p></div><span className="mini-tag">ADR</span></div><div className="row"><div><b>RevPAR · {money(financialFact.rooms.revpar,financialFact.currency)}</b><p>Cloudbeds production reporting.</p></div><span className="mini-tag">RevPAR</span></div></div></div><div className="report-section"><h4>Bar</h4><div className="report-kpis"><div className="report-kpi"><b>{money(financialFact.bar.grossSales,financialFact.currency)}</b><span>gross sales</span></div><div className="report-kpi"><b>{money(financialFact.bar.discounts,financialFact.currency)}</b><span>discounts</span></div><div className="report-kpi"><b>{count(financialFact.bar.orders)}</b><span>orders</span></div><div className="report-kpi"><b>{money(financialFact.bar.averageOrder,financialFact.currency)}</b><span>average order</span></div></div></div><div className="report-section"><h4>Reconciliation boundary</h4><div className="rows"><div className="row"><div><b>Cloudbeds reported total revenue · {money(financialFact.revenue.cloudbedsReportedTotalRevenue,financialFact.currency)}</b><p>Shown for reconciliation only. It is not added to Parrot revenue because House OS has not yet proved which Cloudbeds items/services overlap with Parrot.</p></div><span className="mini-tag orange">no double count</span></div><div className="row"><div><b>COGS · DEFERRED</b><p>{financialFact.costs.reason}</p></div><span className="mini-tag orange">withheld</span></div></div></div><div className="report-section"><h4>Source integrity</h4><div className="rows"><div className="row"><div><b>Cloudbeds · {financialFact.sources.cloudbeds.status}</b><p>{financialFact.sources.cloudbeds.message}</p></div><span className="mini-tag">rooms</span></div><div className="row"><div><b>Parrot · {financialFact.sources.parrot.status}</b><p>{financialFact.sources.parrot.message}</p></div><span className="mini-tag">bar</span></div></div><p className="policy" style={{marginTop:10}}>{financialFact.revenue.combinationRule}</p></div></>:<p className="policy">No canonical financial fact is available for this date.</p>}</section>:isBar?<section className="card tool-main"><div className="cardhead"><h3>Bar Report</h3><span>Apapacho · {period}</span></div><div className="report-section"><h4>Bar performance</h4><div className="report-kpis"><div className="report-kpi"><b>{money(financialFact?.bar.grossSales,financialFact?.currency)}</b><span>gross sales</span></div><div className="report-kpi"><b>{money(financialFact?.bar.discounts,financialFact?.currency)}</b><span>discounts</span></div><div className="report-kpi"><b>{count(financialFact?.bar.orders)}</b><span>orders</span></div><div className="report-kpi"><b>{money(financialFact?.bar.averageOrder,financialFact?.currency)}</b><span>average order</span></div></div></div><div className="report-section"><h4>Drinks sold by hour</h4>{barLoading&&!barItems?<p className="policy">Loading hourly sold-item mix from Parrot.</p>:<BarHourlyMixChart rows={barItems?.hourlyMix||[]}/>}</div><div className="report-section"><h4>All items sold</h4>{barLoading&&!barItems?<p className="policy">Loading every active sold-item line from finished Parrot orders for this service date.</p>:barError&&!barItems?<p className="policy">{barError}</p>:barItems?.items.length?<><div style={{overflowX:"auto"}}><table className="table"><thead><tr><th>Item</th><th>Category</th><th>Quantity sold</th><th>Item-line sales</th></tr></thead><tbody>{barItems.items.map(item=><tr key={`${item.name}::${item.category||""}`}><td><b>{item.name}</b></td><td>{item.category||"Uncategorized"}</td><td>{item.quantity}</td><td>{money(item.revenue,"MXN")}</td></tr>)}</tbody></table></div><p className="policy" style={{marginTop:10}}>{barItems.summary.distinctItems} distinct items · {barItems.summary.quantity} units/items sold · {money(barItems.summary.lineRevenue,"MXN")} item-line sales. This is the complete aggregated item list returned by Parrot, not a top-items sample.</p></>:<p className="policy">No active item lines from finished Parrot orders were recorded for this date.</p>}{barItems?.coverage.truncated?<p className="policy"><b>Coverage warning:</b> Parrot pagination reached House OS&apos;s safety limit, so this list must not be treated as complete.</p>:null}</div><div className="report-section"><h4>Source integrity</h4><div className="rows"><div className="row"><div><b>Sold-item feed · {barItems?.freshness||"UNAVAILABLE"}</b><p>{barItems?`${barItems.coverage.ordersFetched} orders fetched · ${barItems.coverage.itemsFetched} raw item lines fetched · refreshed ${new Date(barItems.asOf).toLocaleString()}`:"Waiting for Parrot sold-item truth."}</p></div><span className="mini-tag">Parrot</span></div><div className="row"><div><b>Financial feed · {financialFact?.sources.parrot.status||"UNAVAILABLE"}</b><p>{financialFact?.sources.parrot.message||financialError||"Waiting for Parrot financial truth."}</p></div><span className="mini-tag">sales</span></div><div className="row"><div><b>COGS · DEFERRED</b><p>Inventory consumption and gross margin remain withheld until House OS has a trustworthy beginning inventory + purchases/transfers + ending inventory chain.</p></div><span className="mini-tag orange">withheld</span></div></div></div></section>:<section className="card tool-main"><div className="cardhead"><h3>{reportLabels[reportType]}</h3><span>Apapacho · {period}</span></div><div className="report-section"><h4>Recorded summary</h4><div className="report-kpis"><div className="report-kpi"><b>{state.tasks.length}</b><span>recorded outcomes</span></div><div className="report-kpi"><b>{openExceptions}</b><span>open exceptions</span></div><div className="report-kpi"><b>{publishedCalendar}</b><span>published calendar objects</span></div><div className="report-kpi"><b>{publishedSchedule}</b><span>published staff assignments</span></div></div></div><div className="report-section"><h4>Attention</h4><div className="rows">{attention.length?attention.map(x=><div className="row" key={x}><div><b>{x}</b><p>Included because a real House OS record remains unresolved or requires action.</p></div><span className="mini-tag orange">attention</span></div>):<div className="row"><div><b>No recorded attention item in this House OS snapshot.</b><p>This is not interpreted as proof that every external condition is healthy.</p></div></div>}</div></div><div className="report-section"><h4>Data boundary</h4><p className="policy">This report exports only data actually recorded in House OS. It does not invent occupancy, financial performance, event results, guest sentiment or learning conclusions.</p></div></section>}

    <section className="card tool-side no-print"><div className="cardhead"><h3>Export</h3><span>current snapshot</span></div>{(isFinancial||isBar)&&attention.length?<div className="report-section"><h4>{isBar?"Bar":"Financial"} attention</h4><div className="rows">{attention.map(x=><div className="row" key={x}><div><b>{x}</b></div><span className="mini-tag orange">attention</span></div>)}</div></div>:null}<div className="export-grid" style={{gridTemplateColumns:"1fr"}}><div className="export-option"><b>PDF</b><p>Use the browser print pipeline to save the current factual snapshot.</p><button className="btn primary" onClick={printPdf}>Print / Save PDF</button></div><div className="export-option"><b>CSV</b><p>{isBar?"Includes the hourly Beer vs Everything else series and complete sold-item table.":"Spreadsheet-compatible export of current report metrics and attention items."}</p><button className="btn" onClick={exportCsv}>Download CSV</button></div><div className="export-option"><b>Structured JSON</b><p>Export report metadata and the underlying House OS records.</p><button className="btn" onClick={exportJson}>Download JSON</button></div><div className="export-option"><b>Excel .xlsx</b><p>{NOT_AVAILABLE_YET}. True Excel export remains separate v1 work.</p></div></div></section>

    <section className="card tool-full no-print"><div className="cardhead"><h3>Export history</h3><span>{tools.exportHistory.length} recorded distributions</span></div>{tools.exportHistory.length?<div className="export-history"><table className="table"><thead><tr><th>Generated</th><th>Report</th><th>Period</th><th>Format</th><th>By</th><th>Data status</th></tr></thead><tbody>{tools.exportHistory.map(x=><tr key={x.id}><td>{new Date(x.generatedAt).toLocaleString()}</td><td>{reportLabels[x.reportType]}</td><td>{x.period}</td><td>{x.format}</td><td>{x.generatedBy}</td><td>{x.dataStatus}</td></tr>)}</tbody></table></div>:<p className="policy">No report export has been generated in this production-truth state yet.</p>}</section>
   </div>
  </div>;
}