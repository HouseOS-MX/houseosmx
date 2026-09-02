"use client";

import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import type {AlcoholEconomics} from "@/domain/bar-alcohol";

type BarSnapshot={
 ok:true;date:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 summary:{revenue:number;grossSales:number;discounts:number;finishedOrders:number;customers:number;itemsSold:number;averageOrder:number};
 alcohol:AlcoholEconomics;
 coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};

const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0});
const pct=(value:number|null)=>value===null?"—":`${value.toFixed(1)}%`;
const csv=(value:string|number|null)=>`"${String(value??"").replaceAll('"','""')}"`;

export default function BarReportPage(){
 const router=useRouter();const {state}=useHouseRuntime();
 const [date,setDate]=useState(state.operatingDate),[snapshot,setSnapshot]=useState<BarSnapshot|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(false);
 useEffect(()=>{let active=true;setLoading(true);setError("");fetch(`/api/reports/bar?date=${encodeURIComponent(date)}`,{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Bar report unavailable.");if(active)setSnapshot(payload.snapshot as BarSnapshot)}).catch(reason=>{if(active){setSnapshot(null);setError(reason instanceof Error?reason.message:"Bar report unavailable.")}}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[date]);
 const alcohol=snapshot?.alcohol.alcohol,beer=snapshot?.alcohol.beer;
 const exportCsv=()=>{if(!snapshot)return;const rows=[
  ["Bar Report","Apapacho"],["Date",snapshot.date],["As of",snapshot.asOf],["Bar revenue",snapshot.summary.revenue],["Gross sales",snapshot.summary.grossSales],["Discounts",snapshot.summary.discounts],["Orders",snapshot.summary.finishedOrders],
  ["Alcohol sales",alcohol?.sales??null],["Alcohol matched sales",alcohol?.matchedSales??null],["Estimated alcohol cost",alcohol?.estimatedCost??null],["Estimated alcohol gross profit",alcohol?.estimatedGrossProfit??null],["Alcohol margin %",alcohol?.grossMarginPct??null],["Alcohol cost coverage %",alcohol?.costCoveragePct??null],
  ["Beer sales",beer?.sales??null],["Beer matched sales",beer?.matchedSales??null],["Estimated beer cost",beer?.estimatedCost??null],["Estimated beer gross profit",beer?.estimatedGrossProfit??null],["Beer margin %",beer?.grossMarginPct??null],["Beer cost coverage %",beer?.costCoveragePct??null],
  ["Cost source status",snapshot.alcohol.costSource.status],["Cost source message",snapshot.alcohol.costSource.message],
 ];const blob=new Blob([rows.map(row=>row.map(csv).join(",")).join("\n")],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=`apapacho-bar-report-${snapshot.date}.csv`;a.click();URL.revokeObjectURL(url)};
 return <div className="page bar-page"><div className="pagehead"><div><div className="eyebrow">Bar performance report · PARROT SALES + DIRECT ALCOHOL COSTS</div><h1>Bar Report</h1></div><div className="right">{snapshot?`PARROT ${snapshot.freshness}`:"PARROT"}<br/>Apapacho · beer + alcohol cost scope</div></div><div className="grid">
  <section className="card bar-now no-print"><div className="tool-toolbar"><div className="tool-toolbar-left"><button className="btn" onClick={()=>router.push("/operations/bar")}>← Bar dashboard</button><label className="field"><span>Service date</span><input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label></div><div className="tool-toolbar-right"><button className="btn" disabled={!snapshot} onClick={exportCsv}>Export CSV</button><button className="btn primary" disabled={!snapshot} onClick={()=>window.print()}>Print / Save PDF</button></div></div></section>

  {loading&&<section className="card bar-now"><div className="cardhead"><h3>Loading Bar Report</h3><span>PARROT</span></div><p className="policy">Reading finished sales and the latest cached Parrot supply-cost catalog.</p></section>}
  {error&&<section className="card bar-now"><div className="cardhead"><h3>Bar Report unavailable</h3><span>ATTENTION</span></div><p className="policy">{error}</p></section>}

  {snapshot&&<>
   <section className="card bar-hero"><div className="lead"><span>Bar revenue</span><b>{money.format(snapshot.summary.revenue)}</b><small>finished Parrot orders · after discounts</small></div><div><span>Alcohol sales</span><b>{money.format(snapshot.alcohol.alcohol.sales)}</b><small>beer + classified alcohol sales</small></div><div><span>Est. alcohol GP</span><b>{snapshot.alcohol.alcohol.estimatedGrossProfit===null?"—":money.format(snapshot.alcohol.alcohol.estimatedGrossProfit)}</b><small>covered sales only</small></div><div><span>Alcohol margin</span><b>{pct(snapshot.alcohol.alcohol.grossMarginPct)}</b><small>matched sales only</small></div><div><span>Cost coverage</span><b>{pct(snapshot.alcohol.alcohol.costCoveragePct)}</b><small>share of alcohol sales with direct cost</small></div><div><span>Beer margin</span><b>{pct(snapshot.alcohol.beer.grossMarginPct)}</b><small>matched beer sales</small></div></section>

   <section className="card bar-manager"><div className="cardhead"><h3>Alcohol economics</h3><span>{snapshot.alcohol.costSource.status}</span></div><div className="manager-grid"><div><span>Alcohol sales</span><b>{money.format(snapshot.alcohol.alcohol.sales)}</b><small>{snapshot.alcohol.alcohol.units} units classified</small></div><div><span>Matched sales</span><b>{money.format(snapshot.alcohol.alcohol.matchedSales)}</b><small>{snapshot.alcohol.alcohol.matchedUnits} units with cost</small></div><div><span>Est. alcohol cost</span><b>{snapshot.alcohol.alcohol.estimatedCost===null?"—":money.format(snapshot.alcohol.alcohol.estimatedCost)}</b><small>direct Parrot supply cost only</small></div><div><span>Est. gross profit</span><b>{snapshot.alcohol.alcohol.estimatedGrossProfit===null?"—":money.format(snapshot.alcohol.alcohol.estimatedGrossProfit)}</b><small>matched sales − estimated cost</small></div></div><div className="divider"/><p className="policy">{snapshot.alcohol.costBasis}</p><p className="policy"><b>Cost source:</b> {snapshot.alcohol.costSource.message}</p></section>

   <section className="card bar-manager"><div className="cardhead"><h3>Beer economics</h3><span>{pct(snapshot.alcohol.beer.costCoveragePct)} COST COVERAGE</span></div><div className="manager-grid"><div><span>Beer sales</span><b>{money.format(snapshot.alcohol.beer.sales)}</b><small>{snapshot.alcohol.beer.units} units</small></div><div><span>Est. beer cost</span><b>{snapshot.alcohol.beer.estimatedCost===null?"—":money.format(snapshot.alcohol.beer.estimatedCost)}</b><small>direct piece/unit matches</small></div><div><span>Est. beer GP</span><b>{snapshot.alcohol.beer.estimatedGrossProfit===null?"—":money.format(snapshot.alcohol.beer.estimatedGrossProfit)}</b><small>covered beer sales</small></div><div><span>Beer margin</span><b>{pct(snapshot.alcohol.beer.grossMarginPct)}</b><small>covered beer sales</small></div></div></section>

   <section className="card bar-stock"><div className="cardhead"><h3>Alcohol cost gaps</h3><span>{snapshot.alcohol.unmatchedItems.length?`${snapshot.alcohol.unmatchedItems.length} UNMATCHED ITEMS`:"FULL DIRECT COVERAGE"}</span></div>{snapshot.alcohol.unmatchedItems.length?<div>{snapshot.alcohol.unmatchedItems.map(item=><div className="now-row" key={`${item.name}-${item.category}`}><span className="markstate">×{item.quantity}</span><div><b>{item.name}</b><p>{item.category||"No category"} · no unique direct piece/unit supply cost match</p></div><span className="due">{money.format(item.revenue)}</span></div>)}</div>:<p className="policy">Every classified alcohol item sold in this report has a unique direct Parrot supply cost match.</p>}</section>

   <section className="card bar-service"><div className="cardhead"><h3>Accounting boundary</h3><span>ESTIMATED · NOT FULL BAR COGS</span></div><p className="policy">This report calculates beer and alcohol gross profit only where House OS can prove a direct unit-cost match from Parrot supplies. It does not estimate cocktail recipes, shot pour sizes, mixers, waste, comps, labor or total bar operating profit. Full bar COGS remains deferred until those inputs are controlled.</p><p className="policy">Coverage: {snapshot.coverage.ordersFetched} orders · {snapshot.coverage.itemsFetched} order items{snapshot.coverage.truncated?" · sales API page cap reached":""}.</p></section>
  </>}
 </div></div>;
}
