'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {barCalendarDate,barDeliveryDate,receivedQuantities,type BarOrder,type BarStockAlarm} from '@/domain/bar-replenishment';
import styles from './BarAlcoholDynamicCost.module.css';

type View={propertyId:string;deliveryDate:string;revision:number;order:BarOrder|null;openOrders:Array<{id:string;deliveryDate:string}>;alarms:BarStockAlarm[];alarmAsOf:string|null;permissions:{read:boolean;manage:boolean}};
const money=(n:number|null)=>n===null?'Unavailable':new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(n);
const stamp=(date:string|null)=>date&&Number.isFinite(Date.parse(date))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',dateStyle:'medium',timeStyle:'short'}).format(new Date(date)):'Unconfirmed';
export function BarReplenishmentPanel({propertyId='8335835769864192',sourceAsOf}:{propertyId?:string;sourceAsOf?:string}){
 const {user}=useAccessSession();
 const [delivery,setDelivery]=useState(()=>barDeliveryDate(barCalendarDate())),[loaded,setLoaded]=useState<{userId:string;view:View}|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[failure,setFailure]=useState(false),[ack,setAck]=useState(false),[quantities,setQuantities]=useState<Record<string,string>>({}),[note,setNote]=useState(''),[final,setFinal]=useState(false),[hasRetry,setHasRetry]=useState(false);
 const pending=useRef<Record<string,unknown>|null>(null),generation=useRef(0),saving=useRef(false),lastSource=useRef(sourceAsOf);
 const endpoint=`/api/bar/replenishment?propertyId=${encodeURIComponent(propertyId)}&deliveryDate=${encodeURIComponent(delivery)}`;
 const data=loaded?.userId===user.id&&loaded.view.propertyId===propertyId&&loaded.view.deliveryDate===delivery?loaded.view:null;
 const read=useCallback(async()=>{
  const token=++generation.current,response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(30000)}),body=await response.json();
  if(token!==generation.current)return null;
  if(!response.ok){if(response.status===401||response.status===403)setLoaded(null);throw Error(body.error||'Saved order is unavailable.');}
  setLoaded({userId:user.id,view:body});return body as View;
 },[endpoint,user.id]);
 useEffect(()=>{generation.current++;pending.current=null;saving.current=false;setLoaded(null);setBusy(false);setHasRetry(false);setNotice('');setAck(false);setQuantities({});setNote('');setFinal(false);void read().catch(error=>{setNotice(error.message);setFailure(true);});return()=>{generation.current++;};},[read]);
 useEffect(()=>{if(lastSource.current===sourceAsOf)return;lastSource.current=sourceAsOf;if(!saving.current)void read().catch(error=>{setNotice(error.message);setFailure(true);});},[sourceAsOf,read]);
 const confirm=(view:View,message:string)=>{setLoaded({userId:user.id,view});pending.current=null;setHasRetry(false);setQuantities({});setNote('');setFinal(false);setAck(false);setFailure(false);setNotice(message);};
 const change=async(action:string,retry=false)=>{
  if(saving.current||!data?.permissions.manage)return;
  const command=retry?pending.current:{action,operationId:crypto.randomUUID(),expectedRevision:data.revision,deliveryDate:delivery,...(action==='GENERATE'&&data.order?{refresh:true}:{}),...(action==='ORDER'?{acknowledgeEstimate:ack}:{}),...(action==='RECEIVE'?{quantities:Object.fromEntries(Object.entries(quantities).filter(([,n])=>n!=='').map(([id,n])=>[id,Number(n)])),note,final}:{})};
  if(!command)return;pending.current=command;setHasRetry(false);saving.current=true;generation.current++;const token=generation.current;setBusy(true);setFailure(false);setNotice('Saving to House OS…');
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(30000)}),body=await response.json();
   if(token!==generation.current)return;
   if(!response.ok){if(response.status<500){pending.current=null;setHasRetry(false);}throw Error(body.error||'Save is unconfirmed.');}
   if(!body.order?.history?.some((event:{operationId:string})=>event.operationId===command.operationId)&&!(action==='GENERATE'&&body.order))throw Error('Canonical save confirmation is unavailable.');
   confirm(body,'Saved and confirmed in House OS.');
  }catch(error){
   if(token!==generation.current)return;
   const message=error instanceof Error?error.message:'Save is unconfirmed.';
   try{const canonical=await read();if(canonical?.order?.history.some(event=>event.operationId===command.operationId)){confirm(canonical,'Saved and independently confirmed in House OS.');return;}}catch{/* Keep the same retry intent and all receipt inputs. */}
   setFailure(true);setHasRetry(pending.current!==null);setNotice(`${message} Your entries remain here. Review saved state before retrying.`);
  }finally{saving.current=false;setBusy(false);}
 };
 const order=data?.order,received=order?receivedQuantities(order):{},purchasable=order?.lines.filter(row=>row.purchaseQuantity!==null&&row.purchaseQuantity>0)||[];
 const subtotal=purchasable.filter(row=>row.purchaseAmount!==null).reduce((sum,row)=>sum+row.purchaseAmount!,0),completeCost=Boolean(purchasable.length&&purchasable.every(row=>row.purchaseAmount!==null));
 return <section id="weekly-order" className={`card ${styles.view}`} aria-label="Weekly replenishment order">
  <div className="cardhead"><h3>Weekly replenishment</h3><span>Sunday / Monday review → Tuesday delivery</span></div>
  <p>PAR is the desired replenished stock after Tuesday delivery. Generate a saved review list; this does not contact suppliers, authorize payment or change Parrot stock.</p>
  <div className="actions"><label>Tuesday delivery <input aria-label="Tuesday delivery" type="date" value={delivery} disabled={busy||hasRetry} onChange={event=>setDelivery(event.target.value)}/></label><button className="btn" disabled={busy} onClick={()=>void read().catch(error=>{setFailure(true);setNotice(error.message);})}>Reload saved list</button>{data?.permissions.manage&&!order&&<button className="btn primary" disabled={busy} onClick={()=>void change('GENERATE')}>Generate order</button>}</div>
  {notice&&<p role={failure?'alert':'status'}>{notice}</p>}{hasRetry&&<button className="btn" disabled={busy} onClick={()=>void change(String(pending.current?.action),true)}>Retry same saved intent</button>}
  {data&&!data.permissions.manage&&<p>Read-only stock access. Order and receipt actions require existing stock-count permission.</p>}
  {data?.openOrders.length? <p>Outstanding supplier orders: {data.openOrders.map(row=><button className="btn" disabled={busy||hasRetry} key={row.id} onClick={()=>setDelivery(row.deliveryDate)}>{row.deliveryDate}</button>)}</p>:null}
  {order&&<>
   <p><strong>{order.status.replaceAll('_',' ')}</strong> · Source {order.sourceFreshness==='LIVE'?'confirmed when generated':'LAST CONFIRMED estimate'} · {stamp(order.sourceAsOf)} CDMX. Physical count and supplier availability must be checked before ordering.</p>
   {data?.permissions.manage&&order.status==='DRAFT'&&<button className="btn" disabled={busy||hasRetry} onClick={()=>void change('GENERATE')}>Refresh draft estimate</button>}
   <p>{order.sales.startDate}–{order.sales.endDate}: {order.sales.units??'Unknown'} confirmed POS item units · {order.sales.confirmedDays}/{order.sales.requiredDays} closed days · source {stamp(order.sales.asOf)}. {order.sales.warning}</p>
   <p>{completeCost?'Estimated purchase':'Known purchase-cost subtotal'}: {purchasable.some(row=>row.purchaseAmount!==null)?money(subtotal):'Unavailable'}. Excluded or uncosted lines remain explicit. This is not an accounting purchase total or COGS.</p>
   <div className={styles.scroll}><table><thead><tr><th>Supply</th><th>Stock / PAR</th><th>Outstanding</th><th>Buy presentations</th><th>Cost / estimate</th>{['ORDERED','PART_RECEIVED'].includes(order.status)&&<th>Actual received now</th>}</tr></thead><tbody>{order.lines.map(row=><tr key={row.uuid}><td>{row.name}<small>{[...row.warnings,row.reason,row.purchaseWarning].filter(Boolean).join(' · ')}</small></td><td>{row.reason==='Usable current stock unconfirmed'?'Unknown':row.current} / {row.par??'Unknown'}<small>{row.unit||'Unit unconfirmed'}</small></td><td>{row.outstanding}</td><td>{row.purchaseQuantity??'Unconfirmed'}{order.status!=='DRAFT'&&row.purchaseQuantity!==null&&<small>{received[row.uuid]||0} received{order.status==='SHORT_DELIVERY'?` · ${row.purchaseQuantity-(received[row.uuid]||0)} short`:""}</small>}<small>{row.purchaseUnit||`Known PAR gap: ${row.quantity??'Unknown'} presentations`}</small></td><td>{money(row.unitCost)} / {money(row.purchaseAmount)}</td>{['ORDERED','PART_RECEIVED'].includes(order.status)&&<td>{row.purchaseQuantity!==null&&row.purchaseQuantity>0?<><label>{row.purchaseQuantity-(received[row.uuid]||0)} outstanding<input aria-label={`${row.name} received now`} type="number" min="0" step="1" max={row.purchaseQuantity-(received[row.uuid]||0)} disabled={busy||hasRetry||!data?.permissions.manage} value={quantities[row.uuid]||''} onChange={event=>setQuantities(current=>({...current,[row.uuid]:event.target.value}))}/></label><small>{received[row.uuid]||0} already received</small></>:'Not ordered'}</td>}</tr>)}</tbody></table></div>
   {data?.permissions.manage&&order.status==='DRAFT'&&<div className="actions"><label><input type="checkbox" checked={ack} disabled={busy||hasRetry} onChange={event=>setAck(event.target.checked)}/> I reviewed the dated estimate, units and exclusions, and already placed these ready lines with the supplier.</label><button className="btn primary" disabled={busy||hasRetry||!ack||!purchasable.length} onClick={()=>void change('ORDER')}>Confirm already ordered</button></div>}
   {data?.permissions.manage&&['ORDERED','PART_RECEIVED'].includes(order.status)&&<div><p>Record only the delivery actually received. This log does not update Parrot; reconcile received supplies there or through a verified physical count before another order.</p><label>Delivery note<textarea aria-label="Delivery note" maxLength={500} value={note} disabled={busy||hasRetry} onChange={event=>setNote(event.target.value)}/></label><label><input type="checkbox" checked={final} disabled={busy||hasRetry} onChange={event=>setFinal(event.target.checked)}/> Delivery is final; close any short balance with the note above.</label><div className="actions"><button className="btn primary" disabled={busy||hasRetry} onClick={()=>void change('RECEIVE')}>Save actual delivery</button></div></div>}
   <details><summary>Saved order history · {order.history.length} actions</summary>{order.history.map(event=><p key={event.operationId}>{event.type} · {stamp(event.at)} · {event.actor.actorName}{event.note?` · ${event.note}`:''}</p>)}</details>
  </>}
 </section>;
}
