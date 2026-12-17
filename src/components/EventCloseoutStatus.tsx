import React from 'react';
import {debriefProgress,eventCloseout,eventResultComplete} from '@/domain/event-closeout';
import type {CalendarEvent,EventPlan} from '@/domain/tools';

const stamp=(value:string|null)=>value?new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(value)):'Cannot calculate';
const elapsed=(minutes:number|null)=>minutes===null?'':minutes<60?`${minutes}m`:`${Math.floor(minutes/60)}h ${minutes%60}m`;

export function EventCloseoutStatus({event,plan,now,canEditDebrief=false}:{event:CalendarEvent;plan:EventPlan;now?:Date;canEditDebrief?:boolean}){
 const closeout=eventCloseout(event,plan,now),status=closeout.status==='OVERDUE'?`OVERDUE · ${elapsed(closeout.overdueMinutes)}`:closeout.status.replaceAll('_',' ');
 const {missing,total,filled}=debriefProgress(plan.debrief);
 const measures=plan.successMeasures||[];
 const pending=measures.filter(row=>!eventResultComplete(row,plan.performance));
 const recorded=Boolean(plan.performance?.recordedAt||measures.some(row=>row.actual!==undefined||row.explanation?.trim())||
  Object.entries(plan.performance?.facts||{}).some(([key,fact])=>key!=='FULL_NIGHT_BAR_REVENUE'&&fact?.value!==undefined));
 const hasDebrief=filled>0||plan.debrief?.notes?.trim()||plan.debrief?.standardRevisionNeeded;
 return <section className="card tool-full" aria-label="Event closeout">
  <div className="cardhead"><h3>Event closeout</h3><span>{status}</span></div>
  <div className="event-result-values">
   <div><span>Closeout owner</span><b>{closeout.owner||'OWNER MISSING'}</b></div>
   <div><span>Due</span><b>{stamp(closeout.dueAt)}</b></div>
   <div><span>Results</span><b>{closeout.resultsComplete?'Complete':recorded?'Saved · incomplete':'Missing'}</b></div>
   <div><span>Debrief</span><b>{closeout.debriefComplete?'Complete':hasDebrief?'Saved · '+filled+' of '+total:'Missing'}</b></div>
  </div>
  {pending.length>0&&<p className="policy">Still needed for results · {pending.map(row=>row.name).join(' · ')}</p>}
  {hasDebrief&&missing.length>0&&<p className="policy">Still needed for debrief · {missing.map(([key,label],i)=><React.Fragment key={key}>{i>0?' · ':''}{canEditDebrief?<a href={'#event-debrief-'+key}>{label}</a>:label}</React.Fragment>)}. Your saved answers are retained.</p>}
  {closeout.completedAt&&<p className="event-result-meta">First completed: {stamp(closeout.completedAt)} · Original due: {stamp(closeout.dueAt)}</p>}
  {closeout.ownerMissing&&<p className="policy">OWNER MISSING · Assign the named Event Lead on the occurrence. House OS does not substitute Management.</p>}
  {closeout.reason&&<p className="policy">{closeout.reason}</p>}
 </section>;
}
