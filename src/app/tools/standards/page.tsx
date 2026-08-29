"use client";
import {useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {StandardTemplateDefinition,ToolStatus} from "@/domain/tools";

const statusClass=(s:ToolStatus)=>s.toLowerCase();
const lines=(v:string)=>v.split("\n").map(x=>x.trim()).filter(Boolean);
export default function StandardBuilder(){
 const {state,saveStandard,cloneStandardVersion,setStandardStatus}=useToolsRuntime();
 const [selectedId,setSelectedId]=useState(state.standards[0]?.id||"");
 const selected=state.standards.find(s=>s.id===selectedId)||state.standards[0];
 const [draft,setDraft]=useState<StandardTemplateDefinition|undefined>(selected);
 const choose=(id:string)=>{setSelectedId(id);setDraft(state.standards.find(s=>s.id===id))};
 const save=()=>{if(draft)saveStandard(draft)};
 return <div className="page tools-page"><PageHeader eyebrow="Tools / 06" title="Standard Builder" right={<>define what correct means before asking people to reproduce it<br/>standard → checklist → evidence → audit → learning</>}/><ToolsNav/>
  <div className="tool-grid">
   <section className="card tool-side"><div className="cardhead"><h3>Standards library</h3><span>{state.standards.length} versions</span></div><div className="template-list">{state.standards.map(s=><button key={s.id} onClick={()=>choose(s.id)} className={`template-row ${s.id===selectedId?"active":""}`} style={{width:"100%",textAlign:"left",background:"transparent",cursor:"pointer"}}><div><b>{s.title}</b><p>{s.area} · v{s.version} · {s.owner}</p></div><span className={`tool-status ${statusClass(s.status)}`}>{s.status.replaceAll("_"," ")}</span></button>)}</div></section>
   <section className="card tool-main">{draft?<><div className="tool-toolbar"><div className="tool-toolbar-left"><span className={`tool-status ${statusClass(draft.status)}`}>{draft.status.replaceAll("_"," ")}</span><b style={{fontSize:12}}>{draft.title} · v{draft.version}</b></div><div className="tool-toolbar-right"><button className="btn" onClick={()=>cloneStandardVersion(draft.id)}>New version</button><button className="btn" onClick={()=>{const next={...draft,status:"IN_REVIEW" as const};setDraft(next);saveStandard(next)}}>Review</button><button className="btn primary" onClick={()=>{const next={...draft,status:"PUBLISHED" as const};setDraft(next);saveStandard(next);setStandardStatus(draft.id,"PUBLISHED")}}>Publish</button></div></div>
    <div className="builder-section"><h4>Identity</h4><div className="formgrid"><input value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value,status:"DRAFT"})}/><input value={draft.area} onChange={e=>setDraft({...draft,area:e.target.value,status:"DRAFT"})}/></div></div>
    <div className="builder-section"><h4>Intent</h4><textarea value={draft.intent} onChange={e=>setDraft({...draft,intent:e.target.value,status:"DRAFT"})}/></div>
    <div className="builder-section"><h4>Observable acceptance criteria · one per line</h4><textarea value={draft.criteria.join("\n")} onChange={e=>setDraft({...draft,criteria:lines(e.target.value),status:"DRAFT"})}/><div className="tag-row" style={{marginTop:7}}>{draft.criteria.map(c=><span className="mini-tag" key={c}>{c}</span>)}</div></div>
    <div className="builder-section"><h4>Evidence + verification</h4><div className="formgrid"><input value={draft.evidence} onChange={e=>setDraft({...draft,evidence:e.target.value,status:"DRAFT"})} placeholder="Inspection / photo / functional test"/><input value={draft.verifier} onChange={e=>setDraft({...draft,verifier:e.target.value,status:"DRAFT"})} placeholder="Who may verify?"/></div></div>
    <div className="builder-section"><h4>Frequency / conditional cadence</h4><input value={draft.frequency} onChange={e=>setDraft({...draft,frequency:e.target.value,status:"DRAFT"})}/></div>
    <div className="builder-section"><h4>Failure response</h4><textarea value={draft.failureResponse} onChange={e=>setDraft({...draft,failureResponse:e.target.value,status:"DRAFT"})}/></div>
    <div className="builder-section"><h4>Version note</h4><input value={draft.changeNote} onChange={e=>setDraft({...draft,changeNote:e.target.value,status:"DRAFT"})}/><div className="actions"><button className="btn primary" onClick={save}>Save changes</button></div></div>
    </>:<p className="policy">No standard selected.</p>}</section>
   <section className="card tool-full"><div className="cardhead"><h3>Standard anatomy</h3><span>what House OS requires</span></div><div className="consequence-grid"><div className="consequence"><span>Intent</span><b>Why this condition matters</b></div><div className="consequence"><span>Condition</span><b>What a person can actually observe</b></div><div className="consequence"><span>Criteria</span><b>How we decide pass / fail</b></div><div className="consequence"><span>Evidence</span><b>What proof is proportionate</b></div><div className="consequence"><span>Authority</span><b>Who may verify the outcome</b></div><div className="consequence"><span>Failure</span><b>What happens when standard is not met</b></div></div></section>
   <section className="card tool-full"><div className="rule"><strong>STANDARDS SHOULD PROTECT JUDGMENT, NOT REMOVE IT.</strong><br/><br/>House OS defines the non-negotiable observable condition while allowing appropriate variation in how people achieve it. A cracked wall can be intentional patina; a dirty wall is neglect. The standard must teach the difference.</div></section>
  </div>
 </div>;
}
