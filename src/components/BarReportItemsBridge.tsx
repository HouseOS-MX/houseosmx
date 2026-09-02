"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {BarAlcoholProfitPanel} from "@/components/BarAlcoholProfitPanel";
import {BarHourlyMixChart} from "@/components/BarHourlyMixChart";
import type {BarHourlyDrinkMix} from "@/domain/bar-drink-mix";

type SoldItem={name:string;category:string|null;quantity:number;revenue:number};
type SoldItemsReport={ok:true;date:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;summary:{distinctItems:number;quantity:number;lineRevenue:number};items:SoldItem[];hourlyMix:BarHourlyDrinkMix[];coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null}};
type ReportMode="FINANCIAL"|"BAR"|null;

const money=(value:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",maximumFractionDigits:0}).format(value);
const q=(value:string|number)=>`"${String(value).replaceAll('"','""')}"`;

export function BarReportItemsBridge(){
  const pathname=usePathname();
  const [host,setHost]=useState<HTMLElement|null>(null);
  const [mode,setMode]=useState<ReportMode>(null);
  const [date,setDate]=useState<string|null>(null);
  const [report,setReport]=useState<SoldItemsReport|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState<string|null>(null);
  const hiddenLegacy=useRef(new Map<HTMLElement,string>());
  const hideLegacy=(node:HTMLElement|null|undefined)=>{if(!node||hiddenLegacy.current.has(node))return;hiddenLegacy.current.set(node,node.style.display);node.style.display="none";};
  const restoreLegacy=()=>{for(const [node,display] of hiddenLegacy.current)if(node.isConnected)node.style.display=display;hiddenLegacy.current.clear();};

  useEffect(()=>{
    if(pathname!=="/tools/reports"){restoreLegacy();setMode(null);setDate(null);setHost(current=>{current?.remove();return null});return;}
    let disposed=false,frame=0;
    const sync=()=>{
      if(disposed)return;
      const select=document.querySelector<HTMLSelectElement>(".tools-page .tool-toolbar select");
      const nextMode:ReportMode=select?.value==="FINANCIAL"?"FINANCIAL":select?.value==="BAR"?"BAR":null;
      if(nextMode!=="BAR")restoreLegacy();
      const input=nextMode?document.querySelector<HTMLInputElement>(`input[aria-label="${nextMode==="BAR"?"Bar":"Financial"} report date"]`):null;
      const nextDate=nextMode&&input?.value?input.value:null;
      setMode(nextMode);setDate(nextDate);
      if(!nextMode){setHost(current=>{current?.remove();return null});return;}
      const main=document.querySelector<HTMLElement>(".tools-page .tool-main");
      const wanted=nextMode==="BAR"?"Bar performance":"Bar";
      const anchor=[...(main?.querySelectorAll<HTMLElement>(".report-section")||[])].find(section=>section.querySelector("h4")?.textContent?.trim()===wanted);
      if(!main||!anchor){frame=window.requestAnimationFrame(sync);return;}
      if(nextMode==="BAR"){
        hideLegacy(document.querySelector<HTMLElement>(".tools-page .report-hero"));
        hideLegacy(anchor);
      }
      setHost(current=>{
        if(current?.isConnected&&current.previousElementSibling===anchor)return current;
        current?.remove();const node=document.createElement("div");node.className="bar-report-items-host311";anchor.insertAdjacentElement("afterend",node);return node;
      });
    };
    const observer=new MutationObserver(sync);observer.observe(document.body,{childList:true,subtree:true});
    document.addEventListener("change",sync,true);document.addEventListener("input",sync,true);sync();
    return()=>{disposed=true;observer.disconnect();document.removeEventListener("change",sync,true);document.removeEventListener("input",sync,true);if(frame)window.cancelAnimationFrame(frame);restoreLegacy();setHost(current=>{current?.remove();return null})};
  },[pathname]);

  useEffect(()=>{
    if(!mode||!date){setReport(null);setError(null);return;}
    let cancelled=false;setLoading(true);setError(null);
    fetch(`/api/reports/bar-items?date=${encodeURIComponent(date)}`,{cache:"no-store"}).then(async response=>{
      const body=await response.json().catch(()=>null) as SoldItemsReport|{ok?:false;error?:string}|null;
      if(!response.ok||!body?.ok)throw new Error(body&&"error" in body&&body.error?body.error:`Bar items failed (${response.status}).`);
      if(!cancelled)setReport(body as SoldItemsReport);
    }).catch(reason=>{if(!cancelled){setReport(null);setError(reason instanceof Error?reason.message:"Bar items unavailable.")}}).finally(()=>{if(!cancelled)setLoading(false)});
    return()=>{cancelled=true};
  },[mode,date]);

  const totals=useMemo(()=>report?`${report.summary.distinctItems} distinct item${report.summary.distinctItems===1?"":"s"} · ${report.summary.quantity} units sold · ${money(report.summary.lineRevenue)} item-line sales`:null,[report]);
  const exportCsv=()=>{
    if(!report)return;
    const rows=[["Item","Category","Quantity sold","Item-line sales"],...report.items.map(item=>[item.name,item.category||"Uncategorized",item.quantity,item.revenue])];
    const blob=new Blob([rows.map(row=>row.map(q).join(",")).join("\n")],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=`apapacho-bar-items-${report.date}.csv`;a.click();URL.revokeObjectURL(url);
  };

  if(!host||!mode||!date)return null;
  if(mode==="BAR")return createPortal(<><section className="report-section"><BarAlcoholProfitPanel date={date} heading="Bar sales + beer / alcohol profit"/></section><section className="report-section"><h4>Drinks sold by hour</h4>{loading&&!report?<p className="policy">Loading hourly sold-item mix from Parrot…</p>:error&&!report?<p className="policy">{error}</p>:<BarHourlyMixChart rows={report?.hourlyMix||[]}/>}</section></>,host);

  return createPortal(<><section className="report-section"><BarAlcoholProfitPanel date={date}/></section><section className="report-section bar-report-items311">
    <div className="bar-report-items-head311"><div><h4>All items sold</h4><p className="policy">Parrot active item lines from finished orders · {date}</p></div><button className="btn no-print" type="button" disabled={!report} onClick={exportCsv}>Export item list CSV</button></div>
    {loading&&!report?<p className="policy">Loading complete sold-item list from Parrot…</p>:error?<div className="bar-report-items-warning311"><b>Item list unavailable</b><span>{error}</span></div>:report?<>
      <div className="bar-report-items-summary311"><b>{totals}</b><span>{report.freshness}{report.coverage.rateLimitRemaining==null?"":` · Parrot rate limit remaining ${report.coverage.rateLimitRemaining}`}</span></div>
      {(report.coverage.truncated||report.warning)&&<div className="bar-report-items-warning311"><b>{report.coverage.truncated?"List may be incomplete":"Stale source fallback"}</b><span>{report.coverage.truncated?`Parrot pagination hit the ${report.coverage.itemsFetched}-item fetch boundary. House OS will not describe this as a complete list.`:report.warning}</span></div>}
      {report.items.length?<div className="bar-report-items-table-wrap311"><table className="bar-report-items-table311"><thead><tr><th>Item</th><th>Category</th><th>Qty sold</th><th>Item-line sales</th></tr></thead><tbody>{report.items.map(item=><tr key={`${item.name}-${item.category||""}`}><td><b>{item.name}</b></td><td>{item.category||"Uncategorized"}</td><td>{item.quantity}</td><td>{money(item.revenue)}</td></tr>)}</tbody></table></div>:<p className="policy">No active items from finished Parrot orders were recorded for this service date.</p>}
    </>:null}
  </section></>,host);
}
