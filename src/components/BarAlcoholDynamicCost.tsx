'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {alcoholParReplenishment,alcoholPurchaseRatio,unavailableAlcoholPurchases,type AlcoholReplenishmentSupply,type PurchasingFact} from '@/domain/bar-alcohol-purchasing';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import type {OverviewFinancialPulse,OverviewRevenuePeriod} from '@/domain/overview-financial-pulse';
import styles from './BarAlcoholDynamicCost.module.css';
import table from './BarInventoryThresholdPanel.module.css';
import inventory from '@/app/operations/inventory/inventory.module.css';
const money=(value:number|null)=>value===null?'Unavailable':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(value);
const currentMonth=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
export function salesFactFromOverview(month:OverviewRevenuePeriod|undefined,period:string):PurchasingFact{
 const currentPeriod=Boolean(month&&month.series.length>0&&month.series.every(point=>point.date.slice(0,7)===period));
 const amount=currentPeriod&&typeof month?.amount==='number'&&Number.isFinite(month.amount)&&month.amount>=0?month.amount:null;
 const complete=Boolean(month&&currentPeriod&&month.state==='LIVE'&&month.coverage.required>0&&month.coverage.available===month.coverage.required&&amount!==null);
 return {amount,period,status:complete?'COMPLETE':amount!==null?'PARTIAL':'UNAVAILABLE',source:month?'PARROT_SALES':'NONE',reason:month?`${month.source} · ${month.coverage.label} · ${month.state}${currentPeriod?'':' · current-month dates not established'}`:'Canonical Bar month source unavailable or restricted'};
}
export function BarAlcoholDynamicCost({items,thresholds,freshness,truncated,asOf,purchases:recordedPurchases,purchaseAction,purchaseForm}:{items:AlcoholReplenishmentSupply[];thresholds:BarInventoryThreshold[];freshness:'LIVE'|'STALE'|'UNAVAILABLE';truncated:boolean;asOf?:string;purchases?:PurchasingFact|null;purchaseAction?:ReactNode;purchaseForm?:ReactNode}){
 const period=currentMonth(),purchases=recordedPurchases?.period===period?recordedPurchases:unavailableAlcoholPurchases(period),replenishment=alcoholParReplenishment(items,thresholds,freshness,truncated);
 const [sales,setSales]=useState<PurchasingFact>(()=>salesFactFromOverview(undefined,period));
 useEffect(()=>{let active=true;const load=async()=>{try{const response=await fetch('/api/operations/overview-financial-pulse?section=bar&view=retained',{cache:'no-store',signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error('Canonical Bar month source unavailable or restricted');const payload=await response.json() as OverviewFinancialPulse;if(active)setSales(salesFactFromOverview(payload.bar?.periods.find(p=>p.key==='MONTH'),period))}catch(error){if(active)setSales({...salesFactFromOverview(undefined,period),reason:error instanceof Error?error.message:'Bar sales unavailable'})}};void load();const timer=window.setInterval(()=>void load(),60_000);return()=>{active=false;window.clearInterval(timer)}},[period]);
 const ratio=purchases.source==='HOUSE_OS_PURCHASES'&&purchases.amount!==null&&sales.status==='COMPLETE'&&sales.amount!==null&&sales.amount>0&&purchases.period===sales.period?Math.round(purchases.amount/sales.amount*10000)/100:alcoholPurchaseRatio(purchases,sales);
 return <section className={`card ${styles.view}`} aria-label="Dynamic alcohol cost">
 <div className="cardhead"><h3>Alcohol purchasing · dynamic cost</h3><span>{period} · separate from Bar Fixed</span></div>
 <div className={inventory.readinessGrid}>
  <div><span>Alcohol purchased this month · recorded only</span><b>{money(purchases.amount)}</b><small>Recorded purchase costs · MXN · purchase-date basis</small>{purchaseAction}</div>
  <div><span>Bar sales this month{sales.status==='PARTIAL'?' · partial subtotal':''}</span><b>{money(sales.amount)}</b><small>Finished-order net revenue · CDMX calendar dates</small></div>
  <div><span>Recorded purchases / Bar sales</span><b>{ratio===null?'Unavailable':`${ratio}%`}</b><small>Recorded purchases only; denominator requires complete month-to-date sales</small></div>
  <div><span>Next PAR replenishment{replenishment.status!=='COMPLETE'?' · known estimate':''}</span><b>{money(replenishment.total??replenishment.knownSubtotal)}</b><small>{replenishment.status==='COMPLETE'?'Estimated presentation cost':'Partial / last-confirmed estimate; exclusions below'}</small></div>
 </div>
 {purchaseForm}
 {freshness==='STALE'&&<p className="policy"><strong>LAST CONFIRMED purchasing estimate</strong> · {asOf&&Number.isFinite(Date.parse(asOf))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(new Date(asOf)):'source time unconfirmed'} CDMX.</p>}
 {truncated&&<p role="status">Inventory population incomplete. Known rows do not establish a full order total.</p>}
 <div className={table.tableWrap}><table><thead><tr><th>Alcohol supply</th><th className={styles.numeric}>Current stock</th><th className={styles.numeric}>PAR</th><th className={styles.numeric}>Gap to PAR</th><th className={styles.numeric}>Suggested purchase</th><th className={styles.numeric}>Purchasing unit cost</th><th className={styles.numeric}>Estimated purchase</th></tr></thead><tbody>{replenishment.rows.map(row=><tr key={row.uuid}>
 <td><b>{row.name}</b>{row.warnings.length>0&&<span className={`${table.state} ${table.watch}`}>{row.warnings.join(' · ')}</span>}{row.reason&&<small>{row.reason}</small>}</td>
 <td className={styles.numeric}><b>{row.reason==='Usable current stock unconfirmed'?'Unknown':`${row.current} ${row.confirmedUnit?row.unit:'presentations'}`}</b><small>{row.confirmedUnit?'Owner-confirmed count / purchasing unit':`Parrot presentation/unit: ${row.unit||'Unit unconfirmed'}`}</small></td><td className={styles.numeric}><b>{row.par===null?'Unavailable':`${row.par}${row.confirmedUnit?' '+row.unit:''}`}</b></td><td className={styles.numeric}><b>{row.quantity===null?'Unavailable':`${new Intl.NumberFormat('es-MX',{maximumFractionDigits:6}).format(row.quantity)} ${row.confirmedUnit?row.unit:'presentations'}`}</b></td><td className={styles.numeric}><b>{row.suggestedQuantity==null?'Unconfirmed':`${row.suggestedQuantity} ${row.unit}`}</b></td><td className={styles.numeric}><b>{money(row.unitCost)}</b>{row.costUnitConfirmed===false&&<small>Price unit unconfirmed</small>}</td><td className={styles.numeric}><b>{money(row.estimatedAmount)}</b></td>
 </tr>)}</tbody></table></div>
 <details><summary>Details · source coverage, physical counts and accounting limits</summary><p>{purchases.reason}</p><p>{sales.reason}</p><p>Monday review → usable stock → gap to PAR → purchase required. MIN/PAR are desired stock levels, not physical counts. Missing count dates qualify estimates and exports; they do not by themselves remove computable quantities. Actual missing stock, presentation or cost stays unavailable.</p><p>Current stock already reflects sales. The PAR comparison does not subtract sales twice. Negative stock counts as zero only for the purchasing estimate; its raw balance and physical-count warning remain visible.</p><p>Parrot presentation prices are estimates. Only confirmed recorded invoice costs enter the House OS purchase subtotal. This is not accounting COGS or certified full purchasing coverage.</p></details>
 </section>;
}
