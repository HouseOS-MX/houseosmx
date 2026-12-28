'use client';
import type {HouseDayScore} from '@/domain/house-day-score';
import type {DayReading} from '@/lib/use-house-day-score';
import styles from './HouseScoreDetails.module.css';

type Item=HouseDayScore['items'][number];
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit'});
const number=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const labels={MET:'Met',MISSED:'Missed',PARTIAL:'Partial',PENDING:'Pending',NA:'Not due',UNCONFIRMED:'Unconfirmed'};

function Rows({items}:{items:Item[]}){
 return <ul className={styles.rows}>
  {items.map(({area,label,lost,state,detail},index)=><li key={index} data-loss={lost>0||undefined}>
   <div><small>{area}</small><b>{label}</b><p>{detail}</p></div>
   <div className={styles.points}>{lost>0&&<strong>{lost<.01?'−<0.01':'−'+number.format(lost)} pts</strong>}<span>{labels[state]}</span></div>
  </li>)}
 </ul>;
}

export function HouseScoreDetails({score,busy,failed,refresh}:DayReading){
 const items=score?.items??[];
 const deductions=items.filter(item=>item.lost>0).sort((a,b)=>b.lost-a.lost);
 const lost=deductions.reduce((sum,row)=>sum+row.lost,0);
 const pending=items.filter(item=>item.lost===0&&item.state!=='MET'&&item.state!=='NA');
 const met=items.filter(item=>item.state==='MET'&&item.lost===0);
 return <div className={styles.details}>
  <header>
   <div><small>Apapacho · {score?.date??'Operating day'}</small><h2>House score</h2>
    {score&&<p>{score.partial?'Partial · ':''}As of {clock.format(new Date(score.asOf))} Mexico City</p>}</div>
   <button type="button" onClick={refresh} disabled={busy}>Refresh score</button>
  </header>
  {busy&&<p role="status">{score?'Refreshing score…':'Reading today’s score…'}</p>}
  {failed&&<p role="alert">House score unavailable. Refresh to try again.</p>}
  {score&&<>
   <div className={styles.summary}>
    <div><small>Today’s score</small><b>{score.percent===null?'—':score.percent+'%'}</b></div>
    <div><small>Points lost</small><b>{score.percent===null?'—':lost>0&&lost<.01?'<0.01':number.format(lost)}</b></div>
   </div>
   {lost>0&&<p>Only checks due so far count. The ring rounds to whole points. Any deduction keeps it below 100%.</p>}
   {score.partial&&<p>Some checks are unconfirmed. The score is provisional.</p>}
   <h3>Where we lost points</h3>
   {deductions.length?<Rows items={deductions}/>:<p>{score.percent===null?'No confirmed score yet.':'No deductions recorded so far.'}</p>}
   {pending.length>0&&<><h3>Pending or unconfirmed</h3><Rows items={pending}/></>}
   {met.length>0&&<details><summary>Checks met ({met.length})</summary><Rows items={met}/></details>}
  </>}
 </div>;
}
