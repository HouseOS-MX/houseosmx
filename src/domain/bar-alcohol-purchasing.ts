import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import type {BarInventoryThreshold} from './bar-inventory-standard';
import {barConfirmedUnit,barConfirmedBottleQuote,barUnitLabel} from './bar-count-units';
export type AlcoholReplenishmentSupply={uuid:string;supplyId?:string|null;name:string;category:string|null;currentCountPresentation:number;presentationName:string|null;presentationUnit:string|null;recipeUnit?:string|null;presentationToRecipeMultiplier?:number|null;price:number|null;priceWithTaxes:number|null;lastCountDate:string|null;stockConfirmed?:boolean};
export type AlcoholReplenishmentRow={uuid:string;name:string;unit:string|null;current:number;par:number|null;quantity:number|null;unitCost:number|null;estimatedAmount:number|null;reason:string|null;warnings:string[];confirmedUnit?:boolean;suggestedQuantity?:number|null;costUnitConfirmed?:boolean;priceBasis?:'HOUSE_OS_BOTTLE_QUOTE'};
export type PurchaseExpenseCoverage={state:'AVAILABLE'|'RESTRICTED'|'UNAVAILABLE';amount:number|null;count:number|null;linkedCount:number|null;unresolvedLinks:number|null;pendingCount:number|null;otherCurrencies:number|null};
export type PurchasingFact={amount:number|null;period:string;status:'COMPLETE'|'PARTIAL'|'UNAVAILABLE';source:'PARROT_PURCHASES'|'PARROT_SALES'|'HOUSE_OS_PURCHASES'|'NONE';reason:string;expenseCoverage?:PurchaseExpenseCoverage};
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const alcoholCategories=new Set(['cerveza','beer','gin','liquor','liqueur','licor','mezcal','rum','ron','tequila','vodka','whisky','whiskey','wine','vino']);
// One existing supply approved for Bar replenishment, not an alcohol-sales or
// COGS classification. Both canonical identities must match; never match a name.
export const isMadrilenaReplenishment=(item:Pick<AlcoholReplenishmentSupply,'uuid'|'supplyId'>)=>item.uuid==='0b40af88-3bcd-4a40-8895-bd54553cf893'&&item.supplyId==='IN-1793224742914';
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
export const unavailableAlcoholPurchases=(period:string):PurchasingFact=>({amount:null,period,status:'UNAVAILABLE',source:'NONE',reason:'No complete authoritative alcohol-purchase ledger is connected. Payment requests, payments, inventory depletion and sales are not added to purchasing totals.'});
/** Consume supply UUIDs, presentation quantities/prices and saved PAR only.
 * No name matching, pack-size guessing, policy mutation or inventory writes. */
export function alcoholParReplenishment(items:AlcoholReplenishmentSupply[],thresholds:BarInventoryThreshold[],freshness:'LIVE'|'STALE'|'UNAVAILABLE',truncated=false,allSupplies=false){
 const rows:AlcoholReplenishmentRow[]=items.filter(item=>allSupplies||alcoholCategories.has(normalize(item.category||''))||isMadrilenaReplenishment(item)).map(item=>{
  const matches=thresholds.filter(t=>t.supplyUuid===item.uuid),threshold=matches.length===1?matches[0]:undefined;
  const confirmation=barConfirmedUnit(item,threshold),unit=confirmation?barUnitLabel(confirmation.unit):item.presentationName||item.presentationUnit,par=threshold?.ideal??null;
  const quote=barConfirmedBottleQuote(item,threshold),costUnitConfirmed=Boolean(quote||confirmation?.pricePerUnitConfirmed);
  const price=quote?.amount??(item.priceWithTaxes!==null?item.priceWithTaxes:item.price);
  const unitCost=typeof price==='number'&&Number.isFinite(price)&&price>0?price:null;
  const unitMatches=Boolean(unit&&threshold&&(normalize(threshold.unitLabel)===normalize(item.presentationName||'')||normalize(threshold.unitLabel)===normalize(item.presentationUnit||'')));
  const negative=Number.isFinite(item.currentCountPresentation)&&item.currentCountPresentation<0;
  const warnings=[...(negative?['NEGATIVE STOCK']:[]),...(negative||!item.lastCountDate||!Number.isFinite(Date.parse(item.lastCountDate))?['PHYSICAL COUNT REQUIRED']:[])];
  let reason:string|null=freshness==='UNAVAILABLE'?'Current inventory/cost source unavailable':matches.length>1?'Conflicting canonical PAR':!threshold?'PAR not defined':!unitMatches?'PAR presentation unit unconfirmed':item.stockConfirmed===false||!Number.isFinite(item.currentCountPresentation)?'Usable current stock unconfirmed':!Number.isFinite(par)||par!<0?'PAR invalid':null;
  const quantity=reason===null?Math.max(0,par!-Math.max(item.currentCountPresentation,0)):null;
  const suggestedQuantity=confirmation&&quantity!==null?Math.ceil(quantity):null;
  if(!reason&&quantity!>0&&unitCost===null)reason='Canonical presentation cost unavailable';
  if(!reason&&quantity!>0&&confirmation&&!costUnitConfirmed)reason=`Price per ${confirmation.unit==='BOX'?'box':'bottle'} unconfirmed; source price unchanged`;
  const amount=quantity===null?null:quantity===0?0:unitCost===null?null:(suggestedQuantity??quantity)*unitCost;
  if(amount!==null&&(!Number.isFinite(amount)||!Number.isSafeInteger(Math.round(amount*100))))reason='Estimated amount exceeds supported range';
  return {uuid:item.uuid,name:item.name,unit,current:item.currentCountPresentation,par,quantity,unitCost,estimatedAmount:reason===null&&amount!==null?round(amount):null,reason,warnings,...(confirmation?{confirmedUnit:true,suggestedQuantity,costUnitConfirmed}:{}),...(quote?{priceBasis:'HOUSE_OS_BOTTLE_QUOTE' as const}:{})};
 });
 const known=rows.filter(row=>row.estimatedAmount!==null),knownSubtotal=round(known.reduce((sum,row)=>sum+row.estimatedAmount!,0));
 const complete=freshness==='LIVE'&&!truncated&&rows.length>0&&known.length===rows.length&&Number.isSafeInteger(Math.round(knownSubtotal*100));
 return {rows,total:complete?knownSubtotal:null,knownSubtotal:known.length?knownSubtotal:null,status:complete?'COMPLETE' as const:known.length?'PARTIAL' as const:'UNAVAILABLE' as const,truncated};
}
export function alcoholPurchaseRatio(purchases:PurchasingFact,sales:PurchasingFact):number|null{
 if(purchases.source!=='PARROT_PURCHASES'||sales.source!=='PARROT_SALES'||purchases.status!=='COMPLETE'||sales.status!=='COMPLETE'||purchases.period!==sales.period||purchases.amount===null||sales.amount===null||!Number.isFinite(purchases.amount)||purchases.amount<0||!Number.isFinite(sales.amount)||sales.amount<=0)return null;
 const ratio=purchases.amount/sales.amount*100;return Number.isFinite(ratio)?round(ratio):null;
}

/** Both purchasing views use the financial reader's existing visibility rules. */
export function canReadPurchasingSales(profile:AccessProfile|null|undefined){
 return Boolean(profile&&hasPermission(profile,'HOUSE_OVERVIEW_VIEW')&&
  (['BAR_VIEW','BAR_PERFORMANCE_VIEW','REPORT_FINANCE_VIEW'] as const).some(permission=>hasPermission(profile,permission)));
}
