"use client";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {paymentAuthority} from '@/domain/payment-authority';
import {AccountingExpenses} from '@/components/AccountingExpenses';
import {HistoricalFinancialPanel} from '@/components/HistoricalFinancialPanel';


import {useEffect,useMemo,useRef,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {calculateCashReconciliation} from "@/domain/rules";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import type {RevenueStrategyReadModel} from "@/server/revenue-strategy";
import {useSearchParams} from "next/navigation";
import styles from "./money.module.css";
import {usePaymentActions} from "@/lib/use-payment-actions";
import {PaymentReport} from '@/components/PaymentReport';
import {paymentStatusLabel} from '@/domain/payment-governance';
import {PaymentRecordDetails} from '@/components/PaymentRecordDetails';
import {PaymentRequestForm} from "@/components/PaymentRequestForm";
import {PaymentBudgetReview} from '@/components/PaymentBudgetReview';
import {MonthlyPaymentBudgets} from '@/components/MonthlyPaymentBudgets';

import "@/components/finance-workspace.css";
type MoneyTab="expenses"|"pnl"|"budget"|"revenue"|"payments"|"cash"|"drawers"|"deposits";
type PayFilter="all"|"approval"|"approved"|"blocking"|"paid";
type CashFilter="all"|"open"|"variance"|"closed";
const moneyTabs:[MoneyTab,string][]=[['expenses','Expenses'],['pnl','P&L'],['budget','Budget'],['payments','Payments'],['cash','Cash requests'],['drawers','Drawers + petty cash'],['deposits','Deposits / custody'],['revenue','Revenue strategy']];
const groups:{title:string;ids:MoneyTab[]}[]=[
 {title:"Accounting",ids:["expenses","pnl","budget"]},
 {title:"Payments & cash",ids:["payments","cash","drawers","deposits"]},
 {title:"Strategy",ids:["revenue"]},
];
const readTab=(query:{get:(key:string)=>string|null},fallback:MoneyTab):MoneyTab=>{const value=query.get('tab');return moneyTabs.some(([id])=>id===value)?value as MoneyTab:query.get('request')||query.get('history')==='open'?'payments':fallback};

const money=(value:number)=>new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",maximumFractionDigits:0}).format(value);

export default function MoneyPage(){
 const {state,addAudit}=useHouseRuntime();
 const {user,profile,verification}=useAccessSession();
 const accountingAllowed=Boolean(verification==='AUTHENTICATED'&&user&&profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'MONEY_CONTROL'));
 const budgetAuthority=profile?paymentAuthority(profile):null;
 const budgetAllowed=Boolean(profile&&hasPropertyAccess(profile,'8335835769864192')&&(budgetAuthority?.classify||budgetAuthority?.approve||budgetAuthority?.pay));
 const defaultTab:MoneyTab=accountingAllowed?'expenses':'payments';
 const cashAllowed=Boolean(profile&&hasPermission(profile,'MONEY_CONTROL'));
 const revenueAllowed=Boolean(profile&&(hasPermission(profile,'MONEY_CONTROL')||hasPermission(profile,'OPERATING_REVENUE_VIEW')));
 const historyAllowed=Boolean(profile&&(hasPermission(profile,'MONEY_CONTROL')||hasPermission(profile,'FINANCIAL_HISTORY')));
 const query=useSearchParams();
 const [requestOpen,setRequestOpen]=useState(false);
 const [tab,setTab]=useState<MoneyTab>(()=>readTab(query,defaultTab));
 const [requestedId,setRequestedId]=useState("");
 useEffect(()=>{const read=()=>{const query=new URLSearchParams(window.location.search);setTab(readTab(query,defaultTab));setRequestedId(query.get("request")||"");};read();window.addEventListener("popstate",read);return()=>window.removeEventListener("popstate",read)},[query,defaultTab]);
 const canOpen=(id:MoneyTab)=>id==='expenses'||id==='pnl'?accountingAllowed:id==='budget'?budgetAllowed:id==='payments'?true:id==='revenue'?revenueAllowed:cashAllowed;
 const tabs=moneyTabs.filter(([id])=>canOpen(id));
 const tabAllowed=canOpen(tab);
 const accountingTab=tab==='expenses'||tab==='pnl';
 const paymentsNeeded=verification==='AUTHENTICATED'&&tabAllowed&&!accountingTab&&tab!=='revenue';
 const paymentActions=usePaymentActions(query.get("request")||"",paymentsNeeded);
 const payments=paymentActions.data?.payments||[];
 const authority=paymentActions.data?.authority;
 const savedRequestRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{savedRequestRef.current?.focus()},[requestedId,Boolean(paymentActions.data)]);
 const cashNeeded=verification==='AUTHENTICATED'&&tabAllowed&&cashAllowed&&['payments','cash','drawers','deposits'].includes(tab);
 const revenueNeeded=verification==='AUTHENTICATED'&&tabAllowed&&revenueAllowed&&tab==='revenue';
 const selectTab=(id:MoneyTab)=>{setTab(id);const params=new URLSearchParams(window.location.search);params.set('tab',id);window.history.pushState(null,'',`?${params}`)};
 const [payFilter,setPayFilter]=useState<PayFilter>("all");
 const [cashFilter,setCashFilter]=useState<CashFilter>("all");
 const [revenue,setRevenue]=useState<RevenueStrategyReadModel|null>(null);
 const [revenueError,setRevenueError]=useState("");
 const needApproval=payments.filter(p=>p.status==="REQUESTED"||p.status==="REVIEWED");
 const approvedUnpaid=payments.filter(p=>p.status==="APPROVED"||p.status==="SCHEDULED");
 const blocking=payments.filter(p=>p.blocking&&!["PAID","VERIFIED"].includes(p.status));
 const payRows=useMemo(()=>payments.filter(p=>payFilter==="all"?true:payFilter==="approval"?["REQUESTED","REVIEWED"].includes(p.status):payFilter==="approved"?["APPROVED","SCHEDULED"].includes(p.status):payFilter==="blocking"?Boolean(p.blocking)&&!["PAID","VERIFIED"].includes(p.status):["PAID","VERIFIED"].includes(p.status)),[payments,payFilter]);
 const [canonicalCash,setCanonicalCash]=useState(state.cashRequests);
 const [cashError,setCashError]=useState("");
 const [cashLoading,setCashLoading]=useState(cashAllowed);
 useEffect(()=>{if(!cashNeeded)return;let active=true;setCashLoading(true);fetch("/api/shared/house",{cache:"no-store",signal:AbortSignal.timeout(30000)}).then(async r=>{const b=await r.json();if(!r.ok||!Array.isArray(b.state?.cashRequests))throw new Error("Canonical cash requests unavailable.");if(active){setCanonicalCash(b.state.cashRequests);setCashError("")}}).catch(e=>{if(active)setCashError(e.message)}).finally(()=>{if(active)setCashLoading(false)});return()=>{active=false}},[query,state.cashRequests,cashNeeded]);
 const cashRows=useMemo(()=>canonicalCash.filter(c=>{const cr=calculateCashReconciliation(c.cashReleased,c.receipts,c.cashReturned);if(cashFilter==="all")return true;if(cashFilter==="closed")return c.status==="CLOSED";if(cashFilter==="variance")return cr.variance!==0;return c.status!=="CLOSED"}),[canonicalCash,cashFilter]);
 const sumPayments=(rows:typeof payments)=>rows.reduce((s,p)=>s+p.amount,0);
 const openCash=canonicalCash.filter(x=>x.status!=="CLOSED");
 const openCashAmount=openCash.reduce((s,x)=>s+x.cashReleased,0);
 const unaccounted=openCash.reduce((sum,c)=>sum+Math.abs(calculateCashReconciliation(c.cashReleased,c.receipts,c.cashReturned).variance),0);

 useEffect(()=>{if(!revenueNeeded)return;let active=true;const load=()=>fetch("/api/revenue/opportunities",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Revenue strategy unavailable.");if(active){setRevenue(payload as RevenueStrategyReadModel);setRevenueError("")}}).catch(error=>{if(active)setRevenueError(error instanceof Error?error.message:"Revenue strategy unavailable.")});load();const timer=window.setInterval(load,300_000);return()=>{active=false;window.clearInterval(timer)}},[revenueNeeded]);
 const opportunityByDate=useMemo(()=>{const map=new Map<string,RevenueStrategyReadModel["upgradeOpportunities"]>();for(const opportunity of revenue?.upgradeOpportunities||[]){const rows=map.get(opportunity.date)||[];rows.push(opportunity);map.set(opportunity.date,rows)}return map},[revenue]);
 const strategy=revenue?.policy?.config;

 return <div className="page fw-page fw-money"><div className="pagehead"><div><div className="eyebrow">Finance · Apapacho</div><h1>Money control</h1></div>
 {tab==="revenue"&&<div className="right">Read-only recommendations · No automatic Cloudbeds changes</div>}</div>
 <div className="fw-tabs" role="tablist" aria-label="Money Control sections">
   {groups.map(group=>{
     const shown=tabs.filter(([id])=>group.ids.includes(id));
     if(!shown.length)return null;
     return <div role="presentation" key={group.title}>
       <span aria-hidden="true">{group.title}</span>
       <div role="presentation" className={styles.tabs}>
         {shown.map(([id,label])=>{
           const index=tabs.findIndex(([key])=>key===id);
           return <button key={id} id={`money-tab-${id}`} type="button" role="tab" aria-selected={tab===id}
             aria-controls={`money-panel-${id}`} tabIndex={tab===id||!tabAllowed&&index===0?0:-1}
             className={tab===id?styles.active:""} onClick={()=>selectTab(id)}
             onKeyDown={event=>{
               const next=event.key==="Home"?0:event.key==="End"?tabs.length-1:event.key==="ArrowRight"?(index+1)%tabs.length:event.key==="ArrowLeft"?(index+tabs.length-1)%tabs.length:null;
               if(next===null)return;
               event.preventDefault();selectTab(tabs[next][0]);
               const list=event.currentTarget.closest?.('[role="tablist"]')??event.currentTarget.parentElement;
               list?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
             }}>{label}</button>
         })}
       </div>
     </div>
   })}
 </div>
 <div role="tabpanel" id={`money-panel-${tab}`} aria-labelledby={tabAllowed?`money-tab-${tab}`:undefined} aria-label={tabAllowed?undefined:moneyTabs.find(([id])=>id===tab)?.[1]} tabIndex={0}>
 {!tabAllowed?<p role="alert">Your current access does not allow this Money Control section. Choose an available tab above.</p>:<>
 {accountingTab&&accountingAllowed&&user&&profile&&<AccountingExpenses key={clientSecurityIdentity(user,profile)} actorId={user.id} section={tab==='pnl'?'pnl':'expenses'} embedded/>}
 {tab==='budget'&&(paymentActions.data?<MonthlyPaymentBudgets payments={payments} budgets={paymentActions.data.budgets} budgetError={paymentActions.data.budgetError} propertyId={paymentActions.data.propertyId} authority={paymentActions.data.authority} actions={paymentActions}/>:<p role="status">{paymentActions.error?'Canonical budgets unavailable.':'Loading canonical budgets…'}</p>)}

 {tab==="revenue"&&<><div data-financial-health-v2-host/>{revenue?.freshness&&<p role="status" className="policy">{revenueError||revenue.freshness.state==='LAST_CONFIRMED'?'LAST CONFIRMED':'Saved source'} · {revenue.freshness.confirmedAt}</p>}{revenueError&&<p role="alert" className="policy">{revenueError}</p>}<div className={styles.paneGrid}>
  <section className={`card ${styles.payHero}`}><div><span>Forward strategy</span><b>{(revenue?.freshness?.state==='LAST_CONFIRMED'?'LAST CONFIRMED':revenue?.status)|| (revenueError?"UNAVAILABLE":"CONNECTING")}</b><small>{revenue?.policy?`${revenue.policy.standardTitle} · v${revenue.policy.standardVersion}`:"published Standard required"}</small></div><div><span>Upgrade opportunities</span><b>{revenue?revenue.upgradeOpportunities.length:"—"}</b><small>{strategy?`next ${strategy.upgrade.lookaheadDays} days · occupancy < ${strategy.upgrade.maxOccupancyPct}%`:"12 → 8 → 6"}</small></div><div><span>Potential beds reopened</span><b>{revenue?revenue.upgradeOpportunities.reduce((sum,row)=>sum+row.reopenBeds,0):"—"}</b><small>recommendations · not executed</small></div><div><span>Event checkpoints</span><b>{revenue?revenue.eventCheckpoints.length:"—"}</b><small>published revenue-managed events</small></div></section>

  <section className={`card ${styles.payQueue}`}><div className="cardhead"><h3>Next {strategy?.upgrade.lookaheadDays||60} days · inventory shaping</h3><span>{revenue?`${revenue.coverage.totalCapacity} physical units · ${revenue.coverage.reservations} reservations`:revenueError?"SOURCE UNAVAILABLE":"CONNECTING"}</span></div><p className="policy"><strong>Decision rule:</strong> a dorm tier must be sold out, total property occupancy must be below the published threshold, and the better dorm must have enough space for the booking&apos;s entire stay. House OS recommends only; a person still reviews the reservation before any Cloudbeds change.</p>{revenue?.inventory.length?<div className="rows">{revenue.inventory.map(day=>{const signals=opportunityByDate.get(day.date)||[];return <div className="row" key={day.date}><div style={{minWidth:0}}><b>{day.date} · {day.occupancyPct}% occupancy</b><p>12-bed {day.tiers[12].available}/{day.tiers[12].capacity} available · 8-bed {day.tiers[8].available}/{day.tiers[8].capacity} · 6-bed {day.tiers[6].available}/{day.tiers[6].capacity}{!day.exactAssignment?" · CATEGORY TRUTH INCOMPLETE":""}</p>{signals.map(signal=><div className={styles.banner} style={{marginTop:6}} key={`${signal.fromTier}-${signal.toTier}`}><b>UPGRADE {signal.fromTier}→{signal.toTier} · reopen {signal.reopenBeds}</b><br/>{signal.eligibleReservations.length} eligible booking{signal.eligibleReservations.length===1?"":"s"} · destination currently {signal.destinationAvailable} available · whole-stay check passed</div>)}</div><span className={`${styles.cashStatus} ${signals.length?styles.variance:styles.reconciled}`}>{signals.length?"OPPORTUNITY":day.exactAssignment?"HOLD":"PARTIAL"}</span></div>})}</div>:<p className="policy">{revenueError||revenue?.warnings[0]||"Reading Cloudbeds forward inventory…"}</p>}</section>

  <section className={`card ${styles.paySide}`}><div className="cardhead"><h3>Published strategy</h3><span>{revenue?.policy?`v${revenue.policy.standardVersion}`:"NO POLICY"}</span></div>{strategy?<><div className={styles.ruleBox}><b>Upgrade strategy</b><p>When occupancy is below <strong>{strategy.upgrade.maxOccupancyPct}%</strong>, scan <strong>{strategy.upgrade.lookaheadDays} days</strong>. Hierarchy: <strong>{strategy.upgrade.hierarchy.join(" → ")}</strong>. Whole stay required; no split stay; upgrades only.</p></div><div className={styles.ruleBox}><b>Authority</b><p><strong>RECOMMEND ONLY.</strong> House OS cannot move a guest, change a rate or alter sellable inventory from this strategy.</p></div><div className="actions"><a className="btn primary" href="/tools/standards">Edit in Standard Builder</a></div></>:<p className="policy">No published Revenue Standard exists, so no threshold or hierarchy will be inferred.</p>}</section>

  <section className={`card ${styles.cashQueue}`}><div className="cardhead"><h3>Special-event release strategy</h3><span>{revenue?.eventCheckpoints.length||0} ACTIVE CHECKPOINT{revenue?.eventCheckpoints.length===1?"":"S"}</span></div>{revenue?.eventCheckpoints.length?revenue.eventCheckpoints.map(event=><div className={`fw-advance ${styles.cashRow}`} key={event.eventId}><div><b>T-{event.daysUntil}</b></div><div><b>{event.title}</b><p>{event.date}{event.endDate?` → ${event.endDate}`:""} · {event.season?.replaceAll("_"," ")||"event"}</p></div><div><span className={styles.sourcePill}>{event.cumulativeReleaseTargetPct}% TARGET RELEASED</span></div><div><b>{event.priceIncreasePct?`+${event.priceIncreasePct}% price checkpoint`:"Base seasonal rate"}</b><p>{event.pricingNote}</p></div><div><span className={`${styles.cashStatus} ${styles.variance}`}>VERIFY ACTUAL</span></div></div>):<p className="policy">No published revenue-managed House Calendar event is currently inside the release horizon. Mark special events as Revenue-managed in House Calendar.</p>}<div className={styles.principle}><b>TARGET ≠ EXECUTED.</b><br/>Until Cloudbeds released-allotment/restriction state is connected, House OS shows the Standard&apos;s target but never claims that inventory was actually released or that a rate change was applied.</div></section>

  <section className={`card fw-guide ${styles.cashSide}`}><div className="cardhead"><h3>Source quality</h3><span>{revenue?.freshness?.state==='LAST_CONFIRMED'?'LAST CONFIRMED':revenue?.status||'CONNECTING'}</span></div>{revenue?.warnings.length?revenue.warnings.map((warning,index)=><div className={styles.ruleBox} key={index}><b>{index===0?"Attention":"Boundary"}</b><p>{warning}</p></div>):<div className={styles.ruleBox}><b>Forward scan controlled</b><p>Cloudbeds physical inventory and reservation categories are sufficiently classified for the displayed recommendations.</p></div>}<div className={styles.ruleBox}><b>Why dates may disappear</b><p>If a reservation&apos;s inventory category cannot be verified, House OS suppresses the affected date instead of guessing that a dorm is sold out or that an upgrade is safe.</p></div></section>
 </div></>}

 {["payments","cash","drawers","deposits"].includes(tab)&&<section className="fw-tasks" aria-label="Payment and cash summary">
   <div><span>Recorded requests</span><strong>{paymentActions.data?payments.length:"—"}</strong><small>House OS payments</small></div>
   {([["approval","Needs approval",needApproval],["approved","Approved / unpaid",approvedUnpaid],["blocking","Blocking operations",blocking]] as const).map(([id,label,rows])=>
     <button key={id} type="button" disabled={!paymentActions.data} aria-label={"Show payments · "+label}
       aria-pressed={tab==="payments"&&payFilter===id} onClick={()=>{setPayFilter(id);if(tab!=="payments")selectTab("payments")}}>
       <span>{label}</span><strong data-pending={id!=="blocking"&&Boolean(paymentActions.data&&rows.length)} data-alert={id==="blocking"&&Boolean(paymentActions.data&&rows.length)}>{paymentActions.data?rows.length:"—"}</strong>
       <small>{paymentActions.data?money(sumPayments(rows)):"Unavailable or loading"}</small>
     </button>)}
   {cashAllowed&&<>
     <button type="button" disabled={cashLoading||Boolean(cashError)} aria-pressed={tab==="cash"&&cashFilter==="open"}
       onClick={()=>{setCashFilter("open");if(tab!=="cash")selectTab("cash")}}>
       <span>Open cash advances</span><strong>{cashLoading||cashError?"—":openCash.length}</strong><small>{cashLoading||cashError?"Unavailable or loading":money(openCashAmount)+" released"}</small>
     </button>
     <button type="button" disabled={cashLoading||Boolean(cashError)} aria-pressed={tab==="cash"&&cashFilter==="variance"}
       onClick={()=>{setCashFilter("variance");if(tab!=="cash")selectTab("cash")}}>
       <span>Unaccounted cash</span><strong data-alert={!cashLoading&&!cashError&&Boolean(unaccounted)}>{cashLoading||cashError?"—":money(unaccounted)}</strong>
       <small>Open advances</small>
     </button>
   </>}
 </section>}
 {!accountingTab&&(tab!=="payments"||!paymentActions.data&&!requestOpen)&&paymentActions.error&&<p role="alert">{paymentActions.error}</p>}{tab==="payments"&&!paymentActions.data&&<p role="status">{paymentActions.error?"Canonical payments unavailable. No payment status is being inferred.":"Loading canonical payments… No payment status is being inferred."}</p>}
 {tab==="payments"&&paymentActions.data&&<PaymentReport payments={payments}/>}
 {tab==="payments"&&historyAllowed&&<HistoricalFinancialPanel/>}
 {tab==="payments"&&(paymentActions.data||requestOpen)&&<div className={styles.paneGrid}>
 <section className={`card fw-queue ${styles.payQueue}`}><div className="cardhead"><h3>Payment queue</h3><span>{paymentActions.data?payRows.length+" of "+payments.length+" requests":"Requests unavailable"}</span></div><div className={styles.filters}>{([['all','All'],['approval','Needs approval'],['approved','Payment pending'],['blocking','Blocking'],['paid','Paid / closed']] as [PayFilter,string][]).map(([id,label])=><button key={id} className={payFilter===id?styles.active:''} aria-pressed={payFilter===id} onClick={()=>setPayFilter(id)}>{label}</button>)}</div><div className="actions" style={{justifyContent:"flex-end",margin:"0 0 8px"}}><button className="btn primary" onClick={()=>setRequestOpen(true)} disabled={!authority?.create||paymentActions.busy} aria-expanded={requestOpen} aria-controls="payment-request-editor" aria-describedby={paymentActions.data&&!authority?.create?"payment-request-permission":undefined}>+ Payment request</button></div>{paymentActions.data&&!authority?.create&&<p id="payment-request-permission">Your current access does not allow creating payment requests.</p>}{paymentActions.error&&<p role="alert">{paymentActions.error}</p>}{paymentActions.notice&&<p role="status">{paymentActions.notice}</p>}{requestOpen&&<section id="payment-request-editor" aria-label="New payment request"><h2>Payment request</h2><PaymentRequestForm autoFocus busy={paymentActions.busy||!paymentActions.data||!authority?.create} save={draft=>paymentActions.create(draft,p=>{setRequestedId(p.id);setPayFilter("all");setTab("payments");window.history.replaceState(null,"",`?tab=payments&request=${encodeURIComponent(p.id)}`)})} onCancel={()=>setRequestOpen(false)}/></section>}{paymentActions.data&&<div className="rows">{payRows.length?payRows.map(p=><div className="row" key={p.id} ref={p.id===requestedId?savedRequestRef:undefined} tabIndex={p.id===requestedId?-1:undefined} style={p.id===requestedId?{outline:"2px solid currentColor"}:undefined}><div>{p.id===requestedId&&<p role="status">Saved request · found in canonical Payments</p>}<b>{p.vendor} · {money(p.amount)}</b><p>{p.category&&`${p.category.level1} → ${p.category.level2} → ${p.category.level3} · `}{p.purpose} · {p.owner} · due {p.due} · factura {p.factura||"PENDING"}{p.related?` · linked: ${p.related}`:""}{p.proof?.length?` · proof: ${p.proof.join(', ')}`:""}</p><PaymentBudgetReview key={JSON.stringify([p.id,p.category,p.budgetBucket,p.allocationMonth,p.approval?.at])} payment={p} payments={payments} budgets={paymentActions.data!.budgets} propertyId={paymentActions.data!.propertyId} authority={paymentActions.data!.authority} actorId={paymentActions.data!.actorId} actions={paymentActions}/><PaymentRecordDetails payment={p} busy={paymentActions.busy} addEvidence={authority?.evidence?paymentActions.addEvidence:undefined}/></div><span className={`${styles.cashStatus} ${styles[p.status.toLowerCase() as keyof typeof styles]||""}`}>{paymentStatusLabel(p)}</span></div>):<p className="policy">{payments.length?"No requests match this filter.":"No payment requests have been recorded in House OS."}</p>}</div>}</section>
 <section className={`card fw-guide ${styles.paySide}`}><div className="cardhead"><h3>Payment guide</h3><span>Process</span></div><div className={styles.banner}><b>PAYMENT REQUEST ≠ EXPENSE</b><br/>An approved request is a commitment. Record expenses separately.</div><div className={styles.ruleBox}><b>Approval routing</b><p>Request → Review & approve → Payment pending → Record paid / closed. Review and approval are saved together by a different authorized user. Budget comparison is separate and never blocks approval. An intended payment date is optional. Record the actual date, full approved amount and supporting reference when paid. No extra verification stage is required.</p></div><div className={styles.ruleBox}><b>Accounting classification</b><p>{NOT_AVAILABLE_YET}. Payment reporting separates requests from recorded paid amounts. Accounting recognition and bank reconciliation are not inferred.</p></div></section></div>}
 {tab==="cash"&&cashError&&<p role="alert">{cashError}</p>}{tab==="cash"&&cashLoading&&<p role="status">Loading canonical cash requests… No cash status is being inferred.</p>}{tab==="cash"&&!cashLoading&&!cashError&&<div className={styles.paneGrid}><section className={`card fw-queue ${styles.cashQueue}`}><div className="cardhead"><h3>Cash requests / advances</h3><span>{cashRows.length} of {canonicalCash.length} advances</span></div><div className={styles.filters}>{([['all','All'],['open','Open'],['variance','Variance'],['closed','Closed']] as [CashFilter,string][]).map(([id,label])=><button key={id} className={cashFilter===id?styles.active:''} aria-pressed={cashFilter===id} onClick={()=>setCashFilter(id)}>{label}</button>)}</div><div className="actions" style={{justifyContent:"flex-end",margin:"0 0 8px"}}><button className="btn primary" onClick={()=>window.dispatchEvent(new Event("houseos:open-cash-request"))}>+ Cash request</button></div>{cashRows.length?cashRows.map(c=>{const cr=calculateCashReconciliation(c.cashReleased,c.receipts,c.cashReturned);return <div className={`fw-advance ${styles.cashRow}`} key={c.id} style={c.id===requestedId?{outline:"2px solid currentColor"}:undefined}><div>{c.id===requestedId&&<p role="status">Saved request · found in canonical Cash Requests</p>}<b>{c.id}</b></div><div><b>{c.requestor} · {c.purpose}</b>{c.detail&&<p style={{whiteSpace:'pre-wrap'}}>{c.detail}</p>}<p>{c.category.level1} → {c.category.level2} → {c.category.level3}</p></div><div><span className={styles.sourcePill}>{c.source.replaceAll('_',' ')}</span></div><div><b>{c.dueAt}</b></div><div><span className={`${styles.cashStatus} ${cr.variance?styles.variance:styles.reconciled}`}>{cr.variance?`VARIANCE ${money(Math.abs(cr.variance))}`:c.status}</span></div></div>}):<p className="policy">{canonicalCash.length?"No advances match this filter.":"No cash requests or advances have been recorded in House OS."}</p>}</section><section className={`card fw-guide ${styles.cashSide}`}><div className="cardhead"><h3>Advance control</h3><span>recorded facts only</span></div><div className={styles.principle}><b>RECONCILE THE WHOLE AMOUNT.</b><br/>Cash released = supported spend + cash returned + explicit documented variance.</div><div className={styles.ruleBox}><b>Variance becomes an exception.</b><p>Unaccounted money cannot disappear into a miscellaneous category.</p></div></section></div>}

 {tab==="drawers"&&<div className={styles.paneGrid}><section className={`card ${styles.drawerControl}`}><div className="cardhead"><h3>Drawers + petty cash</h3><span>NOT AVAILABLE YET</span></div><div className={styles.drawerBoard}>{["Reception drawer","Bar drawer","Petty cash"].map(name=><div className={styles.drawerCard} key={name}><span>{name}</span><b>{NOT_AVAILABLE_YET}</b><p>A verified blind-count / custody record is required before House OS shows a balance.</p></div>)}</div><div className="actions" style={{justifyContent:"flex-end"}}><button className="btn primary" type="button" disabled aria-describedby="blind-count-availability">Blind count unavailable</button><p id="blind-count-availability" role="status">A governed drawer count and reconciliation workflow is not available yet. No count has been started. Continue using the approved Front Desk cash log.</p></div></section><section className={`card ${styles.drawerSide}`}><div className="cardhead"><h3>Physical cash rule</h3><span>chain of custody</span></div><div className={styles.principle}><b>NO DEFAULT BALANCE.</b><br/>Expected and physical cash will appear only after a verified custody/count workflow exists.</div></section></div>}

 {tab==="deposits"&&<div className={styles.paneGrid}><section className={`card ${styles.depositControl}`}><div className="cardhead"><h3>Deposits + custody</h3><span>NOT AVAILABLE YET</span></div><p className="policy">No production deposit ledger is connected yet. House OS will not show sample deposit IDs, amounts, custody states or bank verification.</p><div className="actions" style={{justifyContent:"flex-end",marginTop:8}}><button className="btn primary" onClick={()=>addAudit("DEPOSIT","Deposit creation action opened")}>+ Create deposit record</button></div></section><section className={`card ${styles.depositSide}`}><div className="cardhead"><h3>Required chain</h3><span>future verified workflow</span></div><div className={styles.principle}><b>SOURCE → CUSTODIAN → MOVEMENT → DESTINATION.</b><br/>Each real deposit will require a unique identifier, expected amount, handoff acknowledgements and final verification.</div></section></div>}
 </>}
 </div>
 </div>;
}
