'use client';
import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useEffect,useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {businessPlanReview,canReadBusinessPlan,isBusinessPlanSnapshot,type BusinessPlanSnapshot,type PlanOutcomeReview,type PlannerProgressReview} from '@/domain/business-plan';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import type {LivePlan} from '@/domain/business-plan-live';
import styles from './BusinessPlanCard.module.css';

const dateLabel=(date:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'America/Mexico_City'}).format(new Date(date.length===10?date+'T12:00:00Z':date));
const evidenceTime=(value:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'America/Mexico_City',hourCycle:'h23'}).format(new Date(value));

const planDocuments=[['bp','Business plan'],['weekly','Weekly Execution Control (Apapacho roadmap)'],['strategy','Master Strategy']] as const;

function PlannerProgress({progress,automatic=false,stale=false}:{progress:PlannerProgressReview;automatic?:boolean;stale?:boolean}){
 return <div className={styles.plannerProgress} role="region" aria-label="Planner reported progress">
  <div className={styles.progressHeading}><strong>Planner-reported delivery · Apapacho Q4</strong></div>
  <dl className={styles.progressCounts}>
   <div data-progress-state="COMPLETED"><dt><i aria-hidden="true"/>Completed</dt><dd><strong>{progress.counts.completed}</strong><span> / {progress.coverage.observed} items</span></dd></div>
   <div data-progress-state="OVERDUE"><dt><i aria-hidden="true"/>Overdue</dt><dd><strong>{progress.counts.overdue}</strong><span> items</span></dd></div>
   <div data-progress-state="UNDATED"><dt><i aria-hidden="true"/>Finish date missing</dt><dd><strong>{progress.counts.undated}</strong><span> open items</span></dd></div>
   {progress.counts.otherOpen>0&&<div data-progress-state="OPEN"><dt><i aria-hidden="true"/>Other open</dt><dd><strong>{progress.counts.otherOpen}</strong><span> items</span></dd></div>}
  </dl>
  <p className={styles.progressClock}>Planner read <time dateTime={progress.observedAt}>{evidenceTime(progress.observedAt)} CDMX</time> · {automatic?stale?'Sync overdue · last confirmed tasks':'Automatic sync':'Manual snapshot'}</p>
 </div>;
}

function PlannerDetails({progress}:{progress:PlannerProgressReview}){
 return <section aria-label="Planner progress details">
  <h3>Planner-reported delivery</h3><p>The saved review covered {progress.coverage.observed} items on <time dateTime={progress.observedAt}>{evidenceTime(progress.observedAt)} CDMX</time>. Task counts use the live board’s reported completion and overdue flags; separate items with the same title remain separate. This is not a weighted progress score or verified business benefit.</p>
  <h3>Overdue in Planner on {dateLabel(progress.observedAt)} · {progress.counts.overdue}</h3><ul className={styles.plannerItems}>{progress.overdueItems.map((item,index)=><li key={index}>{item.title} <span>· Finish {dateLabel(item.finish)}</span></li>)}</ul>
  <h3>Completed in Planner · {progress.counts.completed}</h3><ul className={styles.plannerItems}>{progress.completedItems.map((item,index)=><li key={index}>{item.title} <span>· {item.finish?`Finish ${dateLabel(item.finish)}`:'Finish unavailable'}</span></li>)}</ul>
  <p>{progress.counts.undated} other open items have no finish date recorded in Planner. Their missing dates do not establish that they are overdue. Completion reports and linked acceptance evidence are separate.</p>
  <p>This dated review is preserved separately from subsequent Planner readings.</p>
 </section>;
}

function OutcomeEvidence({review}:{review:PlanOutcomeReview}){
 const [expanded,setExpanded]=useState<string|null>(null);
 return <><div className={styles.columnHead} aria-hidden="true"><span>Outcome</span><span>Recorded result</span><span>Next action</span></div><ul className={styles.outcomes} aria-label="Five Q4 outcomes">{review.items.map(item=><li className={styles.outcomeRow} key={item.id}>
  <h3>{item.label}</h3>
  <div className={styles.result}>{item.signal?<div className={styles.outcomeSignal} data-evidence-kind={item.signal.kind} role="group" aria-label={item.result}><span className={styles.signalMark} aria-hidden="true"/><p aria-hidden="true"><strong>{item.signal.value}</strong> <span>{item.signal.label}</span></p></div>:<p>{item.result}</p>}<span className={styles.rowLabel}>{item.period}</span></div>
  <p className={styles.next}><b>Next · {item.responsibility}:</b> {item.nextAction}</p>
  <button className={styles.proofToggle} type="button" aria-label={`${item.label} evidence`} aria-expanded={expanded===item.id} aria-controls={`business-plan-outcome-${item.id}`} onClick={()=>setExpanded(value=>value===item.id?null:item.id)}><span aria-hidden="true">{expanded===item.id?'−':'+'}</span></button>
  <div className={styles.outcomeProof} id={`business-plan-outcome-${item.id}`} hidden={expanded!==item.id}>
   <ul>{item.proof.map((proof,index)=><li key={index}><p>{proof.text}</p>{proof.url?<a href={proof.url}>{proof.source} ↗</a>:<span>{proof.source}</span>}<span className={styles.proofTime}> · Source as of <time dateTime={proof.asOf}>{evidenceTime(proof.asOf)} CDMX</time></span></li>)}</ul>
  </div>
 </li>)}</ul></>;
}

function CurrentResults({live}:{live:LivePlan}){
 const p=live.planner;
 return <>
  {p?<><PlannerProgress progress={p} automatic stale={live.stale}/>
   <details className={styles.audit}><summary>Planner tasks · {p.coverage.observed-p.counts.completed} open</summary>
    <p>Finish dates use Mexico City time. Each task counts once, including separate tasks with the same title.</p>
    <ul className={styles.plannerItems}>{[...p.currentTasks].sort((a,b)=>Number(a.percentComplete===100)-Number(b.percentComplete===100)||(a.finish??'z').localeCompare(b.finish??'z')).map((t,i)=><li key={i}>{t.title} <span>· {t.percentComplete}% · {t.finish?dateLabel(t.finish):'No finish date'}</span></li>)}</ul>
   </details></>:<p role="status">Planner sync unavailable. See the dated snapshot in history.</p>}
  {live.outcomes.length>0&&live.from&&live.through&&<>
   <p className={styles.progressClock}>House OS · {dateLabel(live.from)}–{dateLabel(live.through)} · Closed days · Read {evidenceTime(live.readAt)} CDMX</p>
   <div className={styles.columnHead} aria-hidden="true"><span>Outcome</span><span>House OS evidence</span><span>Next action</span></div>
   <ul className={styles.outcomes} aria-label="House OS results">{live.outcomes.map(row=><li className={styles.outcomeRow} key={row.area}><h3>{row.area}</h3><div className={styles.result}><p>{row.result}</p></div><p className={styles.next}>{row.next}</p></li>)}</ul>
  </>}
 </>;
}

export function BusinessPlanSummary({snapshot,operatingDate,live}:{snapshot:BusinessPlanSnapshot;operatingDate:string|null;live?:LivePlan|null}){
 const review=businessPlanReview(snapshot,operatingDate),{period,tasks,schedule}=review;
 const plannerProgress=live===undefined?review.plannerProgress:live?.planner;
 return <section className={`card ${styles.card}`} aria-labelledby="business-plan-title">
  <div className={styles.heading}><span className={styles.eyebrow}>Q4 business plan · 2026</span><a href={snapshot.sources.weekly.url}>Roadmap ↗</a></div>
  <h2 id="business-plan-title" className={styles.outcome}>Results &amp; next actions</h2>
  {live?<CurrentResults live={live}/>:live===null?<p role="status">Current results unavailable. See history below.</p>:plannerProgress?<PlannerProgress progress={plannerProgress}/>:<div className={styles.scheduleLine} data-schedule-state={schedule.state} aria-label="Roadmap schedule" aria-describedby="business-plan-schedule-evidence">
   <span className={styles.scheduleSymbol} aria-hidden="true">{schedule.state==='ON_TRACK'?'✓':schedule.state==='AT_RISK'?'!':schedule.state==='BEHIND'?'!':'?'}</span>
   <div className={styles.scheduleAssessment}><span className={styles.scheduleCaption}>This week’s delivery</span><strong className={styles.scheduleState} data-plan-schedule={schedule.state}>{schedule.state==='ON_TRACK'?'On track':schedule.state==='AT_RISK'?'At risk':schedule.state==='BEHIND'?'Behind':'Awaiting confirmation'}</strong></div>
   <div className={styles.scheduleDates}>{schedule.state!=='AWAITING_CONFIRMATION'&&<span>Reviewed <time dateTime={schedule.asOf}>{dateLabel(schedule.asOf)}</time> · Manual assessment</span>}
   {period?<span>{dateLabel(period.start)}–{dateLabel(period.end)} · Due {dateLabel(period.end)}{schedule.daysRemaining!==null&&<> · {schedule.daysRemaining===0?'Due today':`${schedule.daysRemaining} calendar day${schedule.daysRemaining===1?'':'s'} to due date`}</>}</span>:<span>Roadmap period unavailable</span>}</div>
  </div>}
  {live!==undefined?<details className={styles.audit}><summary>History · original Planner snapshot &amp; reviewed outcomes</summary>
   {review.plannerProgress&&<><PlannerProgress progress={review.plannerProgress}/><PlannerDetails progress={review.plannerProgress}/></>}
   {review.outcomes&&<OutcomeEvidence review={review.outcomes}/>}
  </details>:<>
  {review.outcomes?.items.some(item=>item.signal)&&<p className={styles.evidenceLegend}><span><i data-evidence-kind="MEASURED" aria-hidden="true"/>Measured result</span><span><i data-evidence-kind="RECORDED" aria-hidden="true"/>Recorded delivery / milestone</span><span>Dated evidence · not this week’s delivery rating</span></p>}
  {review.outcomes?<OutcomeEvidence review={review.outcomes}/>:<p className={styles.status}>Reviewed outcome evidence is unavailable. The original source commitments remain below.</p>}
  </>}
  <div className={styles.weeklyFocus}>
   {period?<p><b>Weekly focus · {dateLabel(period.start)}–{dateLabel(period.end)}:</b> {review.outcome}</p>:<p>{operatingDate?'No commitments cover this date in the dated import. This does not establish that no work is due.':'House operating date unavailable. Current commitments cannot be selected.'}</p>}
  </div>
  <details className={styles.details}><summary><strong>Open weekly plan <span className={styles.arrow} aria-hidden="true">→</span></strong><span className={styles.caption}>Roadmap imported {dateLabel(snapshot.importedAt)} · Manual update</span></summary>
   {live===undefined&&plannerProgress&&<PlannerDetails progress={plannerProgress}/>}
   <p id="business-plan-schedule-evidence"><b>Schedule assessment:</b> {schedule.reason} Reviewed <time dateTime={schedule.asOf}>{evidenceTime(schedule.asOf)} CDMX</time> · Manual update. {review.confirmedDate?`Time remaining uses the confirmed House date ${dateLabel(review.confirmedDate)}; it measures calendar time, not completed work.`:'Time remaining cannot be established without a confirmed House date.'}</p>
   {schedule.proof.length>0&&<ul>{schedule.proof.map((proof,index)=><li key={index}><p>{proof.text}</p><a href={proof.url}>{proof.source} ↗</a> · <time dateTime={proof.asOf}>{evidenceTime(proof.asOf)} CDMX</time></li>)}</ul>}
   <section className={styles.management} aria-labelledby="business-plan-review"><h3 id="business-plan-review">Next management action</h3><p>{review.managementAction}</p><p className={styles.caption}>Blank workbook fields do not prove that no one is accountable in practice. Management must confirm the owner and verifier within existing authority; no assignment is changed here.</p></section>
   {period&&<p className={styles.caption}>{tasks.length} source commitments · Due {dateLabel(period.end)} · {review.accountability}. The Q4 evidence above retains its own periods; it is not this week’s measured achievement.</p>}
   {period&&<section aria-labelledby="business-plan-proof-gate"><h3 id="business-plan-proof-gate">This week’s shared roadmap proof gate</h3><p id="business-plan-proof-evidence">{period.acceptance}</p></section>}
   {tasks.length?<ol className={styles.commitments} aria-label="This week’s source commitments">{review.commitments.map(task=>{const matches=plannerProgress?.currentTasks.filter(item=>item.title===task.task);const reported=matches?.length===1?matches[0]:null;return <li key={task.id} aria-describedby={period?'business-plan-proof-evidence':undefined}><div className={styles.taskHeading}><span>{task.id}</span><strong>{task.task}</strong></div><p className={styles.taskMeta}>Roadmap due {dateLabel(task.due)} · Workbook owner: {task.owner||'not recorded'} · Workbook verifier: {task.verifier||'not recorded'}</p><p><b>Evidence to review:</b> {task.review.evidence}</p><p><b>Next review step:</b> {task.review.nextStep}</p><p className={styles.caption}>{reported?`Planner reports ${reported.percentComplete}% complete · ${reported.finish?`Finish ${dateLabel(reported.finish)}`:'Finish date not recorded in Planner'}. `:''}Workbook import status: {task.status}. The shared roadmap acceptance gate remains separate from reported progress.</p></li>})}</ol>:null}
   <details className={styles.audit}><summary>Source evidence &amp; import limits</summary>
   {period&&<p>Roadmap period {period.number}: {period.title}. <a href={snapshot.sources.weekly.url}>Open Weekly Execution Control ↗</a></p>}
   <p><b>Historical workbook reconciliation:</b> {snapshot.reconciliation}</p><p>{snapshot.targetDecision}</p><p>{snapshot.governance}</p>
   <p>OneDrive retains the original task commitments and acceptance gates. The separately dated Planner reading supplies reported delivery progress. Neither source is changed here. Deployed capability, routine staff use and verified business results remain separate; no weighted completion percentage is inferred.</p>
   <p>The original OneDrive roadmap and its acceptance decisions remain dated imports. Planner updates task progress separately. House OS shows operating evidence for up to seven closed service days within Q4, starting at 07:00 in Mexico City.</p>
   {review.outcomes&&<p>Outcome evidence review: <time dateTime={review.outcomes.reviewedAt}>{evidenceTime(review.outcomes.reviewedAt)} CDMX</time>. Each proof keeps its own source clock and period. This review does not renew source confirmation, approve a target or update any operating record.</p>}
   <ul>{planDocuments.map(([key,label])=>{const source=snapshot.sources[key];return <li key={key}><a href={source.url}>{label} ↗</a><span> · {source.version} · Source modified {dateLabel(source.modifiedAt)}</span></li>})}</ul>
   <p className={styles.caption}>Import {snapshot.snapshotId} · Evidence read {dateLabel(snapshot.importedAt)}. Blank owners/verifiers are not recorded in this import; no responsibilities or dates have been changed.</p>
   </details>
  </details>
 </section>;
}

export function BusinessPlanCard({operatingDate}:{operatingDate:string|null}){
 const waiting=useDeferInitialDashboardRead();
 const {user,profile,verification}=useAccessSession();
 const allowed=verification==='AUTHENTICATED'&&canReadBusinessPlan(user,profile),scope=clientSecurityIdentity(user,profile);
 const [attempt,setAttempt]=useState(0),[result,setResult]=useState<{scope:string;snapshot:BusinessPlanSnapshot;live?:LivePlan|null}|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{
  setResult(null);setFailed(false);if(!allowed||waiting)return;
  let active=true,busy=false,last=0;const controller=new AbortController();
  const refresh=()=>{
   if(busy)return;
   busy=true;last=Date.now();
  void fetch('/api/operations/business-plan',{cache:'no-store',signal:controller.signal}).then(async response=>{
   if(!response.ok)throw new Error('Saved import unavailable');
   const value=await response.json();if(value?.ok!==true||!isBusinessPlanSnapshot(value.snapshot))throw new Error('Saved import invalid');
   if(active){setResult({scope,snapshot:value.snapshot,live:value.live});setFailed(false)}
  }).catch(()=>{if(active){setResult(null);setFailed(true)}}).finally(()=>{busy=false});
  };
  refresh();
  const visible=()=>{if(document.visibilityState==='visible'&&Date.now()-last>=300000)refresh()};
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',visible);
  const timer=typeof document!=='undefined'?window.setInterval(visible,300000):undefined;
  return()=>{active=false;controller.abort();if(typeof document!=='undefined'){document.removeEventListener('visibilitychange',visible);window.clearInterval(timer)}};
 },[allowed,scope,attempt,waiting]);
 if(!allowed)return null;
 if(result?.scope===scope)return <BusinessPlanSummary snapshot={result.snapshot} operatingDate={operatingDate} live={result.live}/>;
 return <section className={`card ${styles.card}`} aria-label="Business plan and progress"><h2>Business plan &amp; progress</h2><p role="status">{failed?'Saved plan import unavailable. No progress is confirmed.':'Loading saved plan import…'}</p>{failed&&<button type="button" className="btn" onClick={()=>setAttempt(value=>value+1)}>Retry saved import</button>}</section>;
}
