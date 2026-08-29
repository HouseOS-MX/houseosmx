"use client";

import { useState } from "react";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { calculateCashReconciliation } from "@/domain/rules";
import styles from "./money.module.css";

type MoneyTab = "payments" | "cash" | "drawers" | "deposits";

export default function MoneyPage(){
  const {state}=useHouseRuntime();
  const [tab,setTab]=useState<MoneyTab>("cash");
  const req=state.cashRequests[0];
  const r=calculateCashReconciliation(req.cashReleased,req.receipts,req.cashReturned);
  const inHouse=state.cashSources.RECEPTION_DRAWER+state.cashSources.BAR_DRAWER+state.cashSources.PETTY_CASH;

  return <div className="page">
    <PageHeader eyebrow="Money control / payments + physical cash · SIM" title="Money control" right={<>every peso: source → custodian → movement → destination<br/>payment request ≠ cash advance ≠ accounted expense</>} />

    <div className={styles.tabs}>
      {([['payments','Payments'],['cash','Cash requests'],['drawers','Drawers + petty cash'],['deposits','Deposits / custody']] as [MoneyTab,string][]).map(([id,label])=><button key={id} className={tab===id?styles.active:''} onClick={()=>setTab(id)}>{label}</button>)}
    </div>

    <section className={styles.kpis}>
      <div className={styles.lead}><span>Money state</span><b>{r.variance ? 'ATTENTION' : 'CONTROLLED'}</b><small>cash commitments + custody visible</small></div>
      <div><span>Payments needing approval</span><b>2</b><small>$8,450 MXN · SIM</small></div>
      <div><span>Open cash advances</span><b>1</b><small>${req.cashReleased.toLocaleString()}</small></div>
      <div><span>Unaccounted cash</span><b className={r.variance?styles.unaccounted:''}>${r.variance.toLocaleString()}</b><small>must resolve</small></div>
      <div><span>Cash still in house</span><b>${inHouse.toLocaleString()}</b><small>drawers + petty cash</small></div>
    </section>

    {tab==='cash' && <div className={styles.paneGrid}>
      <Card title="Cash request queue" meta="physical advances" className={styles.cashQueue}>
        <div className={`${styles.cashRow} ${styles.head}`}><div>ID</div><div>Request</div><div>Source</div><div>Due</div><div>Status</div></div>
        <div className={styles.cashRow}><div><b>{req.id}</b></div><div><b>{req.requestor} · {req.purpose}</b><p>{req.category.level1} → {req.category.level2} → {req.category.level3}</p></div><div><span className={styles.sourcePill}>{req.source.replaceAll('_',' ')}</span></div><div><b>{req.dueAt}</b></div><div><span className={`${styles.cashStatus} ${r.variance?styles.variance:styles.reconciled}`}>{r.variance?'VARIANCE':'RECONCILED'}</span></div></div>
        <div className={styles.reconcile}>
          <div className={styles.blindBox}><b>Reconciliation</b><div className={styles.varianceLine}><span>Cash released</span><b>${r.released}</b></div><div className={styles.varianceLine}><span>Receipts</span><b>${r.receipts}</b></div><div className={styles.varianceLine}><span>Cash returned</span><b>${r.returned}</b></div><div className={styles.varianceLine}><span>Unaccounted</span><b className={styles.unaccounted}>${r.variance}</b></div></div>
          <div className={styles.principle}><b>Control principle</b><br/>A new cash advance is normally blocked while an overdue unreconciled advance remains open. Completion requires receipts, returned cash and verified custody.</div>
        </div>
      </Card>
      <Card title="Cash controls" meta="chain of custody" className={styles.cashSide}><div className="rows"><div className="row"><div><b>Advance CR-018</b><p>Released from petty cash · Jorge custodian.</p></div><Status state="VARIANCE"/></div><div className="row"><div><b>Next action</b><p>Resolve $80 before another cash release.</p></div><Status state="AT_RISK"/></div></div></Card>
    </div>}

    {tab==='drawers' && <div className={styles.paneGrid}>
      <Card title="Drawers + petty cash" meta="blind count control" className={styles.drawerControl}><div className={styles.drawerBoard}><div className={`${styles.drawerCard} ${styles.good}`}><span>Reception drawer</span><b>${state.cashSources.RECEPTION_DRAWER.toLocaleString()}</b><p>Physical cash source · SIM.</p></div><div className={`${styles.drawerCard} ${styles.good}`}><span>Bar drawer</span><b>${state.cashSources.BAR_DRAWER.toLocaleString()}</b><p>Physical cash source · SIM.</p></div><div className={styles.drawerCard}><span>Petty cash</span><b>${state.cashSources.PETTY_CASH.toLocaleString()}</b><p>Authorized operating fund.</p></div></div></Card>
      <Card title="Blind count" meta="control" className={styles.drawerSide}><div className={styles.blindBox}><b>Count before reveal</b><p>The employee enters physical cash before the expected system balance is shown. The difference becomes a variance requiring explanation.</p></div></Card>
    </div>}

    {tab==='deposits' && <div className={styles.paneGrid}>
      <Card title="Deposits / custody" meta="physical money path" className={styles.depositControl}><div className={styles.depositRow}><div><b>AP-02841</b></div><div><b>Reception + bar deposit</b><p>Prepared from verified drawer closes.</p><div className={styles.chain}><span className={styles.done}>PREPARED</span><span className={styles.done}>VERIFIED</span><span>TRANSFERRED</span><span>RECEIVED</span><span>BANK VERIFIED</span></div></div><div>$18,400</div><div><Status state="READY"/></div></div></Card>
      <Card title="Custody rule" meta="no invisible transfers" className={styles.depositSide}><div className={styles.principle}><b>Money must have a named custodian.</b><br/>Every physical transfer records who released it, who received it, the amount, time, destination and final verification.</div></Card>
    </div>}

    {tab==='payments' && <div className={styles.paneGrid}>
      <section className={`card ${styles.payHero}`}><div><span>Payment state</span><b>CONTROLLED</b><small>cash commitments visible</small></div><div><span>Needs approval</span><b>2</b><small>$8,450 MXN · SIM</small></div><div><span>Approved / unpaid</span><b>1</b><small>$4,200 MXN · SIM</small></div><div><span>Due today</span><b>1</b><small>$4,200 MXN</small></div><div><span>Blocking operations</span><b>0</b><small>prioritize by house impact</small></div></section>
      <Card title="Payment queue" meta="non-cash vendor payments" className={styles.payQueue}><div className={`${styles.cashRow} ${styles.head}`}><div>ID</div><div>Payment</div><div>Owner</div><div>Due</div><div>Status</div></div><div className={styles.cashRow}><div><b>PR-042</b></div><div><b>Laundry supplier</b><p>Weekly linen service · SIM.</p></div><div>Operations</div><div>Today</div><div><span className={`${styles.cashStatus} ${styles.approved}`}>APPROVED</span></div></div><div className={styles.cashRow}><div><b>PR-043</b></div><div><b>Bar replacement cable</b><p>Event sound-path redundancy · SIM.</p></div><div>Bar</div><div>Tomorrow</div><div><span className={`${styles.cashStatus} ${styles.requested}`}>REQUESTED</span></div></div></Card>
      <Card title="Decision rule" meta="request ≠ expense" className={styles.paySide}><div className={styles.principle}><b>A payment request is a commitment request.</b><br/>Approval establishes authority to spend; payment establishes cash movement; accounting classification establishes the expense.</div></Card>
    </div>}
  </div>
}
