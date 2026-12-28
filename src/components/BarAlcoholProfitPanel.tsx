"use client";

import styles from './BarProfitability.module.css';
import {Fragment,useEffect,useState} from "react";
import {BarHourlyMixChart} from "@/components/BarHourlyMixChart";
import type {BarDashboardDay as Payload} from '@/domain/bar-dashboard-day';
import {BarYesterdayGuestYield} from './BarGuestYield';
import type {BarGuestYield} from '@/domain/bar-guest-yield';
const money=(value:number|null)=>value===null?"—":new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",maximumFractionDigits:0}).format(value);
const pct=(value:number|null)=>value===null?"—":`${value.toFixed(1)}%`;
const clock=(value:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}).format(new Date(value));
const LIVE_POLL_MS=30_000;

export function BarAlcoholProfitPanel({date,heading="Bar sales + beer / alcohol profitability",showHourly=false}:{date:string;heading?:string;showHourly?:boolean}){
 const [data,setData]=useState<Payload|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null);
 useEffect(()=>{let cancelled=false;const load=()=>{fetch(`/api/reports/bar-alcohol?date=${encodeURIComponent(date)}`,{cache:"no-store"}).then(async response=>{const body=await response.json().catch(()=>null) as Payload|{ok?:false;error?:string}|null;if(!response.ok||!body?.ok)throw new Error(body&&"error" in body&&body.error?body.error:`Alcohol profitability failed (${response.status}).`);if(!body.coverage||typeof body.coverage.itemsComplete!=="boolean"||typeof body.coverage.hourlyComplete!=="boolean"||!Array.isArray(body.sourceDays)||!body.summary)throw new Error("Bar item coverage metadata is unavailable.");if(!cancelled){setData(body);setError(null)}}).catch(reason=>{if(!cancelled){setData(null);setError(reason instanceof Error?reason.message:"Alcohol profitability unavailable.")}}).finally(()=>{if(!cancelled)setLoading(false)})};setLoading(true);setError(null);load();const timer=window.setInterval(load,LIVE_POLL_MS);return()=>{cancelled=true;window.clearInterval(timer)}},[date]);
 return <BarAlcoholDayView data={data?.date===date?data:null} loading={loading} error={error} heading={heading} showHourly={showHourly}/>;
}

/** Shared metrics and chart: Today, Yesterday and the existing report use one view. */
export function BarAlcoholDayView({data,loading,error,heading,showHourly=false,guestYield,showGuestYield=false,dashboardDay}:{dashboardDay?:"today"|"yesterday";data:Payload|null;loading:boolean;error:string|null;heading:string;showHourly?:boolean;guestYield?:BarGuestYield;showGuestYield?:boolean}){
 const DefinitionContainer=showHourly?"details":Fragment;
 return <div className="bar-alcohol-profit311"><div className="cardhead"><h3>{heading}</h3><span>MXN · direct supply cost</span></div>{loading&&!data?<p className="policy">Loading bar sales, hourly mix and beer/alcohol cost coverage…</p>:error?<div className="row"><div><b>Bar profitability unavailable</b><p>{error}</p></div><span className="mini-tag orange">source</span></div>:data?<>
  {!dashboardDay&&<p className="policy"><b>{data.sourceState} · {data.coverage.itemsComplete?"COMPLETE ITEM COVERAGE":"INCOMPLETE ITEM COVERAGE"}</b> · {[...new Set(data.sourceDays.map(day=>day.source))].join(" / ")} · {data.coverage.itemsFetched} source item rows. {!data.coverage.itemsComplete&&"Observed counts and cost estimates are partial, not final totals."}</p>}
  {data.salesSourceState&&data.salesSourceState!==data.sourceState&&<p className="policy">Order totals · {data.salesSourceState}. Item and hourly coverage · {data.sourceState}.</p>}
  {dashboardDay?<div className={styles.summary}>
   {!data.coverage.itemsComplete&&<p className={styles.scope}>Incomplete item coverage · Sales and quantities may be partial.</p>}
   {dashboardDay==='yesterday'&&<div className={styles.yesterday}>
    <div className="report-kpi"><b>{money(data.sales.netSales)}</b><span>Net sales</span></div>
    {showGuestYield&&<BarYesterdayGuestYield metric={guestYield}/>}
    <details><summary>Order breakdown</summary>
     <p>Gross {money(data.sales.grossSales)} · Discounts {money(data.sales.discounts)} · {data.sales.orders} orders · {data.coverage.itemsComplete?data.sales.itemsSold+' items':'Item count incomplete'} · Avg {money(data.sales.averageOrder)}</p>
    </details>
   </div>}
   {data.economics?<ProfitTable data={data}/>:<p>Costs unavailable · No confirmed item costs for this day.</p>}
  </div>:<>
  <div className="report-kpis"><div className="report-kpi"><b>{money(data.sales.netSales)}</b><span>net bar sales · after discounts</span></div>{showGuestYield&&<BarYesterdayGuestYield metric={guestYield}/>}<div className="report-kpi"><b>{money(data.sales.grossSales)}</b><span>gross bar sales · before discounts</span></div><div className="report-kpi"><b>{money(data.sales.discounts)}</b><span>discounts</span></div><div className="report-kpi"><b>{data.sales.orders}</b><span>finished orders</span></div><div className="report-kpi"><b>{data.sales.itemsSold===0&&!data.coverage.itemsComplete?"Unavailable":data.sales.itemsSold}</b><span>{data.coverage.itemsComplete?"items sold":"observed units · incomplete"}</span></div><div className="report-kpi"><b>{money(data.sales.averageOrder)}</b><span>average order · net sales / orders</span></div><div className="report-kpi"><b>{money(data.economics?.alcohol.estimatedGrossProfit??null)}</b><span>est. alcohol gross profit · cost-matched sales only</span></div></div>
  {data.economics&&<div className="report-kpis" style={{marginTop:8}}><div className="report-kpi"><b>{money(data.economics.alcohol.sales)}</b><span>alcohol item-line sales · beer + classified alcohol</span></div><div className="report-kpi"><b>{money(data.economics.alcohol.matchedSales)}</b><span>cost-matched alcohol sales</span></div><div className="report-kpi"><b>{money(data.economics.alcohol.estimatedCost)}</b><span>est. alcohol cost · matched sales only</span></div><div className="report-kpi"><b>{pct(data.economics.alcohol.grossMarginPct)}</b><span>alcohol gross margin · matched sales only</span></div><div className="report-kpi"><b>{pct(data.economics.alcohol.costCoveragePct)}</b><span>alcohol sales cost coverage</span></div><div className="report-kpi"><b>{money(data.economics.beer.sales)}</b><span>beer item-line sales</span></div><div className="report-kpi"><b>{money(data.economics.beer.estimatedGrossProfit)}</b><span>est. beer profit · cost-matched sales only</span></div><div className="report-kpi"><b>{pct(data.economics.beer.grossMarginPct)}</b><span>beer margin · cost-matched sales only</span></div></div>}
  </>}
  {data.economics?.costSource.message.startsWith('Historical')&&<p className="policy">{data.economics.costSource.message}{data.economics.costSource.asOf?` Supply prices confirmed ${data.economics.costSource.asOf}.`:""}</p>}
  {showHourly&&<div className="report-section" style={{marginTop:12}}><h4>Sold items / hour</h4><BarHourlyMixChart rows={data.hourlyMix||[]} complete={data.coverage.hourlyComplete} itemRows={data.coverage.itemsFetched} compact/></div>}
  {showHourly&&<p className="policy">{data.sourceState} · {data.date} · confirmed <time dateTime={data.asOf}>{clock(data.asOf)} CDMX</time>{data.warning?` · ${data.warning}`:""}</p>}
  <DefinitionContainer>{showHourly&&<summary>Sales and cost details</summary>}<p className="policy"><b>Sales definition:</b> net sales are finished Parrot orders after discounts; gross sales are the same finished orders before discounts. These two numbers are not interchangeable. · {data.date} · as of {clock(data.asOf)} CDMX.</p>
  {showGuestYield&&<p className="policy"><b>Guest yield:</b> Yesterday’s closed net Bar sales divided by the same date’s saved DOB report total guest population, including guests without DOBs and unresolved companions. A saved-population yield indicator, not exact all-day unique guests or measured individual guest spend; sales include outside patrons.{guestYield?.populationAsOf&&` DOB report population as of ${guestYield.populationAsOf}.`}{guestYield?.salesConfirmedAt&&` Sales confirmed ${guestYield.salesConfirmedAt}.`}</p>}
  <p className="policy"><b>{data.coverage.itemsComplete?"Item-line sales":"Observed item-line sales"}:</b> {money(data.summary.lineRevenue)} from active items on those finished orders. This is separate from order net revenue. Profit and margin cover cost-matched item sales only; unmatched costs are not assumed to be zero.</p>
  {!showHourly&&data.warning&&<p className="policy"><b>Parrot source:</b> {data.warning}</p>}
  {data.economics?<><p className="policy"><b>{data.economics.costSource.status}</b> · {data.economics.costSource.message}</p><p className="policy">{data.economics.costBasis}</p>{data.economics.unmatchedItems.length>0&&<details className="criteria-item"><summary><b>{data.economics.unmatchedItems.length} unmatched alcohol item{data.economics.unmatchedItems.length===1?"":"s"}</b> · excluded from estimated COGS and profit</summary><div className="rows" style={{marginTop:8}}>{data.economics.unmatchedItems.map(item=><div className="row" key={`${item.name}-${item.category||""}`}><div><b>{item.name}</b><p>{item.category||"Uncategorized"} · {item.quantity} sold</p></div><span>{money(item.revenue)}</span></div>)}</div></details>}
 </>:<p className="policy">Item-line costs, profit and margin unavailable; saved order totals do not establish item coverage.</p>}
 </DefinitionContainer></>:null}{!data&&showGuestYield&&<BarYesterdayGuestYield metric={guestYield}/>}</div>;
}

function ProfitTable({data}:{data:Payload}){
 const economics=data.economics;
 if(!economics)return null;
 const partial=!data.coverage.itemsComplete||economics.costSource.status!=='CURRENT'||economics.unmatchedItems.length>0||economics.alcohol.matchedSales<economics.alcohol.sales;
 return <>
  <p className={styles.scope}>
   {partial&&<strong>Partial estimate · </strong>}
   Costs, profit and margin cover matched sales only. Beer is included in alcohol.
   {economics.costSource.status!=='CURRENT'&&' · Costs '+economics.costSource.status.toLowerCase()}
  </p>
  <table className={styles.profit} aria-label="Profit on cost-matched sales">
   <thead><tr>{['Category','Sales','Matched','Coverage','Est. cost','Est. profit','Margin'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
   <tbody>{(['alcohol','beer'] as const).map(key=>{
    const row=economics[key],matched=row.matchedSales>0;
    return <tr key={key}>
     <th scope="row">{key==='beer'?'Beer':'Alcohol'}</th>
     <td data-field="Sales">{money(row.sales)}</td>
     <td data-field="Matched">{money(row.matchedSales)}</td>
     <td data-field="Coverage" className={row.costCoveragePct!==null&&row.costCoveragePct<100?styles.partial:undefined}>{pct(row.costCoveragePct)}</td>
     <td data-field="Est. cost">{money(matched?row.estimatedCost:null)}</td>
     <td data-field="Est. profit">{money(matched?row.estimatedGrossProfit:null)}</td>
     <td data-field="Margin">{pct(matched?row.grossMarginPct:null)}</td>
    </tr>;
   })}</tbody>
  </table>
 </>;
}
