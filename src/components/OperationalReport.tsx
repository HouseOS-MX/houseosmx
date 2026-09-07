"use client";
import {useEffect,useState} from "react";
import type {OperationalReport as Report} from "@/domain/operational-report";
import type {ReportType} from "@/domain/tools";

export function OperationalReport({reportType}:{reportType:ReportType}){
 const [data,setData]=useState<Report|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[canExport,setCanExport]=useState(false);
 useEffect(()=>{let active=true;setData(null);setError("");void fetch(`/api/reports/operational?reportType=${encodeURIComponent(reportType)}`,{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Report unavailable.");if(active){setData(body.report);setCanExport(body.canExport);}}).catch(error=>{if(active)setError(error instanceof Error?error.message:"Report unavailable.");});return()=>{active=false;};},[reportType]);
 const download=async(format:"CSV"|"JSON")=>{
  if(busy)return;setBusy(true);setError("");
  try{const response=await fetch("/api/reports/operational",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({reportType,format})}),body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||"Export failed.");setData(body.report);const blob=new Blob([format==="CSV"?body.csv:JSON.stringify(body.report,null,2)],{type:format==="CSV"?"text/csv;charset=utf-8":"application/json"}),url=URL.createObjectURL(blob),anchor=document.createElement("a");anchor.href=url;anchor.download=`house-os-${reportType.toLowerCase().replaceAll("_","-")}-${body.report.operatingDate}.${format.toLowerCase()}`;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  catch(error){setError(error instanceof Error?error.message:"Export failed.");}finally{setBusy(false);}
 };
 return <div>
  {error&&<p role="alert" className="policy">{error}</p>}
  {!data&&!error&&<p>Loading recorded operations…</p>}
  {data&&<><section className="card"><div className="cardhead"><h3>{reportType.replaceAll("_"," ")} report</h3><span>{data.mode} · {data.operatingDate}</span></div><p className="policy">{data.scope}</p>{data.mode==="DEVELOPMENT"&&<p className="policy"><b>DEVELOPMENT:</b> Records may be synthetic rehearsal data. They are not staff performance findings.</p>}<p>Generated {new Date(data.generatedAt).toLocaleString()}</p><div className="report-kpis">{Object.entries(data.summary).map(([label,value])=><div className="report-kpi" key={label}><b>{value??"Unavailable"}</b><span>{label}</span></div>)}</div><div className="actions no-print" style={{marginTop:12}}><button className="btn" disabled={!canExport||busy} onClick={()=>void download("CSV")}>Download CSV</button><button className="btn" disabled={!canExport||busy} onClick={()=>void download("JSON")}>Download JSON</button><button className="btn" onClick={()=>window.print()}>Print / Save PDF</button></div></section>
   <section className="card"><div className="cardhead"><h3>Attention</h3><span>{data.attention.length}</span></div>{data.attention.length?<ul>{data.attention.map((item,index)=><li key={index}>{item}</li>)}</ul>:<p>No unresolved attention item was found in the available recorded sources.</p>}</section>
   {data.sections.map(section=>{const columns=[...new Set(section.rows.flatMap(row=>Object.keys(row)))];return <section className="card" key={section.title}><div className="cardhead"><h3>{section.title}</h3><span>{section.rows.length} records</span></div>{section.rows.length?<div style={{overflowX:"auto"}}><table className="table"><thead><tr>{columns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{section.rows.map((row,index)=><tr key={index}>{columns.map(column=><td key={column}>{row[column]??"—"}</td>)}</tr>)}</tbody></table></div>:<p>No rows in this available snapshot. Check source coverage below.</p>}</section>;})}
   <section className="card"><h3>Source coverage</h3>{data.sources.map(source=><p key={source.name}><b>{source.name} · {source.status}</b><br/>{source.detail}</p>)}</section>
  </>}
 </div>;
}
