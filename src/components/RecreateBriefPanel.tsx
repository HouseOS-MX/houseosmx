'use client';
import {useRef,useState} from 'react';
import {useStaffDraft,staffDraftField} from '@/lib/use-staff-draft';
import Link from 'next/link';
import {useAccessSession} from '@/components/AccessGate';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {hasPermission} from '@/config/access/permissions';
import {planningDefinitionFromBrief} from '@/domain/event-to-activity';
import {recreationDirections,recreationTargetError,recreationDuplicates,recreationConflicts,type RecreationInput} from '@/domain/calendar-recreation';
import {mexicoCityClock} from '@/domain/activity-recurrence';
import type {CalendarEvent} from '@/domain/tools';
import styles from './RecreateBriefPanel.module.css';

/** Planning preview only. Publication and recurrence stay in their existing governed editors. */
export function RecreateBriefPanel({source}:{source:CalendarEvent}){
 const {state,recreateCalendarBrief,recoverRecreatedBrief}=useToolsRuntime(),{profile}=useAccessSession();
 const draft=useStaffDraft('calendar-recreation:'+source.id);
 const [open,setOpen]=useState(false);
 const [type,setType]=staffDraftField<'EVENT'|'ACTIVITY'>(draft,'type',source.type==='EVENT'?'ACTIVITY':'EVENT');
 const [date,setDate]=staffDraftField(draft,'date',source.date<mexicoCityClock().date?mexicoCityClock().date:source.date);
 const [targetId,setTargetId]=staffDraftField(draft,'targetId','');
 const [title,setTitle]=staffDraftField(draft,'title',source.title);
 const [start,setStart]=staffDraftField(draft,'start',source.start);
 const [end,setEnd]=staffDraftField(draft,'end',source.end);
 const [location,setLocation]=staffDraftField(draft,'location',source.location);
 const [owner,setOwner]=staffDraftField(draft,'owner',source.owner);
 const [standardId,setStandardId]=staffDraftField(draft,'standardId','');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
 const [reviewedKey,setReviewedKey]=useState(''),[recovered,setRecovered]=useState(false),[savedDate,setSavedDate]=useState('');
 const [attempt,setAttempt]=staffDraftField<RecreationInput|null>(draft,'attempt',null);
 const submitting=useRef(false);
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
 const target=dated.find(e=>e.id===targetId);
 const adopting=target?.status==='PUBLISHED'&&target.type==='EVENT',locked=type==='ACTIVITY'||adopting;
 const proposed:RecreationInput={sourceId:source.id,targetType:type,date,title:governed?.title??title,start:governed?.start??start,end:governed?.end??end,location:governed?.location??location,owner:governed?.owner??owner,targetId:targetId||undefined,standardId:type==='ACTIVITY'?standard?.id:undefined,createdId:attempt?.createdId||'pending-recreation'};
 const duplicates=targetId?[]:recreationDuplicates(state,proposed),conflicts=recreationConflicts(state,proposed);
 const blocked=target?(target.type!==type?'Target type differs. Do not convert it in place.':recreationTargetError(state,target)):duplicates.length?'This intended occurrence already exists. Open its brief or select it as the destination.':'';
 const sourcePlan=state.eventPlans.find(p=>p.eventId===source.id);
 const reviewKey=JSON.stringify([source,sourcePlan,type,date,target,standard,proposed.title,proposed.start,proposed.end,proposed.location,proposed.owner,conflicts]);
 const reviewed=reviewedKey===reviewKey;
 const previous=state.eventPlans.filter(p=>p.recreatedFrom?.eventId===source.id).flatMap(p=>{const event=state.calendarEvents.find(e=>e.id===p.eventId);return event?[event]:[];});
 const save=async()=>{
  if(submitting.current||saved)return;submitting.current=true;setBusy(true);setError('');
  try{
   const plan=state.eventPlans.find(p=>p.eventId===source.id);if(!plan||!definition)throw Error(sourceError||'Save the source brief first.');
   if(!reviewed)throw Error('Review the planning and any overlapping calendar items for this occurrence first.');
   const command={...proposed,createdId:'EVT-recreated-'+draft.operationId(),planningReviewed:true,reviewedConflictIds:conflicts.map(e=>e.id)};
   if(attempt && JSON.stringify(command)!==JSON.stringify(attempt))throw Error('Check the previous Save before changing this occurrence.');
   setAttempt(command);
   const result=await recreateCalendarBrief(command,{event:source,plan,target});
   setSavedDate(command.date);draft.clear();
   setSaved(result.eventId);setRecovered(result.recovered);
  }catch(e){setError(e instanceof Error?e.message:'Nothing is confirmed saved. Your preview is retained.');}finally{submitting.current=false;setBusy(false);}
 };
 const recover=async()=>{
  if(submitting.current||!attempt)return;submitting.current=true;setBusy(true);
  try{const id=await recoverRecreatedBrief(attempt);if(id){setSavedDate(attempt.date);draft.clear();setSaved(id);setRecovered(true);setError('');}else setError('No matching saved brief was found in the latest canonical read. Your preview is retained; review before retrying.');}
  catch{setError('Save remains unconfirmed because canonical readback is unavailable. Open the expected destination or House Calendar before retrying.');}
  finally{submitting.current=false;setBusy(false);}
 };
 return <section className={'card '+styles.panel} aria-label="Recreate calendar brief">
  <button className="btn" aria-expanded={open} onClick={()=>setOpen(!open)}>Recreate as…</button>
  {open&&<div style={{marginTop:14}}>
   <h3>Reuse this saved brief</h3><p>{source.title} · {source.type.replaceAll('_',' ')} · {source.date}. The source and its history stay unchanged. Save any source edits before opening this preview.</p>
   {previous.length>0&&<details><summary>Previously saved from this brief · {previous.length}</summary>{previous.map(e=><p key={e.id}><Link href={'/tools/events?event='+encodeURIComponent(e.id)}>Open {e.date} · {e.title} · {e.type}</Link></p>)}</details>}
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
     {!saved&&dated.length>0&&<p>Already on this date: {dated.map(e=>e.title+' ('+e.type+', '+e.status+')').join('; ')}. Distinct occurrences can share a date.</p>}{!saved&&blocked&&<p role="note">{blocked}</p>}
     {!saved&&duplicates.map(e=><p key={e.id}><Link href={'/tools/events?event='+encodeURIComponent(e.id)}>Open existing occurrence · {e.title}</Link></p>)}
     {!saved&&target&&state.eventPlans.some(p=>p.eventId===target.id)&&<p><Link href={'/tools/events?event='+encodeURIComponent(target.id)}>Open the destination's existing brief</Link>. It cannot be overwritten by recreation.</p>}
     {adopting&&<p className="policy">Adopt planning into this existing published Event. Its ID, type, publication status, times, location, calendar promise and operational links stay unchanged. Only a new DRAFT EventPlan is attached; nothing is published automatically.</p>}
     <div className="formgrid"><label>Title<input aria-label="Recreation title" value={governed?.title??title} onChange={e=>setTitle(e.target.value)} disabled={locked}/></label><label>Location<input aria-label="Recreation location" value={governed?.location??location} onChange={e=>setLocation(e.target.value)} disabled={locked}/></label><label>Owner<input aria-label="Recreation owner" value={governed?.owner??owner} onChange={e=>setOwner(e.target.value)} disabled={locked}/></label><label>Start<input aria-label="Recreation start" value={governed?.start??start} onChange={e=>setStart(e.target.value)} disabled={locked}/></label><label>End<input aria-label="Recreation end" value={governed?.end??end} onChange={e=>setEnd(e.target.value)} disabled={locked}/></label></div>
     {adopting&&<p>Existing calendar guest promise: {target?.promise||'Not recorded'}. Compare it with the copied planning guest promise above; adjust the new draft before publishing.</p>}
     {conflicts.length>0&&<section aria-label="Overlapping calendar items"><h4>Review overlapping calendar items</h4><p>These are possible operating conflicts, not automatic duplicates. No existing record will be changed.</p>{conflicts.map(e=><p key={e.id}><Link href={'/tools/events?event='+encodeURIComponent(e.id)}>{e.title}</Link> · {e.start}–{e.end} · {e.location} · {e.type}{e.recurrenceSeriesId?' · recurring series':''}</p>)}</section>}
     <label className={styles.review}><input type="checkbox" aria-label="Occurrence planning reviewed" checked={reviewed} onChange={e=>setReviewedKey(e.target.checked?reviewKey:'')}/>I reviewed responsibilities, deadlines, targets and guest experience for {date}{conflicts.length?`, including the ${conflicts.length} overlapping calendar item(s) listed above`:''}. This is the intended destination.</label>
     <p>Existing EventPlans are never overwritten. Published Events without a plan can receive a reviewed draft; historical and started targets remain protected. Recurring identities and all existing links remain intact.</p>
     <button className="btn primary" disabled={!reviewed||!!blocked||(!targetId&&!canCreate)||(type==='ACTIVITY'&&!standard)} onClick={()=>void save()}>{busy?'Saving draft…':adopting?'Attach planning draft to existing Event':'Save recreated '+(type==='EVENT'?'Event':'Activity')+' draft'}</button>
    </fieldset>
    {!canEdit&&<p>Event editing permission is required. Creating a calendar object also requires Event creation permission.</p>}
   </>}
   {(error||attempt||draft.error)&&!saved&&<div role="alert"><p>{error||draft.error||'Check whether your last Save was received.'}</p>{attempt&&<p><button className="btn" disabled={busy} onClick={()=>void recover()}>Check saved draft</button> · <Link href={'/tools/events?event='+encodeURIComponent(attempt.targetId||attempt.createdId)}>Open expected destination</Link> · <Link href={'/tools/calendar?date='+encodeURIComponent(attempt.date)}>Find in House Calendar</Link>. Checking does not submit another write.</p>}</div>}
   {saved&&<p role="status">{recovered?'An existing result for this Save attempt was found in canonical shared state. Your preview was not submitted again.':'Draft saved to canonical shared state.'} <Link href={'/tools/events?event='+encodeURIComponent(saved)}>Open saved draft</Link> · <Link href={'/tools/calendar?date='+encodeURIComponent(savedDate)}>Find in House Calendar</Link>. Review the saved brief before publishing.</p>}
  </div>}
 </section>;
}
