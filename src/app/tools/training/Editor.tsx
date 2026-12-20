import {useState} from 'react';
import {uploadLimit} from '@/domain/training-library';
import type {TrainingProgram,TrainingModule,TrainingStandard} from '@/domain/tools';
import {StandardContent} from './Lesson';

type LessonDraft=TrainingModule & {standardId?:string;files?:File[]};
const blank=():LessonDraft=>({id:crypto.randomUUID(),title:'',outcome:'',content:[],source:'',evidence:'',assessment:''});
export default function Editor({base,standards,canLink,busy,canEdit,save,cancel}:{
 base?:TrainingProgram;standards:TrainingStandard[];canLink:boolean;busy:boolean;canEdit:boolean;
 save:(form:FormData,publish:boolean)=>void;cancel:()=>void;
}){
 const [title,setTitle]=useState(base?.title||''),[audience,setAudience]=useState(base?.audience||'');
 const [note,setNote]=useState(base?.status==='DRAFT'?base.changeNote||'':'');
 const [modules,setModules]=useState<LessonDraft[]>(()=>base?.modules.map(m=>({...m,standardId:m.standard?.id}))||[blank()]);
 const [active,setActive]=useState(0),[error,setError]=useState('');
 const lesson=modules[active];
 const patch=(changes:Partial<LessonDraft>)=>setModules(old=>old.map((m,i)=>i===active?{...m,...changes}:m));
 const total=modules.flatMap(m=>m.files||[]).reduce((n,f)=>n+f.size,0);
 const selected=standards.find(s=>s.id===lesson.standardId);
 const linked=selected||(lesson.standard?.id===lesson.standardId?lesson.standard:undefined);
 function submit(publish:boolean){
  if(!title.trim()||(publish&&!audience.trim()))return setError('Enter the program title'+(publish?' and audience.':'.'));
  for(const [index,m] of modules.entries()){
   if(!m.title.trim()||publish&&(!m.outcome.trim()||!(m.content.join('').trim()||m.standardId||m.materials?.length||m.files?.length||m.video?.trim()))){
    setActive(index);setError('Module '+(index+1)+(publish?' needs a title, an objective and material.':' needs a title.'));return;
   }
  }
  setError('');
  const form=new FormData();
  form.set('action','save');form.set('id',base?.id||'');
  form.set('program',JSON.stringify({title,audience,changeNote:note,status:publish?'PUBLISHED':'DRAFT',
   modules:modules.map(({files,standard,...m},index)=>{files?.forEach(file=>form.append('file'+index,file));return m})}));
  save(form,publish);
 }
 return <fieldset className="training-edit" disabled={busy}>
  <header className="training-heading"><h2>{!base?'New program':base.status==='DRAFT'?'Edit draft':'New version'}</h2>
   <button className="btn" onClick={()=>{if(window.confirm('Discard unsaved edits?'))cancel()}}>Cancel</button></header>
  {base?.status==='PUBLISHED'&&<p>Current assignments and certificates stay with version {base.version||1}. Assign the new version separately for retraining.</p>}
  <div className="training-pair">
   <label>Program title<input value={title} onChange={e=>setTitle(e.target.value)}/></label>
   <label>Audience<input placeholder="Front Desk, Bar or all staff" value={audience} onChange={e=>setAudience(e.target.value)}/></label>
  </div>
  <div className="training-actions">
   {modules.map((m,index)=><button className="btn" aria-pressed={index===active} key={m.id} onClick={()=>setActive(index)}>{index+1} · {m.title||'Untitled'}</button>)}
   <button className="btn" disabled={modules.length>=40} onClick={()=>{setModules([...modules,blank()]);setActive(modules.length)}}>+ Add module</button>
  </div>
  <div key={lesson.id} className="training-edit">
   <div className="training-pair">
    <label>Module title<input value={lesson.title} onChange={e=>patch({title:e.target.value})}/></label>
    <label>Learning objective<input value={lesson.outcome} placeholder="What should the trainee be able to do?" onChange={e=>patch({outcome:e.target.value})}/></label>
   </div>
   <label>Instructions<textarea rows={6} placeholder="Paste or type steps, one per line" value={lesson.content.join('\n')} onChange={e=>patch({content:e.target.value.split('\n')})}/></label>
   <div className="training-pair">
    <div><label>Upload material<input type="file" multiple accept=".docx,.pdf,.png,.jpeg,.jpg,.webp" onChange={e=>{patch({files:[...lesson.files||[],...Array.from(e.target.files||[])]});e.target.value=''}}/></label>
     <small>PDF, Word (.docx), JPEG, PNG or WebP · 4 MB total per save</small>
     {lesson.materials?.map(f=><div className="training-actions" key={f.id}>{f.name}<button className="btn" onClick={()=>patch({materials:lesson.materials?.filter(a=>a.id!==f.id)})}>Remove from draft</button></div>)}
     {lesson.files?.map((f,i)=><div className="training-actions" key={i}>{f.name}<button className="btn" onClick={()=>patch({files:lesson.files?.filter((_,j)=>j!==i)})}>Remove file</button></div>)}
    </div>
    <div><label>Video link<input type="url" placeholder="https://" value={lesson.video||''} onChange={e=>patch({video:e.target.value})}/></label>
     <small>YouTube and Vimeo play here. Other secure links open separately.</small></div>
   </div>
   {canLink&&<label>Link published Standard<select value={lesson.standardId||''} onChange={e=>patch({standardId:e.target.value})}>
    <option value="">No Standard</option>
    {lesson.standardId&&!selected&&<option value={lesson.standardId}>Previously linked · check availability</option>}
    {standards.map(s=><option key={s.id} value={s.id}>{s.area} · {s.title} · v{s.version}</option>)}
   </select></label>}
   {linked&&<><StandardContent link={linked}/><small>These instructions will be included in the assigned lesson. Updating the Standard later requires a new training version.</small></>}
   <label>Other reference<input value={lesson.source} onChange={e=>patch({source:e.target.value})}/></label>
   <div className="training-pair">
    <label>Practice question<textarea value={lesson.question||''} onChange={e=>patch({question:e.target.value})}/></label>
    <label>Suggested response<textarea value={lesson.answer||''} onChange={e=>patch({answer:e.target.value})}/></label>
    <label>What staff must demonstrate<input value={lesson.evidence} onChange={e=>patch({evidence:e.target.value})}/></label>
    <label>How to assess it<input value={lesson.assessment} onChange={e=>patch({assessment:e.target.value})}/></label>
   </div>
   {modules.length>1&&<button className="btn" onClick={()=>{if(window.confirm('Remove this module from the draft? Earlier versions stay in history.')){setModules(modules.filter(m=>m.id!==lesson.id));setActive(0)}}}>Remove module from draft</button>}
  </div>
  <label>What changed?<input value={note} onChange={e=>setNote(e.target.value)}/></label>
  {total>uploadLimit&&<p role="alert">Remove some files and save in batches of up to 4 MB.</p>}
  {error&&<p role="alert">{error}</p>}
  <div className="training-actions">
   {canEdit&&<button className="btn" disabled={total>uploadLimit} onClick={()=>submit(false)}>Save draft</button>}
   <button className="btn primary" disabled={total>uploadLimit} onClick={()=>submit(true)}>Publish program</button>
   <small>Publishing makes a version available for assignment.</small>
  </div>
 </fieldset>
}
