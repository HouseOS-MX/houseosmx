import {barOrderLines, emptyBarOrderIndex, type BarOrderLine, type BarSupply, type BarSalesContext, type ParrotRecipe, type RecipeIngredient, type BarOrderIndex, type ShotOption} from './bar-replenishment';
import type {BarInventoryThreshold} from './bar-inventory-standard';

export type SoldProduct = {option?:ShotOption|null;name:string;category:string|null;quantity:number};
export function sumSoldProducts(products:SoldProduct[]):SoldProduct[] {
 const result=new Map<string,SoldProduct>();
 for(const product of products){
  const key=JSON.stringify([product.name,product.category,product.option?.sku,product.option?.name]), prior=result.get(key);
  if(prior)prior.quantity+=product.quantity;
  else result.set(key,{...product});
 }
 return [...result.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
const normalize=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
type ProductKey=Omit<SoldProduct,'quantity'>;
export const sameProduct=(a:ProductKey,b:ProductKey)=>a.name===b.name&&a.category===b.category&&a.option?.sku===b.option?.sku&&a.option?.name===b.option?.name;

// An aggregated POS row can only use one confirmed recipe for the entire period.
// Never substitute a similar label, a generic spirit, or a guessed pour.
export function validIngredients(parts:RecipeIngredient[],items:BarSupply[]){
 return Array.isArray(parts)&&parts.length>0&&parts.length<=50&&
  parts.every((part,i)=>{
   if(!part?.uuid||!part.supplyId||!part.unit||parts.findIndex(p=>p?.uuid===part.uuid)!==i)return false;
   const sources=items.filter(item=>item.uuid===part.uuid);
   return sources.length===1&&sources[0].supplyId===part.supplyId&&sources[0].recipeUnit===part.unit&&
    Number.isFinite(part.amount)&&part.amount>0&&part.amount<=100000&&
    Number.isFinite(sources[0].presentationToRecipeMultiplier)&&Number(sources[0].presentationToRecipeMultiplier)>0;
  });
}
// A priced shot is identified by the active POS selection, not the generic
// button. Use the per-sale measure only for the corresponding stock identity.
// Unknown selections stay visible for review.
const shotLinks=[
 ['Mezcal Shots','AR-1761848738439','Mezcal Union 60ml','a1adbb25-7f18-491a-896b-115c426d957f','IN-1793224329523'],
 ['Tequila shots','AR-1761848299160','Tequila Don Julio','1a139bef-7b91-427f-b7d7-d8c4c337ef34','IN-1793224639622'],
 ['Shots 60mL','AR-1747773232817','Vodka 60mL','5948da28-eb23-43c1-b166-a78ac1c3b0c1','IN-1793224231206'],
 ['Shots 60mL','AR-1747773232854','Gin 60mL','27c94cac-17a6-416d-b28a-aa9afda7348c','IN-1793224406330'],
 ['Shots 60mL','AR-1747773232873','Rum blanco 60mL','013d9140-2f80-4251-a726-452b228d5597','IN-1793223891877']
];
export function attachRecipes(sales:BarSalesContext,recipes:ParrotRecipe[]=[]):BarSalesContext{
 const applicable=recipes.filter(recipe=>recipe.from<=sales.startDate&&(!recipe.through||recipe.through>=sales.endDate)&&sales.products?.some(p=>sameProduct(p,recipe)));
 for(const product of sales.products??[]){
  if(product.category!=='Shots'||!product.option||applicable.some(r=>sameProduct(r,product)))continue;
  const match=shotLinks.find(([name,sku,label])=>product.name===name&&product.option?.sku===sku&&product.option.name===label);
  if(match)applicable.push({name:product.name,category:product.category,option:product.option,from:sales.startDate,
   ingredients:[{uuid:match[3],supplyId:match[4],amount:60,unit:'MILLILITER'}]});
 }
 return applicable.length?{...sales,recipes:applicable}:sales;
}

export function weeklyReplacement(items:BarSupply[], thresholds:BarInventoryThreshold[], sales:BarSalesContext){
 const catalog=barOrderLines(items,thresholds,'LIVE',emptyBarOrderIndex(),'PARROT_STOCK_TO_PAR',true);
 const beers=catalog.filter(row=>{
  const ingredientUnit=row.presentation?.recipeUnit;
  const source=items.find(item=>item.uuid===row.uuid);
  if(!['cerveza','beer'].includes(normalize(source?.category??''))||ingredientUnit!=='UNIT')return false;
  return row.confirmedUnit&&row.purchaseUnit==='boxes'||
   ['bottle','botella','can','lata'].includes(normalize(row.presentation?.name??''))&&row.presentation?.multiplier===1;
 });
 const sold=new Map<string,number>(), unmatched:SoldProduct[]=[];
 const add=(id:string,n:number)=>sold.set(id,(sold.get(id)??0)+n);
 for(const product of sales.products??[]){
  if(!Number.isFinite(product.quantity)||product.quantity<=0){unmatched.push(product);continue;}
  const recipes=sales.recipes?.filter(r=>sameProduct(r,product))??[];
  if(recipes.length){
   const recipe=recipes[0];
   if(recipes.length!==1||recipe.from>sales.startDate||Boolean(recipe.through&&recipe.through<sales.endDate)||!validIngredients(recipe.ingredients,items)){
    unmatched.push(product);continue;
   }
   for(const ingredient of recipe.ingredients)add(ingredient.uuid,ingredient.amount*product.quantity);
   continue;
  }
  const matches=['beer-wine','beer','cerveza'].includes(normalize(product.category??''))?beers.filter(row=>
   normalize(row.name).replace(/^cerveza\s+/,'')===normalize(product.name)): [];
  if(matches.length!==1){unmatched.push(product);continue;}
  add(matches[0].uuid,product.quantity);
 }
 const lines=catalog.filter(row=>sold.has(row.uuid)).map(row=>{
  const units=sold.get(row.uuid)!, size=row.presentation?.multiplier;
  const usageUnit=row.presentation?.recipeUnit??undefined;
  const ratio=size&&size>0&&(usageUnit!=='UNIT'||Number.isSafeInteger(size))?units/size:NaN;
  const packs=row.purchaseUnit&&Number.isFinite(size)&&Number.isFinite(ratio)&&ratio>0&&ratio<=Number.MAX_SAFE_INTEGER?ratio:null;
  const count=packs===null?null:Math.max(1,Math.ceil(Number(packs.toPrecision(14))));
  const cost=count!==null&&row.unitCost!==null&&row.costUnitConfirmed!==false?Math.round(count*row.unitCost*100)/100:null;
  return {...row,soldUnits:units,usageUnit,quantity:packs,purchaseQuantity:count,purchaseAmount:cost,
   suggestedQuantity:count,estimatedAmount:cost,outstanding:0,warnings:[],reason:null,
   purchaseWarning:packs===null?'Buying unit or size unavailable':cost===null?'Price per buying unit unavailable':null};
 });
 const costs=lines.flatMap(line=>line.purchaseAmount===null?[]:[line.purchaseAmount]);
 const subtotal=costs.length?Math.round(costs.reduce((a,b)=>a+b,0)*100)/100:
  sales.units===0 && sales.confirmedDays===sales.requiredDays?0:null;
 return {lines,unmatched,subtotal};
}

export function parSalesCheck(total:number|null,week:ReplenishmentWeek|null){
 const net=week?.closedNet;
 if(total===null||!Number.isFinite(total)||total<0||typeof net!=='number'||!Number.isFinite(net)||net<=0||
    !week||week.requiredDays!==8||week.confirmedDays!==8||week.missingDates?.length)return null;
 const costCents=Math.round(total*100),netCents=Math.round(net*100);
 if(!netCents)return null;
 return {percent:Math.round(costCents*10000/netCents)/100,above:costCents*10>netCents*3};
}

// A PAR gap describes today's shelves. Sales already depleted that stock.
export function compareWeeklyStock(items:BarSupply[],thresholds:BarInventoryThreshold[],index:BarOrderIndex,lines:BarOrderLine[],current:boolean){
 return barOrderLines(items,thresholds,current?'LIVE':'STALE',index,undefined,true).map(row=>{
  const saved=lines.find(line=>line.uuid===row.uuid);
  const item=items.find(i=>i.uuid===row.uuid)!;
  const reliable=item.stockConfirmed===true&&row.current>=0&&items.filter(i=>i.uuid===row.uuid).length===1&&
   !thresholds.some(t=>t.supplyUuid===item.uuid&&t.supplyId&&t.supplyId!==item.supplyId);
  const gap=reliable&&row.quantity!==null&&row.purchaseUnit?Math.ceil(row.quantity):null;
  const warning=!reliable?'Check stock and identity':!current?'Last reading only':row.purchaseWarning||
    (row.outstanding?'Check outstanding order':!item.lastCountDate?'Count required':row.reason);
  return {row,saved,gap,warning};
 }).sort((a,b)=>Number((b.gap??0)>0)-Number((a.gap??0)>0)||a.row.name.localeCompare(b.row.name));
}

export type ReplenishmentWeek = BarSalesContext & {
 closedNet?:number|null;
 deliveryDate?:string;
 savedLines?:(Pick<BarOrderLine,'uuid'|'name'|'purchaseQuantity'|'purchaseUnit'|'purchaseAmount'>&{soldUnits?:number;usageUnit?:string})[];
};

export function savedReplacement(week:ReplenishmentWeek){
 if(!week.savedLines)return null;
 const lines=week.savedLines;
 const amounts=lines.flatMap(line=>line.purchaseQuantity!==null&&line.purchaseQuantity>0&&line.purchaseAmount!==null?[line.purchaseAmount]:[]);
 return {lines,unmatched:(week.unmappedProducts??[]).map(name=>({name})),
   subtotal:amounts.length?Math.round(amounts.reduce((sum,n)=>sum+n,0)*100)/100:null};
}
