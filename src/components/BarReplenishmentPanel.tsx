'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {useAccessSession} from './AccessGate';
import {barCalendarDate,barDeliveryDate,barOrderLines,barLiveDraft,barDraftSourceKey,emptyBarOrderIndex,receivedQuantities,type BarOrder,type BarOrderIndex,type BarStockAlarm,type BarSupply} from '@/domain/bar-replenishment';
import type {PurchasingFact} from '@/domain/bar-alcohol-purchasing';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import type {BarPurchase} from '@/domain/bar-purchases';
import {BarRecipeReview} from './BarRecipeReview';
import {BarSupplierOrder,BarMondaySales} from './BarSupplierOrder';
import {BarInvoiceFields,BarStandalonePurchase,emptyInvoice,type BarInvoiceInput} from './BarPurchaseForm';
import {linkedBarOrder} from '@/domain/handover-bar-links';
import styles from './BarAlcoholDynamicCost.module.css';

type View={propertyId:string;deliveryDate:string;revision:number;index?:BarOrderIndex;indexRevision?:number;order:BarOrder|null;openOrders:Array<{id:string;deliveryDate:string}>;alarms:BarStockAlarm[];alarmAsOf:string|null;purchaseMonth?:string;purchaseRevision?:number;purchases?:BarPurchase[];purchaseFact?:PurchasingFact;currentPurchaseFact?:PurchasingFact;currentPurchaseState?:{purchaseMonth:string;purchaseRevision:number;purchases:BarPurchase[];purchaseFact:PurchasingFact};permissions:{read:boolean;manage:boolean}};
const money=(n:number|null)=>n===null?'Unavailable':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n);
const stamp=(date:string|null)=>date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(new Date(date)):'Unconfirmed';
export function BarReplenishmentPanel({liveDraft,propertyId='8335835769864192',sourceAsOf,sourceFreshness,sourceTruncated,standardRevision,items=[],thresholds=[],onRecipeSaved,onPurchasesChange,purchaseRefresh=0}:{propertyId?:string;sourceAsOf?:string;sourceFreshness?:'LIVE'|'STALE';sourceTruncated?:boolean;standardRevision?:number;liveDraft?:boolean;items?:BarSupply[];thresholds?:BarInventoryThreshold[];onRecipeSaved?:()=>void;onPurchasesChange?:(value:PurchasingFact|null)=>void;purchaseRefresh?:number}){
 const {user}=useAccessSession();
 const selection=useStaffDraft('bar-delivery-selection:'+propertyId+':'+user.id);
 // A handover link takes precedence over the last selected Tuesday, while
 // keeping any unfinished receipts isolated in their original date's draft.
 const [linked,setLinked]=useState(()=>linkedBarOrder(globalThis.location?.search??''));
 const [selected,setSelected]=staffDraftField(selection,'date',barDeliveryDate(barCalendarDate()));
 const delivery=linked??selected;
 const setDelivery=(value:string)=>{setSelected(value);setLinked(null);};
 const recovery=useStaffDraft('bar-delivery:'+propertyId+':'+user.id+':'+delivery);
 const [loaded,setLoaded]=useState<{userId:string;view:View}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failure,setFailure]=useState(false),[quantities,setQuantities]=staffDraftField<Record<string,string>>(recovery,'quantities',{}),[note,setNote]=staffDraftField(recovery,'note',''),[final,setFinal]=staffDraftField(recovery,'final',false);
 const [pendingCommand,setPendingCommand]=staffDraftField<Record<string,unknown>|null>(recovery,'pending',null);
 const hasRetry=Boolean(pendingCommand)&&!busy;
 const generation=useRef(0),saving=useRef(false),lastSource=useRef(JSON.stringify([sourceAsOf,standardRevision])),formContext=useRef('');
 const [purchaseMonth,setPurchaseMonth]=staffDraftField(recovery,'month',barCalendarDate().slice(0,7)),[invoice,setInvoice]=staffDraftField<BarInvoiceInput>(recovery,'invoice',emptyInvoice()),[attachInvoice,setAttachInvoice]=staffDraftField(recovery,'attach',false),[purchaseReset,setPurchaseReset]=useState(0);
 const [feedbackAction,setFeedbackAction]=useState('');
 const endpoint=`/api/bar/replenishment?propertyId=${encodeURIComponent(propertyId)}&deliveryDate=${encodeURIComponent(delivery)}&purchaseMonth=${purchaseMonth}`;
 const contextData=loaded?.userId===user.id&&loaded.view.propertyId===propertyId&&loaded.view.deliveryDate===delivery?loaded.view:null;
 const data=contextData&&(!contextData.purchaseMonth||contextData.purchaseMonth===purchaseMonth)?contextData:null;
 const panel=useRef<HTMLElement>(null),landed=useRef(false);
 useEffect(()=>{
  if(!linked||landed.current||!panel.current||(!data&&!failure))return;
  landed.current=true;
  const target=panel.current.querySelector<HTMLElement>('[data-order-status]')??panel.current.querySelector('h3');
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'center'});
 },[linked,data,failure]);
 const original=data?.order;
 const reviewing=liveDraft&&original?.calculationBasis!==undefined&&original.status==='DRAFT'&&delivery===barDeliveryDate(barCalendarDate());
 const source=reviewing&&data?.index&&sourceAsOf&&standardRevision!==undefined&&data.indexRevision!==undefined&&items.length&&thresholds.length&&sourceFreshness==='LIVE'&&sourceTruncated!==true
   ?{items,thresholds,asOf:sourceAsOf,freshness:sourceFreshness,truncated:false,standardRevision,index:data.index,indexRevision:data.indexRevision}:null;
 const reviewKey=source?'par2:'+barDraftSourceKey(source):undefined;
 const order=reviewing?(source?barLiveDraft(original,source):null):original;
 const pastDraft=order?.status==='DRAFT'&&delivery!==barDeliveryDate(barCalendarDate());
 useEffect(()=>{const fact=data?.currentPurchaseFact||data?.purchaseFact;if(fact?.period===barCalendarDate().slice(0,7))onPurchasesChange?.(fact);},[data?.purchaseFact,data?.currentPurchaseFact,onPurchasesChange]);
 const read=useCallback(async()=>{
  const token=++generation.current,response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(30000)}),body=await response.json();
  if(token!==generation.current)return null;
  if(!response.ok){if(response.status===401||response.status===403)setLoaded(null);throw Error(body.error||'Saved order is unavailable.');}
  setLoaded({userId:user.id,view:body});return body as View;
 },[endpoint,user.id]);
 useEffect(()=>{generation.current++;const context=JSON.stringify([user.id,propertyId,delivery]);if(formContext.current!==context){formContext.current=context;saving.current=false;setLoaded(null);setBusy(false);setNotice('');setFeedbackAction('');onPurchasesChange?.(null);}void read().catch(error=>{setNotice(error.message);setFailure(true);});return()=>{generation.current++;};},[read,user.id,propertyId,delivery,onPurchasesChange]);
 useEffect(()=>{const key=JSON.stringify([sourceAsOf,standardRevision]);if(lastSource.current===key)return;lastSource.current=key;if(!saving.current)void read().catch(error=>{setNotice(error.message);setFailure(true);});},[sourceAsOf,standardRevision,read]);
 useEffect(()=>{if(purchaseRefresh&&!saving.current)void read().catch(error=>{setNotice(error.message);setFailure(true);});},[purchaseRefresh,read]);
 const confirm=(view:View,message:string,command:Record<string,unknown>)=>{const actual=view.purchases?.find(p=>p.operationId===command.operationId),currentMonth=barCalendarDate().slice(0,7);if(view.purchaseMonth!==currentMonth&&view.currentPurchaseState?.purchaseMonth===currentMonth)view={...view,...view.currentPurchaseState};if(actual)message+=` Actual invoice ${actual.purchaseDate} · ${money(actual.amount)} recorded in ${actual.purchaseDate.slice(0,7)}.`;if(command.action==='PURCHASE')setPurchaseReset(n=>n+1);if(view.purchaseMonth)setPurchaseMonth(view.purchaseMonth);setLoaded({userId:user.id,view});setPendingCommand(null);if(command.action==='RECEIVE'){recovery.forget(['quantities','note','final','invoice','attach']);}if(command.recipe){onRecipeSaved?.();message='Recipe saved. Sales check updated. PAR quantities unchanged. No order was placed.';}setFailure(false);setNotice(message);return true;};
 const change=async(action:string,retry=false,extra:Record<string,unknown>={})=>{
  if(saving.current||(!retry&&pendingCommand)||!data?.permissions.manage)return;
  const command=retry?pendingCommand:{action,operationId:crypto.randomUUID(),expectedRevision:data.revision,deliveryDate:delivery,...(action==='GENERATE'&&data.order?{refresh:true}:{}),...(action==='ORDER'?{acknowledgeEstimate:true,reviewSource:reviewKey}:{}),...(action==='RECEIVE'?{quantities:Object.fromEntries(Object.entries(quantities).filter(([,n])=>n!=='').map(([id,n])=>[id,Number(n)])),note,final,...(attachInvoice?{invoice,expectedPurchaseRevision:data.purchaseRevision}:{} )}:{}),...extra};
  if(!command)return;setPendingCommand(command);setFeedbackAction(String(command.action));saving.current=true;generation.current++;const token=generation.current;setBusy(true);setFailure(false);setNotice('Saving to House OS…');
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(30000)}),body=await response.json();
   if(token!==generation.current)return;
   if(!response.ok){if(response.status<500){setPendingCommand(null);}throw Error(body.error||'Save is unconfirmed.');}
   if(!body.order?.history?.some((event:{operationId:string})=>event.operationId===command.operationId)&&!body.purchases?.some((p:BarPurchase)=>p.operationId===command.operationId)&&!(action==='GENERATE'&&body.order))throw Error('Canonical save confirmation is unavailable.');
   return confirm(body,'Saved and confirmed in House OS.',command);
  }catch(error){
   if(token!==generation.current)return;
   const message=error instanceof Error?error.message:'Save is unconfirmed.';
   try{const canonical=await read();if(canonical?.order?.history.some(event=>event.operationId===command.operationId)||canonical?.purchases?.some(p=>p.operationId===command.operationId)){return confirm(canonical!,'Saved and independently confirmed in House OS.',command);}}catch{/* Keep the same retry intent and all receipt inputs. */}
   setFailure(true);setNotice(`${message} Your entries remain here. Review saved state before retrying.`);
  }finally{saving.current=false;setBusy(false);}
 };
 const received=order?receivedQuantities(order):{},purchasable=order?.lines.filter(row=>row.purchaseQuantity!==null&&row.purchaseQuantity>0)||[];
 const subtotal=purchasable.filter(row=>row.purchaseAmount!==null).reduce((sum,row)=>sum+row.purchaseAmount!,0),completeCost=Boolean(purchasable.length&&order?.lines.every(row=>row.purchaseQuantity===0||row.purchaseQuantity!==null&&row.purchaseQuantity>0&&row.purchaseAmount!==null));
 const receiptFeedback=feedbackAction==='RECEIVE'&&Boolean(order);
 const saveFeedback=(notice||hasRetry)&&<div className={styles.saveFeedback} role="group" aria-label={receiptFeedback?'Delivery save feedback':'Order save feedback'}>{notice&&<p role={failure?'alert':'status'}>{notice}</p>}{hasRetry&&<button className="btn" disabled={busy} onClick={()=>void change(String(pendingCommand?.action),true)}>Retry same saved intent</button>}</div>;
 return <section ref={panel} id="weekly-order" className={`card ${styles.view}`} aria-label="Weekly replenishment order">
  <div className="cardhead"><h3 tabIndex={-1}>Weekly replenishment</h3><span>Sunday / Monday review → Tuesday delivery</span></div>
  {recovery.error&&<p role="alert">{recovery.error}</p>}
  <p>Generate the supplier order after Sunday service closes. Record delivery against the quantities saved for that Tuesday.</p>
  <div className="actions"><label>Tuesday delivery <input aria-label="Tuesday delivery" type="date" value={delivery} disabled={busy||hasRetry} onChange={event=>setDelivery(event.target.value)}/></label><button className="btn" disabled={busy} onClick={()=>void read().catch(error=>{setFailure(true);setNotice(error.message);})}>Reload saved list</button>{data?.permissions.manage&&!original&&<button className="btn primary" disabled={busy} onClick={()=>void change('GENERATE')}>Generate order</button>}</div>
  {!receiptFeedback&&saveFeedback}
  {data&&!data.permissions.manage&&<p>Read-only stock access. Order and receipt actions require existing stock-count permission.</p>}
  {data?.openOrders.length? <p>Outstanding supplier orders: {data.openOrders.map(row=><button className="btn" disabled={busy||hasRetry} key={row.id} onClick={()=>setDelivery(row.deliveryDate)}>{row.deliveryDate}</button>)}</p>:null}
  {linked&&data&&!original&&<p role="alert">No saved order for {delivery}. Reload the saved list to check.</p>}
  {reviewing&&!order&&<p role="alert">Current PAR order unavailable. Reload inventory and published targets before ordering. The original draft is preserved.</p>}
  {data?.index&&delivery===barDeliveryDate(barCalendarDate())&&(!original||order?.status==='DRAFT')&&
   <BarRecipeReview key={user.id+delivery+data.revision} order={order??null} items={items} thresholds={thresholds} index={data.index} current={sourceFreshness==='LIVE'&&!sourceTruncated} disabled={busy||hasRetry}
    save={data.permissions.manage&&!sourceTruncated?recipe=>void change('GENERATE',false,{recipe,expectedIndexRevision:data.indexRevision}):undefined}/>}
  {order&&<>
   <p tabIndex={-1} data-order-status><strong>{order.status.replaceAll('_',' ')}</strong> · {reviewing?'Current PAR quantities for':'Saved quantities for'} {order.deliveryDate}{pastDraft?' · Historical draft snapshot':''}</p>
   {order.automaticReview&&<p>Automatically prepared {stamp(order.automaticReview.preparedAt)} CDMX · Monday 7:00 AM schedule. This is a review list, not a placed supplier order.</p>}
   {reviewing?<p>Parrot stock at {stamp(order.sourceAsOf)} CDMX · Check counts and open deliveries. Marking placed records these exact PAR quantities.</p>:<BarMondaySales order={order}/>}
   <p>{completeCost?'Estimated purchase':'Known purchase-cost subtotal'}: {purchasable.some(row=>row.purchaseAmount!==null)?money(subtotal):'Unavailable'}. Excluded or uncosted lines remain explicit. This is not an accounting purchase total or COGS.</p>
   <BarSupplierOrder key={order.id+':'+data?.revision+':'+reviewKey} order={order} received={received} quantities={quantities} setQuantity={(id,value)=>setQuantities(current=>({...current,[id]:value}))} disabled={busy||hasRetry} canManage={Boolean(data?.permissions.manage)}/>
   {data?.permissions.manage&&order.status==='DRAFT'&&<div className="actions"><button className="btn primary" disabled={busy||hasRetry||pastDraft||!purchasable.length} onClick={()=>void change('ORDER')}>Mark this order as placed</button></div>}
   {data?.permissions.manage&&['ORDERED','PART_RECEIVED'].includes(order.status)&&<div className={styles.receiptForm}><h4>Receive this delivery</h4><button className="btn primary" disabled={busy||hasRetry||attachInvoice||Boolean(note.trim())||final||Object.values(quantities).some(value=>value!=='')} onClick={()=>void change('RECEIVE',false,{quantities:Object.fromEntries(purchasable.map(row=>[row.uuid,row.purchaseQuantity!-(received[row.uuid]||0)])),final:true})}>Mark full order delivered</button><p>Your order is already recorded as ordered. If nothing has arrived yet, leave this section blank.</p><p>For a partial delivery, enter the quantities received in the supplier table. Update inventory in Parrot separately.</p><p id="delivery-quantity-help">Enter the delivered quantities in the <a href="#delivery-quantities">Actual received now fields above</a>, then save. To close a final short delivery, select “Delivery is final” and explain the short balance in the note.</p><label><input type="checkbox" checked={attachInvoice} disabled={busy||hasRetry} onChange={e=>setAttachInvoice(e.target.checked)}/> Record actual invoice costs with this receipt</label>{attachInvoice&&<BarInvoiceFields lines={order.lines} quantities={quantities} disabled={busy||hasRetry} value={invoice} onChange={setInvoice} onMonthChange={setPurchaseMonth}/>}<label className={styles.deliveryNote}>Delivery note<textarea aria-label="Delivery note" maxLength={500} value={note} disabled={busy||hasRetry} onChange={event=>setNote(event.target.value)}/></label><label><input type="checkbox" checked={final} disabled={busy||hasRetry} onChange={event=>setFinal(event.target.checked)}/> Delivery is final; close any short balance with the note above.</label><div className="actions"><button className="btn primary" aria-describedby="delivery-quantity-help" disabled={busy||hasRetry} onClick={()=>void change('RECEIVE')}>Save actual delivery</button></div></div>}
   {receiptFeedback&&saveFeedback}
   <details><summary>Saved order history · {order.history.length} actions</summary>{order.history.map(event=><p key={event.operationId}>{event.type} · {stamp(event.at)} · {event.actor.actorName}{event.note?` · ${event.note}`:''}</p>)}</details>
  </>}
  {contextData?.permissions.manage&&items.length>0&&<BarStandalonePurchase key={propertyId+':'+user.id+':'+delivery} scope={propertyId+':'+user.id+':'+delivery} resetVersion={purchaseReset} lines={barOrderLines(items,thresholds,'STALE',emptyBarOrderIndex())} disabled={busy||hasRetry||!data} onMonthChange={setPurchaseMonth} onSave={async(q,invoice)=>Boolean(await change('PURCHASE',false,{quantities:q,invoice,expectedPurchaseRevision:data?.purchaseRevision,inventoryAsOf:sourceAsOf}))}/>}
  {data?.purchases&&<details><summary>Confirmed actual purchases · {data.purchaseMonth} · {data.purchases.length}</summary><p>Recorded invoices only · MXN · actual purchase date; unentered purchases remain unknown.</p>{data.purchases.map(p=><p key={p.id}><b>{p.purchaseDate} · {p.supplier.name||'Unassigned supplier'} · {money(p.amount)}</b> · {p.invoiceReference||'No invoice reference'} · {p.actor.actorName} · saved {stamp(p.recordedAt)}. {p.lines.map(l=>`${l.name}: ${l.quantity} ${l.unit}`).join('; ')}</p>)}</details>}
 </section>;
}
