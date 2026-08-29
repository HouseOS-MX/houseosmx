"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import type {CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import styles from "./finance.module.css";

type ApiError={ok:false;error:string};

const money=(value:number|null|undefined,currency="MXN")=>value===null||value===undefined?"N/A":new Intl.NumberFormat("es-MX",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const decimal=(value:number|null|undefined)=>value===null||value===undefined?"N/A":`${value.toFixed(2)}%`;

export default function CloudbedsFinancePage(){
  const [pulse,setPulse]=useState<CloudbedsFinancialPulse|null>(null);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);

  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/integrations/cloudbeds/finance",{cache:"no-store"}).then(async response=>{const body=await response.json() as CloudbedsFinancialPulse|ApiError;if(!response.ok||!body.ok)throw new Error("error" in body?body.error:"Cloudbeds financial pulse unavailable");return body}).then(body=>{if(active){setPulse(body);setError("");setLoading(false)}}).catch(err=>{if(active){setError(err instanceof Error?err.message:"Cloudbeds financial pulse unavailable");setLoading(false)}});
    void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer)};
  },[]);

  const accounting=pulse?.accounting;
  const reporting=pulse?.reporting;
  const financial=pulse?.financial;
  const currency=financial?.currency||"MXN";
  const revenueReconciled=Boolean(financial&&financial.roomRevenue>=0&&financial.postedRevenue>=0);
  const insightsLive=reporting?.status==="LIVE";
  const occupancyDifference=insightsLive&&reporting?.occupancyPct!==null&&reporting?.occupancyPct!==undefined&&pulse?Math.round((reporting.occupancyPct-pulse.operations.occupancyPct)*100)/100:null;
  const occupancyMatched=occupancyDifference!==null&&Math.abs(occupancyDifference)<=0.05;
  const statusClass=accounting?.status==="LIVE"?styles.statusLive:accounting?.status==="AUTH_REQUIRED"?styles.statusWarn:styles.statusOff;
  const statusLabel=loading?"CONNECTING":accounting?.status==="LIVE"?revenueReconciled?"LIVE ACCOUNTING":"LIVE ACCOUNTING · REVENUE N/A":accounting?.status==="AUTH_REQUIRED"?"ACCOUNTING AUTH REQUIRED":"ACCOUNTING UNAVAILABLE";
  const revenueMoney=(value:number|null|undefined)=>revenueReconciled?money(value,currency):"N/A";
  const reportingSource=reporting?.sourceType==="CLASSIC_REPORT"?"Cloudbeds production reports":reporting?.reportTitle||"Cloudbeds Insights";

  return <div className={`page ${styles.page}`}>
    <PageHeader eyebrow="Cloudbeds · financial operating truth" title="Today financial pulse" right={<>reporting must reconcile to Cloudbeds<br/>auto-refresh 60s · {pulse?new Date(pulse.asOf).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}):"connecting"}</>}/>
    <div className="grid">
      {error&&<section className={`card ${styles.error}`}><div className="cardhead"><h3>Cloudbeds finance unavailable</h3><span>NOT FABRICATED</span></div><p className="policy">{error}</p></section>}

      <section className={`card ${styles.hero}`}>
        <div className={styles.heroHead}><div><div className={styles.eyebrow}>Apapacho · PMS + Accounting + Cloudbeds Insights</div><h2>Operational truth and reporting truth stay separate.</h2><p>House OS does not calculate ADR or RevPAR from the raw accounting ledger. It now asks Cloudbeds&apos; own production reporting endpoints first, then uses the current Occupancy dataset as a reporting fallback.</p></div><span className={statusClass}>{statusLabel}</span></div>
        <div className={styles.heroGrid}>
          <div className={styles.metric}><span>Revenue posted</span><b>{financial?revenueMoney(financial.postedRevenue):"N/A"}</b><small>{revenueReconciled?"Cloudbeds service-date ledger · room + other revenue":"N/A · raw ledger is not reconciled as reporting revenue"}</small></div>
          <div className={styles.metric}><span>Room revenue</span><b>{financial?revenueMoney(financial.roomRevenue):"N/A"}</b><small>{revenueReconciled?"Cloudbeds Accounting ledger":"N/A · reporting revenue source still to be reconciled"}</small></div>
          <div className={styles.metric}><span>Collected today</span><b>{financial?money(financial.collected,currency):"N/A"}</b><small>Cloudbeds Accounting · transaction-time cash</small></div>
          <div className={styles.metric}><span>Refunds today</span><b>{financial?money(financial.refunds,currency):"N/A"}</b><small>Cloudbeds Accounting · refund transactions</small></div>
          <div className={styles.metric}><span>Live occupancy</span><b>{pulse?decimal(pulse.operations.occupancyPct):"N/A"}</b><small>Cloudbeds PMS Dashboard · live operational occupancy</small></div>
          <div className={styles.metric}><span>ADR</span><b>{insightsLive?money(reporting?.adr,currency):"N/A"}</b><small>{insightsLive?`${reportingSource} · reported ADR`:"N/A · Cloudbeds reporting value not returned yet"}</small></div>
          <div className={styles.metric}><span>RevPAR</span><b>{insightsLive?money(reporting?.revpar,currency):"N/A"}</b><small>{insightsLive?`${reportingSource} · reported RevPAR`:"N/A · Cloudbeds reporting value not returned yet"}</small></div>
        </div>
      </section>

      <section className="card"><div className="cardhead"><h3>Cloudbeds reporting parity</h3><span>{loading?"CONNECTING":insightsLive?(occupancyMatched?"MATCHED":"INSIGHTS LIVE"):reporting?.status||"N/A"}</span></div>
        <div className={styles.truthGrid}>
          <div className={styles.subMetric}><span>Reporting occupancy</span><b>{decimal(reporting?.occupancyPct)}</b><small>{reporting?.sourceType==="CLASSIC_REPORT"?"Cloudbeds production occupancy":`Dataset ${reporting?.datasetId??"—"} reporting occupancy`}</small></div>
          <div className={styles.subMetric}><span>Live PMS occupancy</span><b>{pulse?decimal(pulse.operations.occupancyPct):"N/A"}</b><small>Dashboard operational occupancy</small></div>
          <div className={styles.subMetric}><span>Difference</span><b>{occupancyDifference===null?"N/A":`${occupancyDifference>0?"+":""}${occupancyDifference.toFixed(2)} pts`}</b><small>{occupancyMatched?"within House OS parity tolerance":"reporting and live occupancy can differ by reporting definition / refresh"}</small></div>
          <div className={styles.subMetric}><span>Insights freshness</span><b>{reporting?.datasetUpdatedAt?new Date(reporting.datasetUpdatedAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}):"N/A"}</b><small>{reporting?.datasetUpdatedAt?new Date(reporting.datasetUpdatedAt).toLocaleDateString():"dataset refresh timestamp unavailable"}</small></div>
        </div>
        <div className="divider311"/>
        <p className="policy"><strong>Source:</strong> {reportingSource} {reporting?.reportId?`· report ${reporting.reportId}`:""} {reporting?.sourceType?`· ${reporting.sourceType.replaceAll("_"," ")}`:""}{reporting?.datasetId?` · Occupancy dataset ${reporting.datasetId}`:""}.</p>
        <p className="policy"><strong>Status:</strong> {reporting?.message||"Connecting to Cloudbeds Insights."}</p>
        {reporting&&reporting.status==="NO_REPORT"&&reporting.rawMetricNames.length>0&&<details><summary>Insights metric discovery</summary><p className="policy">{reporting.rawMetricNames.join(" · ")}</p></details>}
      </section>

      {accounting&&accounting.status!=="LIVE"&&<section className={`card ${styles.notice}`}><h3>{accounting.status==="AUTH_REQUIRED"?"Accounting access is the remaining connection step":"Cloudbeds Accounting API could not be read"}</h3><p>{accounting.message} Existing reservation, occupancy and housekeeping integration stays live. House OS will not substitute simulated financial numbers when the accounting ledger is unavailable.</p></section>}

      {reporting&&reporting.status!=="LIVE"&&<section className={`card ${styles.notice}`}><h3>ADR and RevPAR remain N/A until Cloudbeds returns reporting values</h3><p>{reporting.message} House OS will not derive ADR or RevPAR from a different formula because those management metrics must reconcile to Cloudbeds.</p></section>}

      {financial&&!revenueReconciled&&<section className={`card ${styles.notice}`}><h3>Accounting revenue is connected, but not reporting-reconciled</h3><p>The Accounting API is live and cash movement is usable, but today&apos;s signed service-date ledger produces {money(financial.roomRevenue,currency)} of raw net room revenue. House OS keeps that result out of management reporting until the Cloudbeds reporting layer supplies the canonical revenue metric.</p></section>}

      <section className={`card ${styles.moneyTruth}`}><div className="cardhead"><h3>Money truth</h3><span>{financial?`${currency} · ${revenueReconciled?"LIVE":"PARTIAL"}`:`${statusLabel}`}</span></div>
        <div className={styles.equation}><div><span>Earned / posted</span><strong>{financial?revenueMoney(financial.postedRevenue):"N/A"}</strong></div><div><span>Guest charges incl. tax + fees</span><strong>{financial?revenueMoney(financial.grossGuestCharges):"N/A"}</strong></div><div><span>Gross collected</span><strong>{financial?money(financial.collected,currency):"N/A"}</strong></div><div><span>Net collected after refunds</span><strong>{financial?money(financial.netCollected,currency):"N/A"}</strong></div></div>
        <div className={styles.truthGrid}><div className={styles.subMetric}><span>Other revenue</span><b>{financial?revenueMoney(financial.otherRevenue):"N/A"}</b><small>{revenueReconciled?"items, add-ons, POS, misc.":"N/A until reporting revenue is reconciled"}</small></div><div className={styles.subMetric}><span>Taxes</span><b>{financial?money(financial.taxes,currency):"N/A"}</b><small>live signed tax postings from Accounting API</small></div><div className={styles.subMetric}><span>Fees</span><b>{financial?money(financial.fees,currency):"N/A"}</b><small>live signed fee postings from Accounting API</small></div><div className={styles.subMetric}><span>Into deposit ledger</span><b>{financial?money(financial.depositPaymentsCollected,currency):"N/A"}</b><small>cash collected before it necessarily becomes revenue</small></div></div>
      </section>

      {financial&&<section className="card"><div className="cardhead"><h3>Revenue reconciliation</h3><span>RAW LEDGER · DIAGNOSTIC ONLY</span></div>
        <div className={styles.truthGrid}><div className={styles.subMetric}><span>Positive room postings</span><b>{money(financial.roomPositivePostings,currency)}</b><small>positive signed room-revenue entries</small></div><div className={styles.subMetric}><span>Negative room postings</span><b>{money(financial.roomNegativePostings,currency)}</b><small>voids, reversals, routed legs or negative adjustments</small></div><div className={styles.subMetric}><span>Raw net room ledger</span><b>{money(financial.roomRevenue,currency)}</b><small>diagnostic value · not promoted when unreconciled</small></div><div className={styles.subMetric}><span>Rows inspected</span><b>{financial.serviceDateTransactionCount}</b><small>all transactions with today as service date</small></div></div>
        <div className="divider311"/>
        <table className="table"><thead><tr><th>Internal code</th><th>Rows</th><th>Signed amount</th></tr></thead><tbody>{financial.revenueCodeAudit.length?financial.revenueCodeAudit.map(row=><tr key={row.code}><td>{row.code}</td><td>{row.count}</td><td>{money(row.amount,currency)}</td></tr>):<tr><td colSpan={3}>N/A — no revenue/tax/fee transaction codes returned for today.</td></tr>}</tbody></table>
        <p className="policy"><b>Source rule:</b> Accounting remains audit and cash truth. Cloudbeds reporting becomes the source for metrics that must match Cloudbeds reports.</p>
      </section>}

      <section className={`card ${styles.operations}`}><div className="cardhead"><h3>Collection mix</h3><span>transaction-time cash movement</span></div><div className={styles.truthGrid}><div className={styles.subMetric}><span>Cash</span><b>{financial?money(financial.cashCollected,currency):"N/A"}</b></div><div className={styles.subMetric}><span>Bank transfer</span><b>{financial?money(financial.bankTransferCollected,currency):"N/A"}</b></div><div className={styles.subMetric}><span>Card</span><b>{financial?money(financial.cardCollected,currency):"N/A"}</b></div><div className={styles.subMetric}><span>Other payment</span><b>{financial?money(financial.otherPaymentsCollected,currency):"N/A"}</b></div></div><div className="divider311"/><p className="policy"><strong>Live PMS:</strong> {pulse?`${pulse.operations.occupiedUnits} occupied now · ${pulse.operations.pendingArrivalUnits} arrival units pending · ${pulse.operations.pendingDepartureUnits} departure units pending.`:"Connecting to Cloudbeds."}</p></section>

      <section className={`card ${styles.boundary}`}><div className="cardhead"><h3>Source boundary</h3><span>reporting parity rule</span></div><div className={styles.boundaryGrid}><div><b>PMS Dashboard</b><p>Live occupancy, arrivals, departures and physical operating status.</p></div><div><b>Cloudbeds reporting</b><p>ADR, RevPAR and management metrics that must reconcile to Cloudbeds.</p></div><div><b>Accounting</b><p>Cash collected, refunds and raw ledger diagnostics.</p></div></div>{financial&&<><div className="divider311"/><p className="policy">{financial.metricBasis} · {financial.serviceDateTransactionCount} service-date transactions · {financial.collectionTransactionCount} transaction-time records read.</p></>}
        <div className={styles.actions}><Link className="btn" href="/operations/cloudbeds">Cloudbeds status</Link><Link className="btn" href="/operations/money">Money control</Link><Link className="btn primary" href="/owner">Owner dashboard</Link></div>
      </section>
    </div>
  </div>;
}
