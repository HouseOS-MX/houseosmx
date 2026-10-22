'use client';
import {useRef,useState} from 'react';
import Link from 'next/link';
import {useAccessSession} from '@/components/AccessGate';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import {planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {recreationDirections,recreationTargetError} from '@/domain/calendar-recreation';
import {mexicoCityClock} from '@/domain/activity-recurrence';
import type {CalendarEvent} from '@/domain/tools';
import styles from './RecreateBriefPanel.module.css';

/** Planning preview only. Publication and recurrence stay in their existing governed editors. */
export function RecreateBriefPanel({source}:{source:CalendarEvent}){
 const {state,recreateCalendarBrief}=useToolsRuntime(),{profile}=useAccessSession();
 const [open,setOpen]=useState(false),[type,setType]=useState<'EVENT'|'ACTIVITY'>(source.type==='EVENT'?'ACTIVITY':'EVENT');
 const [date,setDate]=useState(source.date<mexicoCityClock().date?mexicoCityClock().date:source.date),[targetId,setTargetId]=useState('');
 const [title,setTitle]=useState(source.title),[start,setStart]=useState(source.start),[end,setEnd]=useState(source.end),[location,setLocation]=useState(source.location),[owner,setOwner]=useState(source.owner);
 const [standardId,setStandardId]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
 const submitting=useRef(false),createdId=useRef('');
 const directions=recreationDirections(source.type);if(!directions.length||source.briefArchive)return null;
 const canEdit=Boolean(profile&&hasPermission(profile,'EVENT_EDIT')),canCreate=Boolean(profile&&hasPermission(profile,'EVENT_CREATE'));
 const canAuthor=Boolean(profile&&hasPermission(profile,'TOOLS')&&hasPermission(profile,'TOOLS_EVENT_BUILDER')&&hasPermission(profile,'STANDARD_EDIT'));
 let definition:ReturnType<typeof planningDefinitionFromBrief>|undefined,sourceError='';
 try{definition=planningDefinitionFromBrief(state,source.id);}catch(e){sourceError=e instanceof Error?e.message:'Saved source brief unavailable.';}
 const standards=state.standards.filter(s=>s.activityDefinition?.sourceEvent?.eventId===source.id);
 const published=standards.filter(s=>s.status==='PUBLISHED'),standard=published.find(s=>s.id===standardId)||published.at(-1);
 const preview=type==='ACTIVITY'&&standard?standard.activityDefinition:definition;
 const governed=type==='ACTIVITY'?standard?.activityDefinition:undefined;
 const dated=state.calendarEvents.filter(e=>e.id!==source.id&&e.date===date&&['EVENT','ACTIVITY'].includes(e.type)&&!e.briefArchive&&e.status!=='ARCHIVED');
 const occupied=state.calendarEvents.some(e=>e.date===date&&['EVENT','ACTIVITY'].includes(e.type)&&!e.briefArchive&&e.status!=='ARCHIVED');
 const target=dated.find(e=>e.id===targetId);
 const blocked=target?(target.type!==type?'Target type differs. Do not convert it in place.':recreationTargetError(state,target)):occupied?'An Event or Activity already exists on this date. Select an unused matching draft; published parties need Control adoption review.':'';
 const save=async()=>{
  if(submitting.current||saved)return;submitting.current=true;setBusy(true);setError('');
  try{
   const plan=state.eventPlans.find(p=>p.eventId===source.id);if(!plan||!definition)throw Error(sourceError||'Save the source brief first.');
   createdId.current||='EVT-recreated-'+crypto.randomUUID();
   const id=await recreateCalendarBrief({sourceId:source.id,targetType:type,date,title,start,end,location,owner,targetId:targetId||undefined,standardId:type==='ACTIVITY'?standard?.id:undefined,createdId:createdId.current},{event:source,plan});
   setSaved(id);
  }catch(e){setError(e instanceof Error?e.message:'Nothing is confirmed saved. Your preview is retained.');}finally{submitting.current=false;setBusy(false);}
 };
 return <section className={'card '+styles.panel} aria-label="Recreate calendar brief">
  <button className="btn" aria-expanded={open} onClick={()=>setOpen(!open)}>Recreate as…</button>
  {open&&<div style={{marginTop:14}}>
   <h3>Reuse this saved brief</h3><p>{source.title} · {source.type.replaceAll('_',' ')} · {source.date}. The source and its history stay unchanged. Save any source edits before opening this preview.</p>
   {sourceError?<p role="alert">{sourceError}</p>:<>
    <label>Recreate as<select aria-label="Recreate as type" disabled={busy||!!saved} value={type} onChange={e=>{setType(e.target.value as typeof type);setTargetId('');}}>{directions.map(t=><option key={t} value={t}>{t==='EVENT'?'Event · bespoke dated brief':'Activity · published Standard required'}</option>)}</select></label>
    {type==='ACTIVITY'&&<div className="builder-section"><h4>1 · Govern the reusable Activity Standard</h4><p>Save a Standard draft, review and publish through the existing workflow. Then return here to choose an occurrence. No calendar object or recurring series is created by preparing a Standard.</p>
     {standards.map(s=><p key={s.id}><Link href={'/tools/events?create=activity-standard&standard='+encodeURIComponent(s.id)}>Open existing {s.title} · v{s.version} · {s.status}</Link></p>)}
     {!standards.length&&(canAuthor?<Link className="btn" href={'/tools/events?create=activity-standard&sourceEvent='+encodeURIComponent(source.id)+'&date='+encodeURIComponent(date)}>Recreate as Activity Standard</Link>:<p>Activity Standard preparation requires existing Standard authoring authority.</p>)}
     {published.length>0&&<label>Published source-backed Standard<select aria-label="Recreation Standard" value={standard?.id||''} disabled={busy||!!saved} onChange={e=>setStandardId(e.target.value)}>{published.map(s=><option key={s.id} value={s.id}>{s.title} · v{s.version}</option>)}</select></label>}
    </div>}
    <div className="builder-section" aria-label="Planning reuse preview"><h4>Planning preview</h4><p><b>Intention:</b> {preview?.intention}</p><p><b>Guest promise:</b> {preview?.guestPromise}</p>
     <details><summary>{preview?.departmentWork.length||0} actions · planning, targets and safeguards</summary>
      <p>Experience standards: {preview?.experienceStandards?.join(' · ')||'None saved'}</p><p>What it must not become: {preview?.antiStandards?.join(' · ')||'None saved'}</p><p>Apapacho expression: {preview?.propertyExpression||'None saved'}</p><p>Decision rules: {preview?.decisionRules?.join(' · ')||'None saved'}</p>
      <p>Dependencies: {preview?.dependencies.join(' · ')}</p><p>Contingencies: {preview?.contingencies.join(' · ')}</p><p>Targets: {preview?.successMeasures?.map(m=>m.name+': '+(m.target??'not set')+' '+m.unit).join(' · ')}</p><p>Capture: {preview?.contentCapture.join(' · ')}</p><p>Close conditions: {preview?.closeConditions.join(' · ')}</p><p>Notes: {preview?.notes}</p>
      <ol>{preview?.departmentWork.map(a=><li key={a.id}><b>{a.department}: {a.task}</b> · {a.owner||'Owner to review'} · {a.phase||'Phase to review'} · {a.daysBefore!==undefined?'T−'+a.daysBefore:'Timing to review'}{a.note&&<p>{a.note}</p>}</li>)}</ol>
     </details>
     <p className="policy">Review dates, times, owners, target assumptions and every action deadline for the new occurrence. Actions restart OPEN. Results, observations, attendance actuals, financial transactions, completion/verification receipts and prior human attribution are not copied.</p>
    </div>
    <fieldset disabled={busy||!!saved||!canEdit} style={{border:0,padding:0}}>
     <h4>{type==='ACTIVITY'?'2 ·':'Choose'} occurrence and destination</h4>
     <div className="formgrid"><label>Date<input aria-label="Recreation date" type="date" min={mexicoCityClock().date} value={date} onChange={e=>{setDate(e.target.value);setTargetId('');}}/></label>
      <label>Destination<select aria-label="Recreation destination" value={targetId} onChange={e=>{setTargetId(e.target.value);const row=dated.find(r=>r.id===e.target.value);if(row){setTitle(row.title);setStart(row.start);setEnd(row.end);setLocation(row.location);setOwner(row.owner);}}}><option value="">New calendar draft</option>{dated.map(e=><option key={e.id} value={e.id} disabled={e.type!==type||!!recreationTargetError(state,e)}>{e.title} · {e.type} · {e.status}{e.type!==type?' · different type':recreationTargetError(state,e)?' · protected / already in use':' · eligible'}</option>)}</select></label></div>
     {!saved&&dated.length>0&&<p>Already on this date: {dated.map(e=>e.title+' ('+e.type+', '+e.status+')').join('; ')}.</p>}{!saved&&blocked&&<p role="note">{blocked}</p>}
     <div className="formgrid"><label>Title<input aria-label="Recreation title" value={governed?.title??title} onChange={e=>setTitle(e.target.value)} disabled={type==='ACTIVITY'}/></label><label>Location<input aria-label="Recreation location" value={governed?.location??location} onChange={e=>setLocation(e.target.value)} disabled={type==='ACTIVITY'}/></label><label>Owner<input aria-label="Recreation owner" value={governed?.owner??owner} onChange={e=>setOwner(e.target.value)} disabled={type==='ACTIVITY'}/></label><label>Start<input aria-label="Recreation start" value={governed?.start??start} onChange={e=>setStart(e.target.value)} disabled={type==='ACTIVITY'}/></label><label>End<input aria-label="Recreation end" value={governed?.end??end} onChange={e=>setEnd(e.target.value)} disabled={type==='ACTIVITY'}/></label></div>
     <p>Existing unused drafts retain their calendar ID. Published, started, historical, recurring or already-planned targets cannot be overwritten. Same-date duplicates are blocked.</p>
     <button className="btn primary" disabled={!!blocked||(!targetId&&!canCreate)||(type==='ACTIVITY'&&!standard)} onClick={()=>void save()}>{busy?'Saving draft…':'Save recreated '+(type==='EVENT'?'Event':'Activity')+' draft'}</button>
    </fieldset>
    {!canEdit&&<p>Event editing permission is required. Creating a calendar object also requires Event creation permission.</p>}
   </>}
   {error&&<p role="alert">{error}</p>}
   {saved&&<p role="status">Draft saved to canonical shared state. <Link href={'/tools/events?event='+encodeURIComponent(saved)}>Open saved draft</Link> · <Link href={'/tools/calendar?date='+encodeURIComponent(date)}>Find in House Calendar</Link>. Review the new brief before publishing.</p>}
  </div>}
 </section>;
}
