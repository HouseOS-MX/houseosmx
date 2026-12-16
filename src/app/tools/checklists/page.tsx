"use client";
import {TemplateLibrary,VersionHeader} from '@/components/TemplateLibrary';
import {PlanningLinks} from '@/components/PlanningLinks';
import {useStaffDraft} from "@/lib/use-staff-draft";
import {useTemplateDraft} from "@/lib/use-template-draft";
import {FormEvent} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {ChecklistItemDefinition,ChecklistTemplateDefinition} from "@/domain/tools";


export default function ChecklistBuilder(){
 const {state,sync,saveChecklist,cloneChecklistVersion}=useToolsRuntime();
 const selection=useStaffDraft("checklist-selection");const selectedId=selection.fields.id||"";
 // A seed template is not the operator's selected saved checklist. Wait
 // for the initial source before binding editable fields to a draft key.
 const waitingForSource=sync.revision===0&&sync.status!=="SYNCED"&&sync.status!=="SAVING";
 const selected=waitingForSource?undefined:state.checklists.find(c=>c.id===selectedId)||state.checklists[0];
 const {draft,setDraft,save:confirm,saving,notice}=useTemplateDraft("checklist",selected,saveChecklist);
 const itemDraft=useStaffDraft("checklist-item:"+(selected?.id||""));
 const choose=(id:string)=>{selection.change("id",id)};
 const save=()=>void confirm();
 const addItem=async(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(!draft)return;const fd=new FormData(e.currentTarget);const item:ChecklistItemDefinition={id:"CLI-"+itemDraft.operationId(),task:String(fd.get("task")),outcome:String(fd.get("outcome")),criteria:String(fd.get("criteria")).split("\n").map(x=>x.trim()).filter(Boolean),evidence:String(fd.get("evidence")) as ChecklistItemDefinition["evidence"],verification:String(fd.get("verification")) as ChecklistItemDefinition["verification"],condition:String(fd.get("condition")||"")||undefined};const existing=draft.items.find(row=>row.id===item.id);
 const next={...draft,items:existing?draft.items.map(row=>row.id===item.id?item:row):[...draft.items,item],status:"DRAFT" as const};
 if(await confirm(next))itemDraft.clear()};
 return <div className="page tools-page planning-tools builder-workspace"><PageHeader eyebrow="Tools / 05" title="Checklist Builder" right="Published checklists generate shift work"/><ToolsNav/>{itemDraft.error&&<p role="alert">{itemDraft.error}</p>}
  {waitingForSource?<p role="status">{sync.status==="LOADING"?"Loading checklists...":"Saved checklists are unavailable. Reconnect to continue."}</p>:<div className="tool-grid">
   <TemplateLibrary title="Template library" rows={state.checklists} selected={selected?.id} onSelect={choose}/>
   <section className="card tool-main" id="version-editor" tabIndex={-1}>{draft?<>
    <VersionHeader draft={draft} selected={selected} saving={saving} notice={notice}>
      <button className="btn" disabled={saving} onClick={save}>Save changes</button>
      <button disabled={saving} className="btn" onClick={()=>{cloneChecklistVersion(draft.id);}}>New version</button><button disabled={saving} className="btn" onClick={()=>{const next={...draft,status:"IN_REVIEW" as const};void confirm(next)}}>Review</button><button disabled={saving} className="btn primary" onClick={()=>{const next={...draft,status:"PUBLISHED" as const};void confirm(next)}}>Publish</button>
    </VersionHeader>
    <PlanningLinks label="Checklist sections" links={[['versions','Library'],['check-items','Items ('+draft.items.length+')'],['new-item','Add item']]}/>
    <div className="builder-section"><h4>Template identity</h4><div className="formgrid"><label>Checklist title<input value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value,status:"DRAFT"})}/></label><label>Area<input value={draft.area} onChange={e=>setDraft({...draft,area:e.target.value,status:"DRAFT"})}/></label></div><div style={{marginTop:7}}><label>Version note<textarea rows={2} value={draft.changeNote} onChange={e=>setDraft({...draft,changeNote:e.target.value,status:"DRAFT"})} placeholder="What changed in this version?"/></label></div></div>
    <div className="builder-section" id="check-items" tabIndex={-1}><h4>Checklist items · {draft.items.length}</h4>{!draft.items.length&&<p>Add the first task below.</p>}<div className="criteria-list">{draft.items.map((item,i)=><div className="criteria-item" key={item.id}><b>{String(i+1).padStart(2,"0")} · {item.task}</b><p><strong>Outcome:</strong> {item.outcome}</p><div className="tag-row">{item.criteria.map(c=><span className="mini-tag" key={c}>{c}</span>)}</div><div className="item-meta"><span>Evidence · {item.evidence}</span><span>Verify · {item.verification}</span>{item.condition&&<span>IF · {item.condition}</span>}</div></div>)}</div></div>
    </>:<p className="policy">No checklist selected.</p>}</section>
   <section className="card tool-full" id="new-item" tabIndex={-1}><div className="cardhead"><h3>Add checklist item</h3><span>{draft&&<>{draft.title} · v{draft.version}</>}</span></div><p>Adding an item saves this version as a draft. To keep a published checklist unchanged, choose New version and select the new draft in the library first.</p><div className="buttonrow"><button className="btn" onClick={()=>document.getElementById('version-editor')?.focus()}>Back to checklist</button></div>{!draft?<p>Select a checklist before adding an item.</p>:<form onSubmit={addItem}><div className="formgrid"><div className="field"><label htmlFor="item-task">Task</label><input id="item-task" name="task" value={itemDraft.fields.task??""} onChange={e=>itemDraft.change("task",e.target.value)} required placeholder="Verify guest bathroom"/></div><div className="field"><label htmlFor="item-outcome">Intended outcome</label><input id="item-outcome" name="outcome" value={itemDraft.fields.outcome??""} onChange={e=>itemDraft.change("outcome",e.target.value)} required placeholder="Bathroom remains guest-ready during event peak"/></div></div><div className="field"><label htmlFor="item-criteria">Acceptance criteria · one per line</label><textarea id="item-criteria" name="criteria" value={itemDraft.fields.criteria??""} onChange={e=>itemDraft.change("criteria",e.target.value)} required placeholder={"Floor safe and dry\nConsumables stocked\nFixtures clean"}/></div><div className="formgrid"><div className="field"><label htmlFor="item-evidence">Evidence</label><select id="item-evidence" name="evidence" value={itemDraft.fields.evidence??"NONE"} onChange={e=>itemDraft.change("evidence",e.target.value)}><option>NONE</option><option>PHOTO</option><option>VIDEO</option><option>FUNCTIONAL_TEST</option><option>INSPECTION</option></select></div><div className="field"><label htmlFor="item-verification">Verification</label><select id="item-verification" name="verification" value={itemDraft.fields.verification??"SELF"} onChange={e=>itemDraft.change("verification",e.target.value)}><option>SELF</option><option>PEER</option><option>MANAGER</option><option>INDEPENDENT</option><option>SYSTEM</option></select></div></div><div className="field"><label htmlFor="item-condition">Condition / generation rule</label><input id="item-condition" name="condition" value={itemDraft.fields.condition??""} onChange={e=>itemDraft.change("condition",e.target.value)} placeholder="Friday event · 21:30"/></div><button className="btn primary" type="submit" disabled={saving}>{saving?"Saving…":"Add item to draft"}</button></form>}</section>
   <section className="card tool-full"><details className="builder-help"><summary>What makes a check complete?</summary><p>A House OS checklist item defines the intended condition, acceptance criteria, evidence requirement, verification authority and generation condition. Completing an action does not automatically prove the outcome.</p></details></section>
  </div>}
 </div>;
}
