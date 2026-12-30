'use client';
import {useEffect,useRef,useState} from 'react';
import {localClock} from '@/domain/time-clock';
import {withRequestDeadline} from '@/lib/request-deadline';
import s from './TimeClock.module.css';

// The server requires a UUID v4. Some iPads expose Web Crypto without randomUUID.
function punchId(){
 const api=globalThis.crypto;
 if(typeof api?.randomUUID==='function')return api.randomUUID();
 if(typeof api?.getRandomValues!=='function')return;
 const bytes=api.getRandomValues(new Uint8Array(16));
 bytes[6]=(bytes[6]&0x0f)|0x40;
 bytes[8]=(bytes[8]&0x3f)|0x80;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

export default function TimeClock({logout}:{logout:()=>Promise<void>}){
 const [now,setNow]=useState(()=>new Date());
 const [code,setCode]=useState('');
 const [saving,setSaving]=useState(false);
 const [message,setMessage]=useState(''),[error,setError]=useState('');
 const busy=useRef(false);
 const [choice,setChoice]=useState<{inStart:string;outEnd:string;alreadyOut?:string;requestId:string}>();
 useEffect(()=>{
  const id=setInterval(()=>setNow(new Date()),10000);
  return ()=>clearInterval(id);
 },[]);
 useEffect(()=>{
  if(saving)return;
  const timer=setTimeout(()=>{setCode('');setMessage('');setError('');setChoice(undefined);},code?15000:5500);
  return ()=>clearTimeout(timer);
 },[code,message,error,choice,saving]);
 const clear=()=>{setCode('');setChoice(undefined);setError('');setMessage('')};
 const enter=async(direction?:'in'|'out')=>{
  if(busy.current||code.length!==2||!!choice!==!!direction)return;
  busy.current=true;setSaving(true);setError('');setMessage('');
  let choosing=false;
  try{
   // Retry a lost receipt with the same ID. Never turn a retry into a new punch.
   const requestId=choice?.requestId??punchId();
   if(!requestId||typeof AbortController==='undefined'){
    setError('Punch not sent. Please use an updated browser or ask a manager.');
    return;
   }
   const payload=JSON.stringify({code,requestId,mode:'punch',direction});
   const send=()=>withRequestDeadline(12_000,async signal=>{
    const r=await fetch('/api/time-clock',{method:'POST',headers:{'Content-Type':'application/json'},body:payload,signal});
    return {r,body:await r.json()};
   });
   const {r,body}=await send().catch(()=>send());
   const isTime=(v:unknown)=>typeof v==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
   if(r.status===409&&isTime(body.choice?.inStart)&&isTime(body.choice?.outEnd)){
    if(body.choice.alreadyOut!==undefined&&!isTime(body.choice.alreadyOut))throw Error();
    choosing=true;
    setChoice({requestId,inStart:body.choice.inStart,outEnd:body.choice.outEnd,alreadyOut:body.choice.alreadyOut});
   }else if(!r.ok)setError(r.status>=500?'Punch unconfirmed. Ask a manager to check Attendance.':body.error||'Punch unconfirmed. Ask a manager to check Attendance.');
   else{
    const out=body.action==='out',time=out?body.departure:body.arrival;
    if((!out&&body.action!=='in')||!isTime(time)||typeof body.duplicate!=='boolean')throw Error();
    const wait=body.duplicate&&Number.isInteger(body.waitSeconds)&&body.waitSeconds>0&&body.waitSeconds<=60
     ?' · Wait '+body.waitSeconds+'s before another punch.':'';
    setMessage((body.duplicate?'Already clocked ':'Clocked ')+(out?'out':'in')+' at '+time+wait);
   }
  }catch{setError('Punch unconfirmed. Ask a manager to check Attendance before trying again.');}
  finally{if(!choosing){setCode('');setChoice(undefined)}busy.current=false;setSaving(false);}
 };
 const key=(value:string)=>{
  if(busy.current)return;
  if(choice){if(value==='Clear'||value==='Backspace')clear();return;}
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
   <section className={s.pad} aria-label="Staff time clock">
    <h2>{choice?.alreadyOut?'Already clocked out at '+choice.alreadyOut:choice?'Which shift?':'Clock in or out'}</h2>
    {choice?<div className={s.choice}>
     {!choice.alreadyOut&&<button disabled={saving} onClick={()=>void enter('out')}>Clock out · shift ending {choice.outEnd}</button>}
     <button disabled={saving} onClick={()=>void enter('in')}>Clock in · shift starting {choice.inStart}</button>
     <button disabled={saving} onClick={clear}>Cancel</button>
    </div>:<>
    <div className={s.prompt}>Enter your two-digit code <span aria-label={code.length+' digits entered'}>{code.length?'●':'○'} {code.length===2?'●':'○'}</span></div>
    <div className={s.keys}>
     {['1','2','3','4','5','6','7','8','9','Clear','0','Enter'].map(k=><button type="button" key={k} disabled={saving||(k==='Enter'&&code.length!==2)} onClick={()=>key(k)}>{k}</button>)}
    </div>
    </>}
    <div className={s.feedback} role="status">{saving?'Saving…':error?<span>{error}</span>:message||(choice?.alreadyOut?'Starting your next shift?':choice?'Select the shift you’re leaving or starting.':'Use the same code when you arrive and when you leave.')}</div>
   </section>
  </div>
 </main>;
}
