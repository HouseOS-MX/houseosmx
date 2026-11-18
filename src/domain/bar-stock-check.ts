import {barOrderLines,type BarOrder,type BarOrderIndex,type BarSupply} from './bar-replenishment';
import type {BarInventoryThreshold} from './bar-inventory-standard';
import type {BarPurchase} from './bar-purchases';

type Input={propertyId:string;items:BarSupply[];thresholds:BarInventoryThreshold[];index?:BarOrderIndex;order?:BarOrder|null;purchases?:BarPurchase[];asOf?:string;freshness?:'LIVE'|'STALE';truncated:boolean;readConfirmed?:boolean;now?:number};
const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const stamp=(s:unknown)=>typeof s==='string'&&Number.isFinite(Date.parse(s));
/** Receipt observations only. A saved order, invoice amount or new provider time
 * cannot establish that all arrivals in a physical-count window were recorded. */
function receiptObservations(order:BarOrder|null|undefined){
 const seen=new Map<string,string>(),quantities=new Map<string,{unit:string|null;quantity:number}>();let conflict=false,records=0;
 const add=(id:string,payload:unknown,lines:Array<{uuid:string;quantity:number;unit:string|null}>)=>{const signature=JSON.stringify(payload),prior=seen.get(id);if(prior!==undefined){if(prior!==signature)conflict=true;return}seen.set(id,signature);records++;for(const l of lines){const before=quantities.get(l.uuid);if(!valid(l.quantity)||before&&before.unit!==l.unit){conflict=true;continue}quantities.set(l.uuid,{unit:l.unit,quantity:(before?.quantity||0)+l.quantity})}};
 for(const e of order?.history||[])if(e.type==='RECEIVE')add(e.operationId,{at:e.at,intent:e.intent,quantities:e.quantities},Object.entries(e.quantities||{}).map(([uuid,quantity])=>({uuid,quantity,unit:order?.lines.find(l=>l.uuid===uuid)?.purchaseUnit??null})));
 return{quantities,records,conflict};
}
/** Read-only partial review of existing saved sources. No names are joined to
 * recipes, no sales are subtracted from current book stock, and no order changes. */
export function barStockCheck(input:Input){
 const {items,thresholds,index,order,asOf,freshness,truncated,propertyId}=input,now=input.now??Date.now();
 const authorizedProperty=propertyId==='8335835769864192',sourceTime=stamp(asOf)?Date.parse(asOf!):NaN;
 const live=authorizedProperty&&freshness==='LIVE'&&Number.isFinite(sourceTime)&&sourceTime<=now&&now-sourceTime<=5*60_000&&!truncated;
 const observed=receiptObservations(authorizedProperty?order:null);
 const purchaseRecords=authorizedProperty?(input.purchases||[]).filter(p=>!p.voided&&!p.movedToPeriod).length:0;
 const rows=authorizedProperty&&index?barOrderLines(items,thresholds,freshness||'UNAVAILABLE',index).filter((line,i,all)=>all.findIndex(r=>r.uuid===line.uuid)===i).map(line=>{
  const item=items.find(i=>i.uuid===line.uuid)!,threshold=thresholds.find(t=>t.supplyUuid===line.uuid);
  const matching=items.filter(i=>i.uuid===line.uuid).length===1&&thresholds.filter(t=>t.supplyUuid===line.uuid).length===1;
  const outstanding=matching&&valid(line.outstanding)&&!line.purchaseWarning?.includes('Outstanding order unit changed')?line.outstanding:null;
  const room=valid(line.quantity)&&outstanding!==null?Math.max(0,line.quantity-outstanding):null;
  // A ceiling limit is not an order recommendation. Whole packages only, and
  // never silently adopt the existing round-up estimate as a PAR exception.
  const cap=live&&input.readConfirmed!==false&&!observed.conflict&&matching&&item.stockConfirmed===true&&valid(line.current)&&line.purchaseUnit&&line.confirmedUnit&&room!==null&&!line.purchaseWarning?Math.floor(room):null;
  const rounded=room!==null&&line.purchaseQuantity!==null?line.purchaseQuantity:null;
  const over=valid(line.current)&&valid(line.par)&&outstanding!==null&&rounded!==null?Math.max(0,line.current+outstanding+rounded-line.par):null;
  const observation=observed.quantities.get(line.uuid),recorded=observed.conflict||observation?.unit!==line.purchaseUnit?null:observation?.quantity??null;
  const grossRounded=line.suggestedQuantity??null,grossOverPAR=valid(line.current)&&valid(line.par)&&grossRounded!==null?Math.max(0,line.current+grossRounded-line.par):null;
  // Parrot's multiplier converts one presentation to recipe units. Retain that
  // evidence without interpreting UNIT as a sold bottle or inventing a recipe.
  const conversion=line.confirmedUnit&&valid(item.presentationToRecipeMultiplier)&&item.presentationToRecipeMultiplier>0&&item.recipeUnit?.trim()?{quantity:item.presentationToRecipeMultiplier,unit:item.recipeUnit}:null;
  return{uuid:line.uuid,name:line.name,unit:line.purchaseUnit,conversion,current:matching&&item.stockConfirmed===true&&Number.isFinite(line.current)?line.current:null,minimum:matching?threshold?.minimum??null:null,par:matching?line.par:null,gap:matching?line.quantity:null,outstanding,recorded:matching&&recorded!==null&&recorded>0?recorded:null,cap,legacyRounded:matching?rounded:null,rounding:matching&&room!==null&&rounded!==null?Math.max(0,rounded-room):null,overPAR:matching?over:null,grossRounded:matching?grossRounded:null,grossRounding:matching&&line.quantity!==null&&grossRounded!==null?Math.max(0,grossRounded-line.quantity):null,grossOverPAR:matching?grossOverPAR:null,warning:matching?line.purchaseWarning:'Conflicting supply / PAR identities; quantities are unverified.',lastCountDate:item.lastCountDate};
 }):[];
 return{status:'UNVERIFIED' as const,live,readConfirmed:input.readConfirmed!==false,asOf:authorizedProperty&&stamp(asOf)?asOf:null,reference:authorizedProperty&&order&&stamp(order.sourceAsOf)&&Number.isFinite(sourceTime)&&Date.parse(order.sourceAsOf)<sourceTime?{at:order.sourceAsOf,date:order.deliveryDate,kind:'SAVED_BOOK_STOCK' as const}:null,orderDates:authorizedProperty?index?.open.map(o=>o.deliveryDate)||[]:[],purchaseRecords,receiptRecords:observed.records,receiptConflict:observed.conflict,rows,
  // Saved presentation multipliers are retained below, but do not by themselves
  // establish sold-product recipes or independently aligned physical counts.
  openingPhysical:null,paidUse:null,complimentaryUse:null,wasteAndOtherUse:null,closingPhysical:null,expectedClosing:null,variance:null,
  missing:['Opening and independent closing physical counts for the same time window.','Confirmed arrival coverage for that window; placed orders are not receipts.','POS product/variant identity → effective recipe → canonical supply quantities, including paid and complimentary drinks.','Verify that saved package-to-recipe conversions match the sold units; a box label alone is not bottles per box.','Approved waste and other use recorded separately; missing records are unverified.']};
}
