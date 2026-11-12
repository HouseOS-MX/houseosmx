import {createHash} from 'node:crypto';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {barInventoryAuthority,inventoryProperty,APAPACHO_INVENTORY_PROPERTY,readBarInventoryStandard} from './bar-inventory-standard';
import {getSharedDocument,getSharedDocumentsRaw,commitBarOrderDocuments,saveSharedDocument} from './house-store';
import {barCalendarDate,barDeliveryDate,shiftBarDate,barOrderLines,emptyBarOrderIndex,receivedQuantities,reconcileBarStockAlarms,type BarOrder,type BarOrderEvent,type BarOrderIndex,type BarSalesContext,type BarStockAlarmState} from '@/domain/bar-replenishment';
import {operatingWeek} from '@/domain/operating-week';
import {APAPACHO_PARROT_SUPPLY_CENTER,type ParrotInventorySnapshot} from './parrot';
import type {HumanActorAttribution} from '@/domain/human-attribution';

const property=APAPACHO_INVENTORY_PROPERTY;
const indexScope=`bar-order-index:${property}`,alarmScope=`bar-min-alarms:${property}`;
const orderScope=(date:string)=>`bar-order:${property}:${date}`;
const emptyAlarms=():BarStockAlarmState=>({schemaVersion:1,sourceAsOf:null,episodes:[]});
export class BarOrderError extends Error{constructor(message:string,public status=400){super(message);}}
export function barReplenishmentAuthority(profile:AccessProfile,propertyId:string){const read=propertyId===property&&barInventoryAuthority(profile,propertyId).read;return{read,manage:read&&hasPermission(profile,'BAR_STOCK_COUNT')};}
export function validateBarDeliveryDate(date:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(`${date}T12:00:00Z`))||shiftBarDate(date,0)!==date||new Date(`${date}T12:00:00Z`).getUTCDay()!==2)throw new BarOrderError('A valid Tuesday delivery date is required.');return date;}
const assertProperty=(id:string)=>{if(id!==property||inventoryProperty()!==property)throw new BarOrderError('No Bar ordering source is configured for this property.',403);};
async function indexDocument(){const document=await getSharedDocument(indexScope),state=document?.state as BarOrderIndex|undefined;if(state&&(state.schemaVersion!==1||!Array.isArray(state.open)||!Array.isArray(state.receipts)))throw new BarOrderError('Saved ordering index is unreadable; history has been preserved.',503);return{document,state:state||emptyBarOrderIndex()};}
async function orderDocument(date:string){const document=await getSharedDocument(orderScope(date)),state=document?.state as BarOrder|undefined;if(state&&(state.id!==date||!Array.isArray(state.history)||!Array.isArray(state.lines)))throw new BarOrderError('Saved order is unreadable; history has been preserved.',503);return{document,state:state||null};}
export async function readBarReplenishment(propertyId:string,date=barDeliveryDate(barCalendarDate())){
 assertProperty(propertyId);validateBarDeliveryDate(date);
 const [{document:indexDoc,state:index},{document:orderDoc,state:order},alarmDoc]=await Promise.all([indexDocument(),orderDocument(date),getSharedDocument(alarmScope).catch(()=>null)]);
 const alarms=(alarmDoc?.state as BarStockAlarmState|undefined)||emptyAlarms();
 return{propertyId,deliveryDate:date,revision:orderDoc?.revision||0,indexRevision:indexDoc?.revision||0,order,openOrders:index.open.map(({id,deliveryDate})=>({id,deliveryDate})),alarms:alarms.episodes.filter(row=>!row.resolvedAt),alarmAsOf:alarms.sourceAsOf};
}
/** Two small retained weekly summaries. No provider, archive rebuild or financial loader. */
async function savedSalesContext(today:string):Promise<BarSalesContext>{
 const startDate=shiftBarDate(today,-7),endDate=shiftBarDate(today,-1),mondays=[...new Set([operatingWeek(startDate).monday,operatingWeek(endDate).monday])];
 const documents=await getSharedDocumentsRaw(mondays.map(date=>`parrot-week-${date}`));
 const days=new Map<string,{items:number;asOf:string}>();
 for(const document of documents.values()){
  const row=document.state as {asOf?:string;days?:Array<{date:string;status:string;sourceState?:string;itemsSold:number|null}>};
  for(const day of row.days||[])if(day.date>=startDate&&day.date<=endDate&&day.status==='COMPLETE'&&day.sourceState==='CLOSED'&&typeof day.itemsSold==='number'&&Number.isFinite(day.itemsSold)&&row.asOf&&Number.isFinite(Date.parse(row.asOf)))days.set(day.date,{items:day.itemsSold,asOf:row.asOf});
 }
 return{startDate,endDate,confirmedDays:days.size,requiredDays:7,units:days.size?[...days.values()].reduce((sum,row)=>sum+row.items,0):null,asOf:days.size?[...days.values()].map(row=>row.asOf).sort()[0]:null,warning:'Confirmed saved POS item units are context only. A complete ingredient-to-supply consumption map is not connected. Current stock already reflects recorded sales; sales are not subtracted again.'};
}
type Command={action?:unknown;operationId?:unknown;expectedRevision?:unknown;deliveryDate?:unknown;acknowledgeEstimate?:unknown;quantities?:unknown;final?:unknown;note?:unknown;refresh?:unknown};
export async function changeBarReplenishment(propertyId:string,profile:AccessProfile,actor:HumanActorAttribution,body:Command){
 assertProperty(propertyId);if(!barReplenishmentAuthority(profile,propertyId).manage)throw new BarOrderError('BAR_STOCK_COUNT and property inventory access are required.',403);
 const action=body.action;if(!['GENERATE','ORDER','RECEIVE'].includes(String(action)))throw new BarOrderError('Unknown Bar order action.');
 if(typeof body.operationId!=='string'||!/^[-A-Za-z0-9]{8,80}$/.test(body.operationId))throw new BarOrderError('A stable operation identity is required.');
 if(!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<0)throw new BarOrderError('A saved revision is required.');
 const date=validateBarDeliveryDate(typeof body.deliveryDate==='string'?body.deliveryDate:''),now=new Date().toISOString();
 const quantities=body.quantities&&typeof body.quantities==='object'&&!Array.isArray(body.quantities)?Object.fromEntries(Object.entries(body.quantities).sort(([a],[b])=>a.localeCompare(b))):{};
 const note=typeof body.note==='string'?body.note.trim():'';if(note.length>500||Object.keys(quantities).length>200)throw new BarOrderError('Receipt exceeds the supported input bound.');
 const intent=createHash('sha256').update(JSON.stringify({action,date,quantities,final:body.final===true,note,acknowledgeEstimate:body.acknowledgeEstimate===true,refresh:body.refresh===true})).digest('hex');
 const [{document:indexDoc,state:priorIndex},{document:orderDoc,state:prior}]=await Promise.all([indexDocument(),orderDocument(date)]);
 const repeated=prior?.history.find(event=>event.operationId===body.operationId);
 if(repeated){if(repeated.intent!==intent||repeated.actor.actorUserId!==actor.actorUserId)throw new BarOrderError('This operation identity belongs to a different intent.',409);return readBarReplenishment(propertyId,date);}
 if((orderDoc?.revision||0)!==body.expectedRevision)throw new BarOrderError('Order changed elsewhere. Your entries were not saved; review the current order.',409);
 const index=structuredClone(priorIndex);let order:BarOrder;
 const event:BarOrderEvent={operationId:body.operationId,intent,type:action==='GENERATE'?'GENERATE':action==='ORDER'?'ORDER':'RECEIVE',at:now,actor};
 if(action==='GENERATE'){
  if(date!==barDeliveryDate(barCalendarDate()))throw new BarOrderError('Generate the upcoming Tuesday list only.');
  if(prior&&body.refresh!==true)return readBarReplenishment(propertyId,date); // One retained weekly list, never a duplicate.
  if(prior&&(prior.status!=='DRAFT'||prior.history.filter(event=>event.type==='GENERATE').length>=8))throw new BarOrderError('Only an unplaced draft can be refreshed, within the bounded retained-review limit.',409);
  const [inventoryDoc,standard,sales]=await Promise.all([getSharedDocument('parrot-inventory-apapacho'),readBarInventoryStandard(propertyId),savedSalesContext(barCalendarDate())]);
  const inventory=inventoryDoc?.state as ParrotInventorySnapshot|undefined;
  if(!inventory||inventory.source!=='parrot'||inventory.supplyCenter?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid||!Array.isArray(inventory.items)||!Number.isFinite(Date.parse(inventory.asOf)))throw new BarOrderError('Saved inventory is unavailable. No list was created.',409);
  if(inventory.items.length>1000)throw new BarOrderError('Inventory exceeds the bounded order review size.',409);
  if(new Set(inventory.items.map(item=>item.uuid)).size!==inventory.items.length)throw new BarOrderError('Duplicate canonical supply identities require reconciliation. No list was created.',409);
  const age=Date.now()-Date.parse(inventory.asOf);if(age<0)throw new BarOrderError('Saved stock time is invalid.',409);
  const freshness=inventory.freshness==='LIVE'&&age<=300000?'LIVE' as const:'STALE' as const;
  const lines=barOrderLines(inventory.items,standard.state.published?.thresholds||[],freshness,index);
  if(!lines.length||lines.length>200)throw new BarOrderError('No bounded alcohol-supply population is available.');
  if(inventory.coverage.truncated)for(const line of lines){line.purchaseWarning='Inventory population is incomplete; review the missing coverage before ordering.';line.purchaseQuantity=null;line.purchaseAmount=null;}
  if(prior)event.previousReview={sourceAsOf:prior.sourceAsOf,sourceFreshness:prior.sourceFreshness,standardRevision:prior.standardRevision,lines:prior.lines,sales:prior.sales};
  order={id:date,deliveryDate:date,status:'DRAFT',sourceAsOf:inventory.asOf,sourceFreshness:freshness,standardRevision:standard.revision,lines,sales,createdAt:prior?.createdAt||now,history:[...(prior?.history||[]),event]};
 }else{
  if(!prior)throw new BarOrderError('Saved weekly list was not found.',404);order=structuredClone(prior);
  if(order.history.length>=200)throw new BarOrderError('Order history is full; records have been preserved.',409);
  if(action==='ORDER'){
   if(order.status!=='DRAFT')throw new BarOrderError('This list has already been ordered.',409);
   if(body.acknowledgeEstimate!==true)throw new BarOrderError('Review stock age, units, exclusions and the actual supplier order before confirming.');
   const lines=order.lines.filter(row=>row.purchaseQuantity!==null&&row.purchaseQuantity>0&&row.purchaseUnit);
   if(!lines.length)throw new BarOrderError('There are no confirmed purchasable lines.');
   if(index.open.length>=26)throw new BarOrderError('Outstanding orders require reconciliation before another order.',409);
   // Another week's outstanding quantity can change while a draft is reviewed.
   for(const line of lines){const pending=index.open.flatMap(row=>row.lines).filter(row=>row.uuid===line.uuid&&row.quantity>row.received);if(pending.some(row=>row.unit!==line.purchaseUnit)||pending.reduce((sum,row)=>sum+row.quantity-row.received,0)!==line.outstanding)throw new BarOrderError('Outstanding quantities changed after this draft was generated. Reconcile before ordering.',409);}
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
 const audit={id:`bar-order-${body.operationId}`,occurredAt:now,propertyId,eventType:`BAR_ORDER_${action}`,source:'HOUSE_OS',entityType:'BAR_REPLENISHMENT',entityId:date,actor:actor.actorName,payload:{...actor,operationId:body.operationId,action,sourceAsOf:order.sourceAsOf,status:order.status,quantities:event.quantities||null}};
 const committed=await commitBarOrderDocuments(propertyId,[{scope:indexScope,state:index,expectedRevision:indexDoc?.revision||0},{scope:orderScope(date),state:order,expectedRevision:orderDoc?.revision||0}],audit);
 if(!committed.ok)throw new BarOrderError('Ordering state changed concurrently. Nothing was committed; review saved state before retrying.',409);
 const saved=await readBarReplenishment(propertyId,date);
 if(!saved.order?.history.some(row=>row.operationId===body.operationId))throw new BarOrderError('Save readback is unconfirmed. Keep the same operation identity and check saved state before retrying.',503);
 return saved;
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
