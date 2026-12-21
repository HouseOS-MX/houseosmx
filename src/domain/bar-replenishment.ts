import {alcoholParReplenishment,type AlcoholReplenishmentSupply,type AlcoholReplenishmentRow} from './bar-alcohol-purchasing';
import type {BarInventoryThreshold} from './bar-inventory-standard';
import type {HumanActorAttribution} from './human-attribution';
import {barConfirmedUnit,barUnitLabel} from './bar-count-units';

export type BarSupply=AlcoholReplenishmentSupply&{lastPurchaseAt?:string|null;stockConfirmed?:boolean;supplier?:string|null;supplierUuid?:string|null;supplyId?:string|null;recipeUnit?:string|null;presentationToRecipeMultiplier?:number|null};
export type RecipeIngredient={uuid:string;supplyId:string;unit:string;amount:number};
export type ShotOption={name:string;sku:string};
export type ParrotRecipe={option?:ShotOption|null;through?:string;name:string;category:string|null;ingredients:RecipeIngredient[];from:string};
export type BarOrderLine=AlcoholReplenishmentRow&{soldUnits?:number;usageUnit?:string;purchaseQuantity:number|null;purchaseUnit:string|null;outstanding:number;purchaseAmount:number|null;purchaseWarning:string|null;supplier?:{uuid:string|null;name:string|null};presentation?:{name:string|null;unit:string|null;recipeUnit:string|null;multiplier:number|null};supplyId?:string|null};
export type BarSalesContext={recipes?:ParrotRecipe[];startDate:string;endDate:string;confirmedDays:number;requiredDays:number;units:number|null;asOf:string|null;warning:string;products?:Array<{option?:ShotOption|null;name:string;category:string|null;quantity:number}>;sourceDays?:Array<{date:string;asOf:string;complete:boolean}>;missingDates?:string[];unmappedProducts?:string[];consumption?:'UNAVAILABLE'};
export type BarOrder={id:string;deliveryDate:string;status:'DRAFT'|'ORDERED'|'PART_RECEIVED'|'RECEIVED'|'SHORT_DELIVERY';sourceAsOf:string;sourceFreshness:'LIVE'|'STALE';standardRevision:number;lines:BarOrderLine[];sales:BarSalesContext;createdAt:string;history:Array<BarOrderEvent|BarAutomaticDraftEvent>;calculationBasis?:'PARROT_STOCK_TO_PAR'|'WEEKLY_SALES';automaticReview?:{operationId:string;scheduledFor:string;preparedAt:string}};
export type BarOrderEvent={operationId:string;intent:string;type:'GENERATE'|'ORDER'|'RECEIVE';at:string;actor:HumanActorAttribution;quantities?:Record<string,number>;note?:string;previousReview?:Pick<BarOrder,'calculationBasis'|'sourceAsOf'|'sourceFreshness'|'standardRevision'|'lines'|'sales'>};
export type BarAutomaticDraftEvent={operationId:string;intent:string;type:'AUTO_GENERATE';at:string;actor:{actorName:string;kind:'SYSTEM';actorUserId?:never};note?:undefined;previousReview?:Pick<BarOrder,'sourceAsOf'|'sourceFreshness'|'standardRevision'|'lines'|'sales'>};
export type BarOutstanding={id:string;deliveryDate:string;lines:Array<{uuid:string;unit:string;quantity:number;received:number}>};
export type BarOrderIndex={recipes?:ParrotRecipe[];schemaVersion:1;open:BarOutstanding[];receipts:Array<{uuid:string;at:string;orderId:string}>};
export const emptyBarOrderIndex=():BarOrderIndex=>({schemaVersion:1,open:[],receipts:[]});
export type BarDraftSource={items:BarSupply[];thresholds:BarInventoryThreshold[];asOf:string;freshness:'LIVE'|'STALE';truncated:boolean;standardRevision:number;index:BarOrderIndex;indexRevision:number};
/** A draft is a view of saved stock and policy. Only explicit confirmation freezes it. */
export const barDraftSourceKey=(source:BarDraftSource)=>JSON.stringify(['PARROT_STOCK_TO_PAR',source.asOf,source.standardRevision,source.indexRevision]);
export function barLiveDraft(order:BarOrder,source:BarDraftSource):BarOrder{
 if(order.status!=='DRAFT')return order;
 const lines=barOrderLines(source.items,source.thresholds,source.freshness,source.index,'PARROT_STOCK_TO_PAR');
 if(source.truncated)for(const line of lines){line.purchaseWarning='Inventory population is incomplete; review the missing coverage before ordering.';line.purchaseQuantity=null;line.purchaseAmount=null;}
 return {...order,calculationBasis:'PARROT_STOCK_TO_PAR',sourceAsOf:source.asOf,sourceFreshness:source.freshness,standardRevision:source.standardRevision,lines};
}
export const barCalendarDate=(at=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
export const shiftBarDate=(date:string,days:number)=>new Date(Date.parse(`${date}T12:00:00Z`)+days*86400000).toISOString().slice(0,10);
export function barDeliveryDate(date:string){const day=new Date(`${date}T12:00:00Z`).getUTCDay();return shiftBarDate(date,(2-day+7)%7);}
const normalized=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const discrete=new Set(['piece','pieces','unit','units','each','pieza','piezas','unidad','unidades','bottle','bottles','botella','botellas','can','cans','lata','latas','case','cases','caja','cajas','pack','packs']);
/** Only explicit presentation metadata establishes an indivisible buying unit.
 * A recipe unit such as MILLILITER is never interpreted as a bottle or case. */
export function barPurchaseUnit(item:BarSupply,threshold?:BarInventoryThreshold){
 const confirmed=barConfirmedUnit(item,threshold);if(confirmed)return barUnitLabel(confirmed.unit);
 const name=item.presentationName?.trim(),unit=item.presentationUnit?.trim();
 return name&&discrete.has(normalized(name).split(/\s+/)[0])?name:unit&&discrete.has(normalized(unit))?unit:null;
}
const cents=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const later=(a:string|null|undefined,b:string)=>Boolean(a&&Number.isFinite(Date.parse(a))&&Date.parse(a)<=Date.now()&&Date.parse(a)>=Date.parse(b));
export function barOrderLines(items:BarSupply[],thresholds:BarInventoryThreshold[],freshness:'LIVE'|'STALE'|'UNAVAILABLE',index:BarOrderIndex,basis?:BarOrder['calculationBasis'],allSupplies=false){
 const base=alcoholParReplenishment(items,thresholds,freshness,false,allSupplies),sources=new Map(items.map(row=>[row.uuid,row]));
 return base.rows.map((row):BarOrderLine=>{
  const source=sources.get(row.uuid)!,purchaseUnit=barPurchaseUnit(source,thresholds.find(t=>t.supplyUuid===row.uuid));
  const pending=index.open.flatMap(order=>order.lines.filter(line=>line.uuid===row.uuid));
  const mismatch=pending.some(line=>normalized(line.unit)!==normalized(purchaseUnit||''));
  const outstanding=mismatch?0:pending.reduce((sum,line)=>sum+Math.max(0,line.quantity-line.received),0);
  const receiptPending=index.receipts.some(receipt=>receipt.uuid===row.uuid&&!later(source.lastCountDate,receipt.at));
  const authoritative=basis==='PARROT_STOCK_TO_PAR';
  const changedSupply=thresholds.some(t=>t.supplyUuid===row.uuid&&t.supplyId&&source.supplyId&&t.supplyId!==source.supplyId);
  const purchaseWarning=authoritative&&changedSupply?'Supply identity changed; review before ordering.':source.stockConfirmed===false?'Usable stock unconfirmed.':authoritative&&row.current<0?'Negative Parrot stock; review before ordering.':!authoritative&&receiptPending?'Received stock not yet reconciled in Parrot; confirm the physical count before another order.':mismatch?'Outstanding order unit changed; reconcile before ordering.':!purchaseUnit?'Purchasing presentation unconfirmed; no bottle or pack size inferred.':row.quantity===null?row.reason:null;
  const purchaseQuantity=purchaseWarning?null:Math.ceil(Math.max(0,row.quantity!-(authoritative?0:outstanding)));
  const amount=purchaseQuantity===0?0:purchaseQuantity===null||row.unitCost===null||row.costUnitConfirmed===false?null:cents(purchaseQuantity*row.unitCost);
  return{...row,...(authoritative&&row.current>=0&&source.stockConfirmed===true?{warnings:row.warnings.filter(w=>w!=='PHYSICAL COUNT REQUIRED')}:{ }),purchaseUnit,outstanding,purchaseQuantity,purchaseAmount:amount!==null&&Number.isSafeInteger(Math.round(amount*100))?amount:null,purchaseWarning,supplier:{uuid:source.supplierUuid||null,name:source.supplier||null},supplyId:source.supplyId||null,presentation:{name:source.presentationName,unit:source.presentationUnit,recipeUnit:source.recipeUnit||null,multiplier:source.presentationToRecipeMultiplier??null}};
 });
}
/** The header and current draft share buying units, exclusions and rounding.
 * Recorded orders never become stock or a deduction from this full PAR gap. */
export function barParReviewEstimate(items:BarSupply[],thresholds:BarInventoryThreshold[],freshness:'LIVE'|'STALE'|'UNAVAILABLE',truncated=false){
 const lines=barOrderLines(items,thresholds,freshness,emptyBarOrderIndex(),'PARROT_STOCK_TO_PAR');
 const rows=lines.map(line=>({...line,estimatedAmount:line.purchaseAmount,suggestedQuantity:line.purchaseQuantity,unit:line.purchaseUnit||line.unit,reason:[line.reason,line.purchaseWarning].filter(Boolean).filter((reason,index,all)=>all.indexOf(reason)===index).join(' · ')||null}));
 const known=rows.filter(row=>row.estimatedAmount!==null),sum=cents(known.reduce((total,row)=>total+row.estimatedAmount!,0));
 const complete=freshness==='LIVE'&&!truncated&&rows.length>0&&known.length===rows.length&&Number.isSafeInteger(Math.round(sum*100));
 return{rows,total:complete?sum:null,knownSubtotal:known.length&&Number.isSafeInteger(Math.round(sum*100))?sum:null,status:complete?'COMPLETE' as const:known.length?'PARTIAL' as const:'UNAVAILABLE' as const,truncated};
}
export function receivedQuantities(order:BarOrder){
 const result:Record<string,number>={};for(const event of order.history)if(event.type==='RECEIVE')for(const [uuid,n]of Object.entries(event.quantities||{}))result[uuid]=(result[uuid]||0)+n;return result;
}
export type BarStockAlarm={id:string;supplyUuid:string;name:string;unit:string;minimum:number;current:number;openedAt:string;lastConfirmedAt:string;resolvedAt?:string};
export type BarStockAlarmState={schemaVersion:1;sourceAsOf:string|null;episodes:BarStockAlarm[];incomplete?:boolean};
/** Missing/stale/truncated data is never recovery, and cannot open a fresh alarm. */
export function reconcileBarStockAlarms(previous:BarStockAlarmState,items:BarSupply[],thresholds:BarInventoryThreshold[],source:{asOf:string;freshness:string;truncated:boolean},now=Date.now()):BarStockAlarmState{
 const age=now-Date.parse(source.asOf);
 if(source.freshness!=='LIVE'||source.truncated||!Number.isFinite(age)||age<0||age>300000||previous.sourceAsOf&&Date.parse(previous.sourceAsOf)>=Date.parse(source.asOf))return previous;
 const episodes=previous.episodes.map(row=>({...row}));
 for(const item of items){
  if(items.filter(row=>row.uuid===item.uuid).length!==1)continue;
  const matches=thresholds.filter(row=>row.supplyUuid===item.uuid),threshold=matches.length===1?matches[0]:undefined;
  const unit=item.presentationName||item.presentationUnit;
  if(!threshold||!unit||item.stockConfirmed!==true||normalized(threshold.unitLabel)!==normalized(unit)||!Number.isFinite(item.currentCountPresentation))continue;
  const active=episodes.find(row=>row.supplyUuid===item.uuid&&!row.resolvedAt);
  if(item.currentCountPresentation<threshold.minimum){
   if(active)Object.assign(active,{current:item.currentCountPresentation,minimum:threshold.minimum,lastConfirmedAt:source.asOf});
   else episodes.push({id:`${item.uuid}:${source.asOf}`,supplyUuid:item.uuid,name:item.name,unit,minimum:threshold.minimum,current:item.currentCountPresentation,openedAt:source.asOf,lastConfirmedAt:source.asOf});
  }else if(active)Object.assign(active,{current:item.currentCountPresentation,lastConfirmedAt:source.asOf,resolvedAt:source.asOf});
 }
 const incomplete=thresholds.some(threshold=>{const rows=items.filter(item=>item.uuid===threshold.supplyUuid);return rows.length!==1||rows[0].stockConfirmed!==true||!Number.isFinite(rows[0].currentCountPresentation)||normalized(rows[0].presentationName||rows[0].presentationUnit||'')!==normalized(threshold.unitLabel);});
 return{schemaVersion:1,sourceAsOf:source.asOf,episodes,incomplete};
}
