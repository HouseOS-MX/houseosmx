import {barOrderLines, emptyBarOrderIndex, type BarOrderLine, type BarSupply, type BarSalesContext} from './bar-replenishment';
import type {BarInventoryThreshold} from './bar-inventory-standard';

export type SoldProduct = {name:string;category:string|null;quantity:number};
export function sumSoldProducts(products:SoldProduct[]):SoldProduct[] {
 const result=new Map<string,SoldProduct>();
 for(const product of products){
  const key=JSON.stringify([product.name,product.category]), prior=result.get(key);
  if(prior)prior.quantity+=product.quantity;
  else result.set(key,{...product});
 }
 return [...result.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
const normalize=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
export function weeklyReplacement(items:BarSupply[], thresholds:BarInventoryThreshold[], sales:BarSalesContext){
 const catalog=barOrderLines(items,thresholds,'LIVE',emptyBarOrderIndex(),'PARROT_STOCK_TO_PAR');
 const beers=catalog.filter(row=>{
  const ingredientUnit=row.presentation?.recipeUnit;
  const source=items.find(item=>item.uuid===row.uuid);
  if(!['cerveza','beer'].includes(normalize(source?.category??''))||ingredientUnit!=='UNIT')return false;
  return row.confirmedUnit&&row.purchaseUnit==='boxes'||
   ['bottle','botella','can','lata'].includes(normalize(row.presentation?.name??''))&&row.presentation?.multiplier===1;
 });
 const sold=new Map<string,number>(), unmatched:SoldProduct[]=[];
 for(const product of sales.products??[]){
  const matches=['beer-wine','beer','cerveza'].includes(normalize(product.category??''))?beers.filter(row=>
   normalize(row.name).replace(/^cerveza\s+/,'')===normalize(product.name)): [];
  if(matches.length!==1){unmatched.push(product);continue;}
  const id=matches[0].uuid;
  sold.set(id,(sold.get(id)??0)+product.quantity);
 }
 const lines=catalog.filter(row=>sold.has(row.uuid)).map(row=>{
  const units=sold.get(row.uuid)!, size=row.presentation?.multiplier;
  const packs=size && Number.isSafeInteger(size) && size>0 ? units/size : null;
  const count=packs===null?null:Math.ceil(packs);
  const cost=count!==null&&row.unitCost!==null&&row.costUnitConfirmed!==false?Math.round(count*row.unitCost*100)/100:null;
  return {...row,soldUnits:units,quantity:packs,purchaseQuantity:count,purchaseAmount:cost,
   suggestedQuantity:count,estimatedAmount:cost,outstanding:0,warnings:[],reason:null,
   purchaseWarning:packs===null?'Units per box unavailable':cost===null?'Box price unavailable':null};
 });
 const costs=lines.flatMap(line=>line.purchaseAmount===null?[]:[line.purchaseAmount]);
 const subtotal=costs.length?Math.round(costs.reduce((a,b)=>a+b,0)*100)/100:
  sales.units===0 && sales.confirmedDays===sales.requiredDays?0:null;
 return {lines,unmatched,subtotal};
}

export type ReplenishmentWeek = BarSalesContext & {
 deliveryDate?:string;
 savedLines?:(Pick<BarOrderLine,'uuid'|'name'|'purchaseQuantity'|'purchaseUnit'|'purchaseAmount'>&{soldUnits?:number})[];
};

export function savedReplacement(week:ReplenishmentWeek){
 if(!week.savedLines)return null;
 const lines=week.savedLines;
 const amounts=lines.flatMap(line=>line.purchaseQuantity!==null&&line.purchaseQuantity>0&&line.purchaseAmount!==null?[line.purchaseAmount]:[]);
 return {lines,unmatched:(week.unmappedProducts??[]).map(name=>({name})),
   subtotal:amounts.length?Math.round(amounts.reduce((sum,n)=>sum+n,0)*100)/100:null};
}
