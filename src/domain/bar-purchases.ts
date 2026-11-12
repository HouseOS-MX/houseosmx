import type {BarOrder,BarOrderLine} from './bar-replenishment';
import type {HumanActorAttribution} from './human-attribution';
import type {PurchasingFact} from './bar-alcohol-purchasing';

export type BarSupplier={uuid:string|null;name:string|null};
export type BarPurchase={id:string;operationId:string;intent:string;recordedAt:string;purchaseDate:string;currency:'MXN';supplier:BarSupplier;invoiceReference:string|null;orderId:string|null;sourceAsOf:string;lines:Array<{uuid:string;name:string;unit:string;quantity:number;unitCost:number;amount:number}>;amount:number;actor:HumanActorAttribution};
export type BarPurchaseLedger={schemaVersion:1;period:string;currency:'MXN';purchases:BarPurchase[]};
export const emptyBarPurchaseLedger=(period:string):BarPurchaseLedger=>({schemaVersion:1,period,currency:'MXN',purchases:[]});
export const barMoney=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export function supplierGroups(lines:BarOrderLine[]){
 const groups=new Map<string,{key:string;supplier:BarSupplier;lines:BarOrderLine[]}>();
 for(const line of lines){const supplier=line.supplier||{uuid:null,name:null},key=supplier.uuid?`id:${supplier.uuid}`:'unassigned';const group=groups.get(key)||{key,supplier:supplier.uuid?supplier:{uuid:null,name:'Unassigned supplier'},lines:[]};group.lines.push(line);groups.set(key,group);}
 return [...groups.values()].sort((a,b)=>a.key==='unassigned'?1:b.key==='unassigned'?-1:(a.supplier.name||a.supplier.uuid||'').localeCompare(b.supplier.name||b.supplier.uuid||''));
}
export function recordedBarPurchases(ledger:BarPurchaseLedger):PurchasingFact{
 const amount=ledger.purchases.length?barMoney(ledger.purchases.reduce((n,p)=>n+p.amount,0)):null;
 return{amount,period:ledger.period,status:amount===null?'UNAVAILABLE':'PARTIAL',source:'HOUSE_OS_PURCHASES',reason:`${ledger.purchases.length} confirmed House OS invoice record(s) · MXN · actual purchase date in CDMX. Recorded purchases only; unentered invoices and external purchases are not certified complete. Drafts, estimates and outstanding orders are excluded.`};
}
const safeCell=(v:unknown)=>{const s=String(v??'Unknown').replace(/[\t\r\n]+/g,' ');return /^[=+\-@]/.test(s)?`'${s}`:s;};
const escape=(v:unknown)=>safeCell(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
/** Export is a frozen saved estimate, never a supplier transmission or spend. */
export function supplierOrderExport(order:BarOrder,key:string){
 const group=supplierGroups(order.lines).find(g=>g.key===key);if(!group)throw Error('Saved supplier group was not found.');
 const rows:Array<Array<string|number>>=[['House OS · reviewable supplier order'],['Supplier',group.supplier.name||group.supplier.uuid||'Unassigned supplier'],['Supplier identity',group.supplier.uuid||'Unassigned — no canonical supplier UUID'],['Tuesday delivery',order.deliveryDate],['Saved status',order.status],['Order meaning',order.status==='DRAFT'?'Review before placing':'Original recorded order — not an additional order'],['Inventory source time',order.sourceAsOf],['Source qualification',order.sourceFreshness==='STALE'?'LAST CONFIRMED · physical stock check required':'Physical stock check required when count date is missing'],['Currency','MXN · estimated costs, not actual spend'],['Product','Supply ID','Buy quantity','Purchasing unit','Estimated unit cost MXN','Estimated line cost MXN','Coverage / exclusions']];
 for(const l of group.lines)rows.push([l.name,l.supplyId||l.uuid,l.purchaseQuantity??'Unavailable',l.purchaseUnit||'Unconfirmed',l.unitCost??'Unavailable',l.purchaseAmount??'Unavailable',[l.supplier?.uuid?'':`Supplier identity unavailable${l.supplier?.name?` (saved label: ${l.supplier.name})`:''}`,l.purchaseWarning,...l.warnings].filter(Boolean).join(' · ')]);
 const text=rows.map(r=>r.map(safeCell).join('\t')).join('\n');
 const excel=`<!doctype html><html><head><meta charset="utf-8"></head><body><table>${rows.map(r=>`<tr>${r.map(v=>`<td>${escape(v)}</td>`).join('')}</tr>`).join('')}</table></body></html>`;
 return{text,excel,fileName:`house-os-order-${order.deliveryDate}-${group.supplier.uuid||'unassigned'}.xls`};
}
