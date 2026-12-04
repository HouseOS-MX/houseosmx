'use client';
import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {useEffect,useRef} from 'react';
import {barCalendarDate,type BarOrderLine} from '@/domain/bar-replenishment';
import {supplierGroups,barSupplierKey} from '@/domain/bar-purchases';
import table from './BarInventoryThresholdPanel.module.css';
import styles from './BarAlcoholDynamicCost.module.css';
export type BarInvoiceInput={purchaseDate:string;supplierUuid:string|null;supplierLabel?:string|null;reference:string;costs:Record<string,number>};
export function BarInvoiceFields({lines,quantities,disabled,value,onChange,onMonthChange}:{lines:BarOrderLine[];quantities:Record<string,string>;disabled:boolean;value:BarInvoiceInput;onChange:(v:BarInvoiceInput)=>void;onMonthChange:(month:string)=>void}){
 const groups=supplierGroups(lines),selected=groups.find(g=>g.key===barSupplierKey({uuid:value.supplierUuid,name:value.supplierLabel||null}));
 const supplierCosts=useRef(new Map<string,Record<string,number>>());
 function changeSupplier(key:string){
  const current=barSupplierKey({uuid:value.supplierUuid,name:value.supplierLabel||null});
  supplierCosts.current.set(current,{...value.costs});
  const chosen=groups.find(g=>g.key===key);
  onChange({...value,supplierUuid:chosen?.supplier.uuid||null,supplierLabel:chosen?.key==='unassigned'?null:chosen?.supplier.name||null,costs:{...supplierCosts.current.get(key)}});
 }
 return <div><div className="actions"><label>Actual purchase date<input aria-label="Actual purchase date" type="date" max={barCalendarDate()} value={value.purchaseDate} disabled={disabled} onChange={e=>{onChange({...value,purchaseDate:e.target.value});if(/^\d{4}-\d{2}-\d{2}$/.test(e.target.value))onMonthChange(e.target.value.slice(0,7));}}/></label><label>Invoice supplier<select aria-label="Invoice supplier" disabled={disabled} value={barSupplierKey({uuid:value.supplierUuid,name:value.supplierLabel||null})} onChange={e=>changeSupplier(e.target.value)}><option value="unassigned">Unassigned supplier</option>{groups.filter(g=>g.key!=='unassigned').map(g=><option key={g.key} value={g.key}>{g.supplier.name||g.supplier.uuid}{!g.supplier.uuid?' · ID not retained':''}</option>)}</select></label><label>Invoice reference (optional)<input aria-label="Invoice reference" maxLength={100} disabled={disabled} value={value.reference} onChange={e=>onChange({...value,reference:e.target.value})}/></label></div>
  <p className="policy">MXN · actual invoiced unit cost including tax, per displayed purchasing presentation. Record one supplier per invoice; estimates are never prefilled as actual costs. Switching suppliers keeps unsaved costs in this form. For this invoice, leave other suppliers’ quantities blank or zero.</p>
  <div className={table.tableWrap}><table><thead><tr><th>Received product</th><th className={styles.numeric}>Actual quantity</th><th>Purchasing unit</th><th>Actual unit cost · MXN</th></tr></thead><tbody>{(selected?.lines||[]).filter(l=>Number(quantities[l.uuid])>0).map(l=><tr key={l.uuid}><td><b>{l.name}</b></td><td className={styles.numeric}>{quantities[l.uuid]}</td><td>{l.purchaseUnit||'Unconfirmed'}</td><td><input aria-label={`${l.name} actual unit cost`} type="number" min="0" step="0.01" disabled={disabled} value={value.costs[l.uuid]??''} onChange={e=>{const costs={...value.costs};if(e.target.value==='')delete costs[l.uuid];else costs[l.uuid]=Number(e.target.value);onChange({...value,costs});}}/></td></tr>)}</tbody></table></div>
 </div>;
}
export const emptyInvoice=():BarInvoiceInput=>({purchaseDate:barCalendarDate(),supplierUuid:null,supplierLabel:null,reference:'',costs:{}});
export function BarStandalonePurchase({lines,disabled,onSave,onMonthChange,resetVersion,scope='standalone'}:{scope?:string;lines:BarOrderLine[];disabled:boolean;onSave:(quantities:Record<string,number>,invoice:BarInvoiceInput)=>Promise<boolean>;onMonthChange:(month:string)=>void;resetVersion:number}){
 const recovery=useStaffDraft('bar-standalone-purchase:'+scope);
 const [quantities,setQuantities]=staffDraftField<Record<string,string>>(recovery,'quantities',{}),[invoice,setInvoice]=staffDraftField(recovery,'invoice',emptyInvoice());
 const priorReset=useRef(resetVersion);
 useEffect(()=>{if(priorReset.current!==resetVersion){priorReset.current=resetVersion;recovery.clear();}},[resetVersion,recovery]);
 return <details><summary>Record actual purchase / delivery without an outstanding order</summary>{recovery.error&&<p role="alert">{recovery.error}</p>}<p>Use only for goods actually received. If this delivery belongs to the outstanding list above, use its receipt fields instead. This does not add stock in Parrot or send payment.</p><div className={table.tableWrap}><table><thead><tr><th>Product</th><th>Supplier</th><th>Actual received presentations</th></tr></thead><tbody>{lines.map(l=><tr key={l.uuid}><td><b>{l.name}</b><small>{l.purchaseUnit||'Purchasing unit unavailable'}</small></td><td>{l.supplier?.name||'Unassigned supplier'}</td><td><input aria-label={`${l.name} purchased quantity`} type="number" min="0" step="1" value={quantities[l.uuid]||''} disabled={disabled||!l.purchaseUnit} onChange={e=>setQuantities(q=>({...q,[l.uuid]:e.target.value}))}/></td></tr>)}</tbody></table></div><BarInvoiceFields key={resetVersion} lines={lines} quantities={quantities} disabled={disabled} value={invoice} onChange={setInvoice} onMonthChange={onMonthChange}/><button className="btn primary" disabled={disabled} onClick={async()=>{if(await onSave(Object.fromEntries(Object.entries(quantities).filter(([,n])=>n!=='').map(([id,n])=>[id,Number(n)])),invoice)){recovery.clear();}}}>Save actual purchase</button></details>;
}
