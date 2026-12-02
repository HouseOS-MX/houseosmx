'use client';
import {useEffect,useRef,useState} from 'react';
import styles from './MoneyExportButton.module.css';

/** Downloads contain saved server data only. No draft or spreadsheet bytes are persisted. */
export function MoneyExportButton({kind,snapshot,actorId,parameters,disabled=false,unavailableReason}:{kind:'pnl'|'expenses';snapshot?:string;actorId:string;parameters:Record<string,string>;disabled?:boolean;unavailableReason?:string}){
 const scope=JSON.stringify([actorId,snapshot,kind,parameters]),context=useRef({key:scope,generation:0}),controller=useRef<AbortController|null>(null),pending=useRef(false),mounted=useRef(true);
 if(context.current.key!==scope)context.current={key:scope,generation:context.current.generation+1};
 const [busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[error,setError]=useState('');
 useEffect(()=>{mounted.current=true;setFeedback('');setError('');setBusy(false);pending.current=false;return()=>{mounted.current=false;context.current.generation++;controller.current?.abort();};},[scope]);
 async function download(){
  if(disabled||!snapshot||pending.current)return;
  pending.current=true;setBusy(true);setError('');setFeedback('');const generation=context.current.generation,abort=new AbortController();controller.current=abort;
  const current=()=>mounted.current&&generation===context.current.generation&&!abort.signal.aborted;
  try{
   const query=new URLSearchParams({...parameters,kind,snapshot}),response=await fetch('/api/money/export?'+query,{cache:'no-store',signal:abort.signal});
   if(!current())return;
   if(!response.ok){const body=await response.json().catch(()=>null);throw Error(body?.error||'The Excel download could not be prepared. Nothing downloaded.');}
   if(!response.headers.get('content-type')?.startsWith('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))throw Error('The server did not return an Excel file. Nothing downloaded.');
   const file=await response.blob();if(!current())return;
   const name=response.headers.get('content-disposition')?.match(/filename="([a-zA-Z0-9._-]+\.xlsx)"/)?.[1];if(!name)throw Error('The download filename could not be confirmed.');
   const url=URL.createObjectURL(file),link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30_000);
   setFeedback(`Download started: ${name}. Saved records only; unsaved edits are excluded.`);
  }catch(e){if(current())setError(e instanceof Error?e.message:'The Excel download could not be prepared.');}
  finally{if(current()){pending.current=false;setBusy(false);}}
 }
 return <div><button className={`btn primary ${styles.action}`} type="button" disabled={disabled||!snapshot||busy} title={unavailableReason} onClick={()=>void download()}>{busy?'Preparing Excel…':kind==='pnl'?'Export P&L':'Export expenses'}</button>{unavailableReason&&<small>{unavailableReason}</small>}{feedback&&<p role="status">{feedback}</p>}{error&&<p role="alert">{error}</p>}</div>;
}
