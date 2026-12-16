'use client';
import {useState} from 'react';
import {barRound} from '@/domain/bar-performance-report';

type Point={hour:number;before:number;after:number};
const cash=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
const money=(n:number)=>'MX$'+cash.format(n);
const clock=(h:number)=>String(h%24).padStart(2,'0')+':00';

export function BarSalesLines({points,labels,perNight}:{points:Point[];labels:[string,string];perNight:boolean}){
 const largest=points.reduce((best,p,i)=>Math.abs(p.after-p.before)>Math.abs(points[best].after-points[best].before)?i:best,0);
 const [selected,setSelected]=useState<number|null>(null);
 const index=selected??largest;
 const current=points[index],delta=barRound(current.after-current.before);
 const values=points.flatMap(p=>[p.before,p.after]);
 const low=Math.min(0,...values),high=Math.max(0,...values);
 const rough=(high-low||4)/4;
 const power=10**Math.floor(Math.log10(rough));
 const step=Math.max(.01,Math.ceil(rough/power)*power);
 const base=Math.floor(low/step)*step,top=Math.max(Math.ceil(high/step)*step,base+step);
 const ticks=Array.from({length:Math.round((top-base)/step)+1},(_,i)=>barRound(base+i*step));
 const x=(i:number)=>i*100/23,y=(n:number)=>100*(top-n)/(top-base);
 const time=clock(current.hour)+'–'+clock(current.hour+1);
 return <figure className="bar-lines" aria-label="Hourly sales comparison">
  <figcaption><b>Hourly sales{perNight?' per night':''}</b> · MXN · Mexico City</figcaption>
  <div className="bar-lines-key">
   <span>{labels[0]} <b>{money(current.before)}</b></span>
   <span>{labels[1]} <b>{money(current.after)}</b></span>
   <strong>{time} · {delta<0?'−':delta>0?'+':''}{money(Math.abs(delta))}</strong>
  </div>
  <div className="bar-lines-chart">
   {ticks.map(t=><span className="bar-lines-tick" key={t} style={{top:y(t)+'%'}}>{cash.format(t)}</span>)}
   {[0,4,8,12,16,20,23].map(i=><span key={i} className="bar-lines-time" style={{left:x(i)+'%'}}>{clock(points[i].hour).slice(0,2)}</span>)}
   <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {ticks.map(t=><line key={t} x1={0} x2={100} y1={y(t)} y2={y(t)} stroke="var(--line)" vectorEffect="non-scaling-stroke"/>)}
    <line x1={x(index)} x2={x(index)} y1={0} y2={100} stroke="currentColor" opacity=".45" vectorEffect="non-scaling-stroke"/>
    {(['before','after'] as const).map(key=><polyline key={key} points={points.map((p,i)=>x(i)+','+y(p[key])).join(' ')}
     vectorEffect="non-scaling-stroke" fill="none" stroke={key==='before'?'var(--line-a)':'var(--line-b)'}
     strokeWidth="3" strokeLinejoin="round" strokeDasharray={key==='before'?'7 4':undefined}/>)}
   </svg>
   {(['before','after'] as const).map(key=><i key={key} style={{top:y(current[key])+'%',left:x(index)+'%',background:key==='before'?'var(--line-a)':'var(--line-b)'}}/>)}
   <input type="range" min="0" max="23" value={index} aria-label="Compare sales by hour"
    aria-valuetext={time+', '+labels[0]+' '+money(current.before)+', '+labels[1]+' '+money(current.after)}
    onChange={e=>setSelected(Number(e.target.value))}/>
  </div>
  <small>Tap or drag across the chart, or use the arrow keys to compare any hour. Hours after midnight belong to the same service night.</small>
 </figure>;
}
