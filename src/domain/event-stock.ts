import {weeklyReplacement,attachRecipes} from './bar-weekly-replacement';
import {barDailyGoal} from './bar-goals';
import {plannedNightBarTarget} from './event-execution-plan';
import type {BarSalesContext,BarSupply,ParrotRecipe} from './bar-replenishment';
import type {BarInventoryThreshold} from './bar-inventory-standard';
import type {EventPlan} from './tools';

export function eventStockGoal(date:string,measures:EventPlan['successMeasures']){
 const goal=plannedNightBarTarget(measures);
 return goal.source==='review'?null:goal.source==='daily'?barDailyGoal(date):goal.target;
}

// The same stock can serve many drinks. Round projected servings once per POS
// option, then pool all confirmed ingredients before rounding a supply shortage.
export function forecastStock(target:number|null,week:{sales:BarSalesContext;net:number|null},
 inventory:{items:BarSupply[];asOf:string;current:boolean},recipes:ParrotRecipe[],thresholds:BarInventoryThreshold[]){
 const {sales,net}=week;
 if(!target||target<=0||!Number.isFinite(target))return {error:'Check the full-night MXN target in Event Builder.'} as const;
 if(!net||net<=0||!Number.isFinite(net)||sales.requiredDays!==8||sales.confirmedDays!==8||
  sales.missingDates?.length||!sales.products?.length||sales.products.some(p=>!Number.isFinite(p.quantity)||p.quantity<=0))
  return {error:'Last week’s sales or product mix is incomplete.'} as const;
 const projected=sales.products.map(p=>({...p,quantity:Math.ceil(Number((p.quantity*target/net).toPrecision(14)))}));
 if(projected.some(p=>!Number.isSafeInteger(p.quantity)))return {error:'Check projected serving counts.'} as const;
 const matched=weeklyReplacement(inventory.items,thresholds,attachRecipes({...sales,products:projected},recipes));
 const unknown=matched.unmatched.map(p=>({name:[p.name,p.option?.name||p.option?.sku].filter(Boolean).join(' · '),servings:p.quantity}));
 const lines=matched.lines.map(row=>{
  const sources=inventory.items.filter(i=>i.uuid===row.uuid),item=sources[0];
  const known=sources.length===1&&item.stockConfirmed===true&&Number.isFinite(row.current)&&row.current>=0&&
   !thresholds.some(t=>t.supplyUuid===item.uuid&&t.supplyId&&t.supplyId!==item.supplyId);
  const onHand=known?row.current:null,needed=row.quantity;
  const shortage=onHand===null||needed===null?null:Math.ceil(Math.max(0,Number((needed-onHand).toPrecision(14))));
  return {name:row.name,unit:row.purchaseUnit,onHand,needed,shortage};
 }).sort((a,b)=>(b.shortage??-1)-(a.shortage??-1));
 const gaps=lines.filter(l=>l.shortage!==null&&l.shortage>0).length;
 const partial=!inventory.current||!!unknown.length||!lines.length||lines.some(row=>row.shortage===null);
 return {target,asOf:inventory.asOf,current:inventory.current,start:sales.startDate,end:sales.endDate,gaps,partial,lines,unknown};
}
export type EventStockResult=ReturnType<typeof forecastStock>;
