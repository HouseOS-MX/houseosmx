'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {hasPermission} from '@/config/access/permissions';
import {useAccessSession} from './AccessGate';
import './event-lead-alerts.css';

type Cue={href:string;title:string;due:string;status:'Overdue'|'Due now'|'Due soon';blocked:boolean};
type Watch={userId:string;incomplete:boolean;cues:Cue[]};
const keyOf=(cue:Cue)=>JSON.stringify([cue.href,cue.due,cue.status,cue.blocked]);

export function EventLeadAlerts(){
 const {profile,user,verification}=useAccessSession(),path=usePathname();
 const id=verification==='AUTHENTICATED'&&profile&&!profile.frontDeskOnly&&hasPermission(profile,'EVENTS_VIEW')&&
  user.role!=='Volunteer'&&!path?.startsWith('/tv')?user.id:null;
 const [watch,setWatch]=useState<Watch>();
 const [mute,setMute]=useState<{userId:string;until:number;keys:Set<string>}>();
 useEffect(()=>{
  setWatch(undefined);setMute(undefined);
  if(!id)return;
  const userId=id;
  let active=true,reading=false,again=false;
  const abort=new AbortController();
  async function check(){
   if(document.hidden)return;
   if(reading){again=true;return;}
   reading=true;
   try{
    const response=await fetch('/api/events/watch',{cache:'no-store',signal:abort.signal});
    if(!response.ok)throw Error();
    const data:Watch=await response.json();
    if(data.userId!==userId||!Array.isArray(data.cues))throw Error();
    if(active)setWatch(data);
   }catch{
    if(active)setWatch({userId,cues:[],incomplete:true});
   }finally{
    reading=false;
    if(active&&again){again=false;void check();}
   }
  }
  const first=setTimeout(check,2500),timer=setInterval(check,60000);
  document.addEventListener('visibilitychange',check);
  window.addEventListener('event-work-saved',check);
  return ()=>{
   active=false;abort.abort();clearTimeout(first);clearInterval(timer);
   document.removeEventListener('visibilitychange',check);
   window.removeEventListener('event-work-saved',check);
  };
 },[id]);
 if(!id||!watch||watch.userId!==id)return null;
 const muted=mute?.userId===id&&mute.until>Date.now()?mute.keys:null;
 const cues=watch.cues.filter(c=>!muted?.has(keyOf(c)));
 const unavailable=watch.incomplete&&!muted?.has('unconfirmed');
 if(!cues.length&&!unavailable)return null;
 const urgent=cues.some(c=>c.status!=='Due soon'||c.blocked);
 function later(){
  setMute({userId:watch!.userId,keys:new Set([...watch!.cues.map(keyOf),'unconfirmed']),until:Date.now()+300000});
 }
 return <>
  {cues.length>0&&<div aria-hidden="true" className="lead-watch-signal" key={JSON.stringify(cues.map(keyOf))}/>}
  <aside aria-label="Event Lead reminders" className={'lead-watch'+(urgent?' urgent':'')}>
  <header><strong role="status">Event Lead · {cues.length?cues.length+' pending':'Check tasks'}</strong>
   <button type="button" onClick={later}>Snooze 5 min</button></header>
  {unavailable&&<p>Some reminders are unavailable. <a href="/operations/events">Check Event Command</a></p>}
  {cues.map(c=><a key={c.href} href={c.href} onClick={e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    later();
    if(c.href.split('#')[0]===path){
     e.preventDefault();
     window.dispatchEvent(new CustomEvent('event-work-focus',{detail:c.href.split('#')[1]}));
    }
   }}><b>{c.status} · {c.due.slice(11)} CDMX{c.blocked?' · Blocked':''}</b>{c.title}</a>)}
  </aside>
 </>;
}
