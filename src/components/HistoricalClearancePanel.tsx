'use client';
import {useEffect,useState} from 'react';
import type {ClearanceContext,ClearanceEvidence,HistoricalClearanceAttestation} from '@/domain/historical-clearance';
type Assessment={context:ClearanceContext;evidence:ClearanceEvidence[];history:{revision:number;attestations:HistoricalClearanceAttestation[]};warnings:string[];canAttest:boolean;original:{status:string;guestOutcome:string;rawCreation:string};message:string};
export function HistoricalClearancePanel({sourceRef}:{sourceRef:string}){
 const [data,setData]=useState<Assessment|null>(null),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
 async function load(){const response=await fetch('/api/historical-clearance?sourceRef='+encodeURIComponent(sourceRef),{cache:'no-store'}),body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||'Clearance review unavailable.');setData(body as Assessment);return body as Assessment;}
 useEffect(()=>{let active=true;load().catch(e=>{if(active)setError(e.message)});return()=>{active=false};},[sourceRef]);
 async function attest(){if(!data||busy)return;setBusy(true);setError('');setFeedback('');try{const response=await fetch('/api/historical-clearance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sourceRef,domain:'LODGING_INVENTORY',reason,expectedRevision:data.history.revision,expectedSourceFingerprint:data.context.sourceFingerprint,evidenceRefs:data.evidence.map(e=>e.ref)})}),body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||'Attestation was not saved.');await load();setFeedback(body.message);setReason('');}catch(e){setError(e instanceof Error?e.message:'Attestation unavailable.');try{await load();}catch{setData(null);}}finally{setBusy(false);}}
 return <section aria-label="Historical clearance review" className="policy">
  <h1>Historical lodging-inventory clearance</h1><p>Source: <code>{sourceRef}</code></p>
  <p>This records no current lodging-inventory obligation. It does not verify the original work or clear money, room, maintenance, safety or other obligations.</p>
  {error&&<p role="alert">{error}</p>}{feedback&&<p role="status">{feedback}</p>}
  {!data&&!error&&<p role="status">Loading canonical evidence…</p>}
  {data&&<><p>Original status: <strong>{data.original.status}</strong> · Guest outcome: {data.original.guestOutcome} · Original creation: {data.original.rawCreation}</p><p>Original missing verification remains unresolved. Requirement: {data.context.requirementId||'Source-only; no historical Requirement fabricated.'}</p>
   <h2>Current evidence</h2>{data.evidence.length?<ul>{data.evidence.map(e=><li key={e.ref}><code>{e.ref}</code> · {e.result}</li>)}</ul>:<p>No complete authoritative evidence is available for attestation.</p>}
   {data.warnings.length>0&&<ul aria-label="Clearance blockers">{data.warnings.map(x=><li key={x}>{x}</li>)}</ul>}
   <label>Clearance rationale<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000}/></label>
   <button disabled={busy||!data.canAttest||reason.trim().length<10} onClick={()=>void attest()}>{busy?'Saving…':'Attest lodging inventory only'}</button>
   <h2>Immutable attestation history ({data.history.attestations.length})</h2>
   {data.history.attestations.length?<ul>{data.history.attestations.map(a=><li key={a.id}><strong>{a.result}</strong> · {a.at}<p>Actor: {a.actorId} · Capability: {a.capability}</p><p>{a.reason}</p><ul>{a.evidence.map(e=><li key={e.ref}><code>{e.ref}</code></li>)}</ul></li>)}</ul>:<p>No attestation has been recorded.</p>}
  </>}
 </section>;
}

