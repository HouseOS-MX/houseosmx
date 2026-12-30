'use client';
import {useEffect,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {canReadPurchasingSales} from '@/domain/bar-alcohol-purchasing';
import type {EventStockResult} from '@/domain/event-stock';

type Item={id:string;title:string;date:string};
type Result=EventStockResult|{error:string};
const num=(n:number|null)=>n===null?'Check':n.toLocaleString('en-US',{maximumFractionDigits:2});
export default function EventStock({eventId}:{eventId?:string}){
 const {profile,verification}=useAccessSession();
 if(verification!=='AUTHENTICATED'||!profile||profile.frontDeskOnly||!hasPermission(profile,'EVENTS_VIEW')||!hasPermission(profile,'BAR_STOCK_VIEW')||!canReadPurchasingSales(profile))return null;
 return <Forecast eventId={eventId}/>;
}
function Forecast({eventId}:{eventId?:string}){
 const [chosen,select]=useState(eventId||''),[options,setOptions]=useState<Item[]>([]);
 const [data,setData]=useState<Result>(),[retry,reload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  setData(undefined);
  fetch('/api/events/stock'+(chosen?'?event='+encodeURIComponent(chosen):''),{cache:'no-store',signal:controller.signal})
   .then(async r=>{const v=await r.json();if(!r.ok||!Array.isArray(v.options))throw Error();
    if(controller.signal.aborted)return;
    if(!chosen)setOptions(v.options);
    else if(!eventId&&!v.options.length){select('');setOptions([]);return}
    else if(!eventId)setOptions(old=>old.map(item=>item.id===chosen?v.options[0]:item));
    setData(v.options.length?v:{error:'No upcoming published event.'});
   }).catch(()=>{if(!controller.signal.aborted)setData({error:'Stock check unavailable. Refresh to retry.'})});
  return ()=>controller.abort();
 },[chosen,retry,eventId]);
 const ready=data&&'target' in data?data:null;
 const heading=ready?.gaps?ready.gaps+' short':ready?.partial?'Partial · review stock':'Projected demand covered';
 return <section className="card" style={{gridColumn:'1 / -1'}} aria-label="Event stock check">
  <div className="cardhead"><h3>Bar stock for the night</h3><button type="button" className="btn" disabled={!data} onClick={()=>{reload(n=>n+1)}}>Refresh stock</button></div>
  {!eventId&&options.length>0&&<select style={{maxWidth:'100%'}} aria-label="Event in next 14 days" value={chosen||options[0].id} onChange={e=>{setData(undefined);select(e.target.value)}}>
    {options.map(e=><option key={e.id} value={e.id}>{e.date} · {e.title}</option>)}</select>}
  {!data?<p role="status">Checking sales and stock…</p>:'error' in data?<p role="status">{data.error}</p>:
  <><p role="status"><strong>{heading}</strong> · MXN {num(data.target)} target{data.partial&&data.gaps>0?' · Partial':''}{!data.current?' · Last reading only':''}</p>
   <details><summary>{data.lines.length} supplies · {data.unknown.length} unmapped sales lines</summary>
   <p className="policy">Estimated from {data.start} – {data.end} sales. Parrot stock as of {new Date(data.asOf).toLocaleString('en-US',{timeZone:'America/Mexico_City'})} CDMX. Recount before service. Open orders excluded.</p>
   {data.unknown.length>0&&<details><summary>Check missing recipes and pours</summary>
   <p>These drinks may use the same supplies. Add their ingredients before ordering.</p>
   {data.unknown.map((p,i)=><div key={i}>{p.name} · {p.servings} estimated</div>)}</details>}
   {data.lines.map((l,i)=><div key={i} style={{paddingBlock:8,borderBottom:'1px solid var(--line)'}}>
    <b>{l.name}</b> · {l.unit||'Check buying unit'}<br/>
    Need {num(l.needed)} · On hand {num(l.onHand)} · <b>{l.shortage===null?'Count or unit needed':l.shortage?'Short '+num(l.shortage):'Covered'}</b>
   </div>)}</details></>}
 </section>;
}
