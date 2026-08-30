"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import type {CloudbedsManagementView,ManagementDay} from "@/server/cloudbeds-management";
import {NOT_AVAILABLE_YET,sourceRegistry} from "@/config/integrations/source-registry";

type ApiError={ok:false;error:string};
const money=(v:number|null|undefined,c="MXN")=>v==null?NOT_AVAILABLE_YET:new Intl.NumberFormat("es-MX",{style:"currency",currency:c,maximumFractionDigits:0}).format(v);
const pct=(v:number|null|undefined)=>v==null?NOT_AVAILABLE_YET:`${v.toFixed(2)}%`;
const number=(v:number|null|undefined)=>v==null?NOT_AVAILABLE_YET:String(Math.round(v));

function DayCard({label,day,currency,forward=false}:{label:string;day:ManagementDay|null;currency:string;forward?:boolean}){
  return <section className="card fin-pl311"><div className="cardhead"><h3>{label}</h3><span>{day?`${day.date} · ${day.status}`:"CONNECTING"}</span></div><div className="pl-table311">
    <div className="pl-row311 total"><span>Occupancy</span><b>{pct(day?.occupancyPct)}</b><em>{day?.source||"Cloudbeds"}</em></div>
    {forward?<>
      <div className="pl-row311"><span>Booked units</span><b>{number(day?.bookedUnits)}</b><em>Cloudbeds dashboard</em></div>
      <div className="pl-row311"><span>Arrivals</span><b>{number(day?.arrivals)}</b><em>known reservations</em></div>
      <div className="pl-row311"><span>Departures</span><b>{number(day?.departures)}</b><em>known reservations</em></div>
      <div className="pl-row311"><span>Expected in house</span><b>{number(day?.inHouse)}</b><em>Cloudbeds dashboard</em></div>
      <div className="pl-row311"><span>Revenue forecast</span><b>{NOT_AVAILABLE_YET}</b><em>not guessed</em></div>
    </>:<>
      <div className="pl-row311"><span>ADR</span><b>{money(day?.adr,currency)}</b><em>Cloudbeds reporting</em></div>
      <div className="pl-row311"><span>RevPAR</span><b>{money(day?.revpar,currency)}</b><em>Cloudbeds reporting</em></div>
      <div className="pl-row311"><span>Room revenue</span><b>{money(day?.roomRevenue,currency)}</b><em>Cloudbeds Daily Financial</em></div>
      <div className="pl-row311"><span>Total revenue</span><b>{money(day?.totalRevenue,currency)}</b><em>Cloudbeds Daily Financial</em></div>
      <div className="pl-row311"><span>Collected</span><b>{money(day?.collected,currency)}</b><em>Cloudbeds Accounting</em></div>
      <div className="pl-row311"><span>Refunds</span><b>{money(day?.refunds,currency)}</b><em>Cloudbeds Accounting</em></div>
    </>}
  </div><p className="owner-note311">{day?.note||"Connecting to authoritative Cloudbeds sources."}</p></section>
}

export default function OwnerPage(){
  const [view,setView]=useState<CloudbedsManagementView|null>(null);const [error,setError]=useState("");
  useEffect(()=>{let active=true;const load=()=>fetch("/api/integrations/cloudbeds/management",{cache:"no-store"}).then(async r=>{const b=await r.json() as CloudbedsManagementView|ApiError;if(!r.ok||!b.ok)throw new Error("error" in b?b.error:"Financial health unavailable");return b}).then(b=>{if(active){setView(b);setError("")}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Financial health unavailable")});void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer)}},[]);
  const currency=view?.currency||"MXN";const mtd=view?.monthToDate;
  return <div className="page owner-page311"><PageHeader eyebrow="Owner / financial health · REAL DATA ONLY" title="Financial health" right={<>today → yesterday → tomorrow → month to date<br/>management view · refresh 60s</>}/><div className="grid">
    {error&&<section className="card"><div className="cardhead"><h3>Financial data unavailable</h3><span>NO SUBSTITUTE DATA</span></div><p className="policy">{error}</p></section>}

    <DayCard label="Today · current business state" day={view?.today||null} currency={currency}/>
    <DayCard label="Yesterday · what actually happened" day={view?.yesterday||null} currency={currency}/>
    <DayCard label="Tomorrow · what we already know" day={view?.tomorrow||null} currency={currency} forward/>

    <section className="card fin-pl311"><div className="cardhead"><h3>Month to date</h3><span>{view?"CLOUDBEDS REPORTING":"CONNECTING"}</span></div><div className="pl-table311">
      <div className="pl-row311"><span>Room revenue</span><b>{money(mtd?.roomRevenue,currency)}</b><em>Cloudbeds</em></div>
      <div className="pl-row311"><span>Items + services</span><b>{money(mtd?.itemsAndServicesRevenue,currency)}</b><em>Cloudbeds</em></div>
      <div className="pl-row311 total"><span>Total revenue</span><b>{money(mtd?.totalRevenue,currency)}</b><em>Cloudbeds</em></div>
      <div className="pl-row311"><span>ADR</span><b>{money(mtd?.adr,currency)}</b><em>Cloudbeds</em></div>
      <div className="pl-row311"><span>RevPAR</span><b>{money(mtd?.revpar,currency)}</b><em>Cloudbeds</em></div>
      <div className="pl-row311"><span>Occupancy</span><b>{pct(mtd?.occupancyPct)}</b><em>Cloudbeds</em></div>
    </div></section>

    <section className="card"><div className="cardhead"><h3>Historical reporting + export</h3><span>ANALYSIS WORKSPACE</span></div><p className="owner-note311">Search any service date, compare two selected days, and export only the values actually returned by Cloudbeds. This is deliberately separate from the three-day management view above.</p><div className="actions"><Link className="btn primary" href="/owner/history">Open history, comparison + Excel export</Link></div></section>

    <section className="card fin-pl311"><div className="cardhead"><h3>Simplified P&amp;L</h3><span>PARTIAL · NO FAKE COSTS</span></div><div className="pl-table311"><div className="pl-row311 total"><span>Total revenue</span><b>{money(mtd?.totalRevenue,currency)}</b><em>Cloudbeds</em></div><div className="pl-row311"><span>Payroll</span><b>{NOT_AVAILABLE_YET}</b><em>source required</em></div><div className="pl-row311"><span>COGS</span><b>{NOT_AVAILABLE_YET}</b><em>source required</em></div><div className="pl-row311"><span>Operating expenses</span><b>{NOT_AVAILABLE_YET}</b><em>verified ledger required</em></div><div className="pl-row311 gop"><span>GOP</span><b>{NOT_AVAILABLE_YET}</b><em>cannot calculate without costs</em></div></div></section>

    <section className="card fin-cash311"><div className="cardhead"><h3>Monthly expenses</h3><span>EXPENSE TRUTH</span></div><p className="owner-note311">Expense totals remain unavailable until a verified expense ledger is connected. House OS payment requests are not silently treated as accounting expenses.</p><div className="actions"><Link className="btn" href="/operations/money">Open money control</Link></div></section>

    <section className="card fin-channel311"><div className="cardhead"><h3>Booking channel mix</h3><span>NOT AVAILABLE YET</span></div><p className="owner-note311">Only actual Cloudbeds reservation sources will appear here. House OS will not assume Booking.com, Hostelworld, direct, walk-in or any other channel.</p></section>

    <section className="card"><div className="cardhead"><h3>Data-source rule</h3><span>HOUSE OS TRUTH STANDARD</span></div><div className="owner-payment-grid311"><div><span>Cloudbeds PMS</span><b>LIVE</b><small>today + tomorrow operating facts</small></div><div><span>Cloudbeds reporting</span><b>LIVE</b><small>yesterday/today revenue + ADR + RevPAR</small></div><div><span>Cloudbeds Accounting</span><b>{view?.today.collected==null?"PARTIAL":"LIVE"}</b><small>collections + refunds</small></div><div><span>Parrot</span><b>{NOT_AVAILABLE_YET}</b><small>{sourceRegistry.PARROT.notes}</small></div></div><div className="actions"><Link className="btn primary" href="/operations/cloudbeds/finance">Open today’s financial pulse</Link></div></section>
  </div></div>;
}
