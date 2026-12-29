'use client';
import type {HouseDayScore} from '@/domain/house-day-score';
import type {DayReading} from '@/lib/use-house-day-score';
import {explainCheck} from './house-score-help';
import styles from './HouseScoreDetails.module.css';

type Item=HouseDayScore['items'][number];
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit'});
const number=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const labels={MET:'Met',MISSED:'Missed',PARTIAL:'Partial',PENDING:'Pending',NA:'No deduction',UNCONFIRMED:'Unconfirmed'};

function pointsLost(lost:number){
 const amount=lost<.01?'<0.01':number.format(lost);
 return '−'+amount+(amount==='1'?' pt':' pts');
}

function Rows({items,formula}:{items:Item[];formula:HouseDayScore['formula']}){
 return <ul className={styles.rows}>
  {items.map(item=><li key={item.key} data-loss={item.lost>0||undefined}>
   <details className={styles.field} data-score-field={item.key}>
    <summary>
     <span className={styles.main}><small>{item.area}</small><b>{item.label}</b><span>{item.detail}</span></span>
     <span className={styles.points}>{item.lost>0&&<strong>{pointsLost(item.lost)}</strong>}<span>{labels[item.state]}</span></span>
    </summary>
    <p>{explainCheck(item,formula)}
      {item.key==='maintenance'&&item.canViewRepairs&&<a href="/tools/maintenance?filter=score">View overdue repairs →</a>}
    </p>
   </details>
  </li>)}
 </ul>;
}

export function HouseScoreDetails({score,busy,failed,refresh}:DayReading){
 const items=score?.items??[];
 const service=score?.formula===4;
 const fixed=service||score?.formula===3;
 const assessed=score?.assessed;
 const lost=items.reduce((sum,row)=>sum+row.lost,0);
 const preflights=items.filter(({key,preflightCount})=>
  (key==='preflight'||key==='birthday')&&Number.isSafeInteger(preflightCount)&&(preflightCount??0)>0);
 const count=preflights.reduce((sum,row)=>sum+(row.preflightCount??0),0);
 const remaining=items.filter(item=>!preflights.includes(item));
 const deductions=remaining.filter(item=>item.lost>0).sort((a,b)=>b.lost-a.lost);
 const pending=remaining.filter(item=>item.lost===0&&item.state!=='MET'&&item.state!=='NA');
 const met=remaining.filter(item=>item.state==='MET'&&item.lost===0);
 return <div className={styles.details}>
  <header>
   <div><small>Apapacho · {score?.date??'Operating day'}</small><h2>{fixed?'Daily House score':'House score'}</h2>
    {score&&<p>{score.partial?'Partial · ':''}As of {clock.format(new Date(score.asOf))} Mexico City</p>}</div>
   <button type="button" onClick={refresh} disabled={busy}>Refresh score</button>
  </header>
  {busy&&<p role="status">{score?'Refreshing score…':'Reading today’s score…'}</p>}
  {failed&&<p role="alert">House score unavailable. Refresh to try again.</p>}
  {score&&<>
   <div className={styles.summary}>
    <details className={styles.field} data-score-field="score">
     <summary><span><small>{fixed?'Provisional score':'Today’s score'}</small><b>{score.percent===null?'—':score.percent+'%'}</b></span></summary>
     <p>The ring starts at 100 and subtracts points lost on checks due so far. It rounds to a whole percent. Any deduction keeps it below 100%. The day closes at 07:00 Mexico City time.</p>
    </details>
    <details className={styles.field} data-score-field="lost">
     <summary><span><small>Points lost</small><b>{score.percent===null?'—':lost>0&&lost<.01?'<0.01':number.format(lost)}</b></span></summary>
     <p>{service?'Each confirmed deduction counts once. Pending and unconfirmed checks cost nothing. The score cannot fall below zero.':fixed?'Each check has a fixed daily limit. Pending and unconfirmed checks cost nothing and do not increase other deductions. The total uses unrounded amounts.':'The sum of confirmed deductions. Each department shares its weight across measured checks. The total uses unrounded values, so the displayed rows may differ slightly. Pending and unconfirmed checks cost nothing.'}</p>
    </details>
    {service?<details className={styles.field} data-score-field="assessed">
     <summary><span><small>Checks assessed</small><b>{score.checksAssessed??'—'}</b></span></summary>
     <p>This counts House measures with a confirmed result, including any outside your access. The scorecard uses the same deductions when the day closes.</p>
    </details>:fixed&&<details className={styles.field} data-score-field="assessed">
     <summary><span><small>Assessed so far</small><b>{typeof assessed==='number'&&Number.isFinite(assessed)?number.format(assessed):'—'} / 100 weekly points</b></span></summary>
     <p>This shows how much of the weekly scorecard today’s checks cover. Daily checks can cover up to 53.15 points. The weekly report also includes measures scored only there.</p>
    </details>}
   </div>
   <p>Tap a field to see what it means and how it’s scored.</p>
   {score.partial&&<p>{fixed?'Some checks are unconfirmed.':'Some checks are unconfirmed. The score is provisional.'}</p>}
   {count>0&&<><h3>Today’s preflights ({count})</h3><Rows items={preflights} formula={score.formula}/></>}
   {(!count||deductions.length>0)&&<h3>{count?'Other points lost':'Where we lost points'}</h3>}
   {deductions.length>0&&<Rows items={deductions} formula={score.formula}/>}
   {lost===0&&<p>{score.percent===null?'No confirmed score yet.':'No deductions recorded so far.'}</p>}
   {pending.length>0&&<><h3>Pending or unconfirmed</h3><Rows items={pending} formula={score.formula}/></>}
   {met.length>0&&<details><summary>Checks met ({met.length})</summary><Rows items={met} formula={score.formula}/></details>}
  </>}
 </div>;
}
