'use client';
import {useEffect,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {businessPlanTasksForDate,canReadBusinessPlan,isBusinessPlanSnapshot,type BusinessPlanSnapshot} from '@/domain/business-plan';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import styles from './BusinessPlanCard.module.css';

const dateLabel=(date:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Mexico_City'}).format(new Date(date.length===10?date+'T12:00:00Z':date));

export function BusinessPlanSummary({snapshot,operatingDate}:{snapshot:BusinessPlanSnapshot;operatingDate:string|null}){
 const tasks=businessPlanTasksForDate(snapshot,operatingDate),planner=snapshot.sources.planner,period=snapshot.periods.find(row=>Boolean(operatingDate&&row.start<=operatingDate&&operatingDate<=row.end));
 return <section className={`card ${styles.card}`} aria-labelledby="business-plan-title">
  <div className={styles.heading}><h2 id="business-plan-title">Business plan &amp; progress</h2><a href={planner.url}>OneDrive planner ↗</a></div>
  {period?<p className={styles.period}><strong>Roadmap period {period.number} · {period.title}</strong> · {dateLabel(period.start)}–{dateLabel(period.end)}</p>:operatingDate?<p className={styles.period}>No roadmap period covers {dateLabel(operatingDate)} in this import.</p>:<p className={styles.period}>House operating date unavailable. Current commitments cannot be selected.</p>}
  <p className={styles.status}>Progress awaiting reconciliation <span>· Next source deadline: {period?dateLabel(period.end):'unavailable'}</span></p>
  <details className={styles.details}><summary>Details · roadmap &amp; impact <span>Dated import: {dateLabel(snapshot.importedAt)} · Manual refresh · Not live</span></summary>
   <p><a href={snapshot.sources.weekly.url}>Open Apapacho Weekly Execution Control ↗</a> · This roadmap is the timing and proof-gate source.</p>
   {tasks.length?<ul className={styles.commitments}>{tasks.map(task=><li key={task.id}><strong>{task.task}</strong><span>{task.id} · Due {dateLabel(task.due)} · Owner: {task.owner||'not recorded'}</span><span>Planner: {task.status} · Actual outcome: unconfirmed · Verifier: {task.verifier||'not recorded'}</span></li>)}</ul>:operatingDate?<p>No commitments cover this date in the dated import. This does not establish that no work is due.</p>:null}
   {period&&<p><strong>This period’s proof gate:</strong> {period.acceptance}</p>}
   <h3>Proposed impact areas · results unconfirmed</h3><dl className={styles.impact}><dt>Money</dt><dd>Revenue target basis requires reconciliation. Financial improvement is not measured by this import.</dd><dt>Operations</dt><dd>Verified closure and normal workflow use require dated operating evidence.</dd><dt>Scalability</dt><dd>Reduced avoidable owner dependence requires the October baseline and comparable intervention results.</dd></dl>
   <p>{snapshot.reconciliation}</p><p>{snapshot.targetDecision}</p><p>{snapshot.governance}</p>
   <p>All Tasks in OneDrive remains the task source. Deployed capability, routine staff use and verified business results are separate. No overall completion percentage is inferred.</p>
   <p>This is a reviewed manual import, not an automatically updated plan. Reloading this card rereads the same saved import. A newer OneDrive edit appears here only after a new source review and import is approved.</p>
   <ul>{Object.entries(snapshot.sources).map(([key,source])=><li key={key}><a href={source.url}>{key==='bp'?'Business plan':key==='weekly'?'Weekly Execution Control (Apapacho roadmap)':key==='threeWeekly'?'Three-hostel weekly checklist (derived)':key==='strategy'?'Master Strategy':key==='scorecards'?'Scorecard (context only)':'Operational planner'} ↗</a><span> · {source.version} · Source modified {dateLabel(source.modifiedAt)}</span></li>)}</ul>
   <p className={styles.caption}>Import {snapshot.snapshotId} · Evidence read {dateLabel(snapshot.importedAt)}. Blank owners/verifiers remain unassigned; no responsibilities or dates have been changed.</p>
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
