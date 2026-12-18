import {barRound,type BarProduct} from '@/domain/bar-performance-report';
import type {ArchivedParrotDay} from './parrot-history-read';

const local = new Intl.DateTimeFormat('sv-SE', {
 timeZone:'America/Mexico_City', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', hourCycle:'h23'
});
const stores = new Set(['fff7b098-dea1-435b-9e98-0fbe4ca677df','3bb8bf9f-36b0-4a54-8263-e59c44424013']);
type Detail = NonNullable<ArchivedParrotDay['itemDetail']>;
type TimedOrder = {id:string; date:string; hour:number; net:number};

export function finishedOrdersByCreation(date:string, detail:Detail):TimedOrder[]|null {
 const currencies = new Map<unknown, Set<unknown>>();
 for (const item of detail.items) {
  if (item.itemStatus !== 'ACTIVE') continue;
  const codes = currencies.get(item.orderUuid) ?? new Set();
  codes.add(item.currencyCode);
  currencies.set(item.orderUuid, codes);
 }
 const out:TimedOrder[] = [];
 for (const order of detail.orders) {
  if (order.status !== 'FINISHED') continue;
  if (typeof order.uuid !== 'string' || typeof order.createdAt !== 'string' || !Number.isFinite(Date.parse(order.createdAt)) || !stores.has(String(order.storeUuid))) return null;
  if (typeof order.total !== 'number' && !(typeof order.total === 'string' && order.total.trim())) return null;
  const net = Number(order.total), codes = currencies.get(order.uuid);
  if (!Number.isFinite(net) || (codes ? codes.size !== 1 || !codes.has('MXN') : net !== 0)) return null;
  const parts = local.format(new Date(order.createdAt));
  if (parts.slice(0,10) !== date) return null;
  out.push({id:order.uuid, date, hour:Number(parts.slice(11,13)), net});
 }
 return out;
}

type Hour = {net:number; checks:number; positiveChecks:number; zeroChecks:number; products?:BarProduct[]};
export type OvernightSales = {version:1; date:string; through:string; hours:Hour[]};

const numeric=(v:unknown)=>typeof v==='number'?v:typeof v==='string'&&v.trim()?Number(v):NaN;
// Group active lines by the finished check's opening hour, just like the final archive.
// The saved receipt contains aggregate menu data only, never order or item IDs.
export function hourProducts(items:Detail['items'], selected:TimedOrder[]):BarProduct[]|null {
 const ids=new Set(selected.map(o=>o.id));
 const groups=new Map<string,BarProduct>();
 for(const line of items){
  if(line.itemStatus!=='ACTIVE'||!ids.has(String(line.orderUuid)))continue;
  const qty=numeric(line.quantity),total=numeric(line.total);
  if(!Number.isFinite(qty)||qty<0||!Number.isFinite(total))return null;
  const name=typeof line.itemName==='string'?line.itemName:'Unnamed saved product';
  const category=typeof line.categoryName==='string'?line.categoryName:null;
  const key=JSON.stringify([name,category]);
  const p=groups.get(key)??{name,category,units:0,net:0,zeroUnits:0};
  p.units+=qty;
  p.net=barRound(p.net+total);
  if(total===0)p.zeroUnits+=qty;
  groups.set(key,p);
 }
 return [...groups.values()];
}

export function productCounts(products:BarProduct[]|null){
 return {products,units:products?.reduce((sum,p)=>sum+p.units,0)??null,
  zeroUnits:products?.reduce((sum,p)=>sum+p.zeroUnits,0)??null};
}

export function overnightSales(date:string, through:string, detail:Detail, complete:boolean):OvernightSales|null {
 const cutoff = Date.parse(date+'T07:00:00-06:00');
 const end = Date.parse(through);
 if (!complete || !Number.isFinite(end) || end < cutoff || end >= cutoff + 17*3600000) return null;
 // A check opened overnight can still be settled after the cutoff.
 const overnightOrders:Detail['orders']=[];
 for(const order of detail.orders){
  const created=typeof order.createdAt==='string'?Date.parse(order.createdAt):NaN;
  if(!Number.isFinite(created)||created<cutoff-7*3600000||created>end)return null;
  if(created>=cutoff)continue;
  if(order.status!=='FINISHED'&&order.status!=='VOIDED')return null;
  overnightOrders.push(order);
 }
 const orders = finishedOrdersByCreation(date, {orders:overnightOrders,items:detail.items});
 if (!orders) return null;
 const hours:Hour[] = Array.from({length:7}, () => ({net:0,checks:0,positiveChecks:0,zeroChecks:0}));
 for (const order of orders) {
  if (order.hour >= 7) continue;
  const hour = hours[order.hour];
  hour.net += order.net;
  hour.checks++;
  if (order.net > 0) hour.positiveChecks++;
  if (order.net === 0) hour.zeroChecks++;
 }
 for (const [index,hour] of hours.entries()){
  hour.net=barRound(hour.net);
  const products=hourProducts(detail.items,orders.filter(o=>o.hour===index));
  if(products)hour.products=products;
 }
 return {version:1,date,through,hours};
}

export function readOvernightSales(value:unknown, date:string):OvernightSales|null {
 const saved = value as Partial<OvernightSales>|null;
 if (saved?.version !== 1 || saved.date !== date || typeof saved.through !== 'string') return null;
 const end = Date.parse(saved.through), cutoff = Date.parse(date+'T07:00:00-06:00');
 if (!Number.isFinite(end) || end < cutoff || end >= cutoff+17*3600000 || end > Date.now()) return null;
 if (!Array.isArray(saved.hours) || saved.hours.length !== 7 || !saved.hours.every(h =>
  h && Number.isFinite(h.net) && [h.checks,h.positiveChecks,h.zeroChecks].every(v=>Number.isSafeInteger(v)&&v>=0)
  && h.positiveChecks+h.zeroChecks <= h.checks && (h.checks>0 || h.net===0))) return null;
 // Legacy receipts prove sales only. Never infer zero drinks from missing detail.
 const hours:Hour[]=saved.hours.map(({net,checks,positiveChecks,zeroChecks,products})=>{
  const base={net,checks,positiveChecks,zeroChecks};
  if(!Array.isArray(products)||(!checks&&products.length)||(!products.length&&positiveChecks)||
     !products.every(p=>p&&typeof p.name==='string'&&(p.category===null||typeof p.category==='string')&&
       Number.isFinite(p.net)&&Number.isFinite(p.units)&&Number.isFinite(p.zeroUnits)&&p.zeroUnits>=0&&p.zeroUnits<=p.units))return base;
  return {...base,products:products.map(({name,category,net,units,zeroUnits})=>({name,category,net,units,zeroUnits}))};
 });
 return {version:1,date,through:saved.through,hours};
}
