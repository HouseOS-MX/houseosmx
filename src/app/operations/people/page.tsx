'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {PageHeader} from '@/components/Primitives';
import {PhotoButton,Nationality,Choices,Discipline} from '../volunteers/ProfileControls';
import {defaultOptions,departments,type ProfileOptions,type DisciplineNote} from '@/domain/volunteers';
import {uploadLimit} from '@/domain/training-library';
import {needsManager,evidenceLimit,type EmployeeRecord,type EmployeeFile,type ProgramChoice,peopleUrl,type Employee,type DirectoryData} from '@/domain/employees';
import {trainingSummary} from '@/domain/training-summary';
import {staffInitials} from '@/domain/staff-identity';
import css from '../volunteers/volunteers.module.css';

function imageUrl(p:Employee,kind:string){
 return peopleUrl+'?id='+encodeURIComponent(p.id)+'&image='+kind+'&v='+encodeURIComponent(p.version);
}
async function load():Promise<DirectoryData>{
 const response=await fetch(peopleUrl,{cache:'no-store'}),data=await response.json();
 if(!response.ok||!Array.isArray(data.people))throw Error(data.error||'Profiles unavailable.');
 return data;
}
export default function People(){
 const {user}=useAccessSession();
 return <Directory key={user.id}/>;
}
function Directory(){
 const [adding,setAdding]=useState(false);
 const [data,setData]=useState<DirectoryData|null>(null),[draft,setDraft]=useState<Employee|null>(null);
 const [search,setSearch]=useState(''),[view,setView]=useState('Active'),[team,setTeam]=useState('');
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[showID,setShowID]=useState(false);
 const [editing,setEditing]=useState(defaultOptions),[note,setNote]=useState<DisciplineNote|null>(null);
 const [pending,setPending]=useState<{target:string;files:File[]}>({target:'',files:[]});
 const [program,setProgram]=useState('');
 const form=useRef<HTMLFormElement>(null),requestId=useRef('');
 useEffect(()=>{
  let live=true;
  void load().then(result=>{
   if(!live)return;
   setData(result);setEditing(result.options);
   const params=new URLSearchParams(location.search),id=params.get('id');
   if(result.canSetReportsTo&&params.get('reports')==='missing')setView('Needs manager');
   if(id){
    const row=result.people.find(p=>p.id===id);
    if(row){setDraft(row);if(!row.active)setView('Retired')}
    else setError('This profile is outside your current team.');
   }
  }).catch(e=>{if(live)setError(e.message)});
  const protect=(e:BeforeUnloadEvent)=>{if(form.current?.dataset.dirty==='true'){e.preventDefault();e.returnValue=true}};
  window.addEventListener('beforeunload',protect);
  return ()=>{live=false;window.removeEventListener('beforeunload',protect)};
 },[]);
 const lead=data?.level==='Leadership';
 function select(row:Employee|null,updated?:DirectoryData,tab=view){
  if(!updated&&dirty&&!window.confirm('Discard unsaved changes?'))return;
  setEditing(updated?.options||data?.options||defaultOptions);setNote(null);setProgram('');setPending({target:'',files:[]});requestId.current='';
  setError('');setNotice('');setDraft(row);setDirty(false);setShowID(false);
  const params=new URLSearchParams();
  if(tab==='Needs manager')params.set('reports','missing');
  if(row)params.set('id',row.id);
  history.replaceState(null,'',location.pathname+(params.toString()?'?'+params:''));
  setView(tab);
  if(row)requestAnimationFrame(()=>form.current?.scrollIntoView({block:'start'}));
 }
 function patch(fields:Partial<Employee>){
  setDraft(prev=>prev&&{...prev,...fields});setDirty(true);setNotice('');setError('');
 }
 function group(key:keyof ProfileOptions,label:string,singular:string){
  return draft&&<Choices customize={lead} label={label} singular={singular} options={editing[key]} selected={draft[key]}
   update={(values,selected)=>{setEditing({...editing,[key]:values});patch({[key]:selected})}}/>;
 }
 async function assign(choice:ProgramChoice,due:string){
  if(!data||!draft||dirty||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const body=new FormData();
   body.set('action','assign');body.set('person',draft.id);body.set('id',choice.id);
   body.set('due',due);body.set('revision',String(data.revision));
   const response=await fetch('/api/training',{method:'POST',headers:{'x-house-training':'1'},body});
   const result=await response.json();
   if(!response.ok||!result.ok)throw Error(result.error||'Assignment unconfirmed. Refresh and check Training.');
   const next=await load(),row=next.people.find(p=>p.id===draft.id);
   if(!row||!choice.modules.every(m=>row.courses.some(c=>c.programId===choice.id&&c.moduleId===m.id)))
    throw Error('Assignment unconfirmed. Refresh and check Training.');
   setData(next);setDraft(row);setNotice(choice.name+' assigned to '+row.name);
  }catch(e){setError(e instanceof Error?e.message:'Assignment unconfirmed. Refresh and check Training.')}
  finally{setBusy(false)}
 }
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!draft||!data||busy)return;
  const submitter=(e.nativeEvent as SubmitEvent).submitter;
  if(!submitter)return;
  const status=submitter.getAttribute('name')==='changeStatus';
  if(status&&(!lead||dirty||!window.confirm((draft.active?'Retire ':'Restore ')+draft.name+' for scheduling? This keeps existing shifts and history. Manage login access separately in Users + permissions.')))return;
  if(!status&&!dirty)return;
  const body=new FormData(e.currentTarget);
  if(body.has('pendingOption')){setError('Finish or cancel the new option first.');return}
  if(note)body.set('note',JSON.stringify(note));
  if(JSON.stringify(data.options)!==JSON.stringify(editing))body.set('options',JSON.stringify({base:data.options,next:editing}));
  if(status)body.set('action',draft.active?'retire':'restore');
  for(const key of ['portrait','passport']){
   const file=body.get(key) as File;
   if(!file?.size)body.delete(key);
   else if(file.size>2097152){setError('Choose an image under 2 MB.');return}
  }
  if(pending.files.length){
   const total=pending.files.reduce((sum,file)=>sum+file.size,0)+['portrait','passport'].reduce((sum,key)=>sum+((body.get(key) as File|null)?.size||0),0);
   if(total>uploadLimit){setError('Upload up to 4 MB of files and photos per save.');return}
   if(pending.target)body.set('entryId',pending.target);
   for(const file of pending.files)body.append('evidence',file);
  }
  requestId.current||=crypto.randomUUID();
  body.set('requestId',requestId.current);body.set('id',draft.id);body.set('version',draft.version);
  body.set('profile',JSON.stringify({...draft,courses:undefined,discipline:undefined}));
  setError('');setBusy(true);setNotice('');
  try{
   const response=await fetch(peopleUrl,{method:'POST',body}),result=await response.json();
   if(!response.ok||!result.ok)throw Error(result.error||'Save unconfirmed. Refresh before retrying.');
   const updated=await load(),row=updated.people.find(p=>p.id===draft.id);
   if(!row||row.lastSave!==result.request||row.reportsTo!==draft.reportsTo)throw Error('Save unconfirmed. Reload and review before retrying.');
   if(pending.files.length){
    const target=pending.target||result.request;
    const saved=row.discipline.find(d=>d.entryId===target),prior=draft.discipline.find(d=>d.entryId===target);
    if(!saved||saved.files.length!==(prior?.files.length??0)+pending.files.length)
     throw Error('Attachments unconfirmed. Refresh and review the entry.');
   }
   const review=view==='Needs manager'&&row.active&&updated.canSetReportsTo;
   if(!review){setSearch('');setTeam('')}
   setData(updated);select(row,updated,review?'Needs manager':row.active?'Active':'Retired');
   const changed=data.people.find(p=>p.id===row.id)?.reportsTo!==row.reportsTo;
   const manager=updated.managers.find(m=>m.id===row.reportsTo);
   setNotice(row.name+(status?(row.active?' restored':' retired · Existing shifts kept'):' saved')+
    (changed?(manager?' · Reports to '+manager.name:' · Manager unassigned'):''));
  }catch(e){setError(e instanceof Error?e.message:'Save unconfirmed. Reload and review before retrying.')}
  finally{setBusy(false);requestAnimationFrame(()=>form.current?.querySelector('[role=alert]')?.scrollIntoView({block:'center'}))}
 }
 const managerName=(id:string)=>data?.managers.find(m=>m.id===id)?.name||(id?'Assigned manager':'Unassigned');
 const tabs=data?.canSetReportsTo?['Active','Needs manager','Retired','All']:['Active','Retired','All'];
 const matches=(p:Employee,v:string)=>v==='Needs manager'?!!data&&needsManager(p,data):v==='All'||(v==='Active'?p.active:!p.active);
 const rows=data?.people.filter(p=>matches(p,view)&&(!team||team===p.department)&&
  [p.name,p.level,p.position,p.department,managerName(p.reportsTo),...p.aptitudes,...p.interests,...p.suitability].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  .sort((a,b)=>a.name.localeCompare(b.name))??[];
 return <div className={'page '+css.page}>
  <PageHeader eyebrow="Apapacho · Team" title="People" right={lead?'All employees':data?.level==='OPS'?'House Managers and employees':data?'Your direct reports':''}/>
  {adding&&data?<AddEmployee people={data.people} onCancel={()=>setAdding(false)} onCreated={(next,p)=>{
   setAdding(false);setData(next);setSearch('');setTeam('');select(p,next,'Active');setNotice(p.name+' created');
  }}/>:!data?<p role={error?'alert':'status'}>{error||'Loading profiles…'}</p>:<>
   <div className={css.top}>
    <div className={css.tabs}>{tabs.map(v=><button key={v} disabled={busy} className="btn" aria-pressed={view===v} onClick={()=>select(null,undefined,v)}>{v} · {data.people.filter(p=>matches(p,v)).length}</button>)}</div>
    {data.canCreate&&<button className="btn primary" disabled={busy||dirty} onClick={()=>{select(null);setAdding(true)}}>+ Add employee</button>}
   </div>
   {error&&!draft&&<p role="alert">{error}</p>}
   <div className={css.layout}>
    <aside className={css.directory} hidden={!!draft}>
     <input type="search" aria-label="Find employee" placeholder="Search people" value={search} onChange={e=>setSearch(e.target.value)}/>
     <select aria-label="Filter by department" value={team} onChange={e=>setTeam(e.target.value)}>
      <option value="">All departments</option>{departments.map(d=><option key={d}>{d}</option>)}
     </select>
     <div className={css.rows}>{rows.map(p=><button type="button" disabled={busy} key={p.id} aria-pressed={draft?.id===p.id} onClick={()=>select(p)}>
      <span className={css.avatar}>{p.portrait?<img alt="" loading="lazy" src={imageUrl(p,'portrait')}/>:staffInitials(p.name)}</span>
      <span><b>{p.name}</b><small>{p.department}{p.position?' · '+p.position:''}</small>
       {(!p.active||p.level!=='Employee')&&<small>{p.active?p.level:'Retired'}</small>}
       {p.active&&(p.level==='Employee'||data.canSetReportsTo&&(p.level!=='Leadership'||p.reportsTo))&&
        <small>{needsManager(p,data)?(p.reportsTo?'Review manager':'Needs manager'):'Reports to '+managerName(p.reportsTo)}</small>}</span>
     </button>)}
     {!rows.length&&<p>{view==='Needs manager'&&!search.trim()&&!team?'No missing managers for active staff outside Leadership.':
      data.level==='House Manager'&&!data.people.length?'No direct reports assigned yet.':'No matching employees.'}</p>}</div>
    </aside>
    {!draft?<section className={css.intro}><h2>Select an employee</h2><p>Choose a name to review training, update a profile or record a warning.</p>
     {data.canSetReportsTo&&<p>Choose a manager under Reports to and save the profile. Handover uses this for My team.</p>}
    </section>:
    <form ref={form} data-dirty={dirty} autoComplete="off" className={css.editor} key={draft.id+draft.version} onSubmit={save}>
     <fieldset disabled={busy}>
      <button hidden type="submit" disabled={!dirty}>Save changes</button>
      <div className={css.top}><h2>{draft.name}</h2><div className={css.actions}>
       {lead&&data.viewerId!==draft.id&&<button disabled={dirty} type="submit" name="changeStatus" className={'btn '+css.retire}>{draft.active?'Retire employee':'Restore employee'}</button>}
       <button className="btn" type="button" onClick={()=>select(null)}>Back to list</button></div>
      </div>
      <small>{draft.active?'Active':'Retired'} · {draft.level} · Login access is managed in Users + permissions.</small>
      {!dirty&&notice&&<div className={css.notice} role="status">{notice}</div>}
      <div className={css.identity}>
       <div className={css.photo}><span className={css.avatar}>{draft.portrait?<img alt="Profile" src={imageUrl(draft,'portrait')}/>:staffInitials(draft.name)}</span>
        <PhotoButton kind="portrait" saved={draft.portrait} onChange={()=>patch({})}/>
        <small>Visible on Schedule</small></div>
       <div className={css.fields}>
        <label>Name<input required minLength={2} maxLength={120} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
        <label>Start date<input type="date" value={draft.startDate} onChange={e=>patch({startDate:e.target.value})}/></label>
        <label>Date of birth<input type="date" max={data.today} value={draft.dob} onChange={e=>patch({dob:e.target.value})}/></label>
        <Nationality value={draft.nationality} choose={nationality=>patch({nationality})}/>
        <label>Department<select value={draft.department} onChange={e=>patch({department:e.target.value as Employee['department']})}>
         {departments.map(d=><option key={d}>{d}</option>)}</select></label>
        <label>Position<input maxLength={100} value={draft.position} onChange={e=>patch({position:e.target.value})}/></label>
        <label>Reports to<select disabled={!data.canSetReportsTo} value={draft.reportsTo} onChange={e=>patch({reportsTo:e.target.value})}>
         <option value="">Unassigned</option>
         {draft.reportsTo&&!data.managers.some(m=>m.id===draft.reportsTo)&&<option value={draft.reportsTo}>{managerName(draft.reportsTo)}</option>}
         {data.managers.filter(m=>m.id!==draft.id&&(m.level!=='House Manager'||draft.level==='Employee'||draft.reportsTo===m.id)).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>

       </div>
      </div>
      {data.canSetReportsTo&&<small>Saving a manager updates My team in Handover. A House Manager can see a direct report’s profile, ID and warnings.</small>}
      <label>About<textarea rows={3} maxLength={2400} value={draft.about} onChange={e=>patch({about:e.target.value})}/></label>
      <Training person={draft} today={data.today} patch={patch} data={data} program={program} choose={setProgram} assign={assign} dirty={dirty}/>
      {group('aptitudes','Personal aptitudes','aptitude')}
      {group('suitability','Best suited for','role')}
      {group('interests','Interests & talents','interest or talent')}
      <label className={css.block}>Management comments<textarea rows={4} maxLength={4000} value={draft.comments} onChange={e=>patch({comments:e.target.value})}/></label>
      <Discipline subject="employee" allowDismissal={lead} records={draft.discipline} today={data.today} note={note} update={v=>{
       if(v&&pending.target){setError('Save or remove the files on the existing entry first.');return}
       if(!v)setPending({target:'',files:[]});
       setNote(v);patch({});
      }} attachments={entry=><Evidence person={draft.id} entry={entry} canAdd={entry?
        !note&&(lead||entry.stage!=='Dismissal')&&(!pending.target||pending.target===entry.entryId):!pending.target}
       files={pending.target===(entry?.entryId??'')?pending.files:[]} change={files=>{
        if(!entry&&!note&&files.length)setNote({stage:'General note',date:data.today,notes:''});
        setPending({target:files.length&&entry?entry.entryId:'',files});patch({});
       }}/>}/>
      <section className={css.block}>
       <div className={css.top}><h3>ID document · Private</h3><div className={css.actions}>
        <PhotoButton kind="passport" documentLabel="ID photo" saved={draft.document} onChange={()=>patch({})}/>
        {draft.document&&<button type="button" className="btn" onClick={()=>setShowID(!showID)}>{showID?'Hide':'View'} saved ID</button>}
       </div></div>
       <small>Only people with access to this profile can view the ID. JPG, PNG or WebP up to 2 MB each.</small>
       {showID&&<img className={css.document} alt="Private ID" src={imageUrl(draft,'document')} onError={()=>setError('ID image unavailable. Try again.')}/>}
      </section>
     </fieldset>
     <div className={css.save}>{error?<strong role="alert">{error}</strong>:<span>{dirty?'Unsaved changes':notice?'Changes saved':'Employee profile'}</span>}<button disabled={busy||!dirty} className="btn primary" type="submit">{busy?'Saving…':'Save profile'}</button></div>
    </form>}
   </div></>}
 </div>
}

function AddEmployee({onCreated,onCancel,people}:{onCreated:(next:DirectoryData,p:Employee)=>void;onCancel:()=>void;people:Employee[]}){
 const [saving,setSaving]=useState(false),[error,setError]=useState(''),key=useRef('');
 async function create(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(saving)return;
  const form=new FormData(e.currentTarget),name=String(form.get('name')||'').trim(),department=String(form.get('department')||'');
  if(people.some(p=>p.name.trim().toLowerCase()===name.toLowerCase())){
   setError('That name is already in People. Check existing and retired profiles or add a surname.');return;
  }
  key.current||=crypto.randomUUID();
  setSaving(true);setError('');
  try{
   const response=await fetch('/api/people',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'CREATE',requestId:key.current,person:{name,staffType:'STAFF',primaryFunction:department,functions:[department]}})});
   const result=await response.json();
   if(!response.ok||!result.ok||!result.person?.id)throw Error(result.error||'Creation unconfirmed. Check the directory before retrying.');
   const next=await load(),employee=next.people.find(p=>p.id===result.person.id);
   if(!employee)throw Error('Profile created. Reload People to see it.');
   onCreated(next,employee);
  }catch(e){setError(e instanceof Error?e.message:'Check the directory before retrying.');setSaving(false)}
 }
 return <form className="card" onSubmit={create}>
  <h2>Add employee</h2>
  <div className={css.fields}>
   <label>Employee name<input required autoFocus name="name" disabled={saving} minLength={2} maxLength={120}/></label>
   <label>Department<select required name="department" defaultValue="" disabled={saving}>
    <option value="" disabled>Choose department</option>{departments.map(d=><option key={d}>{d}</option>)}
   </select></label>
  </div>
  <p>This creates one staff profile for scheduling and training. Set up login access separately in Users + permissions.</p>
  {error&&<p role="alert">{error}</p>}
  <div className={css.actions}>
   <button className="btn primary" type="submit" disabled={saving}>{saving?'Creating…':'Create employee'}</button>
   <button className="btn" type="button" disabled={saving} onClick={onCancel}>Cancel</button>
  </div>
 </form>
}

function Training({person,today,patch,data,program,choose,assign,dirty}:{
 person:Employee;today:string;patch:(v:Partial<Employee>)=>void;data:DirectoryData;program:string;
 choose:(id:string)=>void;assign:(p:ProgramChoice,due:string)=>void;dirty:boolean;
}){
 const [due,setDue]=useState('');
 const assigned=new Map(person.courses.map(c=>[c.programId,c.program]));
 const available=person.active?data.programs:[];
 const choices=new Map([...assigned,...available.map(p=>[p.id,p.name] as const)]);
 const selected=available.find(p=>p.id===program);
 const rows=person.courses.filter(c=>!program||c.programId===program);
 const missing=selected?.modules.filter(m=>!rows.some(c=>c.moduleId===m.id))??[];
 const stats=trainingSummary(rows.map(c=>c.status));
 const total=stats.assigned+missing.length;
 const progress=total?Math.round(stats.finished*100/total):0;
 return <section className={css.block}>
  <div className={css.top}><h3>Training & certification history</h3><small>From Training</small></div>
  {!!choices.size&&<label>Training program<select value={program} onChange={e=>{choose(e.target.value);setDue('')}}>
   <option value="">All assigned training</option>
   {[...choices].map(([id,name])=><option key={id} value={id}>{name}{!assigned.has(id)?' · Available':''}</option>)}
  </select></label>}
  {selected&&missing.length>0&&<>
   <small>{missing.length} unassigned · {missing.map(m=>m.title).join(' · ')}</small>
   <div className={css.actions}>
    <label>Due date (optional)<input type="date" value={due} onChange={e=>setDue(e.target.value)}/></label>
    <button className="btn primary" type="button" disabled={dirty} onClick={()=>assign(selected,due)}>{stats.assigned?'Assign remaining modules':'Assign training'}</button>
   </div>
   {dirty&&<small>Save profile changes before assigning training.</small>}
  </>}
  {!!total&&<><b>{stats.finished} of {total} modules completed · {progress}%</b>
   <progress aria-label="Training completed" style={{width:'100%',accentColor:'var(--green)'}} value={stats.finished} max={total}/></>}
  {stats.assigned?<details key={program} open={!!program}>
   <summary>{stats.assigned} assigned · {stats.open} outstanding · {stats.finished} completed · {stats.certified} certified</summary>
   {rows.map(c=>{
    const expiry=person.expiries.find(e=>e.key===c.key)?.date||'';
    const certified=c.status==='CERTIFIED';
    return <article key={c.key} className={css.record}>
     <div className={css.top}><b>{c.title}</b><small>{c.status.replaceAll('_',' ')}</small></div>
     <small>{c.program}{c.date?' · '+(certified?'Certified ':'Completed ')+c.date:''}{c.by?' · '+c.by:''}{c.due?' · Due '+c.due:''}</small>
     {certified&&<label>Certificate expiry{expiry&&expiry<today?' · Expired':''}<input type="date" value={expiry} min={c.date} onChange={e=>{
      const date=e.target.value,expiries=person.expiries.filter(item=>item.key!==c.key);
      if(date)expiries.push({key:c.key,date});patch({expiries});
     }}/></label>}
    </article>
   })}
  </details>:!selected&&<small>{available.length?'Select a program to assign training.':'No training assigned.'}</small>}
 </section>
}
function Evidence({person,entry,files,change,canAdd}:{
 person:string;entry?:EmployeeRecord;files:File[];change:(files:File[])=>void;canAdd:boolean;
}){
 const picker=useRef<HTMLInputElement>(null);
 const [message,setMessage]=useState('');
 const [downloading,setDownloading]=useState(false);
 async function download(file:EmployeeFile){
  setMessage('');setDownloading(true);
  try{
   const response=await fetch(peopleUrl+'?'+new URLSearchParams({id:person,file:file.id}),{cache:'no-store'});
   if(!response.ok||!response.headers.get('content-disposition')?.startsWith('attachment'))throw Error();
   const blob=await response.blob();
   if(blob.size!==file.size)throw Error();
   const url=URL.createObjectURL(blob),link=document.createElement('a');
   link.href=url;link.download=file.name;document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
  }catch{setMessage('File unavailable. Refresh and check your access.')}
  finally{setDownloading(false)}
 }
 return <>
  {entry?.files.map(file=><div key={file.id} className={css.upload}>
   <button type="button" className="btn" disabled={downloading} onClick={()=>download(file)}>Download</button>
   <small>{file.name} · {Math.ceil(file.size/1000)} KB · {file.by} · {new Date(file.at).toLocaleDateString('en-CA',{timeZone:'America/Mexico_City'})}</small>
  </div>)}
  {canAdd&&<>
   <div className={css.upload}>
    <input ref={picker} type="file" multiple hidden aria-label="Disciplinary files" accept=".pdf,.docx,.jpg,.jpeg,.png,.webp"
     onChange={e=>{
      const added=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';
      if(!added.length)return;
      const next=[...files,...added];
      if(next.some(f=>!f.size||!/[.](pdf|docx|jpe?g|png|webp)$/i.test(f.name)))return setMessage('Choose a non-empty PDF, DOCX, JPG, PNG or WebP.');
      if(next.length>evidenceLimit||next.reduce((n,f)=>n+f.size,0)>uploadLimit)return setMessage('Choose up to '+evidenceLimit+' files, 4 MB total.');
      setMessage('');change(next);
     }}/>
    <button type="button" className="btn" onClick={()=>picker.current?.click()}>{files.length?'Add more files':'Attach files'}</button>
    {!entry&&<small>PDF, DOCX, JPG, PNG or WebP · Up to {evidenceLimit} files, 4 MB total per save</small>}
   </div>
   {files.map((file,i)=><div className={css.upload} key={i}>
    <small>{file.name} · {Math.ceil(file.size/1000)} KB</small>
    <button type="button" className="btn" aria-label={'Remove '+file.name} onClick={()=>{setMessage('');change(files.filter((_,index)=>index!==i))}}>Remove</button>
   </div>)}
   {entry&&files.length>0&&<small>Save profile to add files to this entry. The original notes stay unchanged.</small>}
  </>}
  {message&&<small role="alert">{message}</small>}
 </>
}
