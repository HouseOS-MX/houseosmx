'use client';

import {useEffect,useRef,useState} from 'react';
import {usePathname} from 'next/navigation';
import type {AccessProfile} from '@/config/access/permissions';
import {screeningRights,type ScreeningFeed,type ScreenAlert} from '@/domain/guest-screening';
import {getClientSecuritySnapshot,isClientSecurityCurrent} from '@/lib/client-security-context';
import type {ScreeningSlots} from './GuestScreeningSlots';
import styles from './GuestScreeningAlert.module.css';

const endpoint='/api/guest-screening';
const board='/operations/guest-care/verification';
const changed='guest-screening-change';
const refresh=()=>window.dispatchEvent(new Event(changed));
const review=(id:string)=>board+'?alert='+encodeURIComponent(id);
const stages={IN_HOUSE:'In-house alert',TODAY:'Arrival today',UPCOMING:'Upcoming arrival',MANUAL:'Walk-in'};
type Props={user:{role:string};profile:AccessProfile;signOut:()=>void;publish:(slots:ScreeningSlots|null)=>void};

function useFeed(){
 const [feed,setFeed]=useState<ScreeningFeed|null>(null);
 const [offline,setOffline]=useState(false);
 const [denied,setDenied]=useState(false);
 useEffect(()=>{
  if(typeof document==='undefined')return;
  let active=true;
  let pending:AbortController|undefined;
  async function read(){
   const auth=getClientSecuritySnapshot();
   if(document.hidden||pending||auth.phase!=='VERIFIED')return;
   if(navigator.onLine===false){setOffline(true);return;}
   const req=new AbortController();
   pending=req;
   const timeout=setTimeout(()=>req.abort(),10_000);
   const current=()=>active&&req===pending&&isClientSecurityCurrent(auth);
   try{
    const response=await fetch(endpoint+'?feed=1',{cache:'no-store',signal:req.signal});
    if(response.status===401||response.status===403){
     if(current()){setDenied(true);setFeed(null);}
     return;
    }
    const next:ScreeningFeed=await response.json();
    if(!response.ok||response.redirected||next?.ok!==true||!Array.isArray(next.alerts)||
      !Number.isFinite(Date.parse(next.now))||next.alerts.some(a=>!a?.id||!['red','amber'].includes(a.tone)||
      !Object.hasOwn(stages,a.stage)||!Number.isFinite(Date.parse(a.raisedAt))))throw Error();
    if(current()){setFeed(next);setOffline(false);setDenied(false);}
   }catch{
    // Lost connectivity cannot release a hold or confirm an acknowledgment.
    if(current())setOffline(true);
   }finally{
    clearTimeout(timeout);
    if(pending===req)pending=undefined;
   }
  }
  function stop(){pending?.abort();pending=undefined;}
  function reload(){stop();void read();}
  function offline(){stop();setOffline(true);}
  void read();
  const interval=setInterval(read,6000);
  document.addEventListener('visibilitychange',reload);
  window.addEventListener('focus',read);
  window.addEventListener('pageshow',reload);
  window.addEventListener('online',reload);
  window.addEventListener('offline',offline);
  window.addEventListener(changed,reload);
  return ()=>{
   active=false;stop();clearInterval(interval);
   document.removeEventListener('visibilitychange',reload);
   window.removeEventListener('focus',read);
   window.removeEventListener('pageshow',reload);
   window.removeEventListener('online',reload);
   window.removeEventListener('offline',offline);
   window.removeEventListener(changed,reload);
  };
 },[]);
 return {feed,offline,denied};
}

function Shield(){
 return <svg width="26" height="29" viewBox="0 0 26 29" fill="none" stroke="currentColor"
  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <path d="M13 2 3 6v8c0 5 4 9 10 13 6-4 10-8 10-13V6Z"/><path d="M13 9v6"/>
  <circle cx="13" cy="19" r="1.2" stroke="none" fill="currentColor"/>
 </svg>;
}

export default function GuestScreeningAlert(props:Props){
 const rights=screeningRights(props.user,props.profile);
 return rights.feed?<Screening {...props} rights={rights}/>:null;
}

function Screening({signOut,publish,rights}:Props&{rights:ReturnType<typeof screeningRights>}){
 const path=usePathname();
 const verifying=path?.replace(/\/$/,'')===board;
 const {feed,offline,denied}=useFeed();
 const [working,setWorking]=useState('');
 const [sending,setSending]=useState('');
 const [failure,setFailure]=useState('');
 const retry=useRef(new Map<string,string>());
 const dialog=useRef<HTMLDialogElement>(null);
 const title=useRef<HTMLHeadingElement>(null);
 const [backupAt,setBackupAt]=useState(0);
 const items=feed?.alerts??[];
 const holds=items.filter(a=>a.tone==='red');
 const waiting=holds.filter(a=>!a.ack);
 const now=feed?Date.parse(feed.now):0;
 const late=(a:ScreenAlert)=>Math.max(now,backupAt)-Date.parse(a.raisedAt)>=60_000;
 const deadline=Math.min(...waiting.filter(a=>!late(a)).map(a=>Date.parse(a.raisedAt)+60_000));
 useEffect(()=>{
  if(!Number.isFinite(deadline))return;
  const timer=setTimeout(()=>setBackupAt(deadline),Math.max(0,deadline-now));
  return ()=>clearTimeout(timer);
 },[deadline,now]);
 const backup=waiting.some(late);
 const signature=waiting.map(a=>[a.id,a.stage,a.raisedAt,late(a)].join(':')).sort().join('|');
 const open=!verifying&&!!signature&&signature!==working;
 const canManage=rights.manage&&!!feed?.canManage;
 const canOpen=!denied&&rights.verify&&(!feed||feed.canVerify||canManage);
 const stale=offline||!!feed&&!feed.fresh;
 const partial=!stale&&!!feed&&!feed.complete;
 const update=stale?'Updates unavailable':partial?'Partial coverage':'';
 const inHouse=holds.some(a=>a.stage==='IN_HOUSE');
 const href=items.length===1?review(items[0].id):board;
 const pending=canManage?feed?.pending??0:0;
 const headline=holds.length
  ? inHouse?(holds.length===1?'1 in-house alert':holds.length+' urgent reviews')
   : holds.length+(holds.length===1?' check-in on hold':' check-ins on hold')
  : stale?'Screening unavailable':items.length?items.length+(items.length===1?' ID check pending':' ID checks pending')
  : pending?pending+(pending===1?' manager review':' manager reviews'):partial?'Partial coverage':'';
 const note=holds.length
  ? backup?'Call the backup manager now':waiting.length?inHouse?'Contact manager now':'Awaiting manager'
   : 'Manager in charge'
  : stale||headline==='Partial coverage'?'Manual check required':'Verify privately';
 const urgent=!!holds.length;

 // Publish a single live status to the main panel and even an already open handover.
 // Guest and staff names, ID details and incident descriptions never appear here.
 useEffect(()=>{
  if(!canOpen){publish(null);return;}
  publish({
   desk:<a className="iconbtn" href={board}>Guest verification · Walk-ins{update?' · '+update:''}</a>,
   today:headline?<a className={styles.card} data-urgent={urgent} href={href}>
    <Shield/><span className={styles.copy}><span>Guest verification</span><strong>{headline}</strong>
    <span>{note}</span>{update&&headline!==update&&(!stale||urgent)&&<span>{update}</span>}</span><span aria-hidden="true">›</span>
   </a>:null,
   handover:headline?<a className={styles.handover} data-urgent={urgent} href={href}>
    <strong>Live guest verification</strong> · {headline} · {note}{update&&headline!==update&&(!stale||urgent)?' · '+update:''} →
   </a>:null
  });
 },[publish,canOpen,href,headline,note,urgent,stale,update]);
 useEffect(()=>()=>publish(null),[publish]);
 useEffect(()=>{
  if(!working)return;
  const timer=setTimeout(()=>setWorking(''),45_000);
  return ()=>clearTimeout(timer);
 },[working]);
 useEffect(()=>{
  if(!signature){setWorking('');setFailure('');retry.current.clear();}
 },[signature]);

 useEffect(()=>{
  const node=dialog.current;
  if(!node||!open)return;
  // Existing safety emergencies and idle sign-out always take priority.
  let timer:ReturnType<typeof setTimeout>;
  function show(){
   if(document.querySelector('dialog[open][aria-labelledby="ops-safety-title"],dialog[open][aria-labelledby="idle-title"]')){
    timer=setTimeout(show,500);return;
   }
   node?.showModal();
   title.current?.focus();
  }
  show();
  return ()=>{clearTimeout(timer);if(node.open)node.close();};
 },[open]);

 async function acknowledge(item:ScreenAlert){
  const auth=getClientSecuritySnapshot();
  if(!canManage||sending||offline||navigator.onLine===false||auth.phase!=='VERIFIED')return;
  setSending(item.id);setFailure('');
  const key=item.id+':'+item.version;
  try{
   const operationId=retry.current.get(key)??crypto.randomUUID();
   retry.current.set(key,operationId);
   const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},
    signal:AbortSignal.timeout(15_000),body:JSON.stringify({action:'ack',id:item.id,version:item.version,operationId})});
   if(!response.ok||response.redirected||(await response.json())?.ok!==true)throw Error();
   // Only the next confirmed read can dismiss this screen.
  }catch{
   if(isClientSecurityCurrent(auth))setFailure(item.id);
  }finally{
   setSending('');
   if(isClientSecurityCurrent(auth))refresh();
  }
 }

 if(verifying||denied)return null;
 if(!open){
  if(!urgent)return null;
  const body=<><Shield/><span><strong>{headline}</strong><small>{note}{update?' · '+update:''}</small></span></>;
  return <aside aria-live="polite" className={styles.dock}>
   {waiting.length?<button type="button" onClick={()=>setWorking('')}>{body}</button>:canOpen?<a href={href}>{body}</a>:body}
  </aside>;
 }
 const allInHouse=holds.every(a=>a.stage==='IN_HOUSE');
 const pause=()=>setWorking(signature);
 return <dialog aria-labelledby="screening-title" aria-describedby="screening-guidance" role="alertdialog"
   className={styles.screen} ref={dialog} onCancel={e=>{e.preventDefault();pause();}} onKeyDown={e=>e.stopPropagation()}>
  <div className={styles.panel}>
   <div className={styles.label}><Shield/>Guest verification · {headline}</div>
   <h2 id="screening-title" ref={title} tabIndex={-1} aria-live="assertive">
    {backup?'Call the backup manager now':allInHouse?'Contact the duty manager':'Pause check-in'}
   </h2>
   <p id="screening-guidance">
    {!allInHouse&&'Wait for management clearance before issuing keys. '}
    {inHouse&&'Do not approach the guest alone. '}Verify privately, away from guests.
   </p>
   {backup&&<p>No acknowledgment after one minute. Call directly. House OS only alerts staff in the app.</p>}
   {partial&&<p>Partial coverage. Check identity documents manually.</p>}
   {stale&&<p role="alert">Screening updates unavailable. Keep holds in place and contact management directly. <button type="button" onClick={refresh}>Retry</button></p>}
   <ol className={styles.list}>
    {waiting.map((a,i)=><li key={a.id}>
     <span><strong>{waiting.length>1&&(i+1)+' · '}{stages[a.stage]}</strong>
      <span>{late(a)?'Backup needed':'Awaiting manager'}</span></span>
     {canOpen&&<a href={review(a.id)}>Verify privately</a>}
     {canManage&&<button type="button" className={styles.primary} onClick={()=>void acknowledge(a)}
      disabled={!!sending||offline}>{sending===a.id?'Saving…':'Take charge'}</button>}
     {failure===a.id&&<p role="alert">Response unconfirmed. Contact management directly and check again.</p>}
    </li>)}
   </ol>
   <p className={styles.hint}>{canManage?'Taking charge keeps the hold in place.':'Contact the duty manager now.'} This alert returns in 45 seconds unless acknowledged.</p>
   <div className={styles.actions}><button type="button" onClick={pause}>Return to work</button>
    <button type="button" onClick={signOut}>Sign out</button></div>
  </div>
 </dialog>;
}
