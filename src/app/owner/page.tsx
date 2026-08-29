"use client";

import { useState } from "react";
import { PageHeader } from "@/components/Primitives";
import { useHouseRuntime } from "@/components/HouseRuntime";
import { calculateCashReconciliation } from "@/domain/rules";

type FinPeriod = "mtd" | "forecast" | "budget";

const plData: Record<FinPeriod, Array<[string,string,string,string?]>> = {
  mtd: [
    ["Rooms revenue","$1.29M","70.1%"],["Bar + other revenue","$550K","29.9%"],["Total revenue","$1.84M","100%","total"],
    ["Rooms direct costs","−$248K","13.5%"],["Bar COGS","−$171K","9.3%"],["Payroll","−$493K","26.8%"],["Other operating costs","−$478K","26.0%"],
    ["GOP","$450K","24.5%","gop"],
  ],
  forecast: [
    ["Rooms revenue","$1.53M","70.2%"],["Bar + other revenue","$650K","29.8%"],["Total revenue","$2.18M","100%","total"],
    ["Rooms direct costs","−$294K","13.5%"],["Bar COGS","−$201K","9.2%"],["Payroll","−$584K","26.8%"],["Other operating costs","−$553K","25.4%"],
    ["GOP","$548K","25.1%","gop"],
  ],
  budget: [
    ["Rooms revenue","$1.47M","70.0%"],["Bar + other revenue","$630K","30.0%"],["Total revenue","$2.10M","100%","total"],
    ["Rooms direct costs","−$284K","13.5%"],["Bar COGS","−$189K","9.0%"],["Payroll","−$567K","27.0%"],["Other operating costs","−$535K","25.5%"],
    ["GOP","$525K","25.0%","gop"],
  ],
};

export default function OwnerPage(){
  const {state}=useHouseRuntime();
  const [period,setPeriod]=useState<FinPeriod>("mtd");
  const sim=state.simulation;
  const occupancy=Math.round(sim.occupiedBeds/122*100);
  const req=state.cashRequests[0];
  const rec=calculateCashReconciliation(req.cashReleased,req.receipts,req.cashReturned);
  const inHouse=Object.values(state.cashSources).reduce((a,b)=>a+b,0);
  const unapproved=state.payments.filter(p=>p.status==="REQUESTED"||p.status==="REVIEWED");
  const approved=state.payments.filter(p=>p.status==="APPROVED"||p.status==="SCHEDULED");
  const paidUnverified=state.payments.filter(p=>p.status==="PAID");
  const paymentSum=(rows:typeof state.payments)=>rows.reduce((s,p)=>s+p.amount,0);
  const openAdvances=state.cashRequests.filter(x=>x.status!=="CLOSED");
  const health=Math.max(55,100-Object.values(state.rooms).filter(x=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(x)).length*3-state.eventItems.filter(x=>x.state!=="READY").length*4-(sim.scenario==="STRESS"?7:0));

  return <div className="page owner-page311">
    <PageHeader eyebrow="Owner / financial health · SIM" title="Owner dashboard" right={<>what happened → why → what happens next<br/>financial values are illustrative until integrations are connected</>} />
    <div className="grid">
      <section className="card owner-pulse311">
        <div className="lead"><span className="label">House + business</span><b>{health}</b><small>healthy · attention contained</small></div>
        <div><span className="label">Occupancy</span><b>{occupancy}%</b><small>SIM · {sim.occupiedBeds} / 122 · 6 privates</small></div>
        <div><span className="label">ADR</span><b>$423</b><small>MXN · SIM</small></div>
        <div><span className="label">RevPAR</span><b>${Math.round(423*occupancy/100)}</b><small>MXN · SIM</small></div>
        <div><span className="label">Revenue MTD</span><b>$1.84M</b><small>MXN · SIM</small></div>
        <div><span className="label">GOP MTD</span><b>$450K</b><small>24.5% margin · SIM</small></div>
        <div><span className="label">Month end</span><b>ON TRACK</b><small>+3.8% vs budget · SIM</small></div>
      </section>

      <section className="card fin-pl311"><div className="cardhead"><h3>Simplified hotel P&amp;L</h3><div className="fin-tabs311">{(["mtd","forecast","budget"] as FinPeriod[]).map(x=><button key={x} className={period===x?"active":""} onClick={()=>setPeriod(x)}>{x}</button>)}</div></div><div className="pl-table311">{plData[period].map(([name,amount,pct,type])=><div className={`pl-row311 ${type||""}`} key={name}><span>{name}</span><b>{amount}</b><em>{pct}</em></div>)}</div><p className="owner-note311">House OS stays intentionally above accounting detail: enough structure to understand operating economics without replacing the accounting ledger.</p></section>

      <section className="card fin-why311"><div className="cardhead"><h3>Why performance moved</h3><span>operational attribution · SIM</span></div><div className="fin-impact311 positive"><div><b>Direct booking mix improved</b><p>Lower commission exposure than the comparison plan.</p></div><span className="amount">+$52K</span></div><div className="fin-impact311 positive"><div><b>Occupancy above plan</b><p>Additional occupied inventory produced incremental room revenue.</p></div><span className="amount">+$41K</span></div><div className="fin-impact311 negative"><div><b>Rooms out of service</b><p>Maintenance + containment removed sellable inventory.</p></div><span className="amount">−$38K</span></div><div className="fin-impact311 negative"><div><b>Guest recovery</b><p>Refunds, discounts and recovery gestures tied to service failures.</p></div><span className="amount">−$27K</span></div><div className="fin-impact311 negative"><div><b>Housekeeping overtime</b><p>Capacity compression generated avoidable overtime.</p></div><span className="amount">−$18K</span></div></section>

      <section className="card fin-forecast311"><div className="cardhead"><h3>Month-end forecast</h3><span className="owner-sim311">SIM</span></div><div className="forecast-big311"><div><span>Projected revenue</span><b>$2.18M</b></div><div><span>Projected GOP</span><b>$548K</b></div><div><span>Projected GOP margin</span><b>25.1%</b></div><div><span>Budget revenue</span><b>$2.10M</b></div></div><div className="forecast-status311"><b>ON TRACK</b><br/>Weekend pickup and direct bookings currently outweigh OOS-room and guest-recovery drag.</div><div className="divider311"/><div className="owner-label311">Break-even occupancy</div><div className="breakbar311"><i/></div><div className="breakfoot311"><span>0%</span><b>Current {occupancy}%</b><span>100%</span></div></section>

      <section className="card fin-failure311"><div className="cardhead"><h3>Cost of operational failure</h3><span>money attached to preventable friction · SIM</span></div><div className="failure-total311"><div><span>Estimated MTD failure cost</span><b>$112.6K</b></div><span>6.1% of revenue</span></div><div className="failure-bars311">{[["Lost inventory",100,"$38.0K"],["Refunds",62,"$23.7K"],["Recovery",48,"$18.4K"],["Rework labor",33,"$12.6K"],["Discounts",29,"$11.2K"],["Waste",23,"$8.7K"]].map(([n,w,a])=><div className="failure-line311" key={String(n)}><span>{n}</span><div className="bar"><i style={{width:`${w}%`}}/></div><b>{a}</b></div>)}</div></section>

      <section className="card fin-attention311"><div className="cardhead"><h3>Owner attention</h3><span>exceptions worth owner cognition</span></div><div className="owner-alert311 high"><span className="lamp"/><div><b>Sellable inventory removed</b><p>3 OOS / contained room-days are creating measurable revenue drag. Operating owners remain accountable.</p></div><span className="money">−$38K</span></div><div className="owner-alert311"><span className="lamp"/><div><b>Wi-Fi recovery cost repeating</b><p>Technical issue appears simultaneously in maintenance, guest-care and review signals.</p></div><span className="money">−$14.8K</span></div><div className="owner-alert311"><span className="lamp"/><div><b>Bar COGS above standard</b><p>31% simulated COGS vs 24% operating target. Review waste, comps and purchasing variance.</p></div><span className="money">+7 pts</span></div><div className="owner-alert311"><span className="lamp"/><div><b>OTA dependency increasing</b><p>Commission exposure is rising even while room demand remains healthy.</p></div><span className="money">68%</span></div></section>

      <section className="card fin-channel311"><div className="cardhead"><h3>Booking channel mix</h3><span>weekly mix · SIM</span></div>{[["Hostelworld",41],["Booking.com",27],["Direct",24],["Other",8]].map(([n,v])=><div className="channel-line311" key={String(n)}><span>{n}</span><div className="bar"><i style={{width:`${v}%`}}/></div><b>{v}%</b></div>)}<p className="owner-note311"><b>House OS question:</b> are we buying occupancy through commissions, or creating demand the house owns?</p></section>

      <section className="card fin-cash311"><div className="cardhead"><h3>Cash + collection</h3><span>revenue ≠ cash received · SIM</span></div><div className="forecast-big311"><div><span>Revenue MTD</span><b>$1.84M</b></div><div><span>Collected</span><b>$1.76M</b></div><div><span>Outstanding</span><b>$80K</b></div><div><span>&gt; 7 days</span><b>$24K</b></div></div><div className="fin-impact311 negative"><div><b>Refunds</b><p>Tracked separately from operational recovery gestures.</p></div><span className="amount">$23.7K</span></div><div className="fin-impact311 negative"><div><b>Cash expenses</b><p>Illustrative cash-log operating spend.</p></div><span className="amount">$47K</span></div></section>

      <section className="card fin-recovery311"><div className="cardhead"><h3>Guest recovery economics</h3><span>cause → recovery → cost · SIM</span></div><div className="forecast-big311"><div><span>Cases</span><b>31</b></div><div><span>Recovered</span><b>27</b></div><div><span>Total cost</span><b>$53.3K</b></div><div><span>Repeat asks</span><b>9</b></div></div><div className="fin-impact311 negative"><div><b>Wi-Fi</b><p>Most expensive repeated recovery cause.</p></div><span className="amount">$14.8K</span></div><div className="fin-impact311 negative"><div><b>Cleanliness</b><p>Recleaning + recovery + discounts.</p></div><span className="amount">$11.6K</span></div><div className="fin-impact311 negative"><div><b>Maintenance</b><p>Guest wait + room disruption.</p></div><span className="amount">$9.2K</span></div></section>

      <section className="card diamo-card311"><div className="cardhead"><h3>Diamo revenue intelligence</h3><span>INTEGRATION PLACEHOLDER · SIM until data access is confirmed</span></div><div className="diamo-head311"><div className="lead"><span>Forward revenue state</span><b>STRONG</b></div><div><span>On-books revenue</span><b>$1.82M</b></div><div><span>Pickup</span><b>+$284K</b></div><div><span>Pace</span><b>+6%</b></div><div><span>Current rate</span><b>$710</b></div><div><span>Competitor median</span><b>$775</b></div></div><div className="diamo-tabs311"><button className="active">7D</button><button>30D</button><button>60D</button><button>90D</button></div><div className="diamo-opportunity311"><div><span>Strong-demand dates</span><b>3</b></div><div><span>Pricing opportunities</span><b>2</b></div><div><span>Behind pace</span><b>1</b></div><div><span>Operational capacity risk</span><b>2</b></div></div><p className="owner-note311">Diamo should feed pricing / pickup / pace / market-position intelligence. Cloudbeds remains the reservation and inventory source; House OS adds operational capacity, failure cost and owner attention. External API/export access still needs to be confirmed before production integration.</p></section>

      <section className="card owner-payment-pipe311"><div className="cardhead"><h3>Payment pipeline</h3><span>requests are cash commitments, not automatically expenses</span></div><div className="owner-payment-grid311"><div><span>Requested / unapproved</span><b>${paymentSum(unapproved).toLocaleString()}</b><small>live prototype queue</small></div><div><span>Approved / unpaid</span><b>${paymentSum(approved).toLocaleString()}</b><small>cash commitment</small></div><div><span>Expected next 7 days</span><b>${paymentSum(approved).toLocaleString()}</b><small>scheduled + due</small></div><div><span>Blocking operations</span><b>{state.payments.filter(p=>p.blocking).length}</b><small>requests preventing outcomes</small></div></div><div className="actions"><a className="btn" href="/operations/money">Open finance queue</a><a className="btn primary" href="/operations/money">+ Payment request</a></div></section>

      <section className="card owner-cash-control311"><div className="cardhead"><h3>Cash control</h3><span>physical money / chain of custody · prototype</span></div><div className="owner-cash-grid311"><div><span>Cash collected today</span><b>$38,420</b><small>drawer sources · SIM</small></div><div><span>Cash deposited</span><b>$31,200</b><small>sealed / transferred</small></div><div><span>Still in house</span><b>${inHouse.toLocaleString()}</b><small>drawers + petty cash</small></div><div><span>Open advances</span><b>${openAdvances.reduce((s,x)=>s+x.cashReleased,0).toLocaleString()}</b><small>cash requests not closed</small></div><div><span>Unaccounted</span><b className="unaccounted">${rec.variance.toLocaleString()}</b><small>requires exception</small></div></div><div className="actions"><a className="btn" href="/operations/money">Open money control</a><a className="btn primary" href="/operations/money">+ Cash request</a></div></section>

      {paidUnverified.length>0&&<section className="card owner-payment-pipe311"><div className="cardhead"><h3>Paid / not verified</h3><span>live prototype queue</span></div><div className="owner-payment-grid311"><div><span>Payments</span><b>{paidUnverified.length}</b><small>proof exists, verification open</small></div><div><span>Value</span><b>${paymentSum(paidUnverified).toLocaleString()}</b><small>awaiting verification</small></div></div></section>}
    </div>
  </div>;
}
