'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {PageHeader} from '@/components/Primitives';
import {PhotoButton,Nationality,Choices,Discipline} from '../volunteers/ProfileControls';
import {defaultOptions,departments,type ProfileOptions,type DisciplineNote} from '@/domain/volunteers';
import {peopleUrl,type Employee,type DirectoryData} from '@/domain/employees';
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
 const form=useRef<HTMLFormElement>(null),requestId=useRef('');
 useEffect(()=>{
  let live=true;
  void load().then(result=>{
   if(!live)return;
   setData(result);setEditing(result.options);
   const id=new URLSearchParams(location.search).get('id');
   if(id){
    const row=result.people.find(p=>p.id===id);
    if(row){setDraft(row);setView(row.active?'Active':'Retired')}
    else setError('This profile is outside your current team.');
   }
  }).catch(e=>{if(live)setError(e.message)});
  const protect=(e:BeforeUnloadEvent)=>{if(form.current?.dataset.dirty==='true'){e.preventDefault();e.returnValue=true}};
  window.addEventListener('beforeunload',protect);
  return ()=>{live=false;window.removeEventListener('beforeunload',protect)};
 },[]);
 const lead=data?.level==='Leadership';
 function select(row:Employee|null,updated?:DirectoryData){
  if(!updated&&dirty&&!window.confirm('Discard unsaved changes?'))return;
  setEditing(updated?.options||data?.options||defaultOptions);setNote(null);requestId.current='';
  setError('');setNotice('');setDraft(row);setDirty(false);setShowID(false);
  history.replaceState(null,'',location.pathname+(row?'?id='+encodeURIComponent(row.id):''));
  if(row)requestAnimationFrame(()=>form.current?.scrollIntoView({block:'start'}));
 }
 function patch(fields:Partial<Employee>){
  setDraft(prev=>prev&&{...prev,...fields});setDirty(true);setNotice('');setError('');
 }
 function group(key:keyof ProfileOptions,label:string,singular:string){
  return draft&&<Choices customize={lead} label={label} singular={singular} options={editing[key]} selected={draft[key]}
   update={(values,selected)=>{setEditing({...editing,[key]:values});patch({[key]:selected})}}/>;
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
  requestId.current||=crypto.randomUUID();
  body.set('requestId',requestId.current);body.set('id',draft.id);body.set('version',draft.version);
  body.set('profile',JSON.stringify({...draft,courses:undefined,discipline:undefined}));
  setError('');setBusy(true);setNotice('');
  try{
   const response=await fetch(peopleUrl,{method:'POST',body}),result=await response.json();
   if(!response.ok||!result.ok)throw Error(result.error||'Save unconfirmed. Refresh before retrying.');
   const updated=await load(),row=updated.people.find(p=>p.id===draft.id);
   if(!row||row.lastSave!==result.request)throw Error('Save unconfirmed. Reload and review before retrying.');
   setData(updated);setSearch('');setTeam('');setView(row.active?'Active':'Retired');select(row,updated);
   setNotice(row.name+(status?(row.active?' restored':' retired · Existing shifts kept'):' saved'));
  }catch(e){setError(e instanceof Error?e.message:'Save unconfirmed. Reload and review before retrying.')}
  finally{setBusy(false);requestAnimationFrame(()=>form.current?.querySelector('[role=alert]')?.scrollIntoView({block:'center'}))}
 }
 const managerName=(id:string)=>data?.managers.find(m=>m.id===id)?.name||(id?'Assigned manager':'Unassigned');
 const matches=(p:Employee,v:string)=>v==='All'||(v==='Active'?p.active:!p.active);
 const rows=data?.people.filter(p=>matches(p,view)&&(!team||team===p.department)&&
  [p.name,p.level,p.position,p.department,managerName(p.reportsTo),...p.aptitudes,...p.interests,...p.suitability].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  .sort((a,b)=>a.name.localeCompare(b.name))??[];
 return <div className={'page '+css.page}>
  <PageHeader eyebrow="Apapacho · Team" title="People" right={lead?'All employees':data?.level==='OPS'?'House Managers and employees':data?'Your direct reports':''}/>
  {adding&&data?<AddEmployee people={data.people} onCancel={()=>setAdding(false)} onCreated={(next,p)=>{
   setAdding(false);setData(next);setSearch('');setTeam('');setView('Active');select(p,next);setNotice(p.name+' created');
  }}/>:!data?<p role={error?'alert':'status'}>{error||'Loading profiles…'}</p>:<>
   <div className={css.top}>
    <div className={css.tabs}>{['Active','Retired','All'].map(v=><button key={v} disabled={busy} className="btn" aria-pressed={view===v} onClick={()=>setView(v)}>{v} · {data.people.filter(p=>matches(p,v)).length}</button>)}</div>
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
       <small>{!p.active?'Retired':p.level==='Employee'?'Reports to '+managerName(p.reportsTo):p.level}</small></span>
     </button>)}
     {!rows.length&&<p>{data.level==='House Manager'&&!data.people.length?'No direct reports assigned yet.':'No matching employees.'}</p>}</div>
    </aside>
    {!draft?<section className={css.intro}><h2>Select an employee</h2><p>Choose a name to review training, update a profile or record a warning.</p>
     {lead&&<p>Select Reports to on an employee’s profile to set their manager. Tanya can see only her direct reports, including their ID documents.</p>}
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
        <label>Reports to<select disabled={!lead} value={draft.reportsTo} onChange={e=>patch({reportsTo:e.target.value})}>
         <option value="">Unassigned</option>
         {draft.reportsTo&&!data.managers.some(m=>m.id===draft.reportsTo)&&<option value={draft.reportsTo}>{managerName(draft.reportsTo)}</option>}
         {data.managers.filter(m=>m.id!==draft.id&&(m.level!=='House Manager'||draft.level==='Employee'||draft.reportsTo===m.id)).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
        </select></label>

       </div>
      </div>
      {lead&&<small>Assigning an employee to Tanya gives her access to their profile, ID and warnings.</small>}
      <label>About<textarea rows={3} maxLength={2400} value={draft.about} onChange={e=>patch({about:e.target.value})}/></label>
      <Training person={draft} today={data.today} patch={patch}/>
      {group('aptitudes','Personal aptitudes','aptitude')}
      {group('suitability','Best suited for','role')}
      {group('interests','Interests & talents','interest or talent')}
      <label className={css.block}>Management comments<textarea rows={4} maxLength={4000} value={draft.comments} onChange={e=>patch({comments:e.target.value})}/></label>
      <Discipline subject="employee" allowDismissal={lead} records={draft.discipline} today={data.today} note={note} update={v=>{setNote(v);patch({})}}/>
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

function Training({person,today,patch}:{person:Employee;today:string;patch:(v:Partial<Employee>)=>void}){
 const stats=trainingSummary(person.courses.map(c=>c.status));
 return <section className={css.block}>
  <div className={css.top}><h3>Training & certification history</h3><small>From Training</small></div>
  {stats.assigned?<details>
   <summary>{stats.assigned} assigned · {stats.open} outstanding · {stats.finished} completed · {stats.certified} certified</summary>
   {person.courses.map(c=>{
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
  </details>:<small>No training assigned.</small>}
 </section>
}
