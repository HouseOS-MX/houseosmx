import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {barInventoryAuthority,inventoryProperty,APAPACHO_INVENTORY_PROPERTY,readBarInventoryStandard} from './bar-inventory-standard';
import {getSharedDocument,commitBarOrderDocuments,saveSharedDocument} from './house-store';
import {barCalendarDate,barDeliveryDate,shiftBarDate,barOrderLines,barLiveDraft,barDraftSourceKey,emptyBarOrderIndex,receivedQuantities,reconcileBarStockAlarms,type BarOrder,type ParrotRecipe,type BarOrderEvent,type BarOrderIndex,type BarStockAlarmState} from '@/domain/bar-replenishment';
import {closedServiceComparison,currentServiceWeek,savedServiceWeek} from './bar-weekly-sales';
import {attachRecipes,sameProduct,validIngredients,weeklyReplacement,type ReplenishmentWeek} from '@/domain/bar-weekly-replacement';
import {operatingDateFor} from '@/domain/operating-day';
import {activeBarPurchases,emptyBarPurchaseLedger,recordedBarPurchases,barMoney,barSupplierKey,type BarPurchase,type BarPurchaseLedger} from '@/domain/bar-purchases';
import {APAPACHO_PARROT_SUPPLY_CENTER,type ParrotInventorySnapshot} from './parrot';
import type {HumanActorAttribution} from '@/domain/human-attribution';

const property=APAPACHO_INVENTORY_PROPERTY;
const indexScope=`bar-order-index:${property}`,alarmScope=`bar-min-alarms:${property}`;
const orderScope=(date:string)=>`bar-order:${property}:${date}`;
const purchaseScope=(period:string)=>`bar-purchases:${property}:${period}`;
const emptyAlarms=():BarStockAlarmState=>({schemaVersion:1,sourceAsOf:null,episodes:[]});
export class BarOrderError extends Error{constructor(message:string,public status=400){super(message);}}
/** The managed audit primary key is UUID, unlike SQLite's permissive TEXT key. */
export function barOrderAuditId(propertyId:string,operationId:string){const h=createHash('sha256').update(`bar-order\0${propertyId}\0${operationId}`).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;}
export function barReplenishmentAuthority(profile:AccessProfile,propertyId:string){const read=propertyId===property&&barInventoryAuthority(profile,propertyId).read;return{read,manage:read&&hasPermission(profile,'BAR_STOCK_COUNT')};}
export function validateBarDeliveryDate(date:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(`${date}T12:00:00Z`))||shiftBarDate(date,0)!==date||new Date(`${date}T12:00:00Z`).getUTCDay()!==2)throw new BarOrderError('A valid Tuesday delivery date is required.');return date;}
const assertProperty=(id:string)=>{if(id!==property||inventoryProperty()!==property)throw new BarOrderError('No Bar ordering source is configured for this property.',403);};
async function indexDocument(){const document=await getSharedDocument(indexScope),state=document?.state as BarOrderIndex|undefined;if(state&&(state.schemaVersion!==1||!Array.isArray(state.open)||!Array.isArray(state.receipts)))throw new BarOrderError('Saved ordering index is unreadable; history has been preserved.',503);return{document,state:state||emptyBarOrderIndex()};}
async function orderDocument(date:string){const document=await getSharedDocument(orderScope(date)),state=document?.state as BarOrder|undefined;if(state&&(state.id!==date||!Array.isArray(state.history)||!Array.isArray(state.lines)))throw new BarOrderError('Saved order is unreadable; history has been preserved.',503);return{document,state:state||null};}
async function purchaseDocument(period:string){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))throw new BarOrderError('A valid purchase month is required.');const document=await getSharedDocument(purchaseScope(period)),state=document?.state as BarPurchaseLedger|undefined;if(state&&(state.schemaVersion!==1||state.period!==period||state.currency!=='MXN'||!Array.isArray(state.purchases)))throw new BarOrderError('Saved purchases are unreadable; history has been preserved.',503);return{document,state:state||emptyBarPurchaseLedger(period)};}
// After Sunday closes, the delivery under review still belongs to the preceding sales week.
// Never mix a saved order with a later inventory price or expose order history in the sales card.
export async function readReplenishmentWeek(propertyId:string,now=new Date()):Promise<ReplenishmentWeek>{
 assertProperty(propertyId);
 const deliveryDate=barDeliveryDate(barCalendarDate(now)),sunday=shiftBarDate(deliveryDate,-2);
 if(operatingDateFor(now)<=sunday)return {...await currentServiceWeek(now),deliveryDate};
 const {state:order}=await orderDocument(deliveryDate);
 if(!order||order.calculationBasis!=='WEEKLY_SALES')return {...await savedServiceWeek(sunday,now),deliveryDate};
 if(order.deliveryDate!==deliveryDate||order.sales?.endDate!==sunday||order.sales.startDate!==shiftBarDate(sunday,-6))
   throw new BarOrderError('The sales dates do not match this delivery.',503);
 const savedLines=order.lines.map(line=>({
   uuid:line.uuid,name:line.name,purchaseUnit:line.purchaseUnit,purchaseQuantity:line.purchaseQuantity,
   purchaseAmount:line.purchaseAmount,usageUnit:line.usageUnit,soldUnits:'soldUnits' in line&&typeof line.soldUnits==='number'?line.soldUnits:undefined
 }));
 const {recipes:_privateRecipes,...summary}=order.sales;
 return {...summary,deliveryDate,savedLines};
}
export async function readWeeklyCard(propertyId:string){
 assertProperty(propertyId);
 const now=new Date(),deliveryDate=barDeliveryDate(barCalendarDate(now)),sunday=shiftBarDate(deliveryDate,-2);
 if(operatingDateFor(now)>sunday){
  const [{sales,net},{state}]=await Promise.all([closedServiceComparison(sunday,now),indexDocument()]);
  return {...attachRecipes(sales,state.recipes),deliveryDate,closedNet:net};
 }
 const week=await readReplenishmentWeek(propertyId,now);
 const {state}=await indexDocument();
 return attachRecipes(week,state.recipes);
}
export async function readBarReplenishment(propertyId:string,date=barDeliveryDate(barCalendarDate()),purchaseMonth=barCalendarDate().slice(0,7)){
 assertProperty(propertyId);validateBarDeliveryDate(date);
 const [{document:indexDoc,state:index},{document:orderDoc,state:order},alarmDoc,purchases]=await Promise.all([indexDocument(),orderDocument(date),getSharedDocument(alarmScope).catch(()=>null),purchaseDocument(purchaseMonth)]);
 const alarms=(alarmDoc?.state as BarStockAlarmState|undefined)||emptyAlarms();
 const currentMonth=barCalendarDate().slice(0,7),currentPurchases=currentMonth===purchaseMonth?purchases:await purchaseDocument(currentMonth);
 return{propertyId,deliveryDate:date,revision:orderDoc?.revision||0,indexRevision:indexDoc?.revision||0,index,order,openOrders:index.open.map(({id,deliveryDate})=>({id,deliveryDate})),alarms:alarms.episodes.filter(row=>!row.resolvedAt),alarmAsOf:alarms.sourceAsOf,purchaseMonth,purchaseRevision:purchases.document?.revision||0,purchases:activeBarPurchases(purchases.state.purchases),purchaseFact:recordedBarPurchases(purchases.state),currentPurchaseFact:recordedBarPurchases(currentPurchases.state),...(currentMonth!==purchaseMonth?{currentPurchaseState:{purchaseMonth:currentMonth,purchaseRevision:currentPurchases.document?.revision||0,purchases:activeBarPurchases(currentPurchases.state.purchases),purchaseFact:recordedBarPurchases(currentPurchases.state)}}:{})};
}
export async function readBarPurchaseMonth(propertyId:string,period=barCalendarDate().slice(0,7)){
 assertProperty(propertyId);const {document,state}=await purchaseDocument(period);
 return{propertyId,purchaseMonth:period,purchaseRevision:document?.revision||0,purchases:activeBarPurchases(state.purchases),purchaseFact:recordedBarPurchases(state)};
}
type Command={recipe?:unknown;expectedIndexRevision?:unknown;action?:unknown;operationId?:unknown;expectedRevision?:unknown;deliveryDate?:unknown;acknowledgeEstimate?:unknown;reviewSource?:unknown;quantities?:unknown;final?:unknown;note?:unknown;refresh?:unknown;invoice?:unknown;expectedPurchaseRevision?:unknown;inventoryAsOf?:unknown;purchaseDate?:unknown;amount?:unknown};
export async function changeBarReplenishment(propertyId:string,profile:AccessProfile,actor:HumanActorAttribution,body:Command){
 assertProperty(propertyId);if(!barReplenishmentAuthority(profile,propertyId).manage)throw new BarOrderError('BAR_STOCK_COUNT and property inventory access are required.',403);
 const action=body.action;if(!['GENERATE','ORDER','RECEIVE','PURCHASE'].includes(String(action)))throw new BarOrderError('Unknown Bar order action.');
 if(typeof body.operationId!=='string'||!/^[-A-Za-z0-9]{8,80}$/.test(body.operationId))throw new BarOrderError('A stable operation identity is required.');
 if(!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<0)throw new BarOrderError('A saved revision is required.');
 const date=validateBarDeliveryDate(typeof body.deliveryDate==='string'?body.deliveryDate:''),now=new Date().toISOString();
 if(action==='PURCHASE')return recordStandalonePurchase(propertyId,actor,body,date,now);
 if(body.recipe!==undefined&&(action!=='GENERATE'||body.refresh!==true||!body.recipe||typeof body.recipe!=='object'))throw new BarOrderError('Choose a weekly draft to confirm a recipe.');
 const quantities=body.quantities&&typeof body.quantities==='object'&&!Array.isArray(body.quantities)?Object.fromEntries(Object.entries(body.quantities).sort(([a],[b])=>a.localeCompare(b))):{};
 const note=typeof body.note==='string'?body.note.trim():'';if(note.length>500||Object.keys(quantities).length>200)throw new BarOrderError('Receipt exceeds the supported input bound.');
 if(body.reviewSource!==undefined&&(action!=='ORDER'||typeof body.reviewSource!=='string'||body.reviewSource.length>180))throw new BarOrderError('A valid reviewed draft source is required.');
 const intent=createHash('sha256').update(JSON.stringify({action,date,quantities,recipe:body.recipe,final:body.final===true,note,acknowledgeEstimate:body.acknowledgeEstimate===true,refresh:body.refresh===true,...(body.invoice?{invoice:body.invoice}:{}),...(body.reviewSource!==undefined?{reviewSource:body.reviewSource}:{})})).digest('hex');
 const [{document:indexDoc,state:priorIndex},{document:orderDoc,state:prior}]=await Promise.all([indexDocument(),orderDocument(date)]);
 const repeated=prior?.history.find(event=>event.operationId===body.operationId);
 if(repeated){if(repeated.intent!==intent||!('actorUserId' in repeated.actor)||repeated.actor.actorUserId!==actor.actorUserId)throw new BarOrderError('This operation identity belongs to a different intent.',409);return readBarReplenishment(propertyId,date);}
 if((orderDoc?.revision||0)!==body.expectedRevision)throw new BarOrderError('Order changed elsewhere. Your entries were not saved; review the current order.',409);
 const index=structuredClone(priorIndex);let order:BarOrder;
 const proofs:Array<{scope:string;assertOnly:true;expectedRevision:number}>=[];
 const event:BarOrderEvent={operationId:body.operationId,intent,type:action==='GENERATE'?'GENERATE':action==='ORDER'?'ORDER':'RECEIVE',at:now,actor};
 if(action==='GENERATE'){
  if(date!==barDeliveryDate(barCalendarDate()))throw new BarOrderError('Generate the upcoming Tuesday list only.');
  if(prior&&body.refresh&&prior.status!=='DRAFT')throw new BarOrderError('Only an unplaced draft can be opened for review.',409);
  if(prior&&body.recipe===undefined)return readBarReplenishment(propertyId,date);
  if(body.recipe!==undefined&&(!prior||!['PARROT_STOCK_TO_PAR','WEEKLY_SALES'].includes(prior.calculationBasis??'')||prior.history.length>=200||body.expectedIndexRevision!==(indexDoc?.revision||0)))throw new BarOrderError('Reload the current sales draft before updating recipes.',409);
  const sunday=shiftBarDate(date,-2);
  if(sunday>=operatingDateFor())throw new BarOrderError('This sales week is still open. Generate the order after Sunday service closes.',409);
  const [inventoryDoc,standard,sourceSales]=await Promise.all([getSharedDocument('parrot-inventory-apapacho'),readBarInventoryStandard(propertyId),prior?structuredClone(prior.sales):savedServiceWeek(sunday)]);
  if(sourceSales.endDate!==sunday||sourceSales.startDate!==shiftBarDate(sunday,-6))throw new BarOrderError('Check the saved sales dates before preparing this order.',409);
  const {recipes:_previous,...sales}=sourceSales;
  if(sales.missingDates?.length)throw new BarOrderError('Weekly sales are incomplete. Try again after the missing receipts arrive.',409);
  const inventory=inventoryDoc?.state as ParrotInventorySnapshot|undefined;
  if(!inventory||inventory.source!=='parrot'||inventory.supplyCenter?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid||!Array.isArray(inventory.items)||!Number.isFinite(Date.parse(inventory.asOf)))throw new BarOrderError('Saved inventory is unavailable. No list was created.',409);
  if(inventory.items.length>1000)throw new BarOrderError('Inventory exceeds the bounded order review size.',409);
  if(new Set(inventory.items.map(item=>item.uuid)).size!==inventory.items.length)throw new BarOrderError('Duplicate canonical supply identities require reconciliation. No list was created.',409);
  const age=Date.now()-Date.parse(inventory.asOf);if(age<0)throw new BarOrderError('Saved stock time is invalid.',409);
  const freshness=inventory.freshness==='LIVE'&&age<=300000?'LIVE' as const:'STALE' as const;
  if(prior&&body.recipe){
   if(inventory.coverage.truncated||!inventory.ok||!standard.state.published||sales.confirmedDays!==sales.requiredDays)throw new BarOrderError('Complete inventory and published PAR required.',409);
   const input=body.recipe as Partial<ParrotRecipe>;
   const product=sales.products?.find(p=>input.name===p.name&&input.category===p.category&&input.option?.sku===p.option?.sku&&input.option?.name===p.option?.name);
   if(!product||!input.ingredients||!validIngredients(input.ingredients,inventory.items))throw new BarOrderError('Check the exact product, supply, quantity and unit for each ingredient.');
   const recipe:ParrotRecipe={name:product.name,category:product.category,from:sales.startDate,
    ...(product.option?{option:product.option}:{}),
    ...(product.category==='Shots'&&!product.option?{through:sales.endDate}:{}),
    ingredients:input.ingredients.map(({uuid,supplyId,amount,unit})=>({uuid,supplyId,amount,unit}))};
   const others=(index.recipes??[]).filter(r=>!sameProduct(r,recipe));
   if(others.length>=500)throw new BarOrderError('Recipe limit reached. Saved recipes remain unchanged.',409);
   index.recipes=[...others,recipe];
   event.previousReview={calculationBasis:prior.calculationBasis,sourceAsOf:prior.sourceAsOf,sourceFreshness:prior.sourceFreshness,standardRevision:prior.standardRevision,lines:prior.lines,sales:prior.sales};
   event.note='Confirmed recipe for '+product.name+(product.option?' · '+product.option.name:'')+' from '+sales.startDate+(recipe.through?' through '+recipe.through:'');
  }
  const confirmed=attachRecipes(sales,index.recipes);
  // Recipes explain consumption. They never resize, reprice or remove a supplier line.
  const {unmatched}=weeklyReplacement(inventory.items,standard.state.published?.thresholds||[],confirmed);
  const lines=prior?structuredClone(prior.lines):barOrderLines(inventory.items,standard.state.published?.thresholds||[],freshness,index,'PARROT_STOCK_TO_PAR');
  confirmed.unmappedProducts=unmatched.map(product=>product.option?product.name+' · '+product.option.name:product.name);
  if((!lines.length&&!unmatched.length)||lines.length>200)throw new BarOrderError('No sales or too many supplies for this order.',409);
  if(inventory.coverage.truncated)for(const line of lines){line.purchaseWarning='Inventory population is incomplete; review the missing coverage before ordering.';line.purchaseQuantity=null;line.purchaseAmount=null;}
  order={...prior,id:date,deliveryDate:date,status:'DRAFT',calculationBasis:prior?.calculationBasis??'PARROT_STOCK_TO_PAR',sourceAsOf:prior?.sourceAsOf??inventory.asOf,sourceFreshness:prior?.sourceFreshness??freshness,standardRevision:prior?.standardRevision??standard.revision,lines,sales:confirmed,createdAt:prior?.createdAt??now,history:[...(prior?.history??[]),event]};
  if(Buffer.byteLength(JSON.stringify(order))>2000000)throw new BarOrderError('Weekly history is full. Previous versions are preserved.',409);
 }else{
  if(!prior)throw new BarOrderError('Saved weekly list was not found.',404);order=structuredClone(prior);
  if(order.history.length>=200)throw new BarOrderError('Order history is full; records have been preserved.',409);
  if(action==='ORDER'){
   if(date!==barDeliveryDate(barCalendarDate()))throw new BarOrderError('Only the upcoming Tuesday draft can be placed.',409);
   if(order.status!=='DRAFT')throw new BarOrderError('This list has already been ordered.',409);
   if(body.acknowledgeEstimate!==true)throw new BarOrderError('Review stock age, units, exclusions and the actual supplier order before confirming.');
   if(body.reviewSource===undefined&&order.calculationBasis==='WEEKLY_SALES')throw new BarOrderError('Reload the current PAR quantities before confirming.',409);
   if(body.reviewSource!==undefined){
    const [doc,standard]=await Promise.all([getSharedDocument('parrot-inventory-apapacho'),readBarInventoryStandard(propertyId)]);
    const stock=doc?.state as ParrotInventorySnapshot|undefined,age=Date.now()-Date.parse(stock?.asOf??'');
    if(!doc||!stock?.ok||stock.source!=='parrot'||stock.supplyCenter?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid||
       stock.freshness!=='LIVE'||stock.coverage?.truncated!==false||!Number.isFinite(age)||age<0||age>300000||
       !Array.isArray(stock.items)||!stock.items.length||stock.items.length>1000||new Set(stock.items.map(i=>i.uuid)).size!==stock.items.length||
       standard.state.published?.status!=='PUBLISHED')throw new BarOrderError('Reload complete current stock and PAR before confirming.',409);
    const source={items:stock.items,thresholds:standard.state.published.thresholds,asOf:stock.asOf,freshness:'LIVE' as const,truncated:false,standardRevision:standard.revision,index,indexRevision:indexDoc?.revision??0};
    if(body.reviewSource!=='par2:'+barDraftSourceKey(source))throw new BarOrderError('Reload and review the changed stock, PAR or open orders.',409);
    event.previousReview={calculationBasis:order.calculationBasis,sourceAsOf:order.sourceAsOf,sourceFreshness:order.sourceFreshness,standardRevision:order.standardRevision,lines:order.lines,sales:order.sales};
    order=barLiveDraft(order,source);
    if(order.lines.length>200||Buffer.byteLength(JSON.stringify([order,event]))>2000000)throw new BarOrderError('Draft history too large. Original preserved.',409);
    proofs.push({scope:'parrot-inventory-apapacho',expectedRevision:doc.revision,assertOnly:true},{scope:standard.scope,expectedRevision:standard.revision,assertOnly:true});
   }
   const lines=order.lines.filter(row=>row.purchaseQuantity!==null&&row.purchaseQuantity>0&&row.purchaseUnit);
   if(!lines.length)throw new BarOrderError('There are no confirmed purchasable lines.');
   if(index.open.length>=26)throw new BarOrderError('Outstanding orders require reconciliation before another order.',409);
   index.open.push({id:date,deliveryDate:date,lines:lines.map(row=>({uuid:row.uuid,unit:row.purchaseUnit!,quantity:row.purchaseQuantity!,received:0}))});order.status='ORDERED';
  }else{
   if(!['ORDERED','PART_RECEIVED'].includes(order.status))throw new BarOrderError('Only an outstanding order can receive delivery.',409);
   const outstanding=index.open.find(row=>row.id===date);if(!outstanding)throw new BarOrderError('Outstanding-order linkage is unavailable.',409);
   if(Object.keys(quantities).some(uuid=>!outstanding.lines.some(row=>row.uuid===uuid)))throw new BarOrderError('Receipt contains an unordered supply.');
   let received=0;
   for(const line of outstanding.lines){const n=quantities[line.uuid]??0;if(typeof n!=='number'||!Number.isSafeInteger(n)||n<0||n>line.quantity-line.received)throw new BarOrderError('Actual receipt must be whole ordered presentations within the outstanding quantity.');line.received+=n;received+=n;if(n>0){index.receipts=index.receipts.filter(row=>row.uuid!==line.uuid);index.receipts.push({uuid:line.uuid,at:now,orderId:date});}}
   const complete=outstanding.lines.every(row=>row.received===row.quantity);
   if(received===0&&body.final!==true)throw new BarOrderError('Enter the actual received quantities.');
   if(body.final===true&&!complete&&!note)throw new BarOrderError('Closing a short delivery requires a note.');
   if(index.receipts.length>1000)throw new BarOrderError('Unreconciled deliveries require physical-count confirmation.',409);
   order.status=complete?'RECEIVED':body.final===true?'SHORT_DELIVERY':'PART_RECEIVED';
   if(complete||body.final===true)index.open=index.open.filter(row=>row.id!==date);
   event.quantities=quantities as Record<string,number>;if(note)event.note=note;
  }
  order.history.push(event);
 }
 const audit:import('./binding-store').OperationalEvent={id:barOrderAuditId(propertyId,body.operationId),occurredAt:now,propertyId,eventType:`BAR_ORDER_${action}`,source:'HOUSE_OS',entityType:'BAR_REPLENISHMENT',entityId:date,actor:actor.actorName,payload:{...actor,operationId:body.operationId,action,sourceAsOf:order.sourceAsOf,status:order.status,quantities:event.quantities||null}};
 const writes:Array<{scope:string;state?:unknown;expectedRevision:number;assertOnly?:boolean}>=[{scope:indexScope,state:index,expectedRevision:indexDoc?.revision||0},{scope:orderScope(date),state:order,expectedRevision:orderDoc?.revision||0},...proofs];
 let purchaseMonth=barCalendarDate().slice(0,7);
 if(body.invoice){if(action!=='RECEIVE')throw new BarOrderError('Invoice costs require an actual receipt.');const purchase=await preparePurchase(body,actor,order.lines,quantities as Record<string,number>,intent,now,date,order.sourceAsOf);purchaseMonth=purchase.state.period;writes.push({scope:purchaseScope(purchaseMonth),state:purchase.state,expectedRevision:purchase.revision});audit.payload={...audit.payload,purchaseDate:purchase.purchase.purchaseDate,purchaseId:purchase.purchase.id,amount:purchase.purchase.amount,currency:'MXN'};}
 const committed=await commitBarOrderDocuments(propertyId,writes,audit);
 if(!committed.ok)throw new BarOrderError('Ordering state changed concurrently. Nothing was committed; review saved state before retrying.',409);
 const saved=await readBarReplenishment(propertyId,date,purchaseMonth);
 if(!saved.order?.history.some(row=>row.operationId===body.operationId))throw new BarOrderError('Save readback is unconfirmed. Keep the same operation identity and check saved state before retrying.',503);
 return saved;
}

/** Recorded spend only: never an order, receipt, stock adjustment or payment. */
export async function recordBarPurchaseTotal(propertyId:string,profile:AccessProfile,actor:HumanActorAttribution,body:Command){
 assertProperty(propertyId);if(!barReplenishmentAuthority(profile,propertyId).manage)throw new BarOrderError('BAR_STOCK_COUNT and property inventory access are required.',403);
 if(body.action!=='PURCHASE_TOTAL')throw new BarOrderError('A manual purchase total is required.');
 if(typeof body.operationId!=='string'||!/^[-A-Za-z0-9]{8,80}$/.test(body.operationId))throw new BarOrderError('A stable operation identity is required.');
 const date=body.purchaseDate,amount=body.amount;
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(`${date}T12:00:00Z`))||shiftBarDate(date,0)!==date||date>barCalendarDate())throw new BarOrderError('Enter the actual purchase date, not a future date.');
 if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||!Number.isSafeInteger(Math.round(amount*100))||Math.abs(amount*100-Math.round(amount*100))>0.000001)throw new BarOrderError('Enter a positive MXN amount with at most two decimals.');
 if(!Number.isSafeInteger(body.expectedPurchaseRevision)||Number(body.expectedPurchaseRevision)<0)throw new BarOrderError('Read the saved purchase month before saving.');
 if(body.invoice!==undefined||body.quantities!==undefined)throw new BarOrderError('A manual total cannot contain item or invoice claims.');
 const period=date.slice(0,7),ledger=await purchaseDocument(period),operationId=String(body.operationId);
 const intent=createHash('sha256').update(JSON.stringify({action:'PURCHASE_TOTAL',purchaseDate:date,amount:barMoney(amount)})).digest('hex');
 if(ledger.state.removedPurchases?.some(p=>p.operationId===operationId))throw new BarOrderError('This original purchase was moved or deleted. Review its retained Accounting history; it was not recorded again.',409);
 const repeated=ledger.state.purchases.find(p=>p.operationId===operationId);
 if(repeated){if(repeated.intent!==intent||repeated.actor.actorUserId!==actor.actorUserId)throw new BarOrderError('This operation identity belongs to another intent.',409);return readBarPurchaseMonth(propertyId,period);}
 if((ledger.document?.revision||0)!==body.expectedPurchaseRevision)throw new BarOrderError('Purchases changed elsewhere. Review saved purchases before retrying.',409);
 if(ledger.state.purchases.length+(ledger.state.removedPurchases?.length??0)>=300)throw new BarOrderError('This purchase month reached its supported record bound. History is preserved.',409);
 const now=new Date().toISOString(),purchase:BarPurchase={id:barOrderAuditId(propertyId,operationId),operationId,intent,recordedAt:now,purchaseDate:date,currency:'MXN',amount:barMoney(amount),supplier:{uuid:null,name:null},supplierProvided:false,recordingBasis:'MANUAL_TOTAL_ONLY',invoiceReference:null,orderId:null,sourceAsOf:null,lines:[],actor};
 const {document:indexDoc,state:index}=await indexDocument();
 const audit:import('./binding-store').OperationalEvent={id:purchase.id,occurredAt:now,propertyId,eventType:'BAR_PURCHASE_TOTAL',source:'HOUSE_OS',entityType:'BAR_REPLENISHMENT',entityId:date,actor:actor.actorName,payload:{...actor,operationId,purchaseDate:date,purchaseId:purchase.id,amount:purchase.amount,currency:'MXN',recordingBasis:'MANUAL_TOTAL_ONLY',supplierProvided:false}};
 // Existing atomic adapter and globally unique audit key prevent cross-month
 // replay too. Index contents stay exact; no receipt/stock state is invented.
 const committed=await commitBarOrderDocuments(propertyId,[{scope:indexScope,state:index,expectedRevision:indexDoc?.revision||0},{scope:purchaseScope(period),state:{...ledger.state,purchases:[...ledger.state.purchases,purchase]},expectedRevision:ledger.document?.revision||0}],audit);
 if(!committed.ok)throw new BarOrderError('Purchases changed concurrently. Nothing was committed; review saved purchases.',409);
 const saved=await readBarPurchaseMonth(propertyId,period);
 if(!isDeepStrictEqual(saved.purchases.find(p=>p.operationId===operationId),purchase))throw new BarOrderError('Save readback is unconfirmed. Keep the same purchase intent.',503);
 return saved;
}

function invoiceInput(body:Command){
 const v=body.invoice as {purchaseDate?:unknown;supplierUuid?:unknown;supplierLabel?:unknown;reference?:unknown;costs?:unknown}|undefined;
 if(!v||typeof v!=='object'||typeof v.purchaseDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.purchaseDate)||!Number.isFinite(Date.parse(`${v.purchaseDate}T12:00:00Z`))||shiftBarDate(v.purchaseDate,0)!==v.purchaseDate||v.purchaseDate>barCalendarDate())throw new BarOrderError('Enter the actual purchase date, not a future date.');
 if(v.supplierUuid!==null&&(typeof v.supplierUuid!=='string'||v.supplierUuid.length>100))throw new BarOrderError('Select a saved supplier or Unassigned supplier.');
 if(v.supplierLabel!==undefined&&v.supplierLabel!==null&&(typeof v.supplierLabel!=='string'||v.supplierLabel.length>200))throw new BarOrderError('Supplier label exceeds the saved-data bound.');
 const supplierLabel=typeof v.supplierLabel==='string'&&v.supplierLabel.trim()?v.supplierLabel:null;
 const reference=typeof v.reference==='string'?v.reference.trim():'';if(reference.length>100)throw new BarOrderError('Invoice reference is too long.');
 if(!v.costs||typeof v.costs!=='object'||Array.isArray(v.costs))throw new BarOrderError('Actual invoice unit costs are required.');
 const costs=Object.fromEntries(Object.entries(v.costs).sort(([a],[b])=>a.localeCompare(b)));
 if(Object.keys(costs).length>200||Object.values(costs).some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0||!Number.isSafeInteger(Math.round(n*100))||Math.abs(n*100-Math.round(n*100))>0.000001))throw new BarOrderError('Actual MXN unit costs must be non-negative amounts with at most two decimals.');
 if(!Number.isSafeInteger(body.expectedPurchaseRevision)||Number(body.expectedPurchaseRevision)<0)throw new BarOrderError('Reload the saved purchase month before recording an invoice.');
 return{purchaseDate:v.purchaseDate,supplierUuid:v.supplierUuid as string|null,supplierLabel,reference,costs:costs as Record<string,number>};
}
async function preparePurchase(body:Command,actor:HumanActorAttribution,lines:BarOrder['lines'],quantities:Record<string,number>,intent:string,now:string,orderId:string|null,sourceAsOf:string){
 const input=invoiceInput(body),period=input.purchaseDate.slice(0,7),ledger=await purchaseDocument(period);
 if((ledger.document?.revision||0)!==body.expectedPurchaseRevision)throw new BarOrderError('Purchases changed elsewhere. Review the saved invoices before retrying.',409);
 if(ledger.state.purchases.length+(ledger.state.removedPurchases?.length??0)>=300)throw new BarOrderError('This purchase month reached its supported record bound. Existing history is preserved.',409);
 if(input.reference&&ledger.state.purchases.some(p=>barSupplierKey(p.supplier)===barSupplierKey({uuid:input.supplierUuid,name:input.supplierLabel})&&p.invoiceReference===input.reference))throw new BarOrderError('This supplier invoice reference is already recorded in this month. Review the existing purchase.',409);
 const selected=Object.entries(quantities).filter(([,n])=>n!==0);
 if(!selected.length||selected.length>200)throw new BarOrderError('Enter the actual received quantities.');
 const purchased:BarPurchase['lines']=selected.map(([uuid,n])=>{
  const line=lines.find(l=>l.uuid===uuid);if(!line||!line.purchaseUnit||barSupplierKey(line.supplier||{uuid:null,name:null})!==barSupplierKey({uuid:input.supplierUuid,name:input.supplierLabel})||!Number.isSafeInteger(n)||n<=0||!(uuid in input.costs))throw new BarOrderError('Every invoice line requires a matching canonical supplier, known purchasing unit, actual whole quantity and actual cost.');
  const amount=barMoney(n*input.costs[uuid]);if(!Number.isSafeInteger(Math.round(amount*100)))throw new BarOrderError('Invoice amount exceeds the supported range.');
  return{uuid,name:line.name,unit:line.purchaseUnit,quantity:n,unitCost:input.costs[uuid],amount};
 });
 if(Object.keys(input.costs).some(uuid=>!purchased.some(l=>l.uuid===uuid)))throw new BarOrderError('Invoice contains costs for a supply not received in this submission.');
 const amount=barMoney(purchased.reduce((n,l)=>n+l.amount,0));if(!Number.isSafeInteger(Math.round(amount*100)))throw new BarOrderError('Invoice total exceeds the supported range.');
 const source=lines.find(l=>l.uuid===purchased[0].uuid)!.supplier;
 const purchase:BarPurchase={id:barOrderAuditId(property,String(body.operationId)),operationId:String(body.operationId),intent,recordedAt:now,purchaseDate:input.purchaseDate,currency:'MXN',supplier:{uuid:input.supplierUuid,name:source?.name||null},invoiceReference:input.reference||null,orderId,sourceAsOf,lines:purchased,amount,actor};
 const state={...ledger.state,purchases:[...ledger.state.purchases,purchase]};if(Buffer.byteLength(JSON.stringify(state))>524288)throw new BarOrderError('This month reached its bounded invoice history size. Existing records are preserved.',409);
 return{state,revision:ledger.document?.revision||0,purchase};
}
async function recordStandalonePurchase(propertyId:string,actor:HumanActorAttribution,body:Command,date:string,now:string){
 const invoice=invoiceInput(body),quantities=body.quantities&&typeof body.quantities==='object'&&!Array.isArray(body.quantities)?Object.fromEntries(Object.entries(body.quantities).sort(([a],[b])=>a.localeCompare(b))):{};
 const intent=createHash('sha256').update(JSON.stringify({action:'PURCHASE',invoice,quantities})).digest('hex'),period=invoice.purchaseDate.slice(0,7),ledger=await purchaseDocument(period),prior=ledger.state.purchases.find(p=>p.operationId===body.operationId);
 if(prior){if(prior.intent!==intent||prior.actor.actorUserId!==actor.actorUserId)throw new BarOrderError('This operation identity belongs to a different intent.',409);return readBarReplenishment(propertyId,date,period);}
 const [inventoryDoc,{document:indexDoc,state:priorIndex}]=await Promise.all([getSharedDocument('parrot-inventory-apapacho'),indexDocument()]),inventory=inventoryDoc?.state as ParrotInventorySnapshot|undefined;
 if(!inventory||inventory.source!=='parrot'||inventory.supplyCenter?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid||inventory.asOf!==body.inventoryAsOf||!Array.isArray(inventory.items)||new Set(inventory.items.map(i=>i.uuid)).size!==inventory.items.length)throw new BarOrderError('Inventory identities or presentations changed. Reload before recording the purchase.',409);
 const standard=await readBarInventoryStandard(propertyId);
 const lines=barOrderLines(inventory.items,standard.state.published?.thresholds||[],inventory.freshness,priorIndex),prepared=await preparePurchase(body,actor,lines,quantities as Record<string,number>,intent,now,null,inventory.asOf),index=structuredClone(priorIndex);
 if(prepared.purchase.lines.some(l=>index.open.some(o=>o.lines.some(p=>p.uuid===l.uuid&&p.received<p.quantity))))throw new BarOrderError('These supplies have an outstanding order. Use that order’s receipt flow to preserve its remaining balance.',409);
 for(const line of prepared.purchase.lines){index.receipts=index.receipts.filter(r=>r.uuid!==line.uuid);index.receipts.push({uuid:line.uuid,at:now,orderId:prepared.purchase.id});}
 if(index.receipts.length>1000)throw new BarOrderError('Unreconciled deliveries require physical-count confirmation.',409);
 const event:import('./binding-store').OperationalEvent={id:prepared.purchase.id,occurredAt:now,propertyId,eventType:'BAR_ACTUAL_PURCHASE_RECORDED',source:'HOUSE_OS',entityType:'BAR_REPLENISHMENT',entityId:date,actor:actor.actorName,payload:{...actor,operationId:body.operationId,purchaseDate:invoice.purchaseDate,currency:'MXN',amount:prepared.purchase.amount,sourceAsOf:inventory.asOf}};
 const result=await commitBarOrderDocuments(propertyId,[{scope:indexScope,state:index,expectedRevision:indexDoc?.revision||0},{scope:purchaseScope(period),state:prepared.state,expectedRevision:prepared.revision},{scope:'parrot-inventory-apapacho',expectedRevision:inventoryDoc!.revision,assertOnly:true}],event);
 if(!result.ok)throw new BarOrderError('Purchase or inventory changed concurrently. Review saved state; no partial invoice was committed.',409);
 const saved=await readBarReplenishment(propertyId,date,period);if(!saved.purchases.some(p=>p.operationId===body.operationId))throw new BarOrderError('Purchase save is unconfirmed. Keep the same intent and check saved state before retrying.',503);return saved;
}

/** Supporting alarm writes do not control publication of the saved provider source. */
export async function refreshBarStockAlarms(snapshot:ParrotInventorySnapshot){
 try{
  if(inventoryProperty()!==property||snapshot.supplyCenter?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid)return{ok:false,reason:'WRONG_PROPERTY'};
  const standard=await readBarInventoryStandard(property),thresholds=standard.state.published?.thresholds||[];
  for(let attempt=0;attempt<2;attempt++){
   const doc=await getSharedDocument(alarmScope),previous=(doc?.state as BarStockAlarmState|undefined)||emptyAlarms();
   const next=reconcileBarStockAlarms(previous,snapshot.items,thresholds,{asOf:snapshot.asOf,freshness:snapshot.freshness,truncated:snapshot.coverage.truncated});
   if(next===previous)return{ok:previous.sourceAsOf===snapshot.asOf,reason:'SOURCE_NOT_CURRENT_OR_INCOMPLETE'};
   if(next.episodes.length>2000)return{ok:false,reason:'RETAINED_HISTORY_LIMIT'};
   if((await saveSharedDocument(alarmScope,next,doc?.revision||0,'SYSTEM · Bar MIN alarm')).ok)return{ok:true};
  }
  return{ok:false,reason:'CONCURRENT_UPDATE'};
 }catch{return{ok:false,reason:'ALARM_STORAGE_UNAVAILABLE'};}
}
export async function readBarStockAlarmView(sourceAsOf?:string){
 const document=await getSharedDocument(alarmScope),state=(document?.state as BarStockAlarmState|undefined)||emptyAlarms();
 const age=Date.now()-Date.parse(state.sourceAsOf||'');
 return{active:state.episodes.filter(row=>!row.resolvedAt),asOf:state.sourceAsOf,available:!state.incomplete&&Number.isFinite(age)&&age>=0&&age<=300000&&(!sourceAsOf||state.sourceAsOf===sourceAsOf)};
}
