"use client";
import {trainingPhase,trainingSummary,type TrainingPhase} from '@/domain/training-summary';
import '@/components/builder-workspace.css';
import {useEffect,useState} from 'react';
import {ActorSnapshot} from '@/components/ActorSnapshot';
import {PageHeader} from '@/components/Primitives';
import {ToolsNav} from '@/components/ToolsNav';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import type {TrainingProgressStatus} from '@/domain/tools';

export default function TrainingPage(){
 const {state,sync,setTrainingProgress}=useToolsRuntime(),{profile,user}=useAccessSession();
 const allowed=(permission:Parameters<typeof hasPermission>[1])=>!!profile&&hasPermission(profile,permission);
 const team=allowed('TRAINING_TEAM_COMPETENCY_VIEW')||allowed('TRAINING_ASSIGN')||allowed('TRAINING_COMPETENCY_VERIFY')||allowed('TRAINING_CERTIFY');
 const self=explicitPersonForAuthUser(state.people,user.id);
 const people=state.people.filter(person=>person.active&&(team||person.id===self?.id));
 const [personId,setPersonId]=useState(''),[programId,setProgramId]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const programs=state.trainingPrograms.filter(program=>team||state.trainingProgress.some(row=>row.personId===self?.id&&row.programId===program.id));
 useEffect(()=>{if(!people.some(person=>person.id===personId))setPersonId(people[0]?.id||'');if(!programs.some(program=>program.id===programId))setProgramId(programs[0]?.id||'');},[state,personId,programId]);
 const person=people.find(person=>person.id===personId),program=programs.find(program=>program.id===programId);
 const progressFor=(moduleId:string)=>state.trainingProgress.find(row=>row.personId===personId&&row.programId===programId&&row.moduleId===moduleId);
 const modules=program?.modules.filter(module=>team||Boolean(progressFor(module.id)))||[];
 const run=async(action:()=>Promise<void>,message:string)=>{if(busy)return;setBusy(true);setNotice('');setError('');try{await action();setNotice(message);}catch(reason){setError(reason instanceof Error?reason.message:'Training was not saved.');}finally{setBusy(false);}};
 const statuses:TrainingProgressStatus[]=['NOT_STARTED','IN_PROGRESS','COMPLETED',...(allowed('TRAINING_COMPETENCY_VERIFY')?['OBSERVED' as const]:[]),...(allowed('TRAINING_CERTIFY')?['CERTIFIED' as const]:[])];
 const [filter,setFilter]=useState<TrainingPhase|'all'>('all');
 const reset=()=>{setFilter('all');setError('');setNotice('')};
 const statusFor=(moduleId:string)=>progressFor(moduleId)?.status;
 const totals=trainingSummary(modules.map(m=>statusFor(m.id)));
 const visible=modules.filter(m=>filter==='all'||trainingPhase(statusFor(m.id))===filter);
 const options:[TrainingPhase|'all',string,number][]=[
   ['all','All',modules.length],['open','Outstanding',totals.open],['finished','Completed',totals.finished]
 ];
 if(team)options.push(['unassigned','Not assigned',totals.unassigned]);
 return <div className="page tools-page builder-workspace">
  <PageHeader eyebrow="Training" title="Training Center" right={team?'Assignments and progress':'Your assigned training'}/><ToolsNav/>
  {sync.message&&<p role="alert">{sync.message}</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  <section className="card training-panel">
   <div className="training-selection">
    <label>Person
      <select aria-label="Training person" disabled={busy||!people.length} value={personId} onChange={event=>{reset();setPersonId(event.target.value)}}>
        {people.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
    </label>
    <label>Program
      <select aria-label="Training program" disabled={busy||!programs.length} value={programId} onChange={event=>{reset();setProgramId(event.target.value)}}>
        {programs.map(row=>{
          const summary=trainingSummary(row.modules.map(m=>state.trainingProgress.find(p=>p.personId===personId&&p.programId===row.id&&p.moduleId===m.id)?.status));
          return <option key={row.id} value={row.id}>{row.title}{person&&(
            summary.assigned?' · '+summary.finished+'/'+summary.assigned+' completed':
            team?' · Not assigned':'')}</option>;
        })}
      </select>
    </label>
    {allowed('TRAINING_ASSIGN')&&person&&program&&<button className="btn" disabled={busy||sync.status!=='SYNCED'} onClick={()=>void run(async()=>{for(const module of program.modules)if(!progressFor(module.id))await setTrainingProgress(person.id,program.id,module.id,'NOT_STARTED');},'Training assignment saved. The assigned person can find it in Training after refresh.')}>Assign program</button>}
   </div>
   {sync.status==='LOADING'?<p>Loading assigned training…</p>:!person?<p>{team?'No active person selected.':'No active staff profile is linked to your account.'}</p>:
    !program?<p>{team?'No training programs available.':'No training is explicitly assigned to you. Program audience labels do not establish assignment.'}</p>:null}
  </section>
  {person&&program&&sync.status!=='LOADING'&&<section className="card training-panel">
   <header className="training-heading">
    <div><small>{person.name} · {person.primaryFunction}</small><h2>{program.title}</h2></div>
    <span className="tool-status">Program · {program.status.replaceAll('_',' ')}</span>
   </header>
   <p role="status">{totals.assigned?<><strong>{totals.finished} of {totals.assigned} assigned modules completed</strong> · {totals.open} outstanding · {totals.certified} certified</>:
    modules.length?'No modules assigned to this person in this program.':'No modules to show.'}</p>
   {Boolean(totals.assigned)&&<progress className="training-progress" aria-label="Assigned modules completed" max={totals.assigned} value={totals.finished}/>}
   <div className="training-filters" role="group" aria-label="Filter modules">
     {options.map(([key,label,count])=><button type="button" className="btn" key={key} aria-pressed={filter===key}
       onClick={()=>setFilter(key)}>{label} ({count})</button>)}
   </div>
   {modules.length>0&&visible.length===0&&<p>No modules in this group. Choose All to see the full list.</p>}
   {visible.map(module=>{
    const progress=progressFor(module.id),status=progress?.status||'NOT_STARTED',canComplete=Boolean(progress&&allowed('TRAINING_COMPLETE')&&personId===self?.id&&!['OBSERVED','CERTIFIED'].includes(status));const canVerify=Boolean(progress&&(allowed('TRAINING_COMPETENCY_VERIFY')||allowed('TRAINING_CERTIFY')));
    return <article className="training-module" key={module.id}>
     <div><b>{module.title}</b><p>{module.outcome}</p>
      <div className="training-content">{module.content.map(content=><span key={content}>{content}</span>)}</div>
      <small>Evidence · {module.evidence}<br/>Assessment · {module.assessment}<br/>Source · {module.source}</small>
      {progress?.verifiedBy&&<p>Certified by <ActorSnapshot actor={progress.humanAttribution?.verifiedBy} name={progress.verifiedBy}/></p>}
     </div>
     <div className="training-state">
      <span className="tool-status" data-phase={trainingPhase(progress?.status)}>{progress?status.replaceAll('_',' '):'Not assigned'}</span>
      {canComplete||canVerify?<select aria-label={`${module.title} progress`} disabled={busy||sync.status!=='SYNCED'} value={status} onChange={event=>void run(()=>setTrainingProgress(personId,program.id,module.id,event.target.value as TrainingProgressStatus,event.target.value==='CERTIFIED'?user.displayName:undefined),'Training progress saved. It remains attached to this assignment after refresh.')}>
 {[...new Set([...statuses,status])].map(value=><option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select>:null}
     </div>
    </article>
   })}
   <p className="policy">Completed includes observed and certified modules. Only authorized staff can record observation or certification.</p>
  </section>}
 </div>;
}
