import {finishedOrdersByCreation} from './bar-overnight-sales';
import type {ArchivedParrotDay} from './parrot-history-read';
import {sumSoldProducts,type SoldProduct} from '@/domain/bar-weekly-replacement';

// Preserve only a single active selection. A parent can represent different
// spirits on different checks. The parent quantity already counts the pours.
function shotOption(item:Record<string,unknown>){
 if(!Array.isArray(item.addons))return null;
 const active=item.addons.filter(a=>a?.itemStatus==='ACTIVE');
 const option=active[0];
 return active.length===1&&Number(option.quantity)===1&&typeof option.sku==='string'&&option.sku&&
  typeof option.itemName==='string'&&option.itemName.trim()?{sku:option.sku,name:option.itemName.trim()}:null;
}

export function serviceProductParts(date:string,detail:NonNullable<ArchivedParrotDay['itemDetail']>){
 const orders=finishedOrdersByCreation(date,detail);
 if(!orders)return null;
 const hours=new Map(orders.map(order=>[order.id,order.hour]));
 const allOrders=new Set(detail.orders.map(order=>order.uuid));
 const early:SoldProduct[]=[],late:SoldProduct[]=[];
 for(const item of detail.items){
  if(item.itemStatus!=='ACTIVE')continue;
  if(!allOrders.has(item.orderUuid))return null;
  const hour=hours.get(String(item.orderUuid));
  if(hour===undefined)continue;
  const quantity=Number(item.quantity);
  if(typeof item.itemName!=='string'||!item.itemName.trim()||item.quantity==null||!Number.isFinite(quantity)||quantity<0)return null;
  if(quantity>0)(hour<7?early:late).push({name:item.itemName.trim(),...(item.categoryName==='Shots'?{option:shotOption(item)}:{}),category:typeof item.categoryName==='string'?item.categoryName.trim():null,quantity});
 }
 return {early:sumSoldProducts(early),late:sumSoldProducts(late)};
}
