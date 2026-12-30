'use client';
import React,{useState} from 'react';
import type {Team} from '@/domain/event-board';

export type DocumentProps={eventId?:string;date?:string;team?:Team};
export function EventDocuments(props:DocumentProps){
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 const [Panel,setPanel]=useState<React.ComponentType<DocumentProps>>();
 const title=props.team?'Contracts & templates':props.eventId?'All event documents':'Provider templates';
 async function toggle(){
  if(!Panel){
   setBusy(true);setFailed(false);
   try{const module=await import('./EventDocuments');setPanel(()=>module.default)}
   catch{setFailed(true);return}
   finally{setBusy(false)}
  }
  setOpen(!open);
 }
 return <div style={{margin:'8px 0',minWidth:0}}>
  <button type="button" className="btn" aria-expanded={open} disabled={busy} onClick={()=>void toggle()}>{title} {busy?'…':open?'−':'+'}</button>
  {failed&&<p role="alert">Documents unavailable. Try again.</p>}
  {open&&Panel&&<Panel key={JSON.stringify(props)} {...props}/>}
 </div>;
}
