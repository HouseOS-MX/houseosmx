'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {staffDraftField,useStaffDraft} from '@/lib/use-staff-draft';
import {useAccessSession} from './AccessGate';
import {barCalendarDate,barDeliveryDate,barOrderLines,barLiveDraft,barDraftSourceKey,emptyBarOrderIndex,receivedQuantities,type BarOrder,type BarOrderIndex,type BarStockAlarm,type BarSupply} from '@/domain/bar-replenishment';
import type {PurchasingFact} from '@/domain/bar-alcohol-purchasing';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import type {BarPurchase} from '@/domain/bar-purchases';
import {BarSupplierOrder,BarMondaySales} from './BarSupplierOrder';
import {BarInvoiceFields,BarStandalonePurchase,emptyInvoice,type BarInvoiceInput} from './BarPurchaseForm';
import styles from './BarAlcoholDynamicCost.module.css';

type View={propertyId:string;deliveryDate:string;revision:number;index?:BarOrderIndex;indexRevision?:number;order:BarOrder|null;openOrders:Array<{id:string;deliveryDate:string}>;alarms:BarStockAlarm[];alarmAsOf:string|null;purchaseMonth?:string;purchaseRevision?:number;purchases?:BarPurchase[];purchaseFact?:PurchasingFact;currentPurchaseFact?:PurchasingFact;currentPurchaseState?:{purchaseMonth:string;purchaseRevision:number;purchases:BarPurchase[];purchaseFact:PurchasingFact};permissions:{read:boolean;manage:boolean}};
const money=(n:number|null)=>n===null?'Unavailable':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n);
const stamp=(date:string|null)=>date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(new Date(date)):'Unconfirmed';
export function BarReplenishmentPanel({propertyId='8335835769864192',sourceAsOf,sourceFreshness,sourceTruncated=false,standardRevision,liveDraft=false,items=[],thresholds=[],onPurchasesChange,purchaseRefresh=0}:{propertyId?:string;sourceAsOf?:string;sourceFreshness?:'LIVE'|'STALE';sourceTruncated?:boolean;standardRevision?:number;liveDraft?:boolean;items?:BarSupply[];thresholds?:BarInventoryThreshold[];onPurchasesChange?:(value:PurchasingFact|null)=>void;purchaseRefresh?:number}){
 const {user}=useAccessSession();
 const selection=useStaffDraft('bar-delivery-selection:'+propertyId+':'+user.id);
 const [delivery,setDelivery]=staffDraftField(selection,'date',barDeliveryDate(barCalendarDate()));
 const recovery=useStaffDraft('bar-delivery:'+propertyId+':'+user.id+':'+delivery);
 const [loaded,setLoaded]=useState<{userId:string;view:View}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failure,setFailure]=useState(false),[ack,setAck]=useState(false),[quantities,setQuantities]=staffDraftField<Record<string,string>>(recovery,'quantities',{}),[note,setNote]=staffDraftField(recovery,'note',''),[final,setFinal]=staffDraftField(recovery,'final',false);
 const [pendingCommand,setPendingCommand]=staffDraftField<Record<string,unknown>|null>(recovery,'pending',null);
 const hasRetry=Boolean(pendingCommand)&&!busy;
 const generation=useRef(0),saving=useRef(false),lastSource=useRef(JSON.stringify([sourceAsOf,standardRevision])),formContext=useRef('');
 const [purchaseMonth,setPurchaseMonth]=staffDraftField(recovery,'month',barCalendarDate().slice(0,7)),[invoice,setInvoice]=staffDraftField<BarInvoiceInput>(recovery,'invoice',emptyInvoice()),[attachInvoice,setAttachInvoice]=staffDraftField(recovery,'attach',false),[purchaseReset,setPurchaseReset]=useState(0);
 const [feedbackAction,setFeedbackAction]=useState('');
 const endpoint=`/api/bar/replenishment?propertyId=${encodeURIComponent(propertyId)}&deliveryDate=${encodeURIComponent(delivery)}&purchaseMonth=${purchaseMonth}`;
 const contextData=loaded?.userId===user.id&&loaded.view.propertyId===propertyId&&loaded.view.deliveryDate===delivery?loaded.view:null;
 const data=contextData&&(!contextData.purchaseMonth||contextData.purchaseMonth===purchaseMonth)?contextData:null;
 const upcomingDraft=Boolean(data?.order?.status==='DRAFT'&&delivery===barDeliveryDate(barCalendarDate()));
 const source=liveDraft&&upcomingDraft&&sourceAsOf&&Number.isFinite(Date.parse(sourceAsOf))&&sourceFreshness&&standardRevision!==undefined&&data?.index&&data.indexRevision!==undefined?{items,thresholds,asOf:sourceAsOf,freshness:sourceFreshness,truncated:sourceTruncated,standardRevision,index:data.index,indexRevision:data.indexRevision}:null;
 const reviewSource=source?barDraftSourceKey(source):undefined;
 const order=source&&data?.order?barLiveDraft(data.order,source):data?.order;
 const draftUnavailable=Boolean(liveDraft&&order?.status==='DRAFT'&&(!upcomingDraft||!source||!order.lines.length));
 useEffect(()=>{setAck(false);},[reviewSource,draftUnavailable]);
 useEffect(()=>{const fact=data?.currentPurchaseFact||data?.purchaseFact;if(fact?.period===barCalendarDate().slice(0,7))onPurchasesChange?.(fact);},[data?.purchaseFact,data?.currentPurchaseFact,onPurchasesChange]);
 const read=useCallback(async()=>{
  const token=++generation.current,response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(30000)}),body=await response.json();
  if(token!==generation.current)return null;
  if(!response.ok){if(response.status===401||response.status===403)setLoaded(null);throw Error(body.error||'Saved order is unavailable.');}
  setLoaded({userId:user.id,view:body});return body as View;
 },[endpoint,user.id]);
 useEffect(()=>{generation.current++;const context=JSON.stringify([user.id,propertyId,delivery]);if(formContext.current!==context){formContext.current=context;saving.current=false;setLoaded(null);setBusy(false);setNotice('');setFeedbackAction('');setAck(false);onPurchasesChange?.(null);}void read().catch(error=>{setNotice(error.message);setFailure(true);});return()=>{generation.current++;};},[read,user.id,propertyId,delivery,onPurchasesChange]);
 useEffect(()=>{const key=JSON.stringify([sourceAsOf,standardRevision]);if(lastSource.current===key)return;lastSource.current=key;if(!saving.current)void read().catch(error=>{setNotice(error.message);setFailure(true);});},[sourceAsOf,standardRevision,read]);
 useEffect(()=>{if(purchaseRefresh&&!saving.current)void read().catch(error=>{setNotice(error.message);setFailure(true);});},[purchaseRefresh,read]);
 const confirm=(view:View,message:string,command:Record<string,unknown>)=>{const actual=view.purchases?.find(p=>p.operationId===command.operationId),currentMonth=barCalendarDate().slice(0,7);if(view.purchaseMonth!==currentMonth&&view.currentPurchaseState?.purchaseMonth===currentMonth)view={...view,...view.currentPurchaseState};if(actual)message+=` Actual invoice ${actual.purchaseDate} · ${money(actual.amount)} recorded in ${actual.purchaseDate.slice(0,7)}.`;if(command.action==='PURCHASE')setPurchaseReset(n=>n+1);if(view.purchaseMonth)setPurchaseMonth(view.purchaseMonth);setLoaded({userId:user.id,view});setPendingCommand(null);if(command.action==='RECEIVE'){recovery.forget(['quantities','note','final','invoice','attach']);}setAck(false);setFailure(false);setNotice(message);return true;};
 const change=async(action:string,retry=false,extra:Record<string,unknown>={})=>{
  if(saving.current||(!retry&&pendingCommand)||!data?.permissions.manage||action==='ORDER'&&draftUnavailable)return;
  const command=retry?pendingCommand:{action,operationId:crypto.randomUUID(),expectedRevision:data.revision,deliveryDate:delivery,...(action==='GENERATE'&&data.order?{refresh:true}:{}),...(action==='ORDER'?{acknowledgeEstimate:ack,...(reviewSource?{reviewSource}:{})}:{}),...(action==='RECEIVE'?{quantities:Object.fromEntries(Object.entries(quantities).filter(([,n])=>n!=='').map(([id,n])=>[id,Number(n)])),note,final,...(attachInvoice?{invoice,expectedPurchaseRevision:data.purchaseRevision}:{} )}:{}),...extra};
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
 return <section id="weekly-order" className={`card ${styles.view}`} aria-label="Weekly replenishment order">
  <div className="cardhead"><h3>Weekly replenishment</h3><span>Sunday / Monday review → Tuesday delivery</span></div>
  {recovery.error&&<p role="alert">{recovery.error}</p>}
  <p>PAR is the desired replenished stock after Tuesday delivery. Generate a saved review list; this does not contact suppliers, authorize payment or change Parrot stock.</p>
  <div className="actions"><label>Tuesday delivery <input aria-label="Tuesday delivery" type="date" value={delivery} disabled={busy||hasRetry} onChange={event=>setDelivery(event.target.value)}/></label><button className="btn" disabled={busy} onClick={()=>void read().catch(error=>{setFailure(true);setNotice(error.message);})}>Reload saved list</button>{data?.permissions.manage&&!order&&<button className="btn primary" disabled={busy} onClick={()=>void change('GENERATE')}>Generate order</button>}</div>
  {!receiptFeedback&&saveFeedback}
  {data&&!data.permissions.manage&&<p>Read-only stock access. Order and receipt actions require existing stock-count permission.</p>}
  {data?.openOrders.length? <p>Outstanding supplier orders: {data.openOrders.map(row=><button className="btn" disabled={busy||hasRetry} key={row.id} onClick={()=>setDelivery(row.deliveryDate)}>{row.deliveryDate}</button>)}</p>:null}
  {order&&<>
   <p><strong>{order.status.replaceAll('_',' ')}</strong> · Source {order.sourceFreshness==='LIVE'?(source?'current saved inventory':'confirmed when generated'):'LAST CONFIRMED estimate'} · {stamp(order.sourceAsOf)} CDMX · MIN/PAR revision {order.standardRevision}. {order.calculationBasis==='PARROT_STOCK_TO_PAR'?'Parrot stock is authoritative; review supplier availability and the separately recorded orders before placing.':'Physical count and supplier availability must be checked before ordering.'}</p>
   <p className="policy">{order.status==='DRAFT'?(liveDraft?(upcomingDraft?(order.calculationBasis==='PARROT_STOCK_TO_PAR'?'Current Parrot stock to full PAR gap, rounded up to whole buying units. Older recorded orders are shown separately, not credited as stock; their delivery status is unverified.':'Draft updates automatically from the same saved stock and MIN/PAR shown above. Confirmed outstanding orders are deducted; whole boxes or bottles are rounded up. Confirming an order freezes the reviewed quantities and prices.'):'Historical draft snapshot: its original dated review is retained. Use the upcoming Tuesday list for a current order.'):'Saved draft snapshot: later unit and price confirmations apply when an authorized manager uses Refresh draft estimate. Refresh retains the previous review and does not place an order.'):'Original placed-order snapshot: its units, prices and history are retained. Later confirmations apply to new drafts and do not rewrite this order.'}</p>
   {draftUnavailable&&upcomingDraft&&<p role="alert">Current draft estimate unavailable: waiting for saved stock, MIN/PAR and outstanding-order data. The dated snapshot below is retained; export and confirmation are unavailable until the current estimate can be checked.</p>}
   {data?.permissions.manage&&order.status==='DRAFT'&&!liveDraft&&<button className="btn" disabled={busy||hasRetry} onClick={()=>void change('GENERATE')}>Refresh draft estimate</button>}
   {order.automaticReview&&<p>Automatically prepared {stamp(order.automaticReview.preparedAt)} CDMX · Monday 7:00 AM schedule. This is a review list, not a placed supplier order.</p>}
   <BarMondaySales order={order}/>
   <p>{completeCost?'Estimated purchase':'Known purchase-cost subtotal'}: {purchasable.some(row=>row.purchaseAmount!==null)?money(subtotal):'Unavailable'}. Excluded or uncosted lines remain explicit. This is not an accounting purchase total or COGS.</p>
   <BarSupplierOrder key={order.status==='DRAFT'?`${order.id}:${reviewSource||order.sourceAsOf}`:order.id} order={order} received={received} quantities={quantities} setQuantity={(id,value)=>setQuantities(current=>({...current,[id]:value}))} disabled={busy||hasRetry} exportDisabled={draftUnavailable&&upcomingDraft} canManage={Boolean(data?.permissions.manage)}/>
   {data?.permissions.manage&&order.status==='DRAFT'&&<div className="actions"><label><input type="checkbox" checked={ack} disabled={busy||hasRetry||draftUnavailable} onChange={event=>setAck(event.target.checked)}/> I reviewed the dated estimate, units and exclusions, and already placed these ready lines with the supplier.</label><button className="btn primary" disabled={busy||hasRetry||draftUnavailable||!ack||!purchasable.length} onClick={()=>void change('ORDER')}>Confirm already ordered</button></div>}
   {data?.permissions.manage&&['ORDERED','PART_RECEIVED'].includes(order.status)&&<div className={styles.receiptForm}><h4>Record delivery — only after it arrives</h4><p>Your order is already recorded as ordered. If nothing has arrived yet, leave this section blank.</p><p>Record only the delivery actually received. This log does not update Parrot; reconcile received supplies there or through a verified physical count before another order.</p><p id="delivery-quantity-help">Enter the delivered quantities in the <a href="#delivery-quantities">Actual received now fields above</a>, then save. To close a final short delivery, select “Delivery is final” and explain the short balance in the note.</p><label><input type="checkbox" checked={attachInvoice} disabled={busy||hasRetry} onChange={e=>setAttachInvoice(e.target.checked)}/> Record actual invoice costs with this receipt</label>{attachInvoice&&<BarInvoiceFields lines={order.lines} quantities={quantities} disabled={busy||hasRetry} value={invoice} onChange={setInvoice} onMonthChange={setPurchaseMonth}/>}<label className={styles.deliveryNote}>Delivery note<textarea aria-label="Delivery note" maxLength={500} value={note} disabled={busy||hasRetry} onChange={event=>setNote(event.target.value)}/></label><label><input type="checkbox" checked={final} disabled={busy||hasRetry} onChange={event=>setFinal(event.target.checked)}/> Delivery is final; close any short balance with the note above.</label><div className="actions"><button className="btn primary" aria-describedby="delivery-quantity-help" disabled={busy||hasRetry} onClick={()=>void change('RECEIVE')}>Save actual delivery</button></div></div>}
   {receiptFeedback&&saveFeedback}
   <details><summary>Saved order history · {order.history.length} actions</summary>{order.history.map(event=><p key={event.operationId}>{event.type} · {stamp(event.at)} · {event.actor.actorName}{event.note?` · ${event.note}`:''}</p>)}</details>
  </>}
  {contextData?.permissions.manage&&items.length>0&&<BarStandalonePurchase key={propertyId+':'+user.id+':'+delivery} scope={propertyId+':'+user.id+':'+delivery} resetVersion={purchaseReset} lines={barOrderLines(items,thresholds,'STALE',emptyBarOrderIndex())} disabled={busy||hasRetry||!data} onMonthChange={setPurchaseMonth} onSave={async(q,invoice)=>Boolean(await change('PURCHASE',false,{quantities:q,invoice,expectedPurchaseRevision:data?.purchaseRevision,inventoryAsOf:sourceAsOf}))}/>}
  {data?.purchases&&<details><summary>Confirmed actual purchases · {data.purchaseMonth} · {data.purchases.length}</summary><p>Recorded invoices only · MXN · actual purchase date; unentered purchases remain unknown.</p>{data.purchases.map(p=><p key={p.id}><b>{p.purchaseDate} · {p.supplier.name||'Unassigned supplier'} · {money(p.amount)}</b> · {p.invoiceReference||'No invoice reference'} · {p.actor.actorName} · saved {stamp(p.recordedAt)}. {p.lines.map(l=>`${l.name}: ${l.quantity} ${l.unit}`).join('; ')}</p>)}</details>}
 </section>;
}
