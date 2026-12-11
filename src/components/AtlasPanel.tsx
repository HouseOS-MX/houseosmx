"use client";
import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useEffect,useState} from "react";
import type {Status} from "./AtlasConversation";

type Conversation=typeof import('./AtlasConversation')['default'];

/** Keep authorization and the existing launcher eager. Conversation code is an
 * independent leaf: normal pages, providers and Staff never wait for it. */
export function AtlasPanel(){
 const waiting=useDeferInitialDashboardRead();
 const [status,setStatus]=useState<Status|null>(null),[open,setOpen]=useState(false),[visited,setVisited]=useState(false);
 const [Conversation,setConversation]=useState<Conversation|null>(null),[failed,setFailed]=useState(false),[loadAttempt,setLoadAttempt]=useState(0);
  useEffect(()=>{if(waiting)return;let active=true;fetch("/api/atlas/status",{cache:"no-store"}).then(async response=>{if(!active)return;if(response.status===403){setStatus({ok:false});return}const body=await response.json().catch(()=>({ok:false}));if(active)setStatus(body)}).catch(()=>{if(active)setStatus({ok:false})});return()=>{active=false}},[waiting]);
 useEffect(()=>{if(!visited||Conversation)return;let active=true;setFailed(false);void import('./AtlasConversation').then(module=>{if(active)setConversation(()=>module.default)},()=>{if(active)setFailed(true)});return()=>{active=false}},[visited,Conversation,loadAttempt]);
 if(!status?.ok||!status.enabled)return null;
 return <>
  <button className={`atlas-launch${open?" atlas-launch-open":""}`} onClick={()=>{setVisited(true);setOpen(value=>!value)}} aria-label="Open private Atlas"><span className="atlas-orbit"/>ATLAS<small>PRIVATE</small></button>
  {Conversation?<Conversation status={status} setStatus={setStatus} open={open} setOpen={setOpen}/>:open&&<aside className="atlas-panel" aria-label="Atlas private owner intelligence"><button onClick={()=>setOpen(false)} aria-label="Close Atlas">×</button>{failed?<><p role="alert">Atlas conversation could not load. Your operational view is still available.</p><button onClick={()=>setLoadAttempt(value=>value+1)}>Retry loading Atlas</button></>:<p role="status">Opening private Atlas…</p>}</aside>}
 </>;
}
