"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import type {CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import styles from "./finance.module.css";

type ApiError={ok:false;error:string};

const money=(value:number|null|undefined,currency="MXN")=>value===null||value===undefined?"—":new Intl.NumberFormat("es-MX",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const decimal=(value:number|null|undefined)=>value===null||value===undefined?"—":`${value.toFixed(2)}%`;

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
  const financial=pulse?.financial;
  const currency=financial?.currency||"MXN";
  const statusClass=accounting?.status==="LIVE"?styles.statusLive:accounting?.status==="AUTH_REQUIRED"?styles.statusWarn:styles.statusOff;
  const statusLabel=loading?"CONNECTING":accounting?.status==="LIVE"?"LIVE ACCOUNTING":accounting?.status==="AUTH_REQUIRED"?"ACCOUNTING AUTH REQUIRED":"ACCOUNTING UNAVAILABLE";

  return <div className={`page ${styles.page}`}>
    <PageHeader eyebrow="Cloudbeds · financial operating truth" title="Today financial pulse" right={<>posted revenue ≠ cash collected<br/>auto-refresh 60s · {pulse?new Date(pulse.asOf).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}):"connecting"}</>}/>
    <div className="grid">
      {error&&<section className={`card ${styles.error}`}><div className="cardhead"><h3>Cloudbeds finance unavailable</h3><span>NOT FABRICATED</span></div><p className="policy">{error}</p></section>}

      <section className={`card ${styles.hero}`}>
        <div className={styles.heroHead}><div><div className={styles.eyebrow}>Apapacho · Cloudbeds Accounting API + live PMS</div><h2>What the house earned and what it actually collected.</h2><p>House OS keeps service-date revenue, taxes and fees separate from money collected today. That prevents booked, earned and collected values from being treated as the same financial fact.</p></div><span className={statusClass}>{statusLabel}</span></div>
        <div className={styles.heroGrid}>
          <div className={styles.metric}><span>Net revenue posted</span><b>{financial?money(financial.postedRevenue,currency):"—"}</b><small>Cloudbeds service-date ledger · room + other revenue</small></div>
          <div className={styles.metric}><span>Net room revenue</span><b>{financial?money(financial.roomRevenue,currency):"—"}</b><small>official Cloudbeds room-revenue code family</small></div>
          <div className={styles.metric}><span>Collected today</span><b>{financial?money(financial.collected,currency):"—"}</b><small>payments posted by transaction time</small></div>
          <div className={styles.metric}><span>Refunds today</span><b>{financial?money(financial.refunds,currency):"—"}</b><small>refund transaction codes · separate from revenue</small></div>
          <div className={styles.metric}><span>Occupancy</span><b>{pulse?decimal(pulse.operations.occupancyPct):"—"}</b><small>{pulse?`${pulse.operations.bookedUnits} booked / ${pulse.operations.availableUnits} physical units`:"live PMS"}</small></div>
          <div className={styles.metric}><span>ADR</span><b>{financial?money(financial.adrEstimate,currency):"—"}</b><small>{financial?.adrEstimate===null?"N/A until room revenue is reconciled / Insights connected":"operating estimate · not audited Insights ADR"}</small></div>
          <div className={styles.metric}><span>RevPAR</span><b>{financial?money(financial.revparEstimate,currency):"—"}</b><small>{financial?.revparEstimate===null?"N/A until room revenue is reconciled / Insights connected":"operating estimate · not audited Insights RevPAR"}</small></div>
        </div>
      </section>

      {accounting&&accounting.status!=="LIVE"&&<section className={`card ${styles.notice}`}><h3>{accounting.status==="AUTH_REQUIRED"?"Accounting access is the remaining connection step":"Cloudbeds Accounting API could not be read"}</h3><p>{accounting.message} Existing reservation, occupancy and housekeeping integration stays live. House OS will not substitute simulated financial numbers when the accounting ledger is unavailable.</p></section>}

      <section className={`card ${styles.moneyTruth}`}><div className="cardhead"><h3>Money truth</h3><span>{financial?`${currency} · LIVE`:`${statusLabel}`}</span></div>
        <div className={styles.equation}><div><span>Net earned / posted</span><strong>{financial?money(financial.postedRevenue,currency):"—"}</strong></div><div><span>Guest charges incl. tax + fees</span><strong>{financial?money(financial.grossGuestCharges,currency):"—"}</strong></div><div><span>Gross collected</span><strong>{financial?money(financial.collected,currency):"—"}</strong></div><div><span>Net collected after refunds</span><strong>{financial?money(financial.netCollected,currency):"—"}</strong></div></div>
        <div className={styles.truthGrid}><div className={styles.subMetric}><span>Other revenue</span><b>{financial?money(financial.otherRevenue,currency):"—"}</b><small>items, add-ons, POS, misc.</small></div><div className={styles.subMetric}><span>Taxes</span><b>{financial?money(financial.taxes,currency):"—"}</b><small>shown outside operating revenue</small></div><div className={styles.subMetric}><span>Fees</span><b>{financial?money(financial.fees,currency):"—"}</b><small>shown outside operating revenue</small></div><div className={styles.subMetric}><span>Into deposit ledger</span><b>{financial?money(financial.depositPaymentsCollected,currency):"—"}</b><small>cash collected before it necessarily becomes revenue</small></div></div>
      </section>

      {financial&&<section className="card"><div className="cardhead"><h3>Revenue reconciliation</h3><span>raw Cloudbeds service-date ledger</span></div>
        <div className={styles.truthGrid}><div className={styles.subMetric}><span>Positive room postings</span><b>{money(financial.roomPositivePostings,currency)}</b><small>positive signed room-revenue entries</small></div><div className={styles.subMetric}><span>Negative room postings</span><b>{money(financial.roomNegativePostings,currency)}</b><small>voids, reversals, routed legs or negative adjustments</small></div><div className={styles.subMetric}><span>Net room revenue</span><b>{money(financial.roomRevenue,currency)}</b><small>sum of Cloudbeds official room-revenue code family</small></div><div className={styles.subMetric}><span>Rows inspected</span><b>{financial.serviceDateTransactionCount}</b><small>all transactions with today as service date</small></div></div>
        <div className="divider311"/>
        <table className="table"><thead><tr><th>Internal code</th><th>Rows</th><th>Signed amount</th></tr></thead><tbody>{financial.revenueCodeAudit.length?financial.revenueCodeAudit.map(row=><tr key={row.code}><td>{row.code}</td><td>{row.count}</td><td>{money(row.amount,currency)}</td></tr>):<tr><td colSpan={3}>N/A — no revenue/tax/fee transaction codes returned for today.</td></tr>}</tbody></table>
        <p className="policy"><b>Why this exists:</b> House OS will not flip a negative ledger total positive just to make it look plausible. This audit exposes exactly which Cloudbeds codes create the net result so we can reconcile it against Cloudbeds Insights before the Owner Dashboard consumes it.</p>
      </section>}

      <section className={`card ${styles.operations}`}><div className="cardhead"><h3>Collection mix</h3><span>transaction-time cash movement</span></div><div className={styles.truthGrid}><div className={styles.subMetric}><span>Cash</span><b>{financial?money(financial.cashCollected,currency):"—"}</b></div><div className={styles.subMetric}><span>Bank transfer</span><b>{financial?money(financial.bankTransferCollected,currency):"—"}</b></div><div className={styles.subMetric}><span>Card</span><b>{financial?money(financial.cardCollected,currency):"—"}</b></div><div className={styles.subMetric}><span>Other payment</span><b>{financial?money(financial.otherPaymentsCollected,currency):"—"}</b></div></div><div className="divider311"/><p className="policy"><strong>Live PMS:</strong> {pulse?`${pulse.operations.occupiedUnits} occupied now · ${pulse.operations.pendingArrivalUnits} arrival units pending · ${pulse.operations.pendingDepartureUnits} departure units pending.`:"Connecting to Cloudbeds."}</p></section>

      <section className={`card ${styles.boundary}`}><div className="cardhead"><h3>Financial boundary</h3><span>what this version means</span></div><div className={styles.boundaryGrid}><div><b>Live now</b><p>Posted room/other revenue, tax, fees, payments, refunds, collection mix and live occupancy.</p></div><div><b>Not guessed</b><p>Outstanding guest balances and total deposit liability stay blank until the source-balance and deposit-ledger access path is validated.</p></div><div><b>Next accounting layer</b><p>Cloudbeds Insights reconciliation, month-to-date revenue, outstanding balances, deposits and channel economics.</p></div></div>{financial&&<><div className="divider311"/><p className="policy">{financial.metricBasis} · {financial.serviceDateTransactionCount} service-date transactions · {financial.collectionTransactionCount} transaction-time records read.</p></>}
        <div className={styles.actions}><Link className="btn" href="/operations/cloudbeds">Cloudbeds status</Link><Link className="btn" href="/operations/money">Money control</Link><Link className="btn primary" href="/owner">Owner dashboard</Link></div>
      </section>
    </div>
  </div>;
}
