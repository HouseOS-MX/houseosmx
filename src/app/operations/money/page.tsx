"use client";

import { useState } from "react";
import { Card, PageHeader, Status } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { calculateCashReconciliation } from "@/domain/rules";

type MoneyTab = "payments" | "cash" | "drawers" | "deposits";

export default function MoneyPage(){
  const {state}=useHouseRuntime();
  const [tab,setTab]=useState<MoneyTab>("cash");
  const req=state.cashRequests[0];
  const r=calculateCashReconciliation(req.cashReleased,req.receipts,req.cashReturned);
  const inHouse=state.cashSources.RECEPTION_DRAWER+state.cashSources.BAR_DRAWER+state.cashSources.PETTY_CASH;

  return <div className="page money-page">
    <PageHeader eyebrow="Money control / payments + physical cash · SIM" title="Money control" right={<>every peso: source → custodian → movement → destination<br/>payment request ≠ cash advance ≠ accounted expense</>} />

    <div className="money-tabs">
      {([['payments','Payments'],['cash','Cash requests'],['drawers','Drawers + petty cash'],['deposits','Deposits / custody']] as [MoneyTab,string][]).map(([id,label])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id)}>{label}</button>)}
    </div>

    <section className="money-kpis">
      <div className="lead"><span>Money state</span><b>{r.variance ? 'ATTENTION' : 'CONTROLLED'}</b><small>cash commitments + custody visible</small></div>
      <div><span>Payments needing approval</span><b>2</b><small>$8,450 MXN · SIM</small></div>
      <div><span>Open cash advances</span><b>1</b><small>${req.cashReleased.toLocaleString()}</small></div>
      <div><span>Unaccounted cash</span><b className={r.variance?'unaccounted':''}>${r.variance.toLocaleString()}</b><small>must resolve</small></div>
      <div><span>Cash still in house</span><b>${inHouse.toLocaleString()}</b><small>drawers + petty cash</small></div>
    </section>

    {tab==='cash' && <div className="grid money-pane-grid">
      <Card title="Cash request queue" meta="physical advances" className="cash-queue">
        <div className="cash-row head"><div>ID</div><div>Request</div><div>Source</div><div>Due</div><div>Status</div></div>
        <div className="cash-row"><div><b>{req.id}</b></div><div><b>{req.requestor} · {req.purpose}</b><p>{req.category.level1} → {req.category.level2} → {req.category.level3}</p></div><div><span className="source-pill">{req.source.replaceAll('_',' ')}</span></div><div><b>{req.dueAt}</b></div><div><span className={`cash-status ${r.variance?'variance':'reconciled'}`}>{r.variance?'VARIANCE':'RECONCILED'}</span></div></div>
        <div className="cash-reconcile">
          <div className="blind-box"><b>Reconciliation</b><div className="variance-line"><span>Cash released</span><b>${r.released}</b></div><div className="variance-line"><span>Receipts</span><b>${r.receipts}</b></div><div className="variance-line"><span>Cash returned</span><b>${r.returned}</b></div><div className="variance-line"><span>Unaccounted</span><b className="unaccounted">${r.variance}</b></div></div>
          <div className="money-principle"><b>Control principle</b><br/>A new cash advance is normally blocked while an overdue unreconciled advance remains open. Completion requires receipts, returned cash and verified custody.</div>
        </div>
      </Card>
      <Card title="Cash controls" meta="chain of custody" className="cash-side"><div className="rows"><div className="row"><div><b>Advance CR-018</b><p>Released from petty cash · Jorge custodian.</p></div><Status state="VARIANCE"/></div><div className="row"><div><b>Next action</b><p>Resolve $80 before another cash release.</p></div><Status state="AT_RISK"/></div></div></Card>
    </div>}

    {tab==='drawers' && <div className="grid money-pane-grid">
      <Card title="Drawers + petty cash" meta="blind count control" className="drawer-control"><div className="drawer-board"><div className="drawer-card good"><span>Reception drawer</span><b>${state.cashSources.RECEPTION_DRAWER.toLocaleString()}</b><p>Physical cash source · SIM.</p></div><div className="drawer-card good"><span>Bar drawer</span><b>${state.cashSources.BAR_DRAWER.toLocaleString()}</b><p>Physical cash source · SIM.</p></div><div className="drawer-card"><span>Petty cash</span><b>${state.cashSources.PETTY_CASH.toLocaleString()}</b><p>Authorized operating fund.</p></div></div></Card>
      <Card title="Blind count" meta="control" className="drawer-side"><div className="blind-box"><b>Count before reveal</b><p>The employee enters physical cash before the expected system balance is shown. The difference becomes a variance requiring explanation.</p></div></Card>
    </div>}

    {tab==='deposits' && <div className="grid money-pane-grid">
      <Card title="Deposits / custody" meta="physical money path" className="deposit-control"><div className="deposit-row"><div><b>AP-02841</b></div><div><b>Reception + bar deposit</b><p>Prepared from verified drawer closes.</p><div className="chain"><span className="done">PREPARED</span><span className="done">VERIFIED</span><span>TRANSFERRED</span><span>RECEIVED</span><span>BANK VERIFIED</span></div></div><div>$18,400</div><div><Status state="READY"/></div></div></Card>
      <Card title="Custody rule" meta="no invisible transfers" className="deposit-side"><div className="money-principle"><b>Money must have a named custodian.</b><br/>Every physical transfer records who released it, who received it, the amount, time, destination and final verification.</div></Card>
    </div>}

    {tab==='payments' && <div className="grid money-pane-grid">
      <section className="card pay-hero"><div><span>Payment state</span><b>CONTROLLED</b><small>cash commitments visible</small></div><div><span>Needs approval</span><b>2</b><small>$8,450 MXN · SIM</small></div><div><span>Approved / unpaid</span><b>1</b><small>$4,200 MXN · SIM</small></div><div><span>Due today</span><b>1</b><small>$4,200 MXN</small></div><div><span>Blocking operations</span><b>0</b><small>prioritize by house impact</small></div></section>
      <Card title="Payment queue" meta="non-cash vendor payments" className="pay-queue"><div className="cash-row head"><div>ID</div><div>Payment</div><div>Owner</div><div>Due</div><div>Status</div></div><div className="cash-row"><div><b>PR-042</b></div><div><b>Laundry supplier</b><p>Weekly linen service · SIM.</p></div><div>Operations</div><div>Today</div><div><span className="cash-status approved">APPROVED</span></div></div><div className="cash-row"><div><b>PR-043</b></div><div><b>Bar replacement cable</b><p>Event sound-path redundancy · SIM.</p></div><div>Bar</div><div>Tomorrow</div><div><span className="cash-status requested">REQUESTED</span></div></div></Card>
      <Card title="Decision rule" meta="request ≠ expense" className="pay-side"><div className="money-principle"><b>A payment request is a commitment request.</b><br/>Approval establishes authority to spend; payment establishes cash movement; accounting classification establishes the expense.</div></Card>
    </div>}
  </div>
}
