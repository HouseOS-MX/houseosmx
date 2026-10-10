"use client";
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
 return <div className="page tools-page"><PageHeader eyebrow="Training" title="Training Center" right={team?'Assigned learning and governed competency':'Your assigned training'}/><ToolsNav/>
 {sync.message&&<p role="alert">{sync.message}</p>}{notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 <section className="card"><div className="tool-toolbar"><label className="field-inline"><span>Person</span><select aria-label="Training person" value={personId} onChange={event=>setPersonId(event.target.value)}>{people.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label className="field-inline"><span>Program</span><select aria-label="Training program" value={programId} onChange={event=>setProgramId(event.target.value)}>{programs.map(program=><option key={program.id} value={program.id}>{program.title}</option>)}</select></label></div>
 {person&&<p>{person.name} · {person.primaryFunction}</p>}{sync.status==='LOADING'?<p>Loading assigned training…</p>:!program?<p>No training is explicitly assigned to you. Program audience labels do not establish assignment.</p>:null}
 {allowed('TRAINING_ASSIGN')&&person&&program&&<button className="btn" disabled={busy||sync.status!=='SYNCED'} onClick={()=>void run(async()=>{for(const module of program.modules)if(!progressFor(module.id))await setTrainingProgress(person.id,program.id,module.id,'NOT_STARTED');},'Training assignment saved. The assigned person can find it in Training after refresh.')}>Assign program</button>}
 </section>
 {program&&<section className="card"><h3>{program.title}</h3>{modules.map(module=>{const progress=progressFor(module.id),status=progress?.status||'NOT_STARTED',canComplete=Boolean(progress&&allowed('TRAINING_COMPLETE')&&personId===self?.id&&!['OBSERVED','CERTIFIED'].includes(status));const canVerify=Boolean(progress&&(allowed('TRAINING_COMPETENCY_VERIFY')||allowed('TRAINING_CERTIFY')));return <div className="training-module" style={{gridTemplateColumns:'minmax(0,1fr)'}} key={module.id}><div><b>{module.title}</b><p>{module.outcome}</p><div className="training-content">{module.content.map(content=><span key={content}>{content}</span>)}</div><small>Evidence: {module.evidence} · Assessment: {module.assessment}<br/>Source: {module.source}</small>{progress?.verifiedBy&&<p>Certified by <ActorSnapshot actor={progress.humanAttribution?.verifiedBy} name={progress.verifiedBy}/></p>}</div><div><span>{status.replaceAll('_',' ')}</span>{canComplete||canVerify?<select aria-label={`${module.title} progress`} disabled={busy||sync.status!=='SYNCED'} value={status} onChange={event=>void run(()=>setTrainingProgress(personId,program.id,module.id,event.target.value as TrainingProgressStatus,event.target.value==='CERTIFIED'?user.displayName:undefined),'Training progress saved. It remains attached to this assignment after refresh.')}>
 {[...new Set([...statuses,status])].map(value=><option key={value} value={value}>{value.replaceAll('_',' ')}</option>)}</select>:null}</div></div>;})}</section>}
 <p className="policy">Completion records your own work. Competency observation and certification require their separate governed permissions.</p></div>;
}
