"use client";
import {ActorSnapshot} from '@/components/ActorSnapshot';
import {useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {TrainingProgressStatus} from "@/domain/tools";

const statuses:TrainingProgressStatus[]=["NOT_STARTED","IN_PROGRESS","OBSERVED","CERTIFIED"];
const label=(s:string)=>s.replaceAll("_"," ");
export default function TrainingPage(){
  const {state,sync,setTrainingProgress}=useToolsRuntime();
  const [personId,setPersonId]=useState(state.people[0]?.id||"");
  const [programId,setProgramId]=useState(state.trainingPrograms[0]?.id||"");
  const person=state.people.find(p=>p.id===personId);
  const program=state.trainingPrograms.find(p=>p.id===programId);
  const progressFor=(moduleId:string)=>state.trainingProgress.find(x=>x.personId===personId&&x.programId===programId&&x.moduleId===moduleId)?.status||"NOT_STARTED";
  const certified=program?.modules.filter(m=>progressFor(m.id)==="CERTIFIED").length||0;
  const pct=program?.modules.length?Math.round(certified/program.modules.length*100):0;
  const suggestedPrograms=useMemo(()=>state.trainingPrograms.filter(p=>!person||p.audience.toLowerCase().includes(person.primaryFunction.toLowerCase().replace("front desk","reception"))||person.functions.some(fn=>p.audience.toLowerCase().includes(fn.toLowerCase().replace("front desk","reception")))),[state.trainingPrograms,person]);
  return <div className="page tools-page"><PageHeader eyebrow="Tools / 08 · intake priority #1" title="Training Center" right={<>knowledge → scenario → observed shift → certification<br/>training is evidence, not attendance</>}/><ToolsNav/>
    <div className="tool-grid">
      <section className="card tool-full"><div className="tool-toolbar"><div className="tool-toolbar-left"><label className="field-inline"><span>Person</span><select value={personId} onChange={e=>setPersonId(e.target.value)}>{state.people.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name} · {p.primaryFunction}</option>)}</select></label><label className="field-inline"><span>Program</span><select value={programId} onChange={e=>setProgramId(e.target.value)}>{state.trainingPrograms.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label></div><span className={`tool-status ${pct===100?"published":"in_review"}`}>{pct}% certified</span></div>
      {person&&<div className="training-person"><div className="person-avatar large">{person.photo?<img src={person.photo} alt=""/>:person.name.split(/\s+/).map(x=>x[0]).join("").slice(0,2)}</div><div><h2>{person.name}</h2><p>{person.primaryFunction} · can cover {person.functions.join(" / ")}</p><small>{person.phone?"Phone / WhatsApp on file":"Phone / WhatsApp missing"} · {person.email||"email missing"}</small></div></div>}</section>
      <section className="card tool-main"><div className="cardhead"><h3>{program?.title||"Training program"}</h3><span>{program?.audience} · owner {program?.owner}</span></div>{program?.modules.map((m,i)=>{const status=progressFor(m.id),progress=state.trainingProgress.find(x=>x.personId===personId&&x.programId===programId&&x.moduleId===m.id);return <div className="training-module" key={m.id}><div className="training-no">{String(i+1).padStart(2,"0")}</div><div><b>{m.title}</b><p>{m.outcome}</p><div className="training-content">{m.content.map(x=><span key={x}>{x}</span>)}</div><small>Evidence: {m.evidence} · Assessment: {m.assessment}<br/>Source: {m.source}</small>{progress?.verifiedBy&&<small>{sync.status==='SAVING'?'Saving certification…':<>Certified by <ActorSnapshot actor={progress.humanAttribution?.verifiedBy} name={progress.verifiedBy}/></>}</small>}</div><select value={status} onChange={e=>setTrainingProgress(personId,programId,m.id,e.target.value as TrainingProgressStatus,e.target.value==="CERTIFIED"?"Manager":undefined)}>{statuses.map(s=><option key={s} value={s}>{label(s)}</option>)}</select></div>})}</section>
      <section className="card tool-side"><div className="cardhead"><h3>Role readiness</h3><span>what this system protects</span></div><div className="report-kpis single"><div className="report-kpi"><b>{certified}/{program?.modules.length||0}</b><span>modules certified</span></div></div><p className="policy">A person is not considered trained because a document was shared. Certification should require observable competence, evidence, and manager sign-off.</p><div className="divider"/><h4 className="mini-head">Suggested for this person</h4>{suggestedPrograms.map(p=><button className="template-row compact" key={p.id} onClick={()=>setProgramId(p.id)}><div><b>{p.title}</b><p>{p.modules.length} modules · {p.audience}</p></div></button>)}</section>
    </div>
  </div>;
}
