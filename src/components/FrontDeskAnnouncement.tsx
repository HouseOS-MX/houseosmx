"use client";
import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useEffect,useRef,useState} from 'react';
import styles from './FrontDeskAnnouncement.module.css';

export const announcementUrl='/api/front-desk/announcement';
export type Announcement={text:string;revision:number};

function Ticker({text}:{text:string}){
  const part=useRef<HTMLSpanElement>(null);
  const [duration,setDuration]=useState(30);
  const [paused,setPaused]=useState(false);
  useEffect(()=>{
    const element=part.current;
    if(!element)return;
    const observer=new ResizeObserver(()=>setDuration(Math.max(8,element.getBoundingClientRect().width/32)));
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);
  return <aside className={styles.banner} aria-label="Special announcement">
    <button className={styles.ticker} type="button" aria-label={text+' — Pause scrolling'} aria-pressed={paused} onClick={()=>setPaused(!paused)}>
      <span className={styles.track} style={{animationDuration:duration+'s',animationPlayState:paused?'paused':'running'}} aria-hidden="true">
        <span className={styles.copy} ref={part}>{text}</span><span className={styles.copy}>{text}</span>
      </span>
    </button>
  </aside>;
}

export function FrontDeskAnnouncement(){
  const waiting=useDeferInitialDashboardRead();
  const [text,setText]=useState('');
  useEffect(()=>{
    if(waiting||typeof document==='undefined'||typeof document.addEventListener!=='function')return;
    let active=true,controller:AbortController|undefined;
    async function read(){
      if(document.hidden)return;
      controller?.abort();
      const request=new AbortController();controller=request;
      try{
        const res=await fetch(announcementUrl,{cache:'no-store',signal:request.signal});
        if(!active||request.signal.aborted)return;
        if(res.status===401||res.status===403){setText('');return;}
        if(!res.ok)return;
        const saved:Announcement=await res.json();
        if(active&&!request.signal.aborted)setText(saved.text);
      }catch{/* Keep the last confirmed banner through a transient refresh. */}
    }
    void read();
    const timer=window.setInterval(read,60_000);
    document.addEventListener('visibilitychange',read);
    return ()=>{active=false;controller?.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',read);};
  },[waiting]);
  return text?<Ticker key={text} text={text}/>:null;
}
