"use client";
import {useHandoverDestination} from '@/lib/use-handover-destination';
import {useEffect,useState} from 'react';
import {ActorSnapshot} from '@/components/ActorSnapshot';
import {PageHeader} from '@/components/Primitives';
import {ToolsNav} from '@/components/ToolsNav';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,type Permission} from '@/config/access/permissions';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {trainingPhase,trainingSummary,type TrainingPhase} from '@/domain/training-summary';
import {series,latestPublished,programName,standardReview} from '@/domain/training-library';
import type {TrainingProgram,TrainingProgressStatus,TrainingStandard} from '@/domain/tools';
import {getClientSecuritySnapshot,isClientSecurityCurrent} from '@/lib/client-security-context';
import Editor from './Editor';
import {Lesson} from './Lesson';
import '@/components/builder-workspace.css';
import './training.css';

type View='Training Library'|'My Training'|'Team Progress';
export default function TrainingPage(){
 const {state,sync,setTrainingProgress,refreshToolsConfirmed}=useToolsRuntime(),{profile,user}=useAccessSession();
 const allowed=(permission:Permission)=>!!profile&&hasPermission(profile,permission);
 const team=allowed('TRAINING_TEAM_COMPETENCY_VIEW')||allowed('TRAINING_ASSIGN')||allowed('TRAINING_COMPETENCY_VERIFY')||allowed('TRAINING_CERTIFY');
 const edit=allowed('TRAINING_EDIT'),author=edit||allowed('TRAINING_CREATE'),canLink=author&&allowed('STANDARDS_VIEW');
 const library=author||team;
 const views:View[]=[...(library?['Training Library' as const]:[]),'My Training',...(team?['Team Progress' as const]:[])];
 const [tab,setTab]=useState<View>(library?'Training Library':'My Training');
 const view=views.includes(tab)?tab:views[0],mine=view==='My Training',catalog=view==='Training Library';
 const [selection,select]=useState(''),[personId,choose]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [due,setDue]=useState(''),[history,setHistory]=useState(false),[filter,setFilter]=useState<TrainingPhase|'all'>('all');
 const [reviewOnly,setReviewOnly]=useState(false);
 const [editor,setEditor]=useState<{base?:TrainingProgram;startAt?:number}|null>(null);
 const [standards,setStandards]=useState<TrainingStandard[]>([]),[unavailable,setUnavailable]=useState(false),[loaded,setLoaded]=useState(false);
 useEffect(()=>{
  if(!canLink)return;
  let active=true;
  fetch('/api/training?standards=1',{cache:'no-store'}).then(async r=>{
   if(!r.ok)throw Error();const result=await r.json();if(active){setStandards(result.standards);setLoaded(true);setUnavailable(false)}
  }).catch(()=>{if(active)setUnavailable(true)});
  return()=>{active=false};
 },[canLink,user.id,sync.revision]);
 const all=state.trainingPrograms;
 const progress=state.trainingProgress;
 const self=explicitPersonForAuthUser(state.people,user.id);
 const people=state.people.filter(p=>p.active).sort((a,b)=>a.name.localeCompare(b.name));
 const person=mine?(self?.active?self:undefined):people.find(p=>p.id===personId);
 const assigned=(id:string,pid?:string)=>progress.filter(r=>r.programId===id&&r.personId===pid);
 const programs=all.filter(p=>mine?Boolean(person&&assigned(p.id,person.id).length):
  p.status==='DRAFT'?catalog&&author:history||latestPublished(all,p));
 const program=programs.find(p=>p.id===selection)||programs[0];
 const current=program&&latestPublished(all,program);
 const draft=program&&all.find(p=>series(p)===series(program)&&p.status==='DRAFT');
 const trainedEarlier=(id:string)=>program&&all.some(p=>series(p)===series(program)&&p.id!==program.id&&p.status==='PUBLISHED'&&assigned(p.id,id).length);
 const records=program&&person?assigned(program.id,person.id):[];
 const modules=program?.modules.filter(m=>!mine||records.some(r=>r.moduleId===m.id))||[];
 const available=loaded&&canLink&&!unavailable?standards:undefined;
 const reviewCounts=(p:TrainingProgram)=>{
  const checks=p.modules.map(m=>standardReview(m,available));
  return {linked:checks.filter(c=>c.linked).length,review:checks.filter(c=>c.review).length};
 };
 const rowFor=(id:string)=>records.find(r=>r.moduleId===id);
 const totals=trainingSummary(modules.map(m=>rowFor(m.id)?.status));
 const statuses:TrainingProgressStatus[]=['NOT_STARTED','IN_PROGRESS','COMPLETED',...(allowed('TRAINING_COMPETENCY_VERIFY')?['OBSERVED' as const]:[]),...(allowed('TRAINING_CERTIFY')?['CERTIFIED' as const]:[])];
 const writable=!busy&&sync.status==='SYNCED';
 const reset=()=>{setReviewOnly(false);setFilter('all');setError('');setNotice('');setDue('')};
 const open=(p:TrainingProgram,next:View)=>{reset();select(p.id);setTab(next)};
 const linkedLessons=progress.filter(r=>self?.active&&r.personId===self.id&&trainingPhase(r.status)==='open'
  &&all.some(p=>p.id===r.programId&&p.status==='PUBLISHED'&&p.modules.some(m=>m.id===r.moduleId)));
 const lessonLink=useHandoverDestination('lesson',sync.status==='SYNCED'&&!busy&&!editor,linkedLessons,
  row=>[row.personId,row.programId,row.moduleId,row.id],
  row=>{setTab('My Training');select(row.programId);setFilter('all')},
  row=>document.getElementById('my-lesson-'+row.id));
 async function run(action:()=>Promise<void>,success:string){
  if(!writable)return;setBusy(true);setError('');setNotice('');
  try{await action();setNotice(success)}
  catch(e){setError(e instanceof Error?e.message:'Save unconfirmed. Refresh and check before retrying.')}
  finally{setBusy(false)}
 }
 async function submit(form:FormData){
  const assigning=form.get("action")==="assign";
  const authority=getClientSecuritySnapshot();
  form.set('revision',String(sync.revision));
  const result=await fetch('/api/training',{method:'POST',headers:{'x-house-training':'1'},body:form});
  const data=await result.json().catch(()=>null);
  if(!result.ok||!data?.ok)throw Error(data?.error||'Save unconfirmed. Refresh and check before retrying.');
  if(!isClientSecurityCurrent(authority))throw Error('Access changed. Reload to view saved work.');
  try{await refreshToolsConfirmed()}catch{throw Error('Saved. Reload Training to see the latest version before continuing.')}
  select(data.id);setReviewOnly(false);setFilter('all');setDue('');setEditor(null);
  if(!assigning)window.scrollTo(0,0);
 }
 const save=(form:FormData,publish:boolean)=>void run(async()=>{
  if(editor?.base&&JSON.stringify(editor.base)!==JSON.stringify(all.find(p=>p.id===editor.base?.id)))throw Error('The saved version changed. Reopen it before editing.');
  await submit(form);
 },publish?'Published in Training Library. Past assignments are unchanged.':'Draft saved in Training Library.');
 const assign=()=>void run(async()=>{
  if(!program||!person)return;
  const form=new FormData();form.set('id',program.id);form.set('person',person.id);form.set('due',due);form.set('action','assign');
  await submit(form);
 },'Assigned to '+person?.name+'. They can open My Training after refresh.');
 const message=<>{busy&&<p role="status">Saving…</p>}{notice&&<p role="status" className="training-notice">{notice}</p>}{error&&<p role="alert">{error}</p>}</>;
 return <div className="page tools-page builder-workspace training-workspace">
  <PageHeader eyebrow="Training" title="Training Center" right={team?'Programs, assignments and certification':'Your assigned training'}/><ToolsNav/>
  {lessonLink&&<p role="status" className="policy">{lessonLink}</p>}
  <nav className="training-actions" aria-label="Training views">
   {views.map(v=><button key={v} className="btn" aria-pressed={view===v} disabled={busy||!!editor} onClick={()=>{reset();setTab(v);setHistory(false)}}>{v}</button>)}
   {catalog&&author&&!editor&&<button className="btn primary" disabled={!writable} onClick={()=>{reset();setEditor({})}}>+ New program</button>}
  </nav>
  {sync.message&&<p role="alert">{sync.message}</p>}
  {unavailable&&canLink&&<p role="alert">Published Standards unavailable. Refresh before updating links.</p>}
  {sync.status==='LOADING'?<p>Loading training…</p>:editor&&catalog&&author?
   <section className="card training-panel"><Editor base={editor.base} startAt={editor.startAt} ready={!!available} standards={standards} canLink={canLink} busy={!writable} canEdit={edit} save={save} cancel={()=>{setEditor(null);reset()}}/>{message}</section>:
   <>
    {message}
    {mine&&!person?<section className="card training-panel">No active staff profile is linked to this account.</section>:
     <div className="training-layout">
      <aside className="card training-panel training-list">
       <header className="training-heading"><h2>{mine?'Assigned programs':'Programs'}</h2><small>{programs.length}</small></header>
       {!mine&&<label className="training-history"><input type="checkbox" checked={history} disabled={busy} onChange={e=>{reset();setHistory(e.target.checked)}}/> Include past versions</label>}
       {programs.length===0&&<p>{mine?'No training assigned yet.':'No programs here yet.'}</p>}
       {programs.map(p=>{
        const track=assigned(p.id,person?.id),stats=trainingSummary(track.map(r=>r.status));
        const count=new Set(progress.filter(r=>r.programId===p.id).map(r=>r.personId)).size;
        return <button key={p.id} className="training-choice" aria-pressed={p.id===program?.id} disabled={busy} onClick={()=>open(p,view)}>
         <small>v{p.version||1} · {p.status==='DRAFT'?'Draft':latestPublished(all,p)?'Published':'History'}</small>
         <strong>{p.title}</strong>
         <span>{mine?stats.finished+' of '+stats.assigned+' completed':p.modules.length+(p.modules.length===1?' module':' modules')+(team?' · '+count+' assigned':'')}</span>
         {catalog&&<span>{reviewCounts(p).linked} linked · {reviewCounts(p).review} to review</span>}
        </button>
       })}
      </aside>
      {program&&<section className="card training-panel">
       <header className="training-heading"><div><small>{program.audience} · {program.status}</small><h2>{programName(program)}</h2></div></header>
       {program.changeNote&&<p>{program.changeNote}</p>}
       {catalog&&<div className="training-actions">
        {edit&&(current||program.status==='DRAFT')&&<button className="btn" disabled={!writable} onClick={()=>{reset();setEditor({base:draft||program})}}>{draft?'Edit draft':'Edit as new version'}</button>}
        {team&&current&&<button className="btn primary" disabled={busy} onClick={()=>open(program,'Team Progress')}>{allowed('TRAINING_ASSIGN')?'Assign or review':'Review progress'}</button>}
       </div>}
       {catalog&&<div className="training-actions lesson-coverage">
        <strong>{reviewCounts(program).linked} of {program.modules.length} modules linked</strong>
        <button className="btn" aria-pressed={reviewOnly} disabled={!reviewOnly&&!reviewCounts(program).review}
         onClick={()=>setReviewOnly(!reviewOnly)}>{reviewOnly?'Show all modules':'Needs review ('+reviewCounts(program).review+')'}</button>
        <small>Linked modules can still have gaps. {canLink&&!available?'Standard updates have not been checked.':''}</small>
       </div>}
       {view==='Team Progress'&&<>
        <div className="training-pair">
         <label>Person<select aria-label="Training person" disabled={busy} value={person?.id||''} onChange={e=>{reset();choose(e.target.value)}}>
          <option value="">All assigned staff</option>
          {people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
         </select></label>
         {allowed('TRAINING_ASSIGN')&&person&&current&&totals.unassigned>0&&<label>Due date (optional)<input type="date" disabled={busy} value={due} onChange={e=>setDue(e.target.value)}/></label>}
        </div>
        {person&&allowed('TRAINING_ASSIGN')&&current&&totals.unassigned>0&&
         <button className="btn primary" disabled={!writable} onClick={assign}>{trainedEarlier(person.id)?'Assign retraining':'Assign program'}</button>}
        {!person&&<div className="training-roster">
         {current&&people.filter(p=>trainedEarlier(p.id)&&!assigned(program.id,p.id).length).map(p=>
          <button key={p.id} className="training-choice" disabled={busy} onClick={()=>{reset();choose(p.id)}}><strong>{p.name}</strong><span>Earlier version assigned · review for retraining</span></button>)}
         {!people.some(p=>assigned(program.id,p.id).length)&&<p>No active staff assigned to this version. Select a person to see their modules.</p>}
         {people.filter(p=>assigned(program.id,p.id).length).map(p=>{
          const stats=trainingSummary(assigned(program.id,p.id).map(r=>r.status));
          return <button key={p.id} className="training-choice" disabled={busy} onClick={()=>{reset();choose(p.id)}}><strong>{p.name}</strong>
           <span>{stats.open} outstanding · {stats.finished}/{stats.assigned} completed · {assigned(program.id,p.id).filter(r=>r.status==='COMPLETED').length} awaiting observation · {stats.certified} certified</span></button>
         })}
        </div>}
       </>}
       {!catalog&&person&&<>
        <p role="status">{totals.assigned?<><strong>{totals.finished} of {totals.assigned} assigned modules completed</strong> · {totals.open} outstanding · {totals.certified} certified</>:'No modules assigned to this person in this program.'}</p>
        {!!totals.assigned&&<progress className="training-progress" aria-label="Assigned modules completed" max={totals.assigned} value={totals.finished}/>}
        <div className="training-filters" role="group" aria-label="Filter modules">
         {(['all','open','finished','unassigned'] as const).map((key,i)=>mine&&key==='unassigned'?null:<button key={key} className="btn" disabled={busy} aria-pressed={filter===key} onClick={()=>setFilter(key)}>
          {['All','Outstanding','Completed','Not assigned'][i]} ({key==='all'?modules.length:totals[key]})</button>)}
        </div>
        {filter!=='all'&&!totals[filter]&&<p>No modules in this group. Select All.</p>}
       </>}
       {(catalog||person)&&modules.filter(m=>filter==='all'||trainingPhase(rowFor(m.id)?.status)===filter).map(m=>{
        const record=rowFor(m.id),status=record?.status;
        const canComplete=allowed('TRAINING_COMPLETE')&&person?.id===self?.id&&status!=='OBSERVED'&&status!=='CERTIFIED';
        const review=standardReview(m,available);
        if(catalog&&reviewOnly&&!review.review)return null;
        return <article className="training-module" key={m.id} tabIndex={-1} id={mine&&record?'my-lesson-'+record.id:undefined}>
         <Lesson lesson={m} program={program.id}/>
         {catalog?review.review&&<div className="lesson-warning">
          {review.gap&&<><strong>{review.linked?'Partial coverage':'Standard missing'}</strong><p>{review.gap}</p></>}
          {review.changes.map((change,i)=><p key={i}>{change}</p>)}
          {edit&&(current&&!draft||program.status==='DRAFT')&&<button className="btn" disabled={!writable} onClick={()=>{
           reset();setEditor({base:program,startAt:program.modules.indexOf(m)});
           window.scrollTo(0,0);
          }}>Review links</button>}
         </div>:
          <div className="training-state">
           <span className="lesson-status" data-phase={trainingPhase(status)}>{status?status.replaceAll('_',' '):'Not assigned'}</span>
           {record?.dueDate&&<small>Due {record.dueDate}</small>}
           {status==='CERTIFIED'&&record?.verifiedBy&&<p>Certified by <ActorSnapshot actor={record.humanAttribution?.verifiedBy} name={record.verifiedBy}/></p>}
           {record&&person&&(canComplete||allowed('TRAINING_COMPETENCY_VERIFY')||allowed('TRAINING_CERTIFY'))&&
            <select aria-label={m.title+' progress'} disabled={!writable} value={status} onChange={e=>{
             const value=e.target.value as TrainingProgressStatus;
             void run(()=>setTrainingProgress(person.id,program.id,m.id,value,value==='CERTIFIED'?user.displayName:undefined),'Training progress saved.');
            }}>{[...new Set([...statuses,record.status])].map(v=><option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select>}
          </div>}
        </article>
       })}
       {!catalog&&person&&<p className="policy">Completion includes observed and certified modules. Only authorized staff can observe or certify.</p>}
      </section>}
     </div>}
   </>}
 </div>
}
