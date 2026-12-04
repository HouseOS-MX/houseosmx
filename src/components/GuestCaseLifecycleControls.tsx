"use client";
import {useStaffNotePrompt} from './StaffNotePrompt';
import {useStaffDraft,staffDraftField} from '@/lib/use-staff-draft';
import type {GuestCase} from '@/domain/types';
import {CONDUCT_CATEGORY,currentConduct,safetyReview} from '@/domain/guest-case-lifecycle';
import {guestConductOffenses} from '@/domain/guest-conduct';

export default function GuestCaseLifecycleControls({row,canManage,canResolve,busy,act}:{row:GuestCase;canManage:boolean;canResolve:boolean;busy:boolean;act:(id:string,body:Record<string,unknown>,success:string)=>Promise<boolean|void>}){
 const draft=useStaffDraft('guest-classification:'+row.id),notes=useStaffNotePrompt('guest-lifecycle:'+row.id);
 const [editing,setEditing]=staffDraftField(draft,'editing',false),[category,setCategory]=staffDraftField(draft,'category',CONDUCT_CATEGORY),[offense,setOffense]=staffDraftField(draft,'offense',row.conduct?.offense||'OTHER_UNLISTED'),[reason,setReason]=staffDraftField(draft,'reason',''),[evidence,setEvidence]=staffDraftField(draft,'evidence',''),[occurredAt,setOccurredAt]=staffDraftField(draft,'occurredAt',row.conduct?.occurredAt||'');
 const conduct=currentConduct(row),review=safetyReview(row);
 if(!conduct&&!review&&!row.lifecycleHistory?.length)return null;
 const noteAction=async(action:string,message:string)=>{const note=await notes.ask(action,message);if(note?.trim()&&await act(row.id,{action,note:note.trim()},action==='REOPEN_CASE'?'Case reopened. Current action is required again; prior history is retained.':'Conduct resolution recorded. Independent Requirement clearance remains separately governed.'))notes.clear(action);};
 return <section aria-label="Case lifecycle and classification" className="pattern-item">{notes.element}
  <p><b>{row.status==='RESOLVED'?'HISTORICAL SOURCE RESOLUTION · independent obligations may remain':'CURRENT · ACTION REQUIRED'}</b> · {row.category} · version {row.lifecycleVersion??0}</p>
  {review&&<p>{review.classification.replaceAll('_',' ')} · {review.reason}</p>}
  {row.conduct&&!conduct&&<p>Retained conduct evidence is historical. Current category: {row.category}.</p>}
  {row.conduct&&<><p>Evidence: {row.conduct.evidenceReferences.join(' · ')||'None recorded'}</p><p>Witnesses: {row.conduct.witnessReferences.join(' · ')||'None recorded'}</p><details><summary>Recorded policy actions ({row.conduct.actionsTaken.length})</summary>{row.conduct.actionsTaken.map((a,i)=><p key={i}>{a.at} · {a.actorName} · {a.type}: {a.note}</p>)}</details></>}
  {row.conductResolution&&<p>Prior resolution: {row.conductResolution.at} · {row.conductResolution.actorName} · {row.conductResolution.note}</p>}
  {row.caseClosure&&<p><b>{row.caseClosure.outcome==='HANDLED_AT_DESK'?'Handled at Front Desk':'Guest confirmed recovery'}</b> · Closed by {row.caseClosure.actorName} · {row.caseClosure.at} · {row.caseClosure.note}</p>}
  <div className="buttonrow">
   {conduct&&row.status!=='RESOLVED'&&canResolve&&<button disabled={busy} onClick={()=>noteAction('RESOLVE_CONDUCT','Record evidence that the required policy response is complete and no conduct action remains. This does not clear independent Safety or inventory protections.')}>Record conduct resolution</button>}
   {row.status==='RESOLVED'&&canManage&&<button disabled={busy} onClick={()=>noteAction('REOPEN_CASE','Why is renewed action required? Record new facts or reassessment evidence.')}>Reopen for reassessment</button>}
   {canManage&&<button disabled={busy} onClick={()=>setEditing(!editing)}>Review classification</button>}
  </div>
  {editing&&<div className="field"><p>Classification preserves status, evidence and the same case identity. Unresolved conduct cannot be moved to Safety to bypass policy.</p>
   <label>Reviewed category<select value={category} onChange={e=>setCategory(e.target.value)}><option>{CONDUCT_CATEGORY}</option><option>Safety</option></select></label>
   {category===CONDUCT_CATEGORY&&<><label>Evidence-backed offense<select value={offense} onChange={e=>setOffense(e.target.value as typeof offense)}>{guestConductOffenses.map(x=><option key={x.offense} value={x.offense}>{x.label}</option>)}</select></label><label>Observed occurrence timestamp<input value={occurredAt} onChange={e=>setOccurredAt(e.target.value)} placeholder="Exact ISO timestamp with timezone"/></label></>}
   <label>Classification reason<textarea value={reason} onChange={e=>setReason(e.target.value)}/></label><label>Supporting evidence reference<input value={evidence} onChange={e=>setEvidence(e.target.value)}/></label>
   <button disabled={busy||reason.trim().length<5||evidence.trim().length<5} onClick={async()=>{if(await act(row.id,{action:'RECLASSIFY_CASE',category,offense,reason,evidenceReference:evidence,occurredAt},'Classification review saved on the same case. Lifecycle status and evidence retained.'))draft.clear();}}>Save classification review</button>
  </div>}
  <details><summary>Lifecycle and classification history ({row.lifecycleHistory?.length||0})</summary>{row.lifecycleHistory?.map(h=><p key={h.operationId}>{h.at} · {h.actorName} · {h.action}: {h.from.category} / {h.from.status} / Level {h.from.level??'unclassified'} → {h.to.category} / {h.to.status} / Level {h.to.level??'unclassified'} · {h.reason}{h.evidenceReference?` · Evidence: ${h.evidenceReference}`:""}</p>)}</details>
 </section>;
}
