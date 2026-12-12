'use client';
import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {shiftServiceDate} from '@/domain/reporting-period';

const valid=(date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+'T12:00Z'))&&new Date(date+'T12:00Z').toISOString().slice(0,10)===date;
const dateLabel=(date:string)=>new Intl.DateTimeFormat('en',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00Z'));
const monthLabel=(month:string)=>new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00Z'));
const shiftMonth=(month:string,offset:number)=>{const d=new Date(month+'-01T12:00Z');d.setUTCMonth(d.getUTCMonth()+offset);return d.toISOString().slice(0,7)};

/** Local date selection only. No source request, native-popup dependency or record write. */
export function BarReportDateField({id,label,ariaLabel,value,max,onChange,alignEnd=false}:{id:string;label:string;ariaLabel:string;value:string;max:string;onChange:(value:string)=>void;alignEnd?:boolean}){
 const seed=valid(value)&&value<=max?value:max;
 const [open,setOpen]=useState(false),[month,setMonth]=useState(seed.slice(0,7)),[focusDate,setFocusDate]=useState(seed);
 const input=useRef<HTMLInputElement>(null),calendar=useRef<HTMLDivElement>(null),lastNotified=useRef(value),focusGrid=useRef(false);
 // Let the browser retain incomplete keyboard date segments. Only an external
 // selection (preset/calendar/URL) replaces its current value.
 useEffect(()=>{lastNotified.current=value;if(input.current&&input.current.value!==value)input.current.value=value},[value]);
 useEffect(()=>{if(open&&focusGrid.current){focusGrid.current=false;calendar.current?.querySelector<HTMLButtonElement>(`button[data-date="${focusDate}"]`)?.focus()}},[open,month,focusDate]);
 // Moving to the current month disables Next. A blur with no target can
 // also mean the focused day was replaced, so dismiss only on a real exit.
 const field=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const root=field.current;
  if(!open||!root)return;
  const outside=(event:Event)=>{if(!root.contains(event.target as Node))setOpen(false)};
  const doc=root.ownerDocument;
  doc.addEventListener('pointerdown',outside,true);
  doc.addEventListener('focusin',outside,true);
  return ()=>{
   doc.removeEventListener('pointerdown',outside,true);
   doc.removeEventListener('focusin',outside,true);
  };
 },[open]);
 const changeMonth=(offset:number)=>{
  const next=shiftMonth(month,offset);
  focusGrid.current=next===max.slice(0,7)||next==='0001-01';
  setMonth(next);setFocusDate(next+'-01');
 };
 const notify=(next:string)=>{if(lastNotified.current===next)return;lastNotified.current=next;onChange(next)};
 const show=(keyboard=false)=>{setMonth(seed.slice(0,7));setFocusDate(seed);focusGrid.current=keyboard;setOpen(true)};
 const close=()=>{setOpen(false);input.current?.focus()};
 const choose=(date:string)=>{notify(date);close()};
 const move=(event:KeyboardEvent<HTMLButtonElement>,date:string)=>{
  const offsets:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
  if(!(event.key in offsets))return;
  event.preventDefault();const next=shiftServiceDate(date,offsets[event.key]);if(!valid(next)||next>max)return;
  focusGrid.current=true;setMonth(next.slice(0,7));setFocusDate(next);
 };
 const first=new Date(month+'-01T12:00Z'),offset=(first.getUTCDay()+6)%7,after=new Date(first);after.setUTCMonth(after.getUTCMonth()+1);after.setUTCDate(0);const days=after.getUTCDate();
 return <div className={`bar-date-field${alignEnd?' bar-date-field-end':''}`} ref={field} onKeyDown={e=>{if(e.key==='Escape'&&open){e.preventDefault();close()}}}>
  <label htmlFor={id}>{label}</label><div className="bar-date-control"><input ref={input} id={id} aria-label={ariaLabel} type="date" defaultValue={value} max={max} aria-haspopup="dialog" aria-expanded={open} aria-controls={open?id+'-calendar':undefined} onInput={e=>notify(e.currentTarget.value)} onChange={e=>notify(e.target.value)} onClick={()=>{if(!open)show()}} onKeyDown={e=>{if(e.altKey&&e.key==='ArrowDown'){e.preventDefault();show(true)}}}/><button type="button" className="btn bar-date-open" aria-label={'Open calendar for '+ariaLabel} aria-expanded={open} onClick={()=>open?close():show(true)}><span aria-hidden="true">▦</span></button></div>
  {open&&<div ref={calendar} id={id+'-calendar'} className="bar-date-calendar" role="dialog" aria-label={'Choose '+ariaLabel}>
   <div className="bar-date-month"><button type="button" className="btn" aria-label="Previous month" disabled={month==='0001-01'} onClick={()=>changeMonth(-1)}>‹</button><b aria-live="polite">{monthLabel(month)}</b><button type="button" className="btn" aria-label="Next month" disabled={month>=max.slice(0,7)} onClick={()=>changeMonth(1)}>›</button></div>
   <div className="bar-date-days">{['Mo','Tu','We','Th','Fr','Sa','Su'].map(day=><span key={day} aria-hidden="true">{day}</span>)}{Array.from({length:offset},(_,i)=><span key={'blank'+i}/>)}{Array.from({length:days},(_,i)=>{const date=month+'-'+String(i+1).padStart(2,'0');return <button key={date} type="button" data-date={date} aria-label={dateLabel(date)} aria-pressed={value===date} aria-current={date===max?'date':undefined} disabled={date>max} tabIndex={date===focusDate?0:-1} onKeyDown={e=>move(e,date)} onClick={()=>choose(date)}>{i+1}</button>})}</div>
   <p className="policy">Choose one date, or type it in the field. Dates do not load until you choose Load saved report.</p><button type="button" className="btn" onClick={close}>Close calendar</button>
  </div>}
 </div>;
}
