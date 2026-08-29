"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import type {CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import {NOT_AVAILABLE_YET,sourceRegistry} from "@/config/integrations/source-registry";

type ApiError={ok:false;error:string};

const money=(value:number|null|undefined,currency="MXN")=>value===null||value===undefined?NOT_AVAILABLE_YET:new Intl.NumberFormat("es-MX",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const pct=(value:number|null|undefined)=>value===null||value===undefined?NOT_AVAILABLE_YET:`${value.toFixed(2)}%`;

export default function OwnerPage(){
  const [pulse,setPulse]=useState<CloudbedsFinancialPulse|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);

  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/integrations/cloudbeds/finance",{cache:"no-store"}).then(async response=>{
      const body=await response.json() as CloudbedsFinancialPulse|ApiError;
      if(!response.ok||!body.ok)throw new Error("error" in body?body.error:"Financial health unavailable");
      return body;
    }).then(body=>{if(active){setPulse(body);setError("");setLoading(false)}}).catch(err=>{if(active){setError(err instanceof Error?err.message:"Financial health unavailable");setLoading(false)}});
    void load();
    const timer=window.setInterval(()=>void load(),60000);
    return()=>{active=false;window.clearInterval(timer)};
  },[]);

  const reporting=pulse?.revenueReporting;
  const mtd=reporting?.monthToDate;
  const today=reporting?.today;
  const financial=pulse?.financial;
  const currency=financial?.currency||"MXN";
  const reportingLive=reporting?.status==="LIVE"||reporting?.status==="PARTIAL";

  return <div className="page owner-page311">
    <PageHeader eyebrow="Owner / financial health · REAL DATA ONLY" title="Financial health" right={<>yesterday → today → tomorrow<br/>real source or Not available yet</>}/>
    <div className="grid">
      {error&&<section className="card"><div className="cardhead"><h3>Financial data unavailable</h3><span>NO SUBSTITUTE DATA</span></div><p className="policy">{error}</p></section>}

      <section className="card owner-pulse311">
        <div className="lead"><span className="label">Today</span><b>{loading?"Connecting":pct(pulse?.operations.occupancyPct)}</b><small>{pulse?`${pulse.operations.bookedUnits} booked / ${pulse.operations.availableUnits} physical units · Cloudbeds PMS`:"Cloudbeds PMS"}</small></div>
        <div><span className="label">ADR</span><b>{reportingLive?money(today?.adr,currency):NOT_AVAILABLE_YET}</b><small>Cloudbeds reporting</small></div>
        <div><span className="label">RevPAR</span><b>{reportingLive?money(today?.revpar,currency):NOT_AVAILABLE_YET}</b><small>Cloudbeds reporting</small></div>
        <div><span className="label">Room revenue</span><b>{reportingLive?money(today?.roomRevenue,currency):NOT_AVAILABLE_YET}</b><small>Cloudbeds Daily Financial</small></div>
        <div><span className="label">Total revenue</span><b>{reportingLive?money(today?.totalRevenue,currency):NOT_AVAILABLE_YET}</b><small>Cloudbeds Daily Financial</small></div>
        <div><span className="label">Collected today</span><b>{money(financial?.collected,currency)}</b><small>Cloudbeds Accounting · cash movement</small></div>
        <div><span className="label">Refunds today</span><b>{money(financial?.refunds,currency)}</b><small>Cloudbeds Accounting</small></div>
      </section>

      <section className="card fin-forecast311"><div className="cardhead"><h3>Yesterday / today / tomorrow</h3><span>operating decision horizon</span></div><div className="forecast-big311">
        <div><span>Yesterday</span><b>{NOT_AVAILABLE_YET}</b><small>historical Cloudbeds reporting endpoint next</small></div>
        <div><span>Today revenue</span><b>{reportingLive?money(today?.totalRevenue,currency):NOT_AVAILABLE_YET}</b><small>Cloudbeds reporting</small></div>
        <div><span>Today occupancy</span><b>{pct(pulse?.operations.occupancyPct)}</b><small>Cloudbeds PMS</small></div>
        <div><span>Tomorrow</span><b>{NOT_AVAILABLE_YET}</b><small>forward reservations / reporting view next</small></div>
      </div><div className="divider311"/><p className="owner-note311">This panel is intentionally incomplete until yesterday and tomorrow are connected from authoritative Cloudbeds sources. House OS will not fill the gaps with estimates.</p></section>

      <section className="card fin-pl311"><div className="cardhead"><h3>Month to date</h3><span>{reportingLive?"CLOUDBEDS REPORTING":"NOT AVAILABLE YET"}</span></div><div className="pl-table311">
        <div className="pl-row311"><span>Room revenue</span><b>{reportingLive?money(mtd?.roomRevenue,currency):NOT_AVAILABLE_YET}</b><em>real</em></div>
        <div className="pl-row311"><span>Items + services revenue</span><b>{reportingLive?money(mtd?.itemsAndServicesRevenue,currency):NOT_AVAILABLE_YET}</b><em>real</em></div>
        <div className="pl-row311 total"><span>Total revenue</span><b>{reportingLive?money(mtd?.totalRevenue,currency):NOT_AVAILABLE_YET}</b><em>real</em></div>
        <div className="pl-row311"><span>ADR</span><b>{reportingLive?money(mtd?.adr,currency):NOT_AVAILABLE_YET}</b><em>real</em></div>
        <div className="pl-row311"><span>RevPAR</span><b>{reportingLive?money(mtd?.revpar,currency):NOT_AVAILABLE_YET}</b><em>real</em></div>
        <div className="pl-row311"><span>Occupancy</span><b>{reportingLive?pct(mtd?.occupancyPct):NOT_AVAILABLE_YET}</b><em>real</em></div>
      </div><p className="owner-note311">Revenue-side MTD comes from Cloudbeds. Expense, payroll, COGS and GOP remain unavailable until their authoritative sources are connected.</p></section>

      <section className="card fin-pl311"><div className="cardhead"><h3>Simplified P&amp;L</h3><span>PARTIAL · NO FAKE COSTS</span></div><div className="pl-table311">
        <div className="pl-row311"><span>Rooms revenue</span><b>{reportingLive?money(mtd?.roomRevenue,currency):NOT_AVAILABLE_YET}</b><em>Cloudbeds</em></div>
        <div className="pl-row311"><span>Other revenue</span><b>{reportingLive?money(mtd?.itemsAndServicesRevenue,currency):NOT_AVAILABLE_YET}</b><em>Cloudbeds</em></div>
        <div className="pl-row311 total"><span>Total revenue</span><b>{reportingLive?money(mtd?.totalRevenue,currency):NOT_AVAILABLE_YET}</b><em>Cloudbeds</em></div>
        <div className="pl-row311"><span>Payroll</span><b>{NOT_AVAILABLE_YET}</b><em>source required</em></div>
        <div className="pl-row311"><span>COGS</span><b>{NOT_AVAILABLE_YET}</b><em>source required</em></div>
        <div className="pl-row311"><span>Operating expenses</span><b>{NOT_AVAILABLE_YET}</b><em>verified expense ledger required</em></div>
        <div className="pl-row311 gop"><span>GOP</span><b>{NOT_AVAILABLE_YET}</b><em>cannot calculate without costs</em></div>
      </div></section>

      <section className="card fin-cash311"><div className="cardhead"><h3>Monthly expenses</h3><span>EXPENSE TRUTH</span></div><div className="forecast-big311">
        <div><span>Total spent this month</span><b>{NOT_AVAILABLE_YET}</b></div>
        <div><span>Payroll</span><b>{NOT_AVAILABLE_YET}</b></div>
        <div><span>Bar / F&amp;B</span><b>{NOT_AVAILABLE_YET}</b></div>
        <div><span>Operations</span><b>{NOT_AVAILABLE_YET}</b></div>
      </div><div className="divider311"/><p className="owner-note311">This will populate only from a verified expense ledger. Prototype payment requests and seed cash values are not treated as expenses.</p><div className="actions"><Link className="btn" href="/operations/money">Open money control</Link></div></section>

      <section className="card fin-channel311"><div className="cardhead"><h3>Booking channel mix</h3><span>NOT AVAILABLE YET</span></div><p className="owner-note311">Channel names and percentages will be generated only from the actual Cloudbeds reservation-source data for this property. House OS will not assume Booking.com, Hostelworld, direct, walk-in or any other channel unless Cloudbeds actually returns it.</p></section>

      <section className="card"><div className="cardhead"><h3>Historical reporting</h3><span>BACKBONE</span></div><div className="forecast-big311">
        <div><span>Search by date</span><b>{NOT_AVAILABLE_YET}</b><small>historical reporting API next</small></div>
        <div><span>Compare periods</span><b>{NOT_AVAILABLE_YET}</b><small>after historical source is validated</small></div>
        <div><span>Excel export</span><b>{NOT_AVAILABLE_YET}</b><small>export only real returned rows</small></div>
        <div><span>Cross-property</span><b>{NOT_AVAILABLE_YET}</b><small>property access model required</small></div>
      </div></section>

      <section className="card diamo-card311"><div className="cardhead"><h3>Diamo revenue intelligence</h3><span>NOT AVAILABLE YET</span></div><p className="owner-note311">{sourceRegistry.DIAMO.notes}</p></section>

      <section className="card"><div className="cardhead"><h3>Data-source rule</h3><span>HOUSE OS TRUTH STANDARD</span></div><div className="owner-payment-grid311">
        <div><span>Cloudbeds PMS</span><b>LIVE</b><small>reservations + live operations</small></div>
        <div><span>Cloudbeds reporting</span><b>LIVE</b><small>revenue + ADR + RevPAR</small></div>
        <div><span>Cloudbeds Accounting</span><b>{pulse?.accounting.status||"Connecting"}</b><small>cash + refunds + ledger</small></div>
        <div><span>Parrot</span><b>{NOT_AVAILABLE_YET}</b><small>guest communications integration pending</small></div>
      </div><div className="divider311"/><p className="owner-note311"><b>Rule:</b> connected and authoritative → show it. Missing or unvalidated → Not available yet. Never fabricate, seed or infer a production value just to fill a card.</p><div className="actions"><Link className="btn primary" href="/operations/cloudbeds/finance">Open today’s financial pulse</Link></div></section>
    </div>
  </div>;
}
