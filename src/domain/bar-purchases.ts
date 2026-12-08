import type {BarOrder,BarOrderLine} from './bar-replenishment';
import type {HumanActorAttribution} from './human-attribution';
import type {PurchasingFact} from './bar-alcohol-purchasing';

export type BarSupplier={uuid:string|null;name:string|null};
export type PurchaseCorrection={operationId:string;at:string;actor:{id:string;name:string};reason:string;action:'EDIT'|'VOID';before:{purchaseDate:string;amount:number;currency:string;description?:string};after:{purchaseDate:string;amount:number;currency:string;description?:string}};
export type BarPurchase={id:string;operationId:string;intent:string;recordedAt:string;purchaseDate:string;currency:'MXN';supplier:BarSupplier;invoiceReference:string|null;orderId:string|null;sourceAsOf:string|null;recordingBasis?:'MANUAL_TOTAL_ONLY';supplierProvided?:false;lines:Array<{uuid:string;name:string;unit:string;quantity:number;unitCost:number;amount:number}>;amount:number;actor:HumanActorAttribution;description?:string;voided?:{at:string;actor:{id:string;name:string};reason:string;operationId:string};movedToPeriod?:string;history?:PurchaseCorrection[]};
export type BarPurchaseLedger={schemaVersion:1;period:string;currency:'MXN';purchases:BarPurchase[];removedPurchases?:BarPurchase[]};
export const emptyBarPurchaseLedger=(period:string):BarPurchaseLedger=>({schemaVersion:1,period,currency:'MXN',purchases:[]});
export const barMoney=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export const activeBarPurchases=(purchases:BarPurchase[])=>purchases.filter(p=>!p.voided&&!p.movedToPeriod);
/** Namespaced review grouping only; never a synthesized supplier entity/UUID. */
export const barSupplierKey=(s:BarSupplier)=>s.uuid?`id:${s.uuid}`:s.name?.trim()?`label:${s.name}`:'unassigned';
export function supplierGroups(lines:BarOrderLine[]){
 const groups=new Map<string,{key:string;supplier:BarSupplier;lines:BarOrderLine[]}>();
 for(const line of lines){const supplier=line.supplier||{uuid:null,name:null},key=barSupplierKey(supplier);const group=groups.get(key)||{key,supplier:key==='unassigned'?{uuid:null,name:'Unassigned supplier'}:supplier,lines:[]};group.lines.push(line);groups.set(key,group);}
 return [...groups.values()].sort((a,b)=>a.key==='unassigned'?1:b.key==='unassigned'?-1:(a.supplier.name||a.supplier.uuid||'').localeCompare(b.supplier.name||b.supplier.uuid||''));
}
export function recordedBarPurchases(ledger:BarPurchaseLedger):PurchasingFact{
 const active=activeBarPurchases(ledger.purchases),amount=(ledger.purchases.length||ledger.removedPurchases?.length)?barMoney(active.reduce((n,p)=>n+p.amount,0)):null;
 return{amount,period:ledger.period,status:amount===null?'UNAVAILABLE':'PARTIAL',source:'HOUSE_OS_PURCHASES',reason:`${active.length} confirmed House OS purchase record(s), including ${active.filter(p=>p.recordingBasis==='MANUAL_TOTAL_ONLY').length} manual total(s) without supplier or item detail · MXN · actual purchase date in CDMX. Recorded purchases only; unentered invoices and external purchases are not certified complete. Drafts, estimates and outstanding orders are excluded.`};
}
const safeCell=(v:unknown)=>{const s=String(v??'Unknown').replace(/[\t\r\n]+/g,' ');return /^[\s\u0000-\u001f]*[=+\-@]/.test(s)?`'${s}`:s;};
/** Export is a frozen saved estimate, never a supplier transmission or spend. */
export function supplierOrderExport(order:BarOrder,key:string){
 const group=supplierGroups(order.lines).find(g=>g.key===key);if(!group)throw Error('Saved supplier group was not found.');
 const rows:Array<Array<string|number>>=[['House OS · reviewable supplier order'],['Supplier',group.supplier.name||group.supplier.uuid||'Unassigned supplier'],['Supplier identity',group.supplier.uuid||(group.key.startsWith('label:')?'Supplier label from saved Parrot data; ID not retained':'Unassigned — supplier unavailable')],['Tuesday delivery',order.deliveryDate],['Saved status',order.status],['Order meaning',order.status==='DRAFT'?'Review before placing':'Original recorded order — not an additional order'],['Inventory source time',order.sourceAsOf],['Source qualification',order.calculationBasis==='WEEKLY_SALES'?`Sales for ${order.sales.startDate} through ${order.sales.endDate}. ${order.sales.warning}`:order.calculationBasis==='PARROT_STOCK_TO_PAR'?`${order.sourceFreshness==='STALE'?'LAST CONFIRMED · ':''}Parrot stock to full PAR gap; prior recorded orders separate, delivery not inferred`:order.sourceFreshness==='STALE'?'LAST CONFIRMED · physical stock check required':'Physical stock check required when count date is missing'],['Currency','MXN · estimated costs, not actual spend'],['Product','Supply ID','Buy quantity','Purchasing unit','Estimated unit cost MXN','Estimated line cost MXN','Coverage / exclusions']];
 for(const l of group.lines)rows.push([l.name,l.supplyId||l.uuid,l.purchaseQuantity??'Unavailable',l.purchaseUnit||'Unconfirmed',l.unitCost??'Unavailable',l.purchaseAmount??'Unavailable',[l.supplier?.uuid?'':l.supplier?.name?'Supplier label from saved Parrot data; ID not retained':'Supplier unavailable',l.reason,l.purchaseWarning,l.priceBasis==='HOUSE_OS_BOTTLE_QUOTE'?'Confirmed House OS bottle quote; Parrot price unchanged':null,...l.warnings].filter(Boolean).join(' · ')]);
 const text=rows.map(r=>r.map(safeCell).join('\t')).join('\n');
 const csv='\ufeff'+rows.map(r=>r.map(v=>'"'+safeCell(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
 return{text,csv,fileName:`house-os-order-${order.deliveryDate}-${group.supplier.uuid||(group.key==='unassigned'?'unassigned':`supplier-${supplierGroups(order.lines).findIndex(g=>g.key===key)+1}`)}.csv`};
}
