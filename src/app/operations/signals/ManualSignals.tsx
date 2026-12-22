'use client';
import {reviewDays,topicKey,localSignalDate,signalAge} from '@/domain/guest-signal-memory';
import {feedbackReview,guestHistory} from './review';
import styles from './signals.module.css';
import {useEffect,useRef,useState} from 'react';
import {useStaffDraft} from '@/lib/use-staff-draft';
import {useAccessSession} from '@/components/AccessGate';
import type {SignalWorkspace,SignalDetail,ManualSignal} from '@/server/manual-signals';
import type {ReviewSource,SignalIssue,SignalUpdate,ManualCommand,SignalAuthority} from '@/domain/manual-signals';

function recovered<T>(raw:string|undefined,fallback:T):T{
 if(!raw)return fallback;
 try{return JSON.parse(raw) as T;}catch{return fallback;}
}
const endpoint='/api/operations/manual-signals';
const emptySource=():ReviewSource=>({platform:'',text:'',score:null,scoreScale:10,stayMonth:null,url:null,publicationDate:null,publicationVerified:false});
const emptyIssue=():SignalIssue=>({title:'',standardId:'',evidence:'',responsibleFunction:'',nextAction:'',followUpDate:null,severity:'ATTENTION'});
const updateFor=(s:ManualSignal):SignalUpdate=>({signalId:s.id,expectedRevision:s.metrics_json.manual.revision,status:s.status,note:'',actionTaken:'',verificationEvidence:'',verified:false,reason:'',nextAction:s.metrics_json.manual.nextAction,followUpDate:s.metrics_json.manual.followUpDate,responsibleFunction:s.metrics_json.manual.responsibleFunction});
const statuses=['WATCHING','ACTIVE','RESOLVED','DISMISSED'] as const;
const when=(v:string)=>new Date(v).toLocaleString();
const monthLabel=(v:string)=>new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(v+'-01T00:00:00Z'));
export default function ManualSignals({initialSignalId}:{initialSignalId?:string}){
 const {user}=useAccessSession(),draftIdentity=useRef(user?.id),[serverIdentityChanged,setServerIdentityChanged]=useState(false);
 if(!draftIdentity.current&&user?.id)draftIdentity.current=user.id;
 const [workspace,setWorkspace]=useState<SignalWorkspace|null>(null),[authority,setAuthority]=useState<SignalAuthority>({read:false,create:false,manage:false});
 const recovery=useStaffDraft('manual-signals');
 const [create,setCreate]=useState(false);
 const source=recovered(recovery.fields.source,emptySource());
 const issues=recovered(recovery.fields.issues,[emptyIssue()]);
 const setSource=(value:ReviewSource)=>recovery.change('source',JSON.stringify(value));
 const setIssues=(update:(rows:SignalIssue[])=>SignalIssue[])=>recovery.change('issues',JSON.stringify(update(recovered(recovery.read().issues,[emptyIssue()]))));
 const [detail,setDetail]=useState<SignalDetail|null>(null),[draft,setDraft]=useState<SignalUpdate|null>(null),[conflict,setConflict]=useState<SignalDetail|null>(null);
 const [error,setError]=useState(''),[feedback,setFeedback]=useState(''),[busy,setBusy]=useState(false);
 const sending=useRef(false);
 const pending=recovered<ManualCommand|null>(recovery.fields.pending,null);
 const setPending=(value:ManualCommand|null)=>value?recovery.change('pending',JSON.stringify(value)):recovery.forget(['pending']);
 const [readDenied,setReadDenied]=useState(false);
 const selected=useRef(''),detailRequest=useRef(0),listRequest=useRef(0),drafts=useRef(new Map<string,SignalUpdate>());
 const detailRef=useRef<HTMLElement>(null);
 useEffect(()=>{if(detail?.signal.id)detailRef.current?.scrollIntoView({block:"start"});},[detail?.signal.id]);
 const locked=busy||pending!==null;
 async function list(page=0){const ticket=++listRequest.current;try{const r=await fetch(endpoint+'?page='+page,{cache:'no-store'}),j=await r.json();if(ticket!==listRequest.current)return;if(r.status===403)setReadDenied(true);if(!r.ok||!j.ok)throw Error(j.error||'Signals could not be read.');if(!draftIdentity.current)draftIdentity.current=j.actorUserId;if(j.actorUserId!==draftIdentity.current){setServerIdentityChanged(true);return;}setReadDenied(false);setServerIdentityChanged(false);setWorkspace(j.workspace);setAuthority(j.authority);}catch(e){if(ticket===listRequest.current)setError((e as Error).message+' Any shown records are last confirmed; entries remain on screen.');}}
 useEffect(()=>{let current=true;if(initialSignalId){setDetail(null);setDraft(null);setError('');}void list().then(()=>{if(current&&initialSignalId)void inspect(initialSignalId);});return()=>{current=false;listRequest.current++;detailRequest.current++;};},[initialSignalId]);
 async function inspect(id:string,page=0,reset=true){if(draft)drafts.current.set(draft.signalId,draft);if(reset){setDetail(null);setDraft(null);}selected.current=id;const ticket=++detailRequest.current;try{const r=await fetch(endpoint+'?id='+encodeURIComponent(id)+'&historyPage='+page,{cache:'no-store'}),j=await r.json();if(ticket!==detailRequest.current||selected.current!==id)return;if(!r.ok||!j.ok)throw Error(j.error||'Signal detail unavailable.');if(j.actorUserId!==draftIdentity.current){setServerIdentityChanged(true);return;}setDetail(j.detail);if(reset){setDraft(recovered(recovery.read()['update:'+id],drafts.current.get(id)||updateFor(j.detail.signal)));setConflict(null);}return j.detail as SignalDetail;}catch(e){if(ticket===detailRequest.current)setError((e as Error).message);}}
 function issue(index:number,key:keyof SignalIssue,value:string){setIssues(rows=>rows.map((row,i)=>i===index?{...row,[key]:key==='followUpDate'?(value||null):value}:row));}
 function editSignal(value:SignalUpdate){
  recovery.change('update:'+value.signalId,JSON.stringify(value));
  setDraft(value);
 }
 async function save(command:ManualCommand){
  if(sending.current||busy||pending&&pending.operationId!==command.operationId)return;
  sending.current=true;setBusy(true);setError('');setFeedback('');
  setPending(command);
  let knownRejection=false;
  try{const r=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...command,expectedActorId:draftIdentity.current})}),j=await r.json();
   if(!r.ok||!j.ok){knownRejection=r.status<500;if(knownRejection)setPending(null);
    if(r.status===409&&command.action==='UPDATE'){const newest=await inspect(command.signalId,0,false);if(newest)setConflict(newest);}
    throw Error(j.error||'Save was not confirmed.');
   }
   const confirmed=j.records?.[0] as SignalDetail|undefined;if(!confirmed||!j.result?.signalIds?.includes(confirmed.signal.id))throw Error('Canonical readback was missing. Retry the same action.');
   setPending(null);drafts.current.delete(confirmed.signal.id);selected.current=confirmed.signal.id;detailRequest.current++;setDetail(confirmed);setDraft(updateFor(confirmed.signal));setConflict(null);
   setFeedback('Saved to House OS · canonical readback confirmed. '+(j.result.duplicates?String(j.result.duplicates)+' existing issue(s) reused; no duplicate created.':j.result.unchanged?'This update was already recorded.':''));
   recovery.forget(command.action==='REGISTER'?['source','issues']:['update:'+confirmed.signal.id]);
   if(command.action==='REGISTER')setCreate(false);
   await list(command.action==='REGISTER'?0:(workspace?.page||0));
  }catch(e){if(!knownRejection)setPending(command);setError((e as Error).message+' Your entries are preserved.');}
  finally{sending.current=false;setBusy(false);}
 }
 if(serverIdentityChanged||(draftIdentity.current&&user?.id!==draftIdentity.current))return <section className="card"><p role="alert" className="policy">The signed-in account changed. Previous entries are hidden and cannot be submitted by this identity. Return to the original account to continue.</p><button className="btn" onClick={()=>void list()}>Check signed-in account</button></section>;
 if(readDenied)return <section className="card"><p role="alert" className="policy">Authorized management access to Apapacho is required to view manual signal records.</p><button className="btn" onClick={()=>void list()}>Check management access</button></section>;
 const chosen=detail?.signal,meta=chosen?.metrics_json.manual;
 const review=feedbackReview(workspace?.signals??[]);
 const memory=workspace?guestHistory(workspace):[];
 const topics=memory.filter(group=>group.open.length);
 const related=chosen&&memory.find(group=>group.key===topicKey(chosen));
 const others=review.open.filter(row=>row.domain!=='GUEST_EXPERIENCE');
 const date=(value:string)=>Number.isFinite(Date.parse(value))?localSignalDate(new Date(value)):'Date unknown';
 const timeline=(group:typeof memory[number])=><div className={styles.timeline}>
  <p>{group.sources} {group.sources===1?'source':'sources'} · First recorded {date(group.rows[group.rows.length-1].detected_at)} · Latest {date(group.rows[0].detected_at)}</p>
  {group.rows.map(row=>{
   const due=group.due.includes(row),age=signalAge(row.updated_at||row.detected_at);
   return <button type="button" className={styles.report} key={row.id} disabled={locked} aria-pressed={selected.current===row.id} onClick={()=>void inspect(row.id)}>
    <span className={styles.tag} data-tone={row.severity}>{row.severity.toLowerCase()}</span>
    <span className={styles.topic}><strong>{row.title}</strong><span>{date(row.detected_at)} · {row.status.toLowerCase()}{row.followUpDate&&group.open.includes(row)?' · Follow up '+row.followUpDate:''}</span></span>
    <span className={styles.meta}>{due?<b>Review due · {age} days</b>:'Updated '+date(row.updated_at||row.detected_at)}</span>
   </button>;
  })}
 </div>;
 const report=(row:ManualSignal)=>{
  const info=row.metrics_json.manual;
  return <button type="button" className={styles.report} key={row.id} disabled={locked} aria-pressed={selected.current===row.id} onClick={()=>void inspect(row.id)}>
   <span className={styles.tag} data-tone={row.severity}>{row.severity.toLowerCase()}</span>
   <span className={styles.topic}><strong>{row.title}</strong><span>{info.responsibleFunction} · {info.nextAction}</span></span>
   <span className={styles.meta}>{row.status.toLowerCase()}<b>{info.followUpDate?'Follow up '+info.followUpDate:'Recorded '+new Date(info.createdAt).toLocaleDateString('en-US',{timeZone:'America/Mexico_City'})}</b></span>
  </button>;
 };
 return <section className={styles.manual} aria-label="Manual signal management">
  {workspace&&<section className={styles.panel} aria-label="Guest signal history">
   <h2>Guest signals</h2>
   <p><strong>{topics.length} open {topics.length===1?"issue":"issues"} · {topics.filter(g=>g.due.length).length} due for review</strong></p>
   <p>Review each open record after {reviewDays} days without an update. Each report has its own review date. Open a record to see previous actions or save an investigation update.</p>
   {topics.map(group=><details key={group.key} className={styles.archive}>
    <summary>{group.title} · {group.open.length} open{group.rows.length>group.open.length?' · '+(group.rows.length-group.open.length)+' past':''}{group.due.length?' · Review due':''}</summary>
    {timeline(group)}
   </details>)}
  </section>}
  <section className={styles.panel} id="feedback">
   <div className={styles.feedbackHead}><h2>Guest feedback &amp; investigations</h2>
    <div className="actions">{authority.create&&<button className="btn primary" disabled={locked} onClick={()=>setCreate(v=>!v)}>{create?'Hide entry form':'Record Signal'}</button>}<button className="btn" disabled={locked} onClick={()=>void list(workspace?.page||0)}>Refresh saved signals</button></div>
   </div>
   {workspace&&<p>{review.open.length} open · {new Set(review.open.map(s=>s.metrics_json.manual.sourceId)).size} source reports · {review.open.filter(s=>!s.metrics_json.manual.followUpDate).length} without a follow-up date{(workspace.page>0||workspace.hasMore)?' · These record counts cover this page only. Guest issues above include all pages.':''}</p>}
  {recovery.error&&<p role="alert">{recovery.error}</p>}
  {error&&<p role="alert" className="policy">{error}</p>}{feedback&&<p role="status" className="policy">{feedback}</p>}
  {pending&&<div className="actions"><p className="policy">The last action is not confirmed. Retry its exact request before entering another action.</p><button className="btn primary" disabled={busy} onClick={()=>void save(pending)}>Retry same save</button></div>}
  {create&&<section className="card"><div className="cardhead"><h3>Record Signal</h3><span>One source / one or more issues</span></div><form onSubmit={e=>{e.preventDefault();void save({operationId:crypto.randomUUID(),action:'REGISTER',source,issues});}}><fieldset disabled={locked} style={{border:0,padding:0,margin:0,minWidth:0}}>
   <div className="field"><label htmlFor="saved-source">Reuse retained review evidence</label><select id="saved-source" value="" onChange={e=>{const row=workspace?.sources.find(s=>s.id===e.target.value);if(row)setSource(row.payload_json.source);}}><option value="">Choose an existing source, or enter new evidence below</option>{workspace?.sources.map(s=><option key={s.id} value={s.id}>{s.payload_json.source.platform+' · '+s.payload_json.source.text.slice(0,70)}</option>)}</select></div>
   <div className="formgrid"><div className="field"><label htmlFor="source-platform">Source platform</label><input id="source-platform" required maxLength={80} value={source.platform} onChange={e=>setSource({...source,platform:e.target.value})}/></div><div className="field"><label htmlFor="source-stay">Guest stay month, if known</label><input id="source-stay" type="month" value={source.stayMonth||''} onChange={e=>setSource({...source,stayMonth:e.target.value||null})}/></div></div>
   <div className="formgrid"><div className="field"><label htmlFor="source-score">Review score, if known</label><input id="source-score" type="number" min="0" step="any" value={source.score??''} onChange={e=>setSource({...source,score:e.target.value===''?null:Number(e.target.value)})}/></div><div className="field"><label htmlFor="score-scale">Score out of</label><input id="score-scale" type="number" min="1" max="100" step="any" value={source.scoreScale??10} onChange={e=>setSource({...source,scoreScale:Number(e.target.value)})}/></div></div>
   <div className="field"><label htmlFor="source-evidence">Original evidence / reported facts</label><textarea id="source-evidence" required maxLength={20000} value={source.text} onChange={e=>setSource({...source,text:e.target.value})}/></div>
   <p className="policy">Retain the report accurately. Do not invent a publication date, reservation or inspection. This form retains text; it does not archive a screenshot file.</p>
   <div className="field"><label htmlFor="review-url">Review URL, if available</label><input id="review-url" type="url" value={source.url||''} onChange={e=>setSource({...source,url:e.target.value||null})}/></div>
   <div className="formgrid"><div className="field"><label><input type="checkbox" style={{width:'auto'}} checked={source.publicationVerified} onChange={e=>setSource({...source,publicationVerified:e.target.checked,publicationDate:e.target.checked?source.publicationDate:null})}/> Publication date independently verified</label></div><div className="field"><label htmlFor="publication-date">Verified publication date</label><input id="publication-date" type="date" disabled={!source.publicationVerified} value={source.publicationDate||''} onChange={e=>setSource({...source,publicationDate:e.target.value||null})}/></div></div>
   {issues.map((row,index)=><section className="card" key={index}><h3>Issue {index+1}</h3><div className="field"><label htmlFor={'issue-title-'+index}>Title</label><input id={'issue-title-'+index} required maxLength={160} value={row.title} onChange={e=>issue(index,'title',e.target.value)}/></div>
    <div className="field"><label htmlFor={'issue-standard-'+index}>Existing operating Standard</label><select id={'issue-standard-'+index} required value={row.standardId} onChange={e=>issue(index,'standardId',e.target.value)}><option value="">Select an active Apapacho Standard</option>{workspace?.standards.map(s=><option key={s.id} value={s.id}>{s.domain+' · '+s.title}</option>)}</select></div>
    <div className="field"><label htmlFor={'issue-evidence-'+index}>Exact excerpt for this issue</label><textarea id={'issue-evidence-'+index} required value={row.evidence} onChange={e=>issue(index,'evidence',e.target.value)}/></div>
    <div className="formgrid"><div className="field"><label htmlFor={'issue-function-'+index}>Responsible operating function</label><input id={'issue-function-'+index} required value={row.responsibleFunction} onChange={e=>issue(index,'responsibleFunction',e.target.value)}/></div><div className="field"><label htmlFor={'issue-severity-'+index}>Severity</label><select id={'issue-severity-'+index} value={row.severity} onChange={e=>issue(index,'severity',e.target.value)}>{['INFO','WATCH','ATTENTION','CRITICAL'].map(v=><option key={v}>{v}</option>)}</select></div></div>
    <div className="field"><label htmlFor={'issue-action-'+index}>Next required action</label><textarea id={'issue-action-'+index} required value={row.nextAction} onChange={e=>issue(index,'nextAction',e.target.value)}/></div><div className="field"><label htmlFor={'issue-date-'+index}>Optional follow-up date</label><input id={'issue-date-'+index} type="date" value={row.followUpDate||''} onChange={e=>issue(index,'followUpDate',e.target.value)}/></div>
    {issues.length>1&&<button type="button" className="btn" onClick={()=>setIssues(rows=>rows.filter((_,i)=>i!==index))}>Remove issue {index+1}</button>}</section>)}
   <div className="actions"><button type="button" className="btn" disabled={issues.length>=10} onClick={()=>setIssues(rows=>[...rows,emptyIssue()])}>Add another issue from this source</button><button className="btn primary" type="submit">{busy?'Saving…':'Save WATCHING signal(s)'}</button></div>
  </fieldset></form></section>}
  {!workspace?<p role="status">{error?'Guest feedback unavailable.':'Loading guest feedback…'}</p>:<>
   {others.length>0&&<><h3>Other departments</h3>{others.map(report)}</>}
   {review.history.length>0&&<details className={styles.archive}><summary>Resolved and dismissed · {review.history.length}</summary>{review.history.map(report)}</details>}
   {(workspace.page>0||workspace.hasMore)&&<div className={styles.pages}><button className="btn" disabled={locked||workspace.page===0} onClick={()=>void list(workspace.page-1)}>Previous signals</button><span>Page {workspace.page+1}</span><button className="btn" disabled={locked||!workspace.hasMore} onClick={()=>void list(workspace.page+1)}>Next signals</button></div>}
  </>}
  </section>
  {chosen&&detail&&meta&&<section ref={detailRef} className="card" aria-label="Signal detail"><div className="cardhead"><h3>{chosen.title}</h3><span>{chosen.status+' / '+chosen.severity+' · revision '+meta.revision}</span></div>
   {related&&related.rows.length>1&&<details className={styles.archive}><summary>Issue history · {related.rows.length} records · {related.sources} sources</summary>{timeline(related)}</details>}
   <p className="policy">{chosen.domain+' · '+chosen.signal_type+' · '+chosen.polarity}</p><p><b>Standard</b><br/>{detail.standard?.title||'Original Standard unavailable'}{' · '+(detail.standard?.standard_key||chosen.standard_id)}</p>
   <p className="policy" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}><b>Original issue evidence</b><br/>{detail.evidenceExcerpt}</p><p><b>Responsible function</b><br/>{meta.responsibleFunction}</p><p><b>Next required action</b><br/>{meta.nextAction}</p><p>Follow-up: {meta.followUpDate||'Not specified'}</p>
   <p className="policy">Created {when(meta.createdAt)} · {meta.createdBy.actorName+' / '+meta.createdBy.actorRole+' / '+meta.createdBy.actorUserId}</p>
   {detail.source.effectiveMetadata&&<section aria-label="Audited source metadata correction"><p>Guest stay: {monthLabel(detail.source.effectiveMetadata.stayMonth)} — metadata corrected</p><details><summary>Metadata correction provenance</summary><p className="policy">{detail.source.effectiveMetadata.correction.reason} Original recorded month: Unknown. The original source evidence below is unchanged.</p><p className="policy">{when(detail.source.effectiveMetadata.correction.occurredAt)+' · '+detail.source.effectiveMetadata.correction.executor}</p><p className="policy">{'Authorized by '+detail.source.effectiveMetadata.correction.authorizedBy+' · '+detail.source.effectiveMetadata.correction.command}</p><p className="policy">{'Correction receipt: '+detail.source.effectiveMetadata.correction.id+' · Evidence reference: '+detail.source.effectiveMetadata.correction.evidenceReference}</p></details></section>}
   <details open><summary>Original source evidence</summary><p className="policy">Source retained {when(detail.source.occurred_at)} · {detail.source.payload_json.actor.actorName+' / '+detail.source.payload_json.actor.actorUserId}</p><p>{detail.source.payload_json.source.platform+' · score '+(detail.source.payload_json.source.score===null?'Unknown':detail.source.payload_json.source.score+' / '+detail.source.payload_json.source.scoreScale)+' · guest stay '+(detail.source.payload_json.source.stayMonth||'Unknown')}</p><p>Publication: {detail.source.payload_json.source.publicationDate||'Unknown / not verified'} · Source reference: {detail.source.id}</p><p>Review URL: {detail.source.payload_json.source.url?<a href={detail.source.payload_json.source.url} target="_blank" rel="noreferrer">{detail.source.payload_json.source.url}</a>:'Unknown'}</p><p className="policy">At registration, these were reported allegations. See investigation history for subsequent findings. Screenshot file archived: No.</p><p className="policy" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{detail.source.payload_json.source.text}</p></details>
   <h3>Investigation and audit history · newest first</h3>{detail.history.map(h=><section className="policy" key={h.id}><b>{h.payload_json.fromStatus||'Reported'}{' → '+h.payload_json.toStatus}</b><p>{when(h.occurred_at)+' · '+h.payload_json.actor.actorName+' / '+h.payload_json.actor.actorRole+' / '+h.payload_json.actor.actorUserId}</p>{h.payload_json.responsibleFunction&&<p>Responsible function: {h.payload_json.previousResponsibleFunction&&h.payload_json.previousResponsibleFunction!==h.payload_json.responsibleFunction?h.payload_json.previousResponsibleFunction+' → ':''}{h.payload_json.responsibleFunction}</p>}{h.payload_json.note&&<p>{h.payload_json.note}</p>}{h.payload_json.nextAction&&<p>Required action / next step: {h.payload_json.nextAction}</p>}{h.payload_json.followUpDate&&<p>Follow-up: {h.payload_json.followUpDate}</p>}{h.payload_json.actionTaken&&<p>Action: {h.payload_json.actionTaken}</p>}{h.payload_json.verificationEvidence&&<p>Verification: {h.payload_json.verificationEvidence}</p>}{h.payload_json.reason&&<p>Reason: {h.payload_json.reason}</p>}</section>)}
   <div className="actions"><button className="btn" disabled={locked||detail.historyPage===0} onClick={()=>void inspect(chosen.id,detail.historyPage-1,false)}>Newer history</button><span>History page {detail.historyPage+1}</span><button className="btn" disabled={locked||!detail.historyHasMore} onClick={()=>void inspect(chosen.id,detail.historyPage+1,false)}>Older history</button></div>
   {authority.manage&&draft&&<form onSubmit={e=>{e.preventDefault();void save({operationId:crypto.randomUUID(),action:'UPDATE',...draft});}}><fieldset disabled={locked} style={{border:0,padding:0,margin:0,minWidth:0}}><h3>Record investigation / update status</h3><p className="policy">Completing an action does not close a signal. RESOLVED requires completed action and verified supporting evidence. Reopen closed records to WATCHING with a reason.</p>
    <div className="field"><label htmlFor="signal-function">Responsible operating function</label><input id="signal-function" required maxLength={160} value={draft.responsibleFunction||''} onChange={e=>editSignal({...draft,responsibleFunction:e.target.value})}/></div><div className="field"><label htmlFor="signal-status">Status</label><select id="signal-status" value={draft.status} onChange={e=>editSignal({...draft,status:e.target.value as SignalUpdate['status']})}>{statuses.map(s=><option key={s}>{s}</option>)}</select></div>
    <div className="field"><label htmlFor="signal-note">Investigation / update note</label><textarea id="signal-note" required value={draft.note} onChange={e=>editSignal({...draft,note:e.target.value})}/></div>
    <div className="field"><label htmlFor="signal-action">Corrective action taken</label><textarea id="signal-action" value={draft.actionTaken} onChange={e=>editSignal({...draft,actionTaken:e.target.value})}/></div>
    <div className="field"><label htmlFor="signal-verification">Supporting verification evidence</label><textarea id="signal-verification" value={draft.verificationEvidence} onChange={e=>editSignal({...draft,verificationEvidence:e.target.value})}/></div>
    <label><input type="checkbox" checked={draft.verified} onChange={e=>editSignal({...draft,verified:e.target.checked})}/> I verified the completed correction described above</label>
    <div className="field"><label htmlFor="signal-reason">Dismissal / reopening reason</label><textarea id="signal-reason" value={draft.reason} onChange={e=>editSignal({...draft,reason:e.target.value})}/></div>
    <div className="field"><label htmlFor="signal-next">Next required action</label><textarea id="signal-next" required value={draft.nextAction} onChange={e=>editSignal({...draft,nextAction:e.target.value})}/></div>
    <div className="field"><label htmlFor="signal-followup">Follow-up date</label><input id="signal-followup" type="date" value={draft.followUpDate||''} onChange={e=>editSignal({...draft,followUpDate:e.target.value||null})}/></div>
    <button className="btn primary" type="submit">{busy?'Saving…':'Save investigation / status'}</button>
   </fieldset></form>}
   {conflict&&draft&&<section className="policy" role="alert"><h3>Review newer canonical record</h3><p>{'Saved status '+conflict.signal.status+' · revision '+conflict.signal.metrics_json.manual.revision}</p><p>Responsible function: {conflict.signal.metrics_json.manual.responsibleFunction}</p><p>{conflict.signal.metrics_json.manual.nextAction}</p><p>Your notes remain above. Review the saved history before retrying.</p><button className="btn" disabled={locked} onClick={()=>{editSignal({...draft,expectedRevision:conflict.signal.metrics_json.manual.revision,status:conflict.signal.status,responsibleFunction:conflict.signal.metrics_json.manual.responsibleFunction,nextAction:conflict.signal.metrics_json.manual.nextAction,followUpDate:conflict.signal.metrics_json.manual.followUpDate});setConflict(null);setError('');setFeedback('Latest saved status, function, next action and date retained. Your notes remain unsaved; choose any further changes and save explicitly.');}}>Reviewed latest version; keep my notes</button></section>}
  </section>}
 </section>;
}
