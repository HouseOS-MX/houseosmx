'use client';

import {useRef,useState} from 'react';
import Link from 'next/link';
import {useAccessSession} from '@/components/AccessGate';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import './drink-counter.css';

export default function DrinkCounterPage(){
 const {profile,logout}=useAccessSession();
 const exitHref=['/operations/bar','/tools/schedule','/tools/training'].find(href=>canAccessProductionPath(profile,href));
 return <div className="drink-counter-page"><div className="drink-counter-controls">{exitHref?<Link href={exitHref} prefetch={false} className="drink-counter-exit">← Exit Counter</Link>:<button type="button" className="drink-counter-exit" onClick={()=>void logout()}>← Exit Counter</button>}<TVButton/></div><iframe title="World at the Bar / Drink Counter" src="/api/bar/drink-counter/document" className="drink-counter-frame"/></div>;
}

function TVButton(){
 const ref=useRef<HTMLDialogElement>(null);
 const [host,setHost]=useState('');
 const [info,setInfo]=useState<{connected:boolean;code?:string}>();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function run(action:string){
  setBusy(true);setError('');
  try{
   const r=await fetch('/api/bar/display',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action})});
   const data=await r.json();
   if(!r.ok||!data.ok)throw Error();
   setInfo(data);
  }catch{setInfo(undefined);setError('Could not confirm TV status. Check the connection and try again.');}
  finally{setBusy(false);}
 }
 return <div style={{marginLeft:'auto'}}>
  <button type="button" className="drink-counter-exit" aria-haspopup="dialog" aria-label="TV display" style={{minWidth:44,justifyContent:'center'}} onClick={()=>{setHost(window.location.host);ref.current?.showModal();void run('status');}}>TV</button>
  <dialog ref={ref} aria-label="Pair TV" className="counter-tv-panel" onClose={()=>setInfo(undefined)}>
   <div className="eyebrow">Apapacho · Drink Counter</div>
   <h2>TV display</h2>
   <p>Open <b>{host}/tv</b> in the TV browser. Enter the one-time code there. No staff sign-in needed.</p>
   <div aria-live="polite">
    {busy?'Checking…':error|| (info?.code?<><strong className="tv-code">{info.code}</strong>Valid for 5 minutes. {info.connected?'Pairing a new TV replaces the current one.':''}</>:info?.connected?'TV linked · Read only':'No TV linked')}
   </div>
   <div className="tv-actions">
    {!error&&<button className="btn primary" disabled={busy} onClick={()=>void run('issue')}>{info?.code?'New code':info?.connected?'Replace TV':'Get TV code'}</button>}
    {info?.connected&&<button className="btn" disabled={busy} onClick={()=>void run('disconnect')}>Disconnect TV</button>}
    {(error||info?.code)&&<button className="btn" disabled={busy} onClick={()=>void run('status')}>Check status</button>}
    <button className="btn" onClick={()=>ref.current?.close()}>Close</button>
   </div>
  </dialog>
 </div>;
}
