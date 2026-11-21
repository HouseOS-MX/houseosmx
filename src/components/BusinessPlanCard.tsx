'use client';
import {useEffect,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {businessPlanReview,canReadBusinessPlan,isBusinessPlanSnapshot,type BusinessPlanSnapshot,type PlanPeriodReview} from '@/domain/business-plan';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import styles from './BusinessPlanCard.module.css';

const dateLabel=(date:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Mexico_City'}).format(new Date(date.length===10?date+'T12:00:00Z':date));

const capitalLabels:Record<string,string>={Money:'Financial capital',Operations:'Operational capital',Scalability:'Scalability capital'};
function CapitalIcon({label}:{label:string}){
 return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{label==='Money'?<><rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 9h16M8 13h3m-3 4h3m4-4h1m-1 4h1"/></>:label==='Operations'?<><path d="M3 6h18M3 12h18M3 18h18"/><circle cx="8" cy="6" r="2" fill="var(--paper)"/><circle cx="16" cy="12" r="2" fill="var(--paper)"/><circle cx="10" cy="18" r="2" fill="var(--paper)"/></>:label==='Scalability'?<><rect x="9" y="3" width="6" height="5" rx=".5"/><path d="M12 8v4M5 16v-4h14v4"/><rect x="2" y="16" width="6" height="5" rx=".5"/><rect x="16" y="16" width="6" height="5" rx=".5"/></>:<rect x="4" y="4" width="16" height="16"/>}</svg>;
}
function CapitalImpact({guidance}:{guidance:PlanPeriodReview}){
 const [expanded,setExpanded]=useState<string|null>(null),change=guidance.comparison.find(item=>item.label==='Measured change');
 if(!guidance.impact.length)return null;
 return <section className={styles.capital} aria-labelledby="business-plan-capital"><div className={styles.capitalHeading}><h3 id="business-plan-capital">Capital sought</h3><span>Measured change: <b>{change?.title||'Not recorded in import'}</b></span></div><div className={styles.capitalGrid}>{guidance.impact.map((item,index)=><div className={styles.capitalItem} key={item.label}><button type="button" aria-expanded={expanded===item.label} aria-controls={`business-plan-capital-${index}`} onClick={()=>setExpanded(value=>value===item.label?null:item.label)}><CapitalIcon label={item.label}/><strong>{capitalLabels[item.label]??item.label}</strong><span className={styles.capitalToggle} aria-hidden="true">{expanded===item.label?'−':'+'}</span></button><div className={styles.capitalTrack} role="img" aria-label="Progress position unknown; not yet measured"><span>Not yet measured</span></div><div className={styles.capitalProof} id={`business-plan-capital-${index}`} hidden={expanded!==item.label}><dl className={styles.capitalReadout}><div><dt>Target</dt><dd>{item.target||'Not recorded in import'}</dd></div><div><dt>Remaining proof</dt><dd>{item.remainingEvidence||'Not specified in import'}</dd></div></dl><p>{item.text}</p></div></div>)}</div></section>;
}

export function BusinessPlanSummary({snapshot,operatingDate}:{snapshot:BusinessPlanSnapshot;operatingDate:string|null}){
 const review=businessPlanReview(snapshot,operatingDate),{period,tasks}=review,planner=snapshot.sources.planner;
 return <section className={`card ${styles.card}`} aria-labelledby="business-plan-title">
  <div className={styles.heading}><span className={styles.eyebrow}>Q4 business plan · {period?`${dateLabel(period.start)}–${dateLabel(period.end)}`:'Period unavailable'}</span><a href={snapshot.sources.weekly.url}>Roadmap ↗</a></div>
  <h2 id="business-plan-title" className={styles.outcome}>{review.outcome}</h2>
  {period?<div className={styles.readout}><span><strong>{tasks.length} commitments</strong> · Due {dateLabel(period.end)}</span><span>{review.accountability}</span><span>Change: <strong>UNCONFIRMED</strong></span></div>:<p className={styles.readout}>{operatingDate?'No commitments cover this date in the dated import. This does not establish that no work is due.':'House operating date unavailable. Current commitments cannot be selected.'}</p>}
  <p className={styles.status}><b>Management next:</b> {review.managementAction}</p>
  {tasks.length>0&&<ul className={styles.compactCommitments} aria-label="Current source commitments">{tasks.map(task=><li key={task.id}><span>{task.id}</span><span>{task.task}</span></li>)}</ul>}
  {review.guidance&&<CapitalImpact guidance={review.guidance}/>}
  <details className={styles.details}><summary><strong>Open weekly plan <span className={styles.arrow} aria-hidden="true">→</span></strong><span className={styles.caption}>Imported {dateLabel(snapshot.importedAt)} · Manual update</span></summary>
   <section className={styles.management} aria-labelledby="business-plan-review"><h3 id="business-plan-review">Next management action</h3><p>{review.managementAction}</p><p className={styles.caption}>Blank planner fields do not prove that no one is accountable in practice. Management must confirm the owner and verifier within existing authority; no assignment is changed here.</p></section>
   {period&&<section aria-labelledby="business-plan-proof-gate"><h3 id="business-plan-proof-gate">This week’s shared roadmap proof gate</h3><p id="business-plan-proof-evidence">{period.acceptance}</p></section>}
   {tasks.length?<ol className={styles.commitments} aria-label="This week’s source commitments">{review.commitments.map(task=><li key={task.id} aria-describedby={period?'business-plan-proof-evidence':undefined}><div className={styles.taskHeading}><span>{task.id}</span><strong>{task.task}</strong></div><p className={styles.taskMeta}>Due {dateLabel(task.due)} · Source owner: {task.owner||'not recorded'} · Source verifier: {task.verifier||'not recorded'}</p><p><b>Evidence to review:</b> {task.review.evidence}</p><p><b>Next review step:</b> {task.review.nextStep}</p><p className={styles.caption}>Imported planner status: {task.status} · Actual progress unconfirmed. The shared roadmap proof gate above applies.</p></li>)}</ol>:null}
   <section aria-labelledby="business-plan-impact"><h3 id="business-plan-impact">What would demonstrate a useful result?</h3>{review.guidance?<div className={styles.comparison}>{review.guidance.comparison.map(item=><div key={item.label}><span>{item.label}</span><strong>{item.title}</strong><small>{item.note}</small></div>)}</div>:<p>Use this period’s source proof gate to establish the baseline, observed result and supported business effect. This import does not verify measured improvement.</p>}</section>
   <details className={styles.audit}><summary>Source evidence &amp; import limits</summary>
   {period&&<p>Roadmap period {period.number}: {period.title}. <a href={snapshot.sources.weekly.url}>Open Weekly Execution Control ↗</a></p>}
   <p>{snapshot.reconciliation}</p><p>{snapshot.targetDecision}</p><p>{snapshot.governance}</p>
   <p>All Tasks in OneDrive remains the task source. Deployed capability, routine staff use and verified business results are separate. No overall completion percentage is inferred.</p>
   <p>This is a reviewed manual import, not an automatically updated plan. Reloading this card rereads the same saved import. A newer OneDrive edit appears here only after a new source review and import is approved.</p>
   <ul>{Object.entries(snapshot.sources).map(([key,source])=><li key={key}><a href={source.url}>{key==='bp'?'Business plan':key==='weekly'?'Weekly Execution Control (Apapacho roadmap)':key==='threeWeekly'?'Three-hostel weekly checklist (derived)':key==='strategy'?'Master Strategy':key==='scorecards'?'Scorecard (context only)':'Operational planner'} ↗</a><span> · {source.version} · Source modified {dateLabel(source.modifiedAt)}</span></li>)}</ul>
   <p className={styles.caption}>Import {snapshot.snapshotId} · Evidence read {dateLabel(snapshot.importedAt)}. Blank owners/verifiers are not recorded in this import; no responsibilities or dates have been changed.</p>
   <a href={planner.url}>Review original tasks in OneDrive ↗</a>
   </details>
  </details>
 </section>;
}

export function BusinessPlanCard({operatingDate}:{operatingDate:string|null}){
 const {user,profile,verification}=useAccessSession();
 const allowed=verification==='AUTHENTICATED'&&canReadBusinessPlan(user,profile),scope=clientSecurityIdentity(user,profile);
 const [attempt,setAttempt]=useState(0),[result,setResult]=useState<{scope:string;snapshot:BusinessPlanSnapshot}|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{
  setResult(null);setFailed(false);if(!allowed)return;
  let active=true;const controller=new AbortController();
  void fetch('/api/operations/business-plan',{cache:'no-store',signal:controller.signal}).then(async response=>{
   if(!response.ok)throw new Error('Saved import unavailable');
   const value=await response.json();if(value?.ok!==true||!isBusinessPlanSnapshot(value.snapshot))throw new Error('Saved import invalid');
   if(active)setResult({scope,snapshot:value.snapshot});
  }).catch(()=>{if(active)setFailed(true)});
  return()=>{active=false;controller.abort()};
 },[allowed,scope,attempt]);
 if(!allowed)return null;
 if(result?.scope===scope)return <BusinessPlanSummary snapshot={result.snapshot} operatingDate={operatingDate}/>;
 return <section className={`card ${styles.card}`} aria-label="Business plan and progress"><h2>Business plan &amp; progress</h2><p role="status">{failed?'Saved plan import unavailable. No progress is confirmed.':'Loading saved plan import…'}</p>{failed&&<button type="button" className="btn" onClick={()=>setAttempt(value=>value+1)}>Retry saved import</button>}</section>;
}
