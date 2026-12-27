'use client';
import {useId,useRef,useState,type CSSProperties} from 'react';
import {operatingDateFor} from '@/domain/operating-day';
import {occupancyDays,occupancyIndicator,type OverviewOccupancy} from '@/domain/overview-occupancy';
import {CLOUDBEDS_DISPLAY_MS} from '@/domain/cloudbeds-display';
import {OVERVIEW_OPERATIONAL_REFRESH_MS,useOverviewSource} from '@/lib/use-overview-source';
import styles from './OverviewOccupancy.module.css';

const stamp=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const dateLabel=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',month:'short',day:'numeric'});

export function OverviewOccupancy({accessScope}:{accessScope:string}){
 const source=useOverviewSource<OverviewOccupancy>({key:'overview-occupancy',url:'/api/operations/overview-occupancy',refreshMs:OVERVIEW_OPERATIONAL_REFRESH_MS,accessScope});
 const dialog=useRef<HTMLDialogElement>(null),title=useId();
 const [selected,setSelected]=useState<string|null>(null);
 const data=source.value,now=new Date(),date=operatingDateFor(now);
 const stale=data&&(source.state!=='CURRENT'||now.getTime()-Date.parse(data.asOf)>CLOUDBEDS_DISPLAY_MS);
 const labels=occupancyDays(date).map(day=>{
  const reading=data?.days.find(row=>row.date===day.date);
  const indicator=reading&&occupancyIndicator(reading,day.target);
  const status=!reading?source.latestAttempt===null?'Loading':'Unavailable':stale?'Stale':indicator?.tone==='met'?'On target':indicator?.tone==='watch'?'Watch':'Below target';
  return {...day,reading,indicator,status};
 });
 const active=labels.find(day=>day.date===selected);
 return <div role="region" className={styles.row} aria-label="Booked occupancy">
  <div className={styles.label}>Occupancy{stale&&<small>Stale</small>}{!data&&<small>{source.latestAttempt===null?'Loading':'Unavailable'}</small>}</div>
  {labels.map(({date,label,target,reading,indicator,status})=>
   <button type="button" className={styles.day} key={date} aria-haspopup="dialog"
    aria-label={label+' occupancy · '+(reading?reading.percent+'% · ':'')+status+' · target '+target+'%'}
    onClick={()=>{setSelected(date);dialog.current?.showModal()}}>
    <span className={styles.ring} data-tone={stale||!reading?'neutral':indicator?.tone}
     style={{'--occupancy':(reading?.percent??0)+'%'} as CSSProperties}>
     <b>{reading?Math.round(reading.percent)+'%':'—'}</b>
    </span>
    <span>{label}</span>
   </button>)}
  <dialog ref={dialog} className={styles.details} aria-labelledby={title} onClose={()=>setSelected(null)}>
   <form method="dialog"><button aria-label="Close occupancy details">×</button></form>
   <h3 id={title}>Booked occupancy</h3>
   {active?<><p>{active.label} · {dateLabel.format(new Date(active.date+'T00:00:00Z'))}</p>
    <strong>{active.reading&&active.reading.percent+'% · '}{active.status}</strong>
    <p>Target {active.target}%</p>
    {active.reading&&active.indicator&&<>
      {active.reading.capacity!==null?<p>{active.reading.booked} of {active.reading.capacity} units booked · {active.indicator.short===0?'Target met':active.indicator.short+' more needed'}</p>:<p>Unit count unavailable</p>}
      {data&&<small>Cloudbeds · {stale?'Last confirmed':'As of'} {stamp.format(new Date(data.asOf))} CDMX</small>}
    </>}
   </>:<p>The operating day changed. Select a date again.</p>}
  </dialog>
 </div>;
}
