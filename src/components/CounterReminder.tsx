'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {hasPermission} from '@/config/access/permissions';
import {useAccessSession} from './AccessGate';

type Cue={through:number;paid?:number;entries?:number;escalated:boolean;key:string;userId:string};
export function CounterReminder(){
 const {profile,user,verification}=useAccessSession(),path=usePathname();
 const [cue,setCue]=useState<Cue|null>(null);
 const id=verification==='AUTHENTICATED'&&profile&&
  (['BAR_GAME_VIEW','BAR_VIEW','HOUSE_MANAGER_DAILY','BAR_TEAM_MANAGE','OPERATIONS_VIEW'] as const)
   .some(p=>hasPermission(profile,p))?user?.id:null;
 useEffect(()=>{
  setCue(null);
  if(!id)return;
  let active=true,inFlight=false,last=0;
  const controller=new AbortController();
  async function check(){
   if(inFlight||document.hidden||Date.now()-last<60000)return;
   last=Date.now();inFlight=true;
   try{
    const r=await fetch('/api/bar/counter-watch',{cache:'no-store',signal:controller.signal});
    if(r.status!==200)throw Error();
    const data=await r.json();
    if(!active)return;
    const key='counter-reminder:'+id+':'+(data.escalated?'lead':'team');
    let snoozed=false;
    try{snoozed=Number(localStorage.getItem(key))>Date.now();}catch{}
    setCue(!snoozed&&Number.isFinite(data.through)?{...data,key,userId:id}:null);
   }catch{if(active)setCue(null);}
   finally{inFlight=false;}
  }
  const first=setTimeout(check,7000),timer=setInterval(check,120000);
  document.addEventListener('visibilitychange',check);
  return ()=>{active=false;controller.abort();clearTimeout(first);clearInterval(timer);document.removeEventListener('visibilitychange',check);};
 },[id]);
 if(!id||!cue||cue.userId!==id||path==='/tv')return null;
 const counter=path?.startsWith('/operations/bar/drink-counter');
 function dismiss(){try{localStorage.setItem(cue!.key,String(Date.now()+3600000));}catch{}setCue(null);}
 return <aside role="status" style={{position:'fixed',bottom:'calc(84px + env(safe-area-inset-bottom))',right:12,width:'min(328px,94vw)',background:'#25251f',color:'#faf9ef',borderLeft:'4px solid #ff8248',borderRadius:10,boxShadow:'0 6px 24px #0003',padding:'14px 16px',zIndex:110,font:'14px/1.45 var(--sans,sans-serif)'}}>
  <strong>Drink Counter {cue.escalated?'still needs attention':'needs attention'}</strong>
  {!counter&&cue.paid!==undefined&&<div>{cue.paid} paying checks · {cue.entries} counter {cue.entries===1?'entry':'entries'} in the hour ending {new Date(cue.through).toLocaleTimeString('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit'})} CDMX.</div>}
  <div>{cue.escalated?'Low use continued for 30 minutes. Please check with the bar team.':'Please check that the team is using the counter.'}</div>
  <button type="button" className="btn" style={{marginTop:8,background:'#faf9ef',color:'#25251f',minHeight:44}} onClick={dismiss}>Got it · mute for 1 hour</button>
 </aside>;
}
