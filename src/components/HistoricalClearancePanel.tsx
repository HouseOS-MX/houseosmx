'use client';
import {useStaffDraft,staffDraftField} from '@/lib/use-staff-draft';
import {useEffect,useRef,useState} from 'react';
import type {ClearanceContext,ClearanceEvidence,HistoricalClearanceAttestation} from '@/domain/historical-clearance';
type Assessment={context:ClearanceContext;evidence:ClearanceEvidence[];history:{revision:number;attestations:HistoricalClearanceAttestation[]};warnings:string[];canAttest:boolean;original:{status:string;guestOutcome:string;rawCreation:string};message:string};
export function HistoricalClearancePanel({sourceRef}:{sourceRef:string}){
 const draft=useStaffDraft('historical-clearance:'+sourceRef),sending=useRef(false);
 const [data,setData]=useState<Assessment|null>(null),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[reason,setReason]=staffDraftField(draft,'reason',''),[busy,setBusy]=useState(false);
 async function load(){const response=await fetch('/api/historical-clearance?sourceRef='+encodeURIComponent(sourceRef),{cache:'no-store'}),body=await response.json();if(!response.ok||!body.ok)throw new Error(body.error||'Clearance review unavailable.');setData(body as Assessment);return body as Assessment;}
 useEffect(()=>{let active=true;load().catch(e=>{if(active)setError(e.message)});return()=>{active=false};},[sourceRef]);
 async function attest(){if(!data||sending.current)return;sending.current=true;setBusy(true);setError('');setFeedback('');try{
  const saved=draft.read().pending;
  if(saved){
   const prior=JSON.parse(saved);
   const canonical=await load();
   const receipt=canonical.history.attestations.find(row=>row.id===prior.requestId&&row.sourceRef===sourceRef&&row.domain===prior.domain&&row.reason===prior.reason.trim()&&row.sourceFingerprint===prior.expectedSourceFingerprint);
   if(receipt){draft.clear();setFeedback('Attestation confirmed in saved history.');return;}
   if(canonical.history.revision!==prior.expectedRevision||canonical.context.sourceFingerprint!==prior.expectedSourceFingerprint||!canonical.canAttest){
    draft.forget(['pending']);throw Error('The saved evidence changed. Review it before submitting your retained rationale.');
   }
  }
  const command=saved?JSON.parse(saved):{sourceRef,domain:'LODGING_INVENTORY',reason,expectedRevision:data.history.revision,expectedSourceFingerprint:data.context.sourceFingerprint,evidenceRefs:data.evidence.map(e=>e.ref),requestId:draft.operationId()};
  draft.change('pending',JSON.stringify(command));
  const response=await fetch('/api/historical-clearance',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(command)}),body=await response.json();if(!response.ok||!body.ok){if(response.status===409||response.status===400)draft.forget(['pending']);throw new Error(body.error||'Attestation was not saved.');}
   draft.clear();setFeedback(body.message);await load();}catch(e){setError(e instanceof Error?e.message:'Attestation unavailable.');try{await load();}catch{setData(null);}}finally{sending.current=false;setBusy(false);}}
 return <section aria-label="Historical clearance review" className="policy">
  <h1>Historical lodging-inventory clearance</h1><p>Source: <code>{sourceRef}</code></p>
  <p>This records no current lodging-inventory obligation. It does not verify the original work or clear money, room, maintenance, safety or other obligations.</p>
  {(error||draft.error)&&<p role="alert">{error||draft.error}</p>}{feedback&&<p role="status">{feedback}</p>}
  {!data&&!error&&<p role="status">Loading canonical evidence…</p>}
  {data&&<><p>Original status: <strong>{data.original.status}</strong> · Guest outcome: {data.original.guestOutcome} · Original creation: {data.original.rawCreation}</p><p>Original missing verification remains unresolved. Requirement: {data.context.requirementId||'Source-only; no historical Requirement fabricated.'}</p>
   <h2>Current evidence</h2>{data.evidence.length?<ul>{data.evidence.map(e=><li key={e.ref}><code>{e.ref}</code> · {e.result}</li>)}</ul>:<p>No complete authoritative evidence is available for attestation.</p>}
   {data.warnings.length>0&&<ul aria-label="Clearance blockers">{data.warnings.map(x=><li key={x}>{x}</li>)}</ul>}
   <label>Clearance rationale<textarea readOnly={busy||!!draft.fields.pending} value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000}/></label>
   <button disabled={busy||(!data.canAttest&&!draft.fields.pending)||reason.trim().length<10} onClick={()=>void attest()}>{busy?'Saving…':draft.fields.pending?'Check and retry attestation':'Attest lodging inventory only'}</button>
   <h2>Immutable attestation history ({data.history.attestations.length})</h2>
   {data.history.attestations.length?<ul>{data.history.attestations.map(a=><li key={a.id}><strong>{a.result}</strong> · {a.at}<p>Actor: {a.actorId} · Capability: {a.capability}</p><p>{a.reason}</p><ul>{a.evidence.map(e=><li key={e.ref}><code>{e.ref}</code></li>)}</ul></li>)}</ul>:<p>No attestation has been recorded.</p>}
  </>}
 </section>;
}

