'use client';
import {eventWorkAnchor} from '@/domain/handover-event-link';
import React,{useState} from 'react';
import {eventCheckLimit} from '@/domain/event-extra-checks';
import type {useOpening} from './EventOpening';

export function EventExtraChecks({opening}:{opening:ReturnType<typeof useOpening>}){
 const {value,busy,submit}=opening;
 const [label,setLabel]=useState('');
 const [removing,setRemoving]=useState('');
 const checks=value?.record.extraChecks??[];
 if(!value||(!value.canWrite&&!checks.length))return null;
 async function add(){
  if(!label.trim()||busy)return;
  if(await submit({kind:'extra',op:'add',label}))setLabel('');
 }
 return <div role="group" aria-label="Event-specific checks">
  <h4>Event-specific checks</h4>
  {value.canWrite&&<p>Anything you add here is required for Go at this event only.</p>}
  {checks.map(check=>{
   const receipt=check.done||check.reopened||check.added;
   return <div key={check.id} id={eventWorkAnchor('extra',check.id)} tabIndex={-1} style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginBlock:8}}>
    <label style={{flex:'1 1 190px'}}>
     <input type="checkbox" aria-label={check.label} checked={!!check.done} disabled={!value.canWrite||busy}
      onChange={()=>void submit({kind:'extra',op:'tick',checkId:check.id,done:!check.done})}/>
     <span>{check.label}<small style={{display:'block'}}>{check.done?'Checked':check.reopened?'Reopened':'Added'} by {receipt.by} · {new Date(receipt.at).toLocaleString('en-GB',{timeZone:'America/Mexico_City',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</small></span>
    </label>
    {value.canWrite&&(removing===check.id?<div className="brief-buttons">
     <button type="button" className="btn" disabled={busy} onClick={async()=>{if(await submit({kind:'extra',op:'remove',checkId:check.id}))setRemoving('')}}>Confirm removal</button>
     <button type="button" className="btn" disabled={busy} onClick={()=>setRemoving('')}>Cancel</button>
    </div>:<button type="button" className="btn" aria-label={'Remove '+check.label} disabled={busy} onClick={()=>setRemoving(check.id)}>Remove</button>)}
   </div>;
  })}
  {value.canWrite&&<div className="brief-buttons">
   <input aria-label="New event check" placeholder="e.g. Spare microphone tested" maxLength={eventCheckLimit} disabled={busy}
     value={label} onChange={e=>setLabel(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void add()}}}/>
   <button type="button" className="btn" disabled={busy||!label.trim()} onClick={()=>void add()}>Add check</button>
  </div>}
 </div>;
}
