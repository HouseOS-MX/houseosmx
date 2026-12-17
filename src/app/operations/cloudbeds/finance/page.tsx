"use client";

import Link from "next/link";
import {useEffect,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import type {CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import styles from "./finance.module.css";

type ApiError={ok:false;error:string};

const money=(value:number|null|undefined,currency="MXN")=>value===null||value===undefined?"N/A":new Intl.NumberFormat("es-MX",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const decimal=(value:number|null|undefined)=>value===null||value===undefined?"N/A":`${value.toFixed(2)}%`;

import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {clientSecurityIdentity} from "@/lib/client-security-context";
import {RevenueCheck} from "@/components/FinanceWorkspace";
import "@/components/finance-workspace.css";
export default function CloudbedsFinancePage(){
  const {user,profile,verification}=useAccessSession();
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
  const revenueReporting=pulse?.revenueReporting;
  const financial=pulse?.financial;
  const currency=financial?.currency||"MXN";
  const insightsLive=reporting?.status==="LIVE";
  const reportingRevenueReady=revenueReporting?.today.roomRevenue!==null&&revenueReporting?.today.roomRevenue!==undefined&&revenueReporting?.today.totalRevenue!==null&&revenueReporting?.today.totalRevenue!==undefined;
  const occupancyDifference=insightsLive&&reporting?.occupancyPct!==null&&reporting?.occupancyPct!==undefined&&pulse?Math.round((reporting.occupancyPct-pulse.operations.occupancyPct)*100)/100:null;
  const occupancyMatched=occupancyDifference!==null&&Math.abs(occupancyDifference)<=0.05;
  const statusClass=loading?styles.statusWarn:accounting?.status==="LIVE"?(insightsLive&&reportingRevenueReady&&revenueReporting?.status==="LIVE"?styles.statusLive:styles.statusWarn):accounting?.status==="AUTH_REQUIRED"?styles.statusWarn:styles.statusOff;
  const statusLabel=loading?"CONNECTING":accounting?.status==="LIVE"&&insightsLive&&reportingRevenueReady&&revenueReporting?.status==="LIVE"?"LIVE · REPORTING + ACCOUNTING":accounting?.status==="LIVE"?"LIVE ACCOUNTING · REPORTING PARTIAL":accounting?.status==="AUTH_REQUIRED"?"ACCOUNTING AUTH REQUIRED":"ACCOUNTING UNAVAILABLE";
  const reportingSource=reporting?.sourceType==="CLASSIC_REPORT"?"Cloudbeds production reports":reporting?.reportTitle||"Cloudbeds Insights";
  const rawLedgerGap=financial&&revenueReporting?.today.roomRevenue!==null&&revenueReporting?.today.roomRevenue!==undefined?Math.round((revenueReporting.today.roomRevenue-financial.roomRevenue)*100)/100:null;

  return <div className={`page fw-page fw-pulse ${styles.page}`}>
    <PageHeader eyebrow="Cloudbeds · Apapacho" title="Today’s financial pulse" right={<>Mexico City · Updates every minute<br/>{pulse?new Date(pulse.asOf).toLocaleTimeString("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"}):"Connecting"}</>}/>
    <div className="fw-stack">
      {error&&<section className={`card ${styles.error}`}><div className="cardhead"><h3>Cloudbeds finance unavailable</h3><span>{pulse?"LAST CONFIRMED":"UNAVAILABLE"}</span></div><p className="policy">{error}</p></section>}
      <section className="fw-summary" aria-label="Daily financial summary">
        <div className="fw-row"><h2>Revenue & collections</h2><span className={error?styles.statusWarn:statusClass}>{error?(pulse?"LAST CONFIRMED":"UNAVAILABLE"):statusLabel}</span></div>
        <div className="fw-metrics">
          <div><span>Cloudbeds revenue</span><strong>{money(revenueReporting?.today.totalRevenue,currency)}</strong></div>
          <div><span>Collected before refunds</span><strong>{money(financial?.collected,currency)}</strong></div>
          <div><span>Refunds</span><strong>{money(financial?.refunds,currency)}</strong></div>
          <div><span>Net collected</span><strong>{money(financial?.netCollected,currency)}</strong></div>
        </div>
        <div className="fw-brief"><span>{pulse?.date} · {currency} · Provisional</span><span>Revenue follows the service date. Collections follow the payment date.</span></div>
      </section>
      {accounting&&accounting.status!=="LIVE"&&<section className={`card ${styles.notice}`}><h3>{accounting.status==="AUTH_REQUIRED"?"Accounting access is the remaining connection step":"Cloudbeds Accounting API could not be read"}</h3><p>{accounting.message}</p></section>}
      {reporting&&reporting.status!=="LIVE"&&<section className={`card ${styles.notice}`}><h3>ADR and RevPAR reporting is not fully available</h3><p>{reporting.message}</p></section>}
      {revenueReporting&&revenueReporting.status!=="LIVE"&&<section className={`card ${styles.notice}`}><h3>Cloudbeds revenue reporting is not fully available</h3><p>{revenueReporting.message}</p></section>}
      {verification==="AUTHENTICATED"&&user&&profile&&hasPermission(profile,"FINANCIAL_HISTORY")&&pulse&&!error&&
        <RevenueCheck key={clientSecurityIdentity(user,profile)+pulse.date} date={pulse.date}/>}
      <div className="fw-pair">
      <section className={`card ${styles.operations}`}><div className="cardhead"><h3>Payment methods</h3><span>Before refunds</span></div><div className="fw-methods"><div className={styles.subMetric}><span>Cash</span><b>{financial?money(financial.cashCollected,currency):"N/A"}</b></div><div className={styles.subMetric}><span>Bank transfer</span><b>{financial?money(financial.bankTransferCollected,currency):"N/A"}</b></div><div className={styles.subMetric}><span>Card</span><b>{financial?money(financial.cardCollected,currency):"N/A"}</b></div><div className={styles.subMetric}><span>Other payment</span><b>{financial?money(financial.otherPaymentsCollected,currency):"N/A"}</b></div></div><div className="divider311"/><p className="policy"><strong>Property activity</strong> · {pulse?`${pulse.operations.occupiedUnits??"N/A"} occupied · ${pulse.operations.pendingArrivalUnits??"N/A"} arrival units pending · ${pulse.operations.pendingDepartureUnits??"N/A"} departure units pending.`:"Connecting to Cloudbeds."}</p></section>
      <section className={`card ${styles.moneyTruth}`}><div className="cardhead"><h3>Revenue & adjustments</h3><span>{!error&&reportingRevenueReady&&financial&&accounting?.status==="LIVE"&&revenueReporting?.status==="LIVE"?`${currency} · LIVE`:`${currency} · PARTIAL`}</span></div>
        <div className="fw-adjustments"><div className={styles.subMetric}><span>Room revenue</span><b>{money(revenueReporting?.today.roomRevenue,currency)}</b></div><div className={styles.subMetric}><span>Items + services revenue</span><b>{money(revenueReporting?.today.itemsAndServicesRevenue,currency)}</b></div><div className={styles.subMetric}><span>Taxes</span><b>{financial?money(financial.taxes,currency):"N/A"}</b></div><div className={styles.subMetric}><span>Fees</span><b>{financial?money(financial.fees,currency):"N/A"}</b></div><div className={styles.subMetric}><span>Into deposit ledger</span><b>{financial?money(financial.depositPaymentsCollected,currency):"N/A"}</b></div></div>
      </section>
      </div>
      <section className="card"><div className="cardhead"><h3>Accommodation</h3><span>Today · Cloudbeds</span></div>
        <div className="fw-three">
          <div className={styles.metric}><span>Live occupancy</span><b>{pulse?decimal(pulse.operations.occupancyPct):"N/A"}</b><small>Cloudbeds PMS Dashboard · live operational occupancy</small></div>
          <div className={styles.metric}><span>ADR</span><b>{insightsLive?money(reporting?.adr,currency):money(revenueReporting?.today.adr,currency)}</b><small>{insightsLive?`${reportingSource} · reported ADR`:"Cloudbeds Daily Financial · reported ADR"}</small></div>
          <div className={styles.metric}><span>RevPAR</span><b>{insightsLive?money(reporting?.revpar,currency):money(revenueReporting?.today.revpar,currency)}</b><small>{insightsLive?`${reportingSource} · reported RevPAR`:"Cloudbeds Daily Financial · reported RevPAR"}</small></div>
        </div>
      </section>
      {financial&&rawLedgerGap!==null&&Math.abs(rawLedgerGap)>0.01&&<section className={`card ${styles.notice}`}><h3>Room revenue differs from the transaction ledger</h3><p>Cloudbeds reports {money(revenueReporting?.today.roomRevenue,currency)} of room revenue today while the raw signed Accounting ledger nets to {money(financial.roomRevenue,currency)}. The {money(Math.abs(rawLedgerGap),currency)} difference is shown in reconciliation below.</p></section>}
      <details className="card fw-fold"><summary>Cloudbeds month to date</summary>
      {revenueReporting&&<section className="card"><div className="cardhead"><h3>Month to date</h3><span>{revenueReporting.status} · DAILY FINANCIAL</span></div>
        <div className={styles.heroGrid}>
          <div className={styles.metric}><span>Total revenue MTD</span><b>{money(revenueReporting.monthToDate.totalRevenue,currency)}</b><small>Cloudbeds Daily Financial</small></div>
          <div className={styles.metric}><span>Room revenue MTD</span><b>{money(revenueReporting.monthToDate.roomRevenue,currency)}</b><small>Cloudbeds Daily Financial</small></div>
          <div className={styles.metric}><span>ADR MTD</span><b>{money(revenueReporting.monthToDate.adr,currency)}</b><small>Cloudbeds reported ADR</small></div>
          <div className={styles.metric}><span>RevPAR MTD</span><b>{money(revenueReporting.monthToDate.revpar,currency)}</b><small>Cloudbeds reported RevPAR</small></div>
          <div className={styles.metric}><span>Occupancy MTD</span><b>{decimal(revenueReporting.monthToDate.occupancyPct)}</b><small>Cloudbeds Daily Financial occupancy</small></div>
          <div className={styles.metric}><span>Items + services MTD</span><b>{money(revenueReporting.monthToDate.itemsAndServicesRevenue,currency)}</b><small>Cloudbeds Daily Statistics</small></div>
        </div>
        <div className="divider311"/><p className="policy"><strong>Source:</strong> Cloudbeds Classic Daily Financial Report. Today and month-to-date values use the same Cloudbeds reporting definitions rather than House OS calculations.</p>
      </section>}
      </details>
      <details className="card fw-fold"><summary>Reconciliation & sources {occupancyDifference!==null&&!occupancyMatched&&" · Occupancy differs"}</summary>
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
      {financial&&<section className="card"><div className="cardhead"><h3>Revenue reconciliation</h3><span>RAW LEDGER · DIAGNOSTIC ONLY</span></div>
        <div className={styles.truthGrid}><div className={styles.subMetric}><span>Reporting room revenue</span><b>{money(revenueReporting?.today.roomRevenue,currency)}</b><small>canonical management reporting value</small></div><div className={styles.subMetric}><span>Positive room postings</span><b>{money(financial.roomPositivePostings,currency)}</b><small>positive signed room-revenue ledger entries</small></div><div className={styles.subMetric}><span>Negative room postings</span><b>{money(financial.roomNegativePostings,currency)}</b><small>voids, reversals, routed legs or negative adjustments</small></div><div className={styles.subMetric}><span>Raw net room ledger</span><b>{money(financial.roomRevenue,currency)}</b><small>diagnostic value · not management revenue</small></div></div>
        <div className="divider311"/>
        <table className="table"><thead><tr><th>Internal code</th><th>Rows</th><th>Signed amount</th></tr></thead><tbody>{financial.revenueCodeAudit.length?financial.revenueCodeAudit.map(row=><tr key={row.code}><td>{row.code}</td><td>{row.count}</td><td>{money(row.amount,currency)}</td></tr>):<tr><td colSpan={3}>N/A — no revenue/tax/fee transaction codes returned for today.</td></tr>}</tbody></table>
        <p className="policy"><b>Source rule:</b> Cloudbeds reporting is management revenue truth. Accounting remains audit and cash truth.</p>
      </section>}
      <section className={`card ${styles.boundary}`}><div className="cardhead"><h3>Source boundary</h3><span>one source per financial fact</span></div><div className={styles.boundaryGrid}><div><b>PMS Dashboard</b><p>Live occupancy, arrivals, departures and physical operating status.</p></div><div><b>Cloudbeds reporting</b><p>Total revenue, room revenue, ADR, RevPAR, MTD performance and reporting occupancy.</p></div><div><b>Accounting</b><p>Cash collected, refunds, payment mix and raw ledger diagnostics.</p></div></div>{financial&&<><div className="divider311"/><p className="policy">{financial.metricBasis} · {financial.serviceDateTransactionCount} service-date transactions · {financial.collectionTransactionCount} transaction-time records read.</p></>}
      </section></details>
        <div className={styles.actions}><Link className="btn" href="/operations/cloudbeds">Cloudbeds status</Link><Link className="btn" href="/operations/money">Money control</Link><Link className="btn primary" href="/owner">Financial health</Link></div>
    </div>
  </div>;
}
