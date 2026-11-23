import {createHash} from 'node:crypto';
import {barCalendarDate,barDeliveryDate,shiftBarDate,barOrderLines,emptyBarOrderIndex,type BarOrder,type BarOrderIndex,type BarAutomaticDraftEvent} from '@/domain/bar-replenishment';
import {getSharedDocument,commitScheduledBarDraft} from './house-store';
import {APAPACHO_INVENTORY_PROPERTY,inventoryProperty,readBarInventoryStandard} from './bar-inventory-standard';
import {APAPACHO_PARROT_SUPPLY_CENTER,type ParrotInventorySnapshot} from './parrot';
import {savedMondaySales} from './bar-saved-sales';
import {liveSourceRefreshAllowed,LIVE_REFRESH_MS} from './live-source-policy';

export const BAR_DRAFT_LOCAL_TIME='07:00';
export const BAR_DRAFT_SYSTEM='SYSTEM · Bar weekly draft';
export function barAutomaticDraftWindow(now=new Date()){
 const date=barCalendarDate(now),time=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hour12:false}).format(now);
 return new Date(`${date}T12:00:00Z`).getUTCDay()===1&&time>=BAR_DRAFT_LOCAL_TIME
  ?{date,deliveryDate:barDeliveryDate(date),scheduledFor:`${date}T${BAR_DRAFT_LOCAL_TIME}:00-06:00`}:null;
}
type Outcome={status:'NOT_DUE'|'ALREADY_PREPARED'|'PLACED_ORDER_PRESERVED'|'PREPARED'|'UNAVAILABLE'|'CONFLICT';deliveryDate?:string;reason?:string};
/** Runs only inside the existing authenticated PARROT producer after source work.
 * Never fetches a provider, dispatches an order or impersonates a human actor. */
export async function prepareAutomaticBarDraft(now=new Date()):Promise<Outcome>{
 const window=barAutomaticDraftWindow(now);if(!window)return{status:'NOT_DUE'};
 const property=APAPACHO_INVENTORY_PROPERTY;
 if(inventoryProperty()!==property||!liveSourceRefreshAllowed('PARROT',property))return{status:'UNAVAILABLE',reason:'PRODUCER_CONTEXT_REQUIRED'};
 const scope=`bar-order:${property}:${window.deliveryDate}`,operationId=`automatic-bar-draft:${window.deliveryDate}`;
 const priorDoc=await getSharedDocument(scope),prior=priorDoc?.state as BarOrder|undefined;
 if(prior&&(prior.id!==window.deliveryDate||!Array.isArray(prior.lines)||!Array.isArray(prior.history)))return{status:'UNAVAILABLE',reason:'SAVED_ORDER_UNREADABLE'};
 if(prior&&prior.status!=='DRAFT')return{status:'PLACED_ORDER_PRESERVED',deliveryDate:window.deliveryDate};
 if(prior?.history.some(e=>e.operationId===operationId))return{status:'ALREADY_PREPARED',deliveryDate:window.deliveryDate};
 if(prior&&prior.history.length>=200)return{status:'UNAVAILABLE',reason:'RETAINED_HISTORY_LIMIT'};
 const indexScope=`bar-order-index:${property}`;
 const [inventoryDoc,standard,indexDoc]=await Promise.all([getSharedDocument('parrot-inventory-apapacho'),readBarInventoryStandard(property),getSharedDocument(indexScope)]);
 const inventory=inventoryDoc?.state as ParrotInventorySnapshot|undefined,index=(indexDoc?.state as BarOrderIndex|undefined)||emptyBarOrderIndex();
 const age=now.getTime()-Date.parse(inventory?.asOf||'');
 if(!inventory||!inventory.ok||inventory.source!=='parrot'||inventory.supplyCenter?.uuid!==APAPACHO_PARROT_SUPPLY_CENTER.uuid||inventory.freshness!=='LIVE'||!Number.isFinite(age)||age<0||age>LIVE_REFRESH_MS||inventory.coverage?.truncated!==false||!Array.isArray(inventory.items)||!inventory.items.length||inventory.items.length>1000||new Set(inventory.items.map(i=>i.uuid)).size!==inventory.items.length)return{status:'UNAVAILABLE',reason:'CURRENT_COMPLETE_INVENTORY_REQUIRED'};
 if(index.schemaVersion!==1||!Array.isArray(index.open)||!Array.isArray(index.receipts)||index.open.some(o=>!Array.isArray(o.lines)||o.lines.some(l=>typeof l.uuid!=='string'||typeof l.unit!=='string'||!Number.isFinite(l.quantity)||!Number.isFinite(l.received)||l.quantity<0||l.received<0||l.received>l.quantity)))return{status:'UNAVAILABLE',reason:'ORDER_INDEX_UNREADABLE'};
 const published=standard.state.published;
 if(!published||published.status!=='PUBLISHED'||!Array.isArray(published.thresholds)||!published.thresholds.length)return{status:'UNAVAILABLE',reason:'PUBLISHED_PAR_REQUIRED'};
 const lines=barOrderLines(inventory.items,published.thresholds,'LIVE',index,'PARROT_STOCK_TO_PAR');
 if(!lines.length||lines.length>200)return{status:'UNAVAILABLE',reason:'BOUNDED_ALCOHOL_POPULATION_REQUIRED'};
 // Closed prior Monday–Sunday, not a misleading new Monday morning zero.
 // Missing recipes/history remain qualified; they never become stock deductions.
 const sales=await savedMondaySales(shiftBarDate(window.date,-1),true),at=now.toISOString();
 if(Date.now()-Date.parse(inventory.asOf)>LIVE_REFRESH_MS)return{status:'UNAVAILABLE',reason:'INVENTORY_EXPIRED_DURING_PREPARATION'};
 const event:BarAutomaticDraftEvent={operationId,intent:createHash('sha256').update(operationId).digest('hex'),type:'AUTO_GENERATE',at,actor:{kind:'SYSTEM',actorName:BAR_DRAFT_SYSTEM},...(prior?{previousReview:{sourceAsOf:prior.sourceAsOf,sourceFreshness:prior.sourceFreshness,standardRevision:prior.standardRevision,lines:prior.lines,sales:prior.sales}}:{})};
 const order:BarOrder={...(prior||{}),id:window.deliveryDate,deliveryDate:window.deliveryDate,status:'DRAFT',sourceAsOf:inventory.asOf,sourceFreshness:'LIVE',standardRevision:standard.revision,lines,sales,createdAt:prior?.createdAt||at,history:[...(prior?.history||[]),event],calculationBasis:'PARROT_STOCK_TO_PAR',automaticReview:{operationId,scheduledFor:window.scheduledFor,preparedAt:at}};
 const audit={id:automaticBarDraftAuditId(operationId),occurredAt:at,propertyId:property,eventType:'BAR_ORDER_AUTO_GENERATE',source:'HOUSE_OS',entityType:'BAR_REPLENISHMENT',entityId:window.deliveryDate,actor:BAR_DRAFT_SYSTEM,payload:{operationId,sourceAsOf:inventory.asOf,scheduledFor:window.scheduledFor,calculationBasis:order.calculationBasis,status:'DRAFT'}};
 // A single existing multi-document CAS binds the stock, PAR and old order index.
 // No retry after an ambiguous write: next normal cycle first reads this marker.
 const result=await commitScheduledBarDraft(property,[{scope,state:order,expectedRevision:priorDoc?.revision||0},{scope:'parrot-inventory-apapacho',expectedRevision:inventoryDoc!.revision,assertOnly:true},{scope:standard.scope,expectedRevision:standard.revision,assertOnly:true},{scope:indexScope,expectedRevision:indexDoc?.revision||0,assertOnly:true}],audit);
 if(!result.ok)return{status:'CONFLICT',deliveryDate:window.deliveryDate};
 const saved=(await getSharedDocument(scope))?.state as BarOrder|undefined;
 if(!saved?.history.some(e=>e.operationId===operationId))return{status:'UNAVAILABLE',reason:'DRAFT_SAVE_UNCONFIRMED',deliveryDate:window.deliveryDate};
 return{status:'PREPARED',deliveryDate:window.deliveryDate};
}
export function automaticBarDraftAuditId(operationId:string){const h=createHash('sha256').update(operationId).digest('hex');return`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;}
