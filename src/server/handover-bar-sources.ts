import {barChecklistItems, readBarChecklistDay} from '@/domain/bar-checklists';
import {barCalendarDate, barDeliveryDate, type BarOrder, type BarOrderIndex} from '@/domain/bar-replenishment';
import {barChecklistLink,barOrderLink} from '@/domain/handover-bar-links';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import type {WorkItem} from '@/domain/handover-work';
import {operatingDateFor} from '@/domain/operating-day';
import {getSharedDocumentRaw, readSharedDocumentFields, readSharedDocumentFieldsMany} from './house-store';

/** Only the two live lists can be acted on. The Bar app treats a missing
 * document as an untouched day. A failed read or invalid receipt is different. */
export async function barChecklistWork():Promise<WorkItem[]> {
 const date=operatingDateFor();
 const scope='bar-checklists:'+HANDOVER_PROPERTY+':'+date;
 const doc=await getSharedDocumentRaw(scope);
 const done=doc?readBarChecklistDay(doc.state,date).history:[];
 if(doc&&(doc.scope!==scope||doc.revision<1||doc.revision!==done.length||done.some((entry,i)=>entry.requestedRevision!==i)))
  throw Error('Invalid checklist history');
 return (['OPENING','CLOSING'] as const).flatMap(phase=>{
  const pending=barChecklistItems[phase].filter(item=>!done.some(entry=>entry.phase===phase&&entry.itemId===item.id));
  if(!pending.length)return [];
  const id='bar-checklist:'+date+':'+phase;
  return [{id,sourceRef:id,source:'Bar' as const,department:'Bar',ownerId:null,due:null,createdAt:null,
   title:'Bar '+phase.toLowerCase()+' · '+pending.length+' left · '+pending[0].title,
   outcome:pending[0].instructions,href:barChecklistLink(date,phase),permission:'BAR_VIEW' as const}];
 });
}

/** The index includes all outstanding deliveries, including earlier partial
 * receipts. Check the actual order before directing anyone to receive it.
 * A draft is a buying review. It cannot authorize receipt or payment. */
export async function barOrderWork():Promise<WorkItem[]> {
 const doc=await readSharedDocumentFields('bar-order-index:'+HANDOVER_PROPERTY,['schemaVersion','open']);
 const index=doc?.state as BarOrderIndex|undefined;
 if(doc&&(index?.schemaVersion!==1||!Array.isArray(index.open)))throw Error('Invalid order index');
 const current=barDeliveryDate(barCalendarDate());
 const open=new Map((index?.open??[]).map(row=>[row.id,row]));
 if(open.size!==(index?.open.length??0))throw Error('Duplicate order');
 const prefix='bar-order:'+HANDOVER_PROPERTY+':';
 const dates=Array.from(new Set([current,...open.keys()]));
 const items:WorkItem[]=[];
 for(let offset=0;offset<dates.length;offset+=80){
  const batch=dates.slice(offset,offset+80);
  if(batch.some(date=>!/^\d{4}-\d{2}-\d{2}$/.test(date)||barDeliveryDate(date)!==date))throw Error('Invalid delivery day');
  const orders=await readSharedDocumentFieldsMany(batch.map(date=>prefix+date),['id','deliveryDate','createdAt','status','history']);
  for(const date of batch){
   const order=orders.get(prefix+date)?.state as BarOrder|undefined;
   const pending=open.get(date);
   if(!order&&!pending)continue;
   if(!order||order.id!==date||order.deliveryDate!==date||!Array.isArray(order.history))throw Error('Invalid saved order');
   if(!pending&&['RECEIVED','SHORT_DELIVERY'].includes(order.status))continue;
   const draft=order.status==='DRAFT';
   if(draft?pending||date!==current:!pending||pending.deliveryDate!==date||!['ORDERED','PART_RECEIVED'].includes(order.status)||
     !pending.lines.some(line=>line.quantity>line.received))throw Error('Order and receipt index disagree');
   const action=draft?'Review Bar order':order.status==='PART_RECEIVED'?'Receive remaining Bar delivery':'Receive Bar delivery';
   const request=order.history.find(change=>change.type===(draft?'GENERATE':'ORDER'));
   items.push({id:'bar-order:'+date,sourceRef:'bar-order:'+date,source:'Purchasing',title:action+' · '+date,
    status:order.status,department:'Bar',ownerId:null,requesterId:request&&request.type!=='AUTO_GENERATE'?request.actor.actorPersonId??null:null,
    outcome:draft?'Check stock and open deliveries. Mark the order placed only after ordering from the supplier.':
     'Check the remaining quantities against the delivery. Record only what arrived.',
    due:date,createdAt:order.createdAt,href:barOrderLink(date),permission:'BAR_STOCK_VIEW'});
  }
 }
 return items;
}
