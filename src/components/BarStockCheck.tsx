'use client';
import {barStockCheck} from '@/domain/bar-stock-check';
import type {BarOrder,BarOrderIndex,BarSupply} from '@/domain/bar-replenishment';
import type {BarPurchase} from '@/domain/bar-purchases';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import table from './BarInventoryThresholdPanel.module.css';
const n=(v:number|null)=>v===null||!Number.isFinite(v)?'Unverified':new Intl.NumberFormat('es-MX',{maximumFractionDigits:6}).format(v);
const date=(v:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(new Date(v));
export function BarStockCheck(props:{propertyId:string;items:BarSupply[];thresholds:BarInventoryThreshold[];index?:BarOrderIndex;order?:BarOrder|null;purchases?:BarPurchase[];asOf?:string;freshness?:'LIVE'|'STALE';truncated:boolean;readConfirmed?:boolean}){
 const review=barStockCheck(props);
 return <details aria-label="Monday stock reconciliation"><summary>Monday stock reconciliation · UNVERIFIED</summary>
  <p>PAR is the stock ceiling. MIN is the separate early warning. Ordering goods does not increase Parrot on-hand stock.</p>
  <p>Opening physical stock + confirmed arrivals − paid and complimentary alcohol use − approved waste / other use = expected closing stock. Compare it with an independent physical closing count.</p>
  <p role="status"><b>Expected closing: Unverified · Unexplained variance: Unverified.</b> The saved sources do not establish a complete reconciliation. This is not evidence of theft, waste or a clean match.</p>
  <p>{review.asOf?`${review.live?'Saved book stock':'LAST CONFIRMED book stock'} · ${date(review.asOf)} CDMX`:'Book stock source time unverified.'} Current Parrot book stock already reflects recorded sales; sales are not subtracted again here.</p>
  <p>{review.reference?`Selected order ${review.reference.date} retains a book-stock reference from ${date(review.reference.at)} CDMX. It is not an independent opening physical count.`:'No comparable saved opening reference is established for the selected order.'}</p>
  <p>Saved outstanding order dates: {review.orderDates.join(', ')||'None in the loaded index'}. {review.receiptRecords?`${review.receiptRecords} receipt observation(s) in the selected order; complete arrival-time coverage remains unverified.`:'No confirmed receipt record in the selected order. Reported arrival remains unverified.'} {review.purchaseRecords} active purchase record(s) in the visible ledger; invoice entries alone do not prove arrival.{review.receiptConflict?' Conflicting duplicate receipt evidence: quantities withheld.':''}</p>
  <p className="policy">The whole-package cap below is only the maximum that fits under PAR assuming the saved order balance is still to arrive, not an approved purchase. A reported delivery must be reconciled first; its old order balance is not proof that goods remain in transit. Consumption and physical counts are unverified. Existing placed quantities are unchanged. Any rounding above PAR requires a separate decision; it is not silently approved.</p>
  <p className="policy">A cost-matched margin is not a purchase budget. Existing margin uses matched item-line revenue and estimated direct supply costs; it does not verify complete recipe use or independently allocate order-level discounts. Discounted drinks still use stock. “Sold at cost” requires actual net revenue to match verified cost; the discount amount itself is not product cost. Free drinks remain separate consumption evidence.</p>
  {!review.live&&<p role="status">Current ceiling limits unavailable: wait for fresh, complete saved stock and order evidence. No provider refresh is started by this view.</p>}
  {!review.readConfirmed&&<p role="status">Ceiling limits withheld while the saved-state read or Save outcome is unresolved. Existing observations remain visible.</p>}
  <div className={table.tableWrap}><table><thead><tr><th>Supply / purchasing unit</th><th>Parrot on hand</th><th>MIN / PAR</th><th>Saved order balance</th><th>Receipt observations</th><th>Whole-package PAR cap</th><th>Existing round-up / above PAR</th></tr></thead><tbody>{review.rows.map(r=><tr key={r.uuid}>
   <td><b>{r.name}</b><small>{r.unit||'Unit unverified'}</small><small>{r.conversion?`Saved Parrot conversion: ${n(r.conversion.quantity)} ${r.conversion.unit} per purchasing unit; sold-product recipe link unverified.`:'Package-to-recipe conversion unavailable.'}</small>{r.warning&&<small>{r.warning}</small>}<small>{r.lastCountDate?`Source count timestamp: ${r.lastCountDate}; matching independent count window not established.`:'Independent physical count unavailable.'}</small></td>
   <td>{n(r.current)}</td><td>{n(r.minimum)} / {n(r.par)}</td><td>{n(r.outstanding)}</td><td>{r.recorded===null?'Unverified':`${n(r.recorded)} recorded; window unverified`}</td><td>{n(r.cap)}<small>Not purchase approval</small></td><td>{n(r.legacyRounded)} rounded after balance<small>Rounding increment: {n(r.rounding)} · projected {n(r.overPAR)} above PAR if saved balance still arrives</small><small>Gross gap before orders: {n(r.grossRounded)} rounded · +{n(r.grossRounding)} rounding · {n(r.grossOverPAR)} above PAR</small></td>
  </tr>)}</tbody></table></div>
  {!review.rows.length&&<p>Supply / order evidence unavailable; an empty table is not confirmed zero stock or consumption.</p>}
  <p>Still required:</p><ul>{review.missing.map(reason=><li key={reason}>{reason}</li>)}</ul>
  <p className="policy">Verified recipes must apply at each sale time. A changed or missing recipe, zero-priced welcome drink, missing receipt or unknown count cannot be converted into zero alcohol use.</p>
 </details>;
}
