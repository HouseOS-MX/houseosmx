"use client";
import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useEffect,useRef,useState} from 'react';
import styles from './FrontDeskAnnouncement.module.css';

export const announcementUrl='/api/front-desk/announcement';
export type Announcement={text:string;revision:number};

export const channels=['desk','bar','owner'] as const;
export type Channel=typeof channels[number];
export const names={desk:'Front Desk',bar:'Bar',owner:'MGMT'};
type Board=Record<Channel,Announcement>;

const scrollPixelsPerSecond=22.4;

function Ticker({text,channel}:{text:string;channel:Channel}){
  const lane=useRef<HTMLSpanElement>(null);
  const part=useRef<HTMLSpanElement>(null);
  const [loop,setLoop]=useState({copies:2,width:0});
  const [paused,setPaused]=useState(false);
  useEffect(()=>{
    const element=part.current,viewport=lane.current;
    if(!element||!viewport)return;
    // Travel exactly one padded copy. The extra copy covers the last animation frame.
    function measure(){
      if(!element||!viewport)return;
      const width=element.getBoundingClientRect().width;
      if(width>0)setLoop({copies:Math.ceil(viewport.clientWidth/width)+1,width});
    }
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(viewport);
    measure();
    return ()=>observer.disconnect();
  },[]);
  return <button className={styles.ticker+' '+styles[channel]} type="button"
    aria-label={names[channel]+' — '+text+' — '+(paused?'Resume scrolling':'Pause scrolling')}
    aria-pressed={paused} onClick={()=>setPaused(!paused)}>
    <span className={styles.label} aria-hidden="true">{channel==='desk'?'Desk':names[channel]}</span>
    <span className={styles.lane} ref={lane} aria-hidden="true">
      <span className={styles.track} style={{'--advance':-loop.width+'px',animationDuration:loop.width/scrollPixelsPerSecond+'s',animationPlayState:paused?'paused':'running'} as React.CSSProperties}>
        {Array.from({length:loop.copies},(_,i)=><span className={styles.copy} key={i} ref={i===0?part:undefined}>{text}</span>)}
      </span>
    </span>
  </button>;
}

export function FrontDeskAnnouncement(){
  const waiting=useDeferInitialDashboardRead();
  const [board,setBoard]=useState<Board|null>(null);
  useEffect(()=>{
    if(waiting||typeof document==='undefined'||typeof document.addEventListener!=='function')return;
    let active=true,controller:AbortController|undefined;
    async function read(){
      if(document.hidden)return;
      controller?.abort();
      const request=new AbortController();controller=request;
      try{
        const res=await fetch(announcementUrl+'?channel=all',{cache:'no-store',signal:request.signal});
        if(!active||request.signal.aborted)return;
        if(res.status===401||res.status===403){setBoard(null);return;}
        if(!res.ok)return;
        const saved:Board=await res.json();
        if(active&&!request.signal.aborted)setBoard(saved);
      }catch{/* Keep the last confirmed banner through a transient refresh. */}
    }
    void read();
    const timer=window.setInterval(read,60_000);
    document.addEventListener('visibilitychange',read);
    return ()=>{active=false;controller?.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',read);};
  },[waiting]);
  if(!board||!channels.some(channel=>board[channel].text))return null;
  return <aside className={styles.banner} aria-label="Special announcements">
    {channels.map(channel=>board[channel].text?<Ticker key={channel+':'+board[channel].text} channel={channel} text={board[channel].text}/>:null)}
  </aside>;
}
