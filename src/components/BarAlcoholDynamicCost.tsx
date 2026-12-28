'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {alcoholPurchaseRatio,unavailableAlcoholPurchases,type AlcoholReplenishmentSupply,type PurchasingFact} from '@/domain/bar-alcohol-purchasing';
import table from './BarInventoryThresholdPanel.module.css';
import {barMoney,supplierGroups} from '@/domain/bar-purchases';
import {barParReviewEstimate} from '@/domain/bar-replenishment';
import {isMadrilenaReplenishment} from '@/domain/bar-alcohol-purchasing';
import {parSalesCheck,weeklyReplacement,savedReplacement,type ReplenishmentWeek} from '@/domain/bar-weekly-replacement';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import type {OverviewFinancialPulse,OverviewRevenuePeriod} from '@/domain/overview-financial-pulse';
import {monthlyDiscountRateLabel} from '@/domain/bar-monthly-discounts';
import styles from './BarAlcoholDynamicCost.module.css';
const money=(value:number|null)=>value===null?'Unavailable':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(value);
const displayDate=(date:string)=>new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
const currentMonth=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7);
export function salesFactFromOverview(month:OverviewRevenuePeriod|undefined,period:string):PurchasingFact{
 const currentPeriod=Boolean(month&&month.series.length>0&&month.series.every(point=>point.date.slice(0,7)===period));
 const amount=currentPeriod&&typeof month?.amount==='number'&&Number.isFinite(month.amount)&&month.amount>=0?month.amount:null;
 const complete=Boolean(month&&currentPeriod&&month.state==='LIVE'&&month.coverage.required>0&&month.coverage.available===month.coverage.required&&amount!==null);
 return {amount,period,status:complete?'COMPLETE':amount!==null?'PARTIAL':'UNAVAILABLE',source:month?'PARROT_SALES':'NONE',reason:month?`${month.source} · ${month.coverage.label} · ${month.state}${currentPeriod?'':' · current-month dates not established'}`:'Canonical Bar month source unavailable or restricted'};
}
function ReplenishmentSummary({estimate,week,freshness}:{
 estimate:ReturnType<typeof barParReviewEstimate>;
 week:ReplenishmentWeek|null;
 freshness:'LIVE'|'STALE'|'UNAVAILABLE';
}){
 const {rows,total,knownSubtotal,truncated}=estimate;
 const excluded=rows.filter(row=>row.estimatedAmount===null);
 const missingPar=excluded.filter(row=>row.par===null&&row.reason?.includes('PAR not defined'));
 const other=excluded.filter(row=>!missingPar.includes(row));
 const included=rows.filter(row=>row.estimatedAmount!==null);
 const buying=included.filter(row=>row.purchaseQuantity!==null&&row.purchaseQuantity>0);
 const units=new Map<string,number>();
 for(const row of buying){
  const unit=row.purchaseUnit||'units';
  units.set(unit,(units.get(unit)??0)+row.purchaseQuantity!);
 }
 // A subtotal can show its share of a closed week, but cannot pass the full-order check.
 const check=parSalesCheck(total,week);
 const share=total===null&&freshness==='LIVE'&&!truncated?parSalesCheck(knownSubtotal,week):null;
 return <>
  {total===null&&knownSubtotal!==null&&<strong className={styles.partial}>Provisional subtotal{freshness==='STALE'?' · last confirmed':''}</strong>}
  <b>{money(total??knownSubtotal)}</b>
  {units.size>0&&<strong className={styles.units}>{Array.from(units,([unit,count])=>count+' '+unit).join(' · ')}</strong>}
  <small>Stock to PAR · before open deliveries</small>
  {freshness==='UNAVAILABLE'||!rows.length?<small>Inventory or PAR data unavailable</small>:<>
   {!!missingPar.length&&<small className={styles.excluded}>Excluded · PAR not defined · {missingPar.map(row=>row.name).join(', ')}</small>}
   {other.map(row=><small className={styles.excluded} key={row.uuid}>Excluded · {row.name} · {row.reason||'Price or purchase unit unconfirmed'}</small>)}
   {truncated&&<small className={styles.excluded}>Inventory incomplete · only loaded supplies shown</small>}
   {included.length>0&&<details>
    <summary>{included.length}/{rows.length} supplies priced · Review quantities</summary>
    <small>Whole units. Check pending deliveries before placing an order.</small>
    {supplierGroups(buying).map(group=><div key={group.key} className={styles.orderGroup}>
     <strong>{group.supplier.name||'Unassigned supplier'} · {money(barMoney(group.lines.reduce((sum,row)=>sum+row.purchaseAmount!,0)))}</strong>
     {group.lines.map(row=><p key={row.uuid}>{row.name} · {row.purchaseQuantity} {row.purchaseUnit} · {money(row.purchaseAmount)}
      {!!row.warnings.length&&<small>{row.warnings.join(' · ')}</small>}</p>)}
    </div>)}
    {included.some(row=>row.purchaseQuantity===0)&&<small>At or above PAR · {included.filter(row=>row.purchaseQuantity===0).map(row=>row.name).join(', ')}</small>}
   </details>}
  </>}
  {week&&<small className={check?.above?styles.discountAlert:undefined}>
   {check?(check.above?'Review · above 30%':'Within 30%')+' · '+check.percent+'% of sales':
    share?'Subtotal only · '+share.percent+'% of weekly net sales · 30% check pending':
    '30% check pending · '+[total===null&&'complete stock and prices needed',
     week.closedNet==null||week.missingDates?.length||week.confirmedDays!==8||week.requiredDays!==8?'awaiting closed sales week':
      week.closedNet<=0?'no positive closed sales':null].filter(Boolean).join(' · ')}
  </small>}
 </>;
}
export function BarAlcoholDynamicCost({items,thresholds,freshness,truncated,asOf,purchases:recordedPurchases,purchaseAction,purchaseForm,compact=false,canReadSales=true,refreshKey}:{items:AlcoholReplenishmentSupply[];thresholds:BarInventoryThreshold[];freshness:'LIVE'|'STALE'|'UNAVAILABLE';truncated:boolean;asOf?:string;purchases?:PurchasingFact|null;purchaseAction?:ReactNode;purchaseForm?:ReactNode;compact?:boolean;canReadSales?:boolean;refreshKey?:string}){
 const replenishment=barParReviewEstimate(items,thresholds,freshness,truncated);
 const period=currentMonth(),purchases=recordedPurchases?.period===period?recordedPurchases:unavailableAlcoholPurchases(period);
 const [week,setWeek]=useState<ReplenishmentWeek|null>(null);
 useEffect(()=>{
  if(!canReadSales){setWeek(null);return;}
  const controller=new AbortController();
  const load=()=>fetch('/api/bar/replenishment?view=week',{cache:'no-store',signal:controller.signal})
   .then(async response=>{if(!response.ok)throw Error();return response.json() as Promise<ReplenishmentWeek>})
   .then(value=>{if(!controller.signal.aborted)setWeek(Number.isFinite(Date.parse(value.startDate))&&Number.isFinite(Date.parse(value.endDate))&&(!value.deliveryDate||Number.isFinite(Date.parse(value.deliveryDate)))&&(Array.isArray(value.savedLines)||Array.isArray(value.products)&&Array.isArray(value.sourceDays))?value:null)}).catch(()=>{if(!controller.signal.aborted)setWeek(null)});
  void load();const timer=globalThis.setInterval(load,300000);
  return()=>{controller.abort();globalThis.clearInterval(timer)};
 },[canReadSales,refreshKey]);
 const saved=canReadSales&&week?savedReplacement(week):null;
 const replacement=saved??(canReadSales&&week?weeklyReplacement(items,thresholds,week):null);
 const [read,setRead]=useState<{period:string;month?:OverviewRevenuePeriod;confirmedAt?:string;error?:string}>({period});
 useEffect(()=>{if(!canReadSales)return;let active=true,loading=false;const controller=new AbortController();const load=async()=>{if(loading)return;loading=true;try{const response=await fetch('/api/operations/overview-financial-pulse?section=bar',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});if(!response.ok)throw new Error('Canonical Bar month source unavailable or restricted');const payload=await response.json() as OverviewFinancialPulse;if(active)setRead({period,month:payload.bar?.periods.find(p=>p.key==='MONTH'),confirmedAt:payload.bar?.confirmedAt})}catch(error){if(active)setRead(previous=>({...previous,error:error instanceof Error?error.message:'Bar sales unavailable'}))}finally{loading=false}};void load();const timer=compact?undefined:window.setInterval(()=>void load(),60_000);return()=>{active=false;controller.abort();if(timer!==undefined)window.clearInterval(timer)}},[period,canReadSales,compact,refreshKey]);
 const month=canReadSales&&read.period===period?read.month:undefined;
 const sourceTime=read.confirmedAt?Date.parse(read.confirmedAt):NaN,sourceTimeValid=Number.isFinite(sourceTime);
 const lastConfirmed=Boolean(month&&(month.state==='STALE'||read.error||!sourceTimeValid));
 const sales=salesFactFromOverview(lastConfirmed&&month?{...month,state:'STALE'}:month,period);
 const discounts=month?.monthlyDiscounts?.period===period?month.monthlyDiscounts:null;
 const discountComparable=sales.status==='COMPLETE'&&discounts?.state==='COMPLETE'&&discounts.netSales===sales.amount&&discounts.ratePct!==null;
 const discountAlert=Boolean(discountComparable&&discounts?.aboveTenPercent);
 const ratio=purchases.source==='HOUSE_OS_PURCHASES'&&purchases.amount!==null&&sales.status==='COMPLETE'&&sales.amount!==null&&sales.amount>0&&purchases.period===sales.period?Math.round(purchases.amount/sales.amount*10000)/100:alcoholPurchaseRatio(purchases,sales);
 return <section className={`card ${styles.view} ${compact?styles.compact:''}`} aria-label="Dynamic alcohol cost">
 <div className="cardhead"><h3>Alcohol purchasing · dynamic cost</h3><span>{period} · separate from Bar Fixed</span></div>
 <div className={styles.metrics}>
  <div><span>Alcohol purchased this month · recorded only</span><b>{money(purchases.amount)}</b><small>Recorded purchase costs · MXN · purchase-date basis</small>
  {purchases.expenseCoverage&&<div role="status">{purchases.expenseCoverage.state==='AVAILABLE'?<>
   <span>Saved paid Beer/Liquor expenses</span><b>{money(purchases.expenseCoverage.amount)}</b><small>{purchases.expenseCoverage.count} unlinked record(s) · MXN · expense-date basis.
   {' '}As classified; may include mixed or misclassified items. Purchase dates and alcohol-only contents unconfirmed. Not added to purchase-date totals; no re-entry needed.
   {!!purchases.expenseCoverage.linkedCount&&` ${purchases.expenseCoverage.linkedCount} linked expense(s) already represented by purchase records; not added again.`}
   {!!purchases.expenseCoverage.unresolvedLinks&&` ${purchases.expenseCoverage.unresolvedLinks} unresolved purchase link(s); excluded.`}
   {!!purchases.expenseCoverage.pendingCount&&` ${purchases.expenseCoverage.pendingCount} unpaid/unknown expense(s); excluded.`}
   {!!purchases.expenseCoverage.otherCurrencies&&` ${purchases.expenseCoverage.otherCurrencies} other-currency expense(s); no conversion.`}</small>
  </>:<small>{purchases.expenseCoverage.state==='RESTRICTED'?'Expense-source coverage restricted; this is only the separate purchase ledger.':'Expense-source coverage unavailable; this is only the separate purchase ledger.'}</small>}</div>}{purchaseAction}</div>
  <div><span>Bar sales this month{lastConfirmed?' · last confirmed':sales.status==='PARTIAL'?' · partial subtotal':''}</span><b>{money(sales.amount)}</b><small>Finished-order net revenue · CDMX calendar dates</small></div>
  <div><span>Recorded purchases / Bar sales</span><b>{ratio===null?'Unavailable':`${ratio}%`}</b><small>Recorded purchases only; denominator requires complete month-to-date sales</small></div>
  <div>
   <span>Next replenishment{week?.deliveryDate&&canReadSales?' · Tue '+displayDate(week.deliveryDate):''}</span>
   {canReadSales?<>
    {!compact&&freshness==='STALE'
     ?<small>Inventory is stale. Review last confirmed amounts in Stock and PAR details.</small>
     :<ReplenishmentSummary estimate={replenishment} week={week} freshness={freshness}/>}
    {week?<>
    <details><summary>Sales comparison{replacement?.unmatched.length?` · Partial · ${replacement.unmatched.length} unlinked products`:''}</summary>
     <small>{'Sales '+displayDate(week.startDate)+' – '+displayDate(week.endDate)} · {week.units??'Unknown'} units{week.closedNet!=null&&` · ${money(week.closedNet)} net`}</small>
     <small>Matched replacements · {money(replacement?.subtotal??null)}. Excluded from the PAR calculation.</small>
     {!!replacement?.unmatched.length&&<small>Unlinked · {replacement.unmatched.map(item=>item.name).join(', ')}</small>}
    </details></>:<small>Awaiting sales or comparison unavailable</small>}
   </>:<small>Sales restricted</small>}
   {compact&&<a href="/operations/inventory#weekly-order">Open Inventory</a>}
  </div>
  <div><span>Total monthly discounts{lastConfirmed?' · last confirmed':discounts?.state==='PARTIAL'?' · known subtotal':''}</span><b className={discountAlert?styles.discountAlert:undefined}>{money(discounts?.amount??null)}</b><small>Same month · finished-order discounts · MXN{discounts&&` · ${discounts.availableDays}/${discounts.requiredDays} dates`}</small></div>
  <div><span>Discounts / net Bar sales</span><b className={discountAlert?styles.discountAlert:undefined}>{monthlyDiscountRateLabel(discountComparable?discounts:null)}</b><small>{discountAlert?'Above 10% of sales after discounts':discountComparable?'Sales after discounts · above 10% is flagged':'No assessment · complete matching current-month data required'}</small></div>
 </div>
 <p className="policy">Monthly sales: {canReadSales?lastConfirmed?'LAST CONFIRMED':sales.status:'RESTRICTED'}{canReadSales&&sourceTimeValid?` · source confirmed ${new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(new Date(sourceTime))} CDMX`:''}{read.error?' · '+read.error:''}</p>
 {purchaseForm}
 {freshness==='STALE'&&<p className="policy"><strong>LAST CONFIRMED purchasing estimate</strong> · {asOf&&Number.isFinite(Date.parse(asOf))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(new Date(asOf)):'source time unconfirmed'} CDMX.</p>}
 {truncated&&<p role="status">Inventory population incomplete. Known rows do not establish a full order total.</p>}
 {!compact&&replacement&&<details><summary>Weekly replacement details</summary>{replacement.lines.map(row=><p key={row.uuid}>{row.name} · {row.soldUnits??"Unknown"} {row.usageUnit==='MILLILITER'?'mL':row.usageUnit??'units'} used · {row.purchaseQuantity??'Unknown'} {row.purchaseUnit} · {money(row.purchaseAmount)}</p>)}{replacement.unmatched.length>0&&<p>Products without a supply conversion: {replacement.unmatched.map(p=>p.name).join(', ')}</p>}{week?.missingDates?.length?<p>Missing sales dates: {week.missingDates.join(', ')}</p>:null}</details>}
 {!compact&&<>
 <details><summary>Stock and PAR details</summary><div className={table.tableWrap}><table><thead><tr><th>Alcohol supply</th><th className={styles.numeric}>Current stock</th><th className={styles.numeric}>PAR</th><th className={styles.numeric}>Gap to PAR</th><th className={styles.numeric}>Suggested purchase</th><th className={styles.numeric}>Purchasing unit cost</th><th className={styles.numeric}>Estimated purchase</th></tr></thead><tbody>{replenishment.rows.map(row=><tr key={row.uuid}>
 <td><b>{row.name}</b>{row.warnings.length>0&&<span className={`${table.state} ${table.watch}`}>{row.warnings.join(' · ')}</span>}{row.reason&&<small>{row.reason}</small>}</td>
 <td className={styles.numeric}><b>{row.reason==='Usable current stock unconfirmed'?'Unknown':`${row.current} ${row.confirmedUnit?row.unit:isMadrilenaReplenishment(row)?row.unit||'source units':'presentations'}`}</b><small>{row.confirmedUnit?'Owner-confirmed count / purchasing unit':`Parrot presentation/unit: ${row.unit||'Unit unconfirmed'}`}</small></td><td className={styles.numeric}><b>{row.par===null?'Unavailable':`${row.par}${row.confirmedUnit?' '+row.unit:''}`}</b></td><td className={styles.numeric}><b>{row.quantity===null?'Unavailable':`${new Intl.NumberFormat('es-MX',{maximumFractionDigits:6}).format(row.quantity)} ${row.confirmedUnit?row.unit:isMadrilenaReplenishment(row)?row.unit||'source units':'presentations'}`}</b></td><td className={styles.numeric}><b>{row.suggestedQuantity==null?'Unconfirmed':`${row.suggestedQuantity} ${row.unit}`}</b></td><td className={styles.numeric}><b>{money(row.unitCost)}</b>{row.costUnitConfirmed===false&&<small>Price unit unconfirmed</small>}{row.priceBasis==='HOUSE_OS_BOTTLE_QUOTE'&&<small>Confirmed House OS bottle quote · Parrot price unchanged</small>}</td><td className={styles.numeric}><b>{money(row.estimatedAmount)}</b></td>
 </tr>)}</tbody></table></div></details></>}

 <details><summary>Details · source coverage, physical counts and accounting limits</summary><p>{purchases.reason}</p><p>{sales.reason}</p><p>Parrot presentation prices are estimates. Only confirmed recorded invoice costs enter the House OS purchase subtotal. This is not accounting COGS or certified full purchasing coverage.</p></details>
 </section>;
}
