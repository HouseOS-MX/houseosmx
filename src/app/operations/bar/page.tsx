"use client";

import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import type {AlcoholEconomics} from "@/domain/bar-alcohol";

type ParrotToday={
 ok:true;source:"parrot";date:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 stores:Array<{uuid:string;name:string}>;
 summary:{revenue:number;grossSales:number;discounts:number;finishedOrders:number;customers:number;itemsSold:number;averageOrder:number};
 hourly:Array<{hour:string;revenue:number;orders:number;items:number}>;
 topItems:Array<{name:string;quantity:number;revenue:number;category:string|null}>;
 alcohol:AlcoholEconomics;
 coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};

const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0});
const moneyExact=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",minimumFractionDigits:2,maximumFractionDigits:2});
const pct=(value:number|null)=>value===null?NOT_AVAILABLE_YET:`${value.toFixed(1)}%`;

export default function BarPage(){
 const router=useRouter();
 const {state,addAudit}=useHouseRuntime();
 const [parrot,setParrot]=useState<ParrotToday|null>(null);
 const [parrotError,setParrotError]=useState("");
 const pf=state.eventPreflight;
 const entries=Object.entries(pf);
 const ready=entries.filter(([,value])=>value==="READY").length;
 const atRisk=entries.filter(([,value])=>value==="AT_RISK").length;
 const blockers=entries.filter(([,value])=>value==="BLOCKER").length;
 const readiness=entries.length?blockers?"BLOCKED":atRisk?"AT RISK":"READY":NOT_AVAILABLE_YET;
 const quick=(type:string)=>addAudit("BAR",`${type} quick action opened from Bar Dashboard`,"Bar");

 useEffect(()=>{let active=true;const load=()=>{fetch("/api/integrations/parrot/today",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Parrot unavailable.");if(active){setParrot(payload as ParrotToday);setParrotError("")}}).catch(error=>{if(active)setParrotError(error instanceof Error?error.message:"Parrot unavailable.")})};load();const timer=window.setInterval(load,60_000);return()=>{active=false;window.clearInterval(timer)}},[]);

 const sourceLabel=parrot?`PARROT ${parrot.freshness}`:parrotError?"PARROT UNAVAILABLE":"CONNECTING TO PARROT";
 const asOf=parrot?new Date(parrot.asOf).toLocaleTimeString("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}):null;

 return <div className="page bar-page"><div className="pagehead"><div><div className="eyebrow">Bar operating console · REAL DATA ONLY</div><h1>Bar dashboard</h1></div><div className="right">{sourceLabel}{asOf?` · ${asOf}`:""}<br/>Apapacho main register + additional register</div></div><div className="grid">
 <section className="card bar-hero"><div className="lead"><span>Bar readiness</span><b>{readiness}</b><small>{entries.length?`${ready}/${entries.length} recorded preflight items ready`:"No live preflight record"}</small></div><div><span>Revenue</span><b>{parrot?money.format(parrot.summary.revenue):NOT_AVAILABLE_YET}</b><small>{parrot?"Parrot · finished orders · net after discounts":"Parrot POS connecting"}</small></div><div><span>Orders</span><b>{parrot?parrot.summary.finishedOrders:NOT_AVAILABLE_YET}</b><small>{parrot?"finished POS orders":"Parrot POS connecting"}</small></div><div><span>Items sold</span><b>{parrot?parrot.summary.itemsSold:NOT_AVAILABLE_YET}</b><small>{parrot?"active POS item quantity · not assumed to be drinks":"transaction feed required"}</small></div><div><span>Avg order</span><b>{parrot?money.format(parrot.summary.averageOrder):NOT_AVAILABLE_YET}</b><small>{parrot?"net revenue / finished orders":"transaction feed required"}</small></div><div><span>Discounts</span><b>{parrot?money.format(parrot.summary.discounts):NOT_AVAILABLE_YET}</b><small>{parrot?`gross ${money.format(parrot.summary.grossSales)}`:"POS source required"}</small></div></section>

 {parrot?.warning&&<section className="card bar-now"><div className="cardhead"><h3>Parrot sync</h3><span>STALE FALLBACK</span></div><p className="policy">{parrot.warning}. Last successful values remain visible and are explicitly marked stale.</p></section>}
 {parrotError&&!parrot&&<section className="card bar-now"><div className="cardhead"><h3>Parrot sync</h3><span>UNAVAILABLE</span></div><p className="policy">{parrotError}</p></section>}

 <section className="card bar-now"><div className="cardhead"><h3>NOW</h3><span>recorded exceptions + next actions</span></div>{entries.length?<div>{entries.filter(([,value])=>value!=="READY").slice(0,6).map(([key,status])=><div className="now-row" key={key}><span className="markstate">!</span><div><b>{key.replaceAll("_"," ")}</b><p>Recorded event-preflight state requires attention before it can be considered controlled.</p></div><span className="due">{status}</span></div>)}{!entries.some(([,value])=>value!=="READY")&&<div className="now-row"><span className="markstate">✓</span><div><b>No recorded bar preflight exception.</b><p>All currently recorded preflight items are READY.</p></div><span className="due">CONTROLLED</span></div>}</div>:<p className="policy">{NOT_AVAILABLE_YET}. No live bar/event preflight state has been recorded.</p>}<div className="quick-grid"><button onClick={()=>quick("Guest issue")}>+ Guest issue</button><button onClick={()=>quick("Maintenance")}>+ Maintenance</button><button onClick={()=>quick("Stock issue")}>+ Stock issue</button><button onClick={()=>quick("Intoxication / safety")}>+ Intoxication / safety</button></div></section>

 <section className="card bar-event"><div className="cardhead"><h3>Event readiness</h3><span>{entries.length?"HOUSE OS RECORDED STATE":"NOT AVAILABLE YET"}</span></div>{entries.length?<div className={`go-gate ${blockers?"stop":atRisk?"risk":"go"}`}><b>{blockers?"NO-GO":atRisk?"GO WITH MITIGATION":"READY"}</b><p>{blockers?`${blockers} recorded blocker${blockers===1?"":"s"} require resolution or explicit override.`:atRisk?`${atRisk} recorded readiness item${atRisk===1?"":"s"} require mitigation.`:"All recorded preflight items are ready."}</p></div>:<p className="policy">No current event-preflight record exists. House OS will not infer whether the bar is in PREP, LIVE or CLOSE state.</p>}<div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/events")}>Open Event Command</button></div></section>

 <section className="card bar-sales"><div className="cardhead"><h3>Sales / hour</h3><span>{parrot?`PARROT ${parrot.freshness}`:"WAITING FOR POS"}</span></div>{parrot&&parrot.hourly.length?<div>{parrot.hourly.map(row=><div className="now-row" key={row.hour}><span className="markstate">{row.hour}</span><div><b>{moneyExact.format(row.revenue)}</b><p>{row.orders} finished order{row.orders===1?"":"s"} · {row.items} item{row.items===1?"":"s"}</p></div><span className="due">POS</span></div>)}</div>:<p className="policy">{parrot?"No finished Parrot sales have been recorded in today’s hourly window yet.":"Connecting to Parrot transaction data."}</p>}</section>

 <section className="card bar-stock"><div className="cardhead"><h3>Top items today</h3><span>{parrot?`${parrot.summary.itemsSold} POS items`:"PARROT"}</span></div>{parrot&&parrot.topItems.length?<div>{parrot.topItems.map(item=><div className="now-row" key={item.name}><span className="markstate">×{item.quantity}</span><div><b>{item.name}</b><p>{item.category||"No Parrot category"}</p></div><span className="due">{money.format(item.revenue)}</span></div>)}</div>:<p className="policy">{parrot?"No finished-order items recorded yet today.":"Connecting to Parrot order items."}</p>}</section>

 <section className="card bar-manager"><div className="cardhead"><h3>Beer + alcohol gross profit</h3><span>{parrot?`${parrot.alcohol.costSource.status} COSTS`:"PARROT SUPPLIES"}</span></div><div className="manager-grid"><div><span>Alcohol sales</span><b>{parrot?money.format(parrot.alcohol.alcohol.sales):NOT_AVAILABLE_YET}</b><small>beer + classified alcohol</small></div><div><span>Est. alcohol cost</span><b>{parrot?.alcohol.alcohol.estimatedCost==null?NOT_AVAILABLE_YET:money.format(parrot.alcohol.alcohol.estimatedCost)}</b><small>covered direct matches only</small></div><div><span>Est. alcohol GP</span><b>{parrot?.alcohol.alcohol.estimatedGrossProfit==null?NOT_AVAILABLE_YET:money.format(parrot.alcohol.alcohol.estimatedGrossProfit)}</b><small>{parrot?`${pct(parrot.alcohol.alcohol.grossMarginPct)} margin`:"matched sales only"}</small></div><div><span>Cost coverage</span><b>{parrot?pct(parrot.alcohol.alcohol.costCoveragePct):NOT_AVAILABLE_YET}</b><small>alcohol sales with direct cost</small></div><div><span>Beer sales</span><b>{parrot?money.format(parrot.alcohol.beer.sales):NOT_AVAILABLE_YET}</b><small>{parrot?`${parrot.alcohol.beer.units} units classified`:"Parrot sales"}</small></div><div><span>Est. beer GP</span><b>{parrot?.alcohol.beer.estimatedGrossProfit==null?NOT_AVAILABLE_YET:money.format(parrot.alcohol.beer.estimatedGrossProfit)}</b><small>{parrot?`${pct(parrot.alcohol.beer.grossMarginPct)} margin · ${pct(parrot.alcohol.beer.costCoveragePct)} coverage`:"direct unit cost"}</small></div></div><div className="divider"/><p className="policy">{parrot?parrot.alcohol.costBasis:"House OS is waiting for Parrot sales and supply costs."}</p>{parrot&&parrot.alcohol.unmatchedItems.length>0&&<p className="policy"><b>Not costed:</b> {parrot.alcohol.unmatchedItems.slice(0,4).map(item=>item.name).join(", ")}{parrot.alcohol.unmatchedItems.length>4?"…":""}. These sales remain outside estimated gross profit rather than receiving a guessed cost.</p>}<div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/bar/report")}>Open Bar Report</button></div></section>

 <section className="card bar-service"><div className="cardhead"><h3>Stock attention</h3><span>PARTIAL COST VISIBILITY</span></div><p className="policy">Direct beer and alcohol unit costs can now come from Parrot supplies. Physical stock truth, purchases by service date, waste and full bar COGS still require inventory reconciliation; House OS does not treat estimated alcohol cost as total bar COGS.</p></section>

 <section className="card bar-manager"><div className="cardhead"><h3>Bar Manager lens</h3><span>{sourceLabel}</span></div><div className="manager-grid"><div><span>Net revenue</span><b>{parrot?money.format(parrot.summary.revenue):NOT_AVAILABLE_YET}</b><small>Parrot finished orders</small></div><div><span>Gross sales</span><b>{parrot?money.format(parrot.summary.grossSales):NOT_AVAILABLE_YET}</b><small>before discounts</small></div><div><span>Discounts</span><b>{parrot?money.format(parrot.summary.discounts):NOT_AVAILABLE_YET}</b><small>Parrot order discounts</small></div><div><span>Total bar COGS</span><b>{NOT_AVAILABLE_YET}</b><small>physical inventory reconciliation required</small></div></div><div className="divider"/><p className="policy"><strong>Truth rule:</strong> Parrot sales are authoritative for the connected Apapacho registers. Beer/alcohol gross profit is an explicitly partial estimate based only on direct supply-cost matches; total bar COGS remains withheld.</p>{parrot&&<p className="policy">Coverage: {parrot.coverage.ordersFetched} orders fetched · {parrot.coverage.itemsFetched} order items fetched{parrot.coverage.truncated?" · API page cap reached":""}.</p>}</section>

 <section className="card bar-close"><div className="cardhead"><h3>Close / return to baseline</h3><span>STANDARD · NOT LIVE STATUS</span></div><div className="close-track">{[["LAST CALL","required"],["POS","reconcile"],["INVENTORY","secure"],["CLEAN","bar + terrace"],["DAMAGE","check"],["BASELINE","restore house"]].map(([a,b])=><div className="close-step" key={a}><b>{a}</b><span>{b}</span></div>)}</div><p className="policy">These are operating-standard steps, not claims that today&apos;s close has been completed.</p></section>
 </div></div>;
}
