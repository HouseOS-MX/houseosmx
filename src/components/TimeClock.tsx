'use client';
import {useEffect,useRef,useState} from 'react';
import {localClock} from '@/domain/time-clock';
import s from './TimeClock.module.css';

export default function TimeClock({logout}:{logout:()=>Promise<void>}){
 const [now,setNow]=useState(()=>new Date());
 const [code,setCode]=useState('');
 const [saving,setSaving]=useState(false);
 const [message,setMessage]=useState(''),[error,setError]=useState('');
 const busy=useRef(false);
 useEffect(()=>{
  const id=setInterval(()=>setNow(new Date()),10000);
  return ()=>clearInterval(id);
 },[]);
 useEffect(()=>{
  const timer=setTimeout(()=>{setCode('');setMessage('');setError('');},code?15000:5500);
  return ()=>clearTimeout(timer);
 },[code,message,error]);
 const enter=async()=>{
  if(busy.current||code.length!==2)return;
  busy.current=true;setSaving(true);setError('');setMessage('');
  try{
   const r=await fetch('/api/time-clock',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code}),signal:AbortSignal.timeout(20000)});
   const body=await r.json();
   if(!r.ok||!body.arrival||typeof body.duplicate!=='boolean')setError(body.error||'Clock-in unconfirmed. Enter your code again.');
   else setMessage((body.duplicate?'Already clocked in at ':'Clocked in at ')+body.arrival+' · Auto clock-out '+body.end);
  }catch{setError('Clock-in unconfirmed. Check the connection and enter your code again.');}
  finally{setCode('');busy.current=false;setSaving(false);}
 };
 const key=(value:string)=>{
  if(busy.current)return;
  if(value==='Enter'){void enter();return;}
  setMessage('');setError('');
  setCode(c=>value==='Clear'?'':value==='Backspace'?c.slice(0,-1):(c+value).slice(0,2));
 };
 useEffect(()=>{
  const onKey=(e:KeyboardEvent)=>{
   if(e.altKey||e.ctrlKey||e.metaKey||!/^([0-9]|Enter|Backspace|Escape)$/.test(e.key))return;
   if(e.key==='Enter'&&e.target instanceof HTMLButtonElement&&e.target.matches(':focus-visible'))return;
   e.preventDefault();if(!e.repeat)key(e.key==='Escape'?'Clear':e.key);
  };
  window.addEventListener('keydown',onKey);
  return ()=>window.removeEventListener('keydown',onKey);
 });
 const date=now.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:'America/Mexico_City'});
 return <main className={s.screen}>
  <header><span>HOUSE OS　/　APAPACHO</span><button onClick={()=>void logout()} disabled={saving}>Sign out</button></header>
  <div className={s.layout}>
   <section className={s.face}>
    <h1>Time Clock</h1>
    <div className={s.time}>{localClock(now).time}</div>
    <p>{date} · Mexico City</p>
   </section>
   <section className={s.pad} aria-label="Staff clock-in">
    <h2>Clock in</h2>
    <div className={s.prompt}>Enter your two-digit code <span aria-label={code.length+' digits entered'}>{code.length?'●':'○'} {code.length===2?'●':'○'}</span></div>
    <div className={s.keys}>
     {['1','2','3','4','5','6','7','8','9','Clear','0','Enter'].map(k=><button type="button" key={k} disabled={saving||(k==='Enter'&&code.length!==2)} onClick={()=>key(k)}>{k}</button>)}
    </div>
    <div className={s.feedback} role="status">{saving?'Saving…':error?<span>{error}</span>:message||'Your shift closes automatically at the scheduled end.'}</div>
   </section>
  </div>
 </main>;
}
