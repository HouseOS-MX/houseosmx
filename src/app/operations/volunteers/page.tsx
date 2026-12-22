'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import {PageHeader} from '@/components/Primitives';
import {PhotoButton,Nationality,Choices,Discipline} from './ProfileControls';
import {blankVolunteer,volunteerBeds,defaultOptions,type ProfileOptions,type DisciplineNote,stayStatus,volunteerUrl,type Volunteer} from '@/domain/volunteers';
import {staffInitials} from '@/domain/staff-identity';
import css from './volunteers.module.css';

const views=['All','Active','Upcoming','Past'];
function imageUrl(v:Volunteer,kind:string){
 return volunteerUrl+'?id='+encodeURIComponent(v.id)+'&image='+kind+'&v='+encodeURIComponent(v.version);
}
function range(v:Volunteer){
 const fmt=(d:string)=>d?new Date(d+'T12:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'2-digit',timeZone:'UTC'}):'—';
 return v.arrival||v.departure?fmt(v.arrival)+' – '+fmt(v.departure):'Dates not set';
}
export default function Volunteers(){
 const {user}=useAccessSession();
 return <Directory key={user.id}/>;
}
function Directory(){
 const [list,setList]=useState<Volunteer[]>([]),[today,setToday]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [search,setSearch]=useState(''),[view,setView]=useState('All'),[draft,setDraft]=useState<Volunteer|null>(null);
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[showPassport,setShowPassport]=useState(false);
 const [options,setOptions]=useState(defaultOptions),[editing,setEditing]=useState(defaultOptions);
 const [note,setNote]=useState<DisciplineNote|null>(null);
 const form=useRef<HTMLFormElement>(null),requestId=useRef('');
 useEffect(()=>{
  let live=true;
  const load=async()=>{
   try{
    const response=await fetch(volunteerUrl,{cache:'no-store'}),data=await response.json();
    if(!live)return;
    if(!response.ok||!Array.isArray(data.volunteers))throw Error(data.error||'Profiles unavailable.');
    const params=new URLSearchParams(location.search),id=params.get('id'),rows:Volunteer[]=data.volunteers;
    setOptions(data.options);setEditing(data.options);setToday(data.today);setList(rows);
    if(params.has('new'))setDraft(blankVolunteer());
    else if(id){
     const found=rows.find(p=>p.id===id);
     if(found)setDraft(found);else setError('That person is no longer listed as a volunteer.');
    }
   }catch(e){if(live)setError(e instanceof Error?e.message:'Profiles unavailable.')}
  };
  void load();
  const protect=(e:BeforeUnloadEvent)=>{if(form.current?.dataset.dirty==='true'){e.preventDefault();e.returnValue=true}};
  window.addEventListener('beforeunload',protect);
  return ()=>{live=false;window.removeEventListener('beforeunload',protect)};
 },[]);
 function select(row:Volunteer|null,saved=false){
  if(!saved&&dirty&&!window.confirm('Discard unsaved changes?'))return;
  setEditing(options);setNote(null);requestId.current='';setError('');setNotice('');setDraft(row);setDirty(false);setShowPassport(false);
  history.replaceState(null,'',location.pathname+(row?row.id?'?id='+encodeURIComponent(row.id):'?new=1':''));
  if(row&&!saved)requestAnimationFrame(()=>form.current?.scrollIntoView({block:'start'}));
 }
 function patch(fields:Partial<Volunteer>){
  setDraft(prev=>prev&&{...prev,...fields});setDirty(true);setNotice('');setError('');
 }
 function group(key:keyof ProfileOptions,label:string,singular:string){
  return draft&&<Choices label={label} singular={singular} options={editing[key]} selected={draft[key]}
   update={(values,selected)=>{setEditing({...editing,[key]:values});patch({[key]:selected})}}/>;
 }
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!draft||busy)return;
  if(!(e.nativeEvent as SubmitEvent).submitter)return;
  const changeStatus=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('name')==='changeStatus';
  if(changeStatus&&(!draft.id||dirty||!window.confirm(draft.active
   ?'Retire '+draft.name+'? They will move to Past and cannot be selected for new shifts. Existing shifts stay assigned. Review any upcoming shifts in Schedule.'
   :'Restore '+draft.name+' for scheduling? Check their stay dates. No login will be created.')))return;
  const data=new FormData(e.currentTarget);
  if(data.has('pendingOption')){
   setError('Finish or cancel the option in '+data.get('pendingOption')+' first.');return;
  }
  if(note)data.set('note',JSON.stringify(note));
  if(JSON.stringify(options)!==JSON.stringify(editing))data.set('options',JSON.stringify({base:options,next:editing}));
  if(changeStatus)data.set('action',draft.active?'retire':'restore');
  for(const key of ['portrait','passport']){
   const file=data.get(key) as File;
   if(!file?.size)data.delete(key);
   else if(file.size>2097152){setError('Choose an image under 2 MB.');return}
  }
  requestId.current||=crypto.randomUUID();
  data.set('requestId',requestId.current);data.set('profile',JSON.stringify({...draft,discipline:undefined,active:changeStatus?!draft.active:draft.active}));data.set('id',draft.id);data.set('version',draft.version);
  setError('');setBusy(true);setNotice('');
  try{
   const response=await fetch(volunteerUrl,{method:'POST',body:data});
   const result=await response.json(),row:Volunteer=result.volunteer;
   if(!response.ok||!row?.id)throw Error(result.error||'Check the profile before retrying.');
   setList(rows=>[row,...rows.filter(p=>p.id!==row.id)]);setToday(result.today);
   setSearch('');setView('All');select(row,true);setOptions(result.options);setEditing(result.options);setNotice(changeStatus?row.name+(row.active?' restored for scheduling':' retired · Existing shifts kept'):row.name+' saved · '+stayStatus(row,result.today));
  }catch(e){setError(e instanceof Error?e.message:'Refresh and check the profile before retrying.')}
  finally{setBusy(false);requestAnimationFrame(()=>form.current?.querySelector('[role=alert]')?.scrollIntoView({block:'center'}))}
 }
 const rows=list.filter(p=>(view==='All'||stayStatus(p,today)===view)&&[p.name,p.nationality,...p.suitability,...p.aptitudes,...p.interests,p.other].join(' ').toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>views.indexOf(stayStatus(a,today))-views.indexOf(stayStatus(b,today))||a.name.localeCompare(b.name));
 return <div className={'page '+css.page}>
  <PageHeader eyebrow="Apapacho · People" title="Volunteers" right="Profiles only · No House OS login"/>
  {!today?<p role="status">{error||'Loading profiles…'}</p>:<>
  <div className={css.top}>
   <div className={css.tabs}>{views.map(v=><button key={v} disabled={busy} className="btn" aria-pressed={view===v} onClick={()=>setView(v)}>{v} · {v==='All'?list.length:list.filter(p=>stayStatus(p,today)===v).length}</button>)}</div>
   <button className="btn primary" disabled={busy} onClick={()=>select(blankVolunteer())}>+ Add volunteer</button>
  </div>
  <div className={css.layout}>
   <aside className={css.directory} hidden={!!draft}>
    <input type="search" aria-label="Find volunteer" placeholder="Search volunteers" value={search} onChange={e=>setSearch(e.target.value)}/>
    <div className={css.rows}>{rows.map(v=><button type="button" disabled={busy} key={v.id} aria-pressed={draft?.id===v.id} onClick={()=>select(v)}>
     <span className={css.avatar}>{v.portrait?<img alt="" loading="lazy" src={imageUrl(v,'portrait')}/>:staffInitials(v.name)}</span>
     <span><b>{v.name}</b><small>{!v.active?'Retired':stayStatus(v,today)}{v.suitability.length?' · '+v.suitability.slice(0,2).join(' / '):''}</small><small>{range(v)}{v.bedNumber?' · Bed '+v.bedNumber:''}</small></span>
    </button>)}
    {!rows.length&&<p>No matching volunteers.</p>}</div>
   </aside>
   {!draft?<section className={css.intro}><h2>Select a volunteer</h2><p>Choose a name to review a stay, update a photo or add management comments.</p>{error&&<p role="alert">{error}</p>}</section>:
   <form ref={form} data-dirty={dirty} autoComplete="off" className={css.editor} key={draft.id+draft.version} onSubmit={save}>
    <fieldset disabled={busy}>
     <button hidden type="submit" disabled={!dirty}>Save changes</button>
     <div className={css.top}><h2>{draft.id?draft.name:'New volunteer'}</h2><div className={css.actions}>
      {draft.id&&<button disabled={dirty} type="submit" name="changeStatus" className={'btn '+css.retire}>{draft.active?'Retire volunteer':'Restore volunteer'}</button>}
      <button className="btn" type="button" onClick={()=>select(null)}>Back to list</button></div>
     </div>
     {draft.id&&<small>{dirty?'Save changes before updating availability.':draft.active?'Active · Retirement keeps existing shifts and history.':'Retired · Unavailable for new shifts.'} <a href="/tools/schedule">Review schedule</a></small>}
     {!dirty&&notice&&<div className={css.notice} role="status">{notice}</div>}
     <div className={css.identity}>
      <div className={css.photo}><span className={css.avatar}>{draft.portrait?<img alt="Profile" src={imageUrl(draft,'portrait')}/>:staffInitials(draft.name)||'+'}</span>
       <PhotoButton kind="portrait" saved={draft.portrait} onChange={()=>patch({})}/>
       <small>Visible on Schedule</small></div>
      <div className={css.fields}>
       <label>Name<input required minLength={2} maxLength={120} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
       <label>Bed number<select value={draft.bedNumber} onChange={e=>patch({bedNumber:e.target.value})}>
        <option value="">Unassigned</option>
        {volunteerBeds.map(bed=><option key={bed} value={bed}>{bed}</option>)}
       </select></label>
       <label>Arrival<input type="date" value={draft.arrival} onChange={e=>patch({arrival:e.target.value})}/></label>
       <label>Departure<input type="date" min={draft.arrival} value={draft.departure} onChange={e=>patch({departure:e.target.value})}/></label>
       <label>Date of birth<input type="date" max={today} value={draft.dob} onChange={e=>patch({dob:e.target.value})}/></label>
       <Nationality value={draft.nationality} choose={nationality=>patch({nationality})}/>
      </div>
     </div>
     <label>About<textarea rows={3} maxLength={2400} value={draft.about} onChange={e=>patch({about:e.target.value})}/></label>
     {group('aptitudes','Personal aptitudes','aptitude')}
     {group('suitability','Best suited for','role')}
     {group('interests','Interests & talents','interest or talent')}
     {(draft.other||list.find(p=>p.id===draft.id)?.other)&&<label>Other interests<input maxLength={300} value={draft.other} onChange={e=>patch({other:e.target.value})}/></label>}
     <label className={css.block}>Management comments<textarea rows={4} maxLength={4000} value={draft.comments} onChange={e=>patch({comments:e.target.value})}/></label>
     <Discipline records={draft.discipline} today={today} note={note} update={v=>{setNote(v);patch({})}}/>
     <div className={css.block}>
      <div className={css.top}>
       <h3>Passport photo · Private</h3>
       <div className={css.actions}>
        <PhotoButton kind="passport" saved={draft.passport} onChange={()=>patch({})}/>
        {draft.passport&&<button type="button" className="btn" onClick={()=>setShowPassport(!showPassport)}>{showPassport?'Hide':'View'} saved passport</button>}
       </div>
      </div>
      <small>Only volunteer managers can see passports. Both photos accept JPG, PNG or WebP up to 2 MB each.</small>
      {showPassport&&<img className={css.document} alt="Private passport" src={imageUrl(draft,'passport')} onError={()=>setError('Passport image unavailable. Try again.')}/>}
     </div>
    </fieldset>
    <div className={css.save}>{error?<strong role="alert">{error}</strong>:<span>{dirty?'Unsaved changes':notice?'Changes saved':'Profile only · No login'}</span>}<button disabled={busy||!dirty} className="btn primary" type="submit">{busy?'Saving…':'Save profile'}</button></div>
   </form>}
  </div></>}
 </div>
}
