'use client';
import React,{useEffect,useRef,useState} from 'react';
import {canMove,shiftDay,type Move} from '@/domain/event-board';
import {mexicoCityMinute} from '@/domain/event-day-sheet';
import type {CalendarEvent} from '@/domain/tools';
import './calendar-parking.css';

type Draft=Record<string,string>;
const park='park';
const dateLabel=(date:string)=>new Date(date+'T12:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
export function useCalendarParking(events:CalendarEvent[],revision:number,enabled:boolean,read:()=>Promise<{state:{calendarEvents:CalendarEvent[]};revision:number}>){
 const [active,setActive]=useState(false),[selected,setSelected]=useState(''),[feedback,setFeedback]=useState(''),[issue,setIssue]=useState('');
 const [history,setHistory]=useState<Draft[]>([]),[busy,setBusy]=useState(false);
 const drag=useRef(''),saving=useRef(false),baseline=useRef<{events:CalendarEvent[];revision:number}|null>(null);
 const draft=history.at(-1)||{},snapshot=baseline.current;
 const original=snapshot?.events||events;
 const find=(id:string)=>original.find(e=>e.id===id);
 const eligible=(e:CalendarEvent)=>enabled&&!busy&&canMove(e,mexicoCityMinute());
 const parked=original.find(e=>draft[e.id]===park);
 const moves:Move[]=original.filter(e=>draft[e.id]&&draft[e.id]!==park&&draft[e.id]!==e.date).map(e=>({id:e.id,from:e.date,to:draft[e.id]}));
 const preview=original.flatMap(e=>{
  const date=draft[e.id];
  if(!date)return [e];
  if(date===park)return [];
  return [{...e,date,...(e.endDate?{endDate:shiftDay(e.endDate,(Date.parse(date)-Date.parse(e.date))/86400000)}:{})}];
 });
 useEffect(()=>{
  if(!history.length)return;
  const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
  window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
 },[history.length]);
 function reset(){
  setActive(false);setSelected('');setHistory([]);setIssue('');drag.current='';baseline.current=null;
 }
 function pick(id:string){
  setActive(true);setSelected(id);setFeedback('');setIssue('');
 }
 function put(id:string,target:string){
  const event=find(id);
  if(!event||!eligible(event))return;
  if(target===park&&parked&&parked.id!==id){setIssue('Place the parked event first.');return;}
  if(target!==park&&!eligible({...event,date:target})){setIssue('Choose an upcoming date and time.');return;}
  if((draft[id]||event.date)===target)return;
  baseline.current??={events,revision};
  setHistory(current=>[...current,{...draft,[id]:target}]);setSelected('');setFeedback('');setIssue('');drag.current='';
 }
 function source(e:CalendarEvent){
  if(!eligible(e))return {};
  return {draggable:true,onDragStart:(ev:React.DragEvent)=>{
   drag.current=e.id;ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',e.id);pick(e.id);
  },onDragEnd:()=>{drag.current='';},'data-picked':selected===e.id,'data-staged':Boolean(draft[e.id])};
 }
 const destination=(target:string)=>({
  onDragOver:(ev:React.DragEvent)=>{if(drag.current){ev.preventDefault();ev.dataTransfer.dropEffect='move'}},
  onDrop:(ev:React.DragEvent)=>{if(!drag.current)return;ev.preventDefault();put(drag.current,target);}
 });
 async function save(){
  if(!snapshot||parked||!moves.length||saving.current)return;
  saving.current=true;setBusy(true);setIssue('');
  try{
   const response=await fetch('/api/events/board',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'move',revision:snapshot.revision,moves})});
   const body=await response.json();if(!response.ok||!body.ok)throw Error(body.error||'Calendar save unconfirmed.');
   const latest=await read();
   if(latest.revision<body.revision||moves.some(m=>latest.state.calendarEvents.find(e=>e.id===m.id)?.date!==m.to))throw Error('Save accepted. Reload to review the saved dates before retrying.');
   setFeedback('Saved · '+moves.map(m=>find(m.id)?.title+' → '+dateLabel(m.to)).join(' · '));reset();
  }catch(err){setIssue(err instanceof Error?err.message:'Save unconfirmed. Refresh before retrying.');}
  finally{setBusy(false);saving.current=false;}
 }
 const stale=snapshot&&snapshot.revision!==revision;
 const bar=(!enabled&&!active)?null:<section className={'parking-board'+(active?' is-active':'')} aria-label="Reschedule events">
  <button type="button" className="btn" disabled={busy} onClick={()=>{if(active)reset();else pick('')}}>{active?'Cancel':'Move events'}</button>
  <div className="parking-slot" {...destination(park)}>
   {parked?<button type="button" className="btn" {...source(parked)} onClick={()=>pick(parked.id)}>Parked · {parked.title}</button>:
    <button type="button" disabled={!selected} onClick={()=>put(selected,park)}>Parking lot · {selected?'Park selected':'Drop one event here'}</button>}
  </div>
  {active&&<>
   <button className="btn" disabled={busy||!history.length} onClick={()=>{if(history.length===1)baseline.current=null;setHistory(h=>h.slice(0,-1));setSelected('');setIssue('')}}>Undo</button>
   <button className="btn primary" disabled={!enabled||busy||!!parked||!moves.length||!!stale} onClick={()=>void save()}>{busy?'Confirming…':'Save moves ('+moves.length+')'}</button>
   <div className="parking-help">{selected?'Moving '+find(selected)?.title+' · Choose a day or park it.':parked?'Parking is temporary. Place the event before saving. To cancel a date, exit Move events and select Cancel or replace.':'Drag or tap an upcoming event, then choose a day. Only these dates change.'}
    {moves.map(m=><div key={m.id}>{find(m.id)?.title} · {dateLabel(m.from)} → {dateLabel(m.to)}</div>)}
    {stale&&<strong role="alert">Schedule changed. Cancel and review the current dates.</strong>}
   </div>
  </>}
  {feedback&&<strong role="status">{feedback}</strong>}{issue&&<strong role="alert">{issue}</strong>}
 </section>;
 return {bar,active,preview,source,destination,pick,eligible,day:(date:string)=>active&&selected?
  <button className="btn park-here" disabled={busy} onClick={()=>put(selected,date)}>Place {dateLabel(date)}</button>:null};
}
