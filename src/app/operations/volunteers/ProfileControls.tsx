'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {stages,type DisciplineNote,type DisciplineRecord} from '@/domain/volunteers';
import {volunteerCountries} from '@/domain/volunteer-countries';
import css from './volunteers.module.css';

export function PhotoButton({kind,saved,onChange,documentLabel}:{documentLabel?:string;kind:'passport'|'portrait';saved:boolean;onChange:()=>void}){
 const ref=useRef<HTMLInputElement>(null);
 const [file,setFile]=useState('');
 const label=kind==='portrait'?'Profile photo':documentLabel||'Passport photo';
 return <div className={css.upload}>
  <input hidden ref={ref} type="file" name={kind} aria-label={label} accept="image/png,image/jpeg,image/webp"
   onChange={e=>{setFile(e.currentTarget.files?.[0]?.name||'');onChange()}}/>
  <button type="button" className="btn" onClick={()=>ref.current?.click()}>{saved||file?'Change':'Upload'} {label.toLowerCase()}</button>
  {file&&<small role="status">{file}</small>}
 </div>
}

const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export function Nationality({value,choose}:{value:string;choose:(country:string)=>void}){
 const id=useId(),input=useRef<HTMLInputElement>(null);
 const [filter,setFilter]=useState<string|null>(null),[index,setIndex]=useState(0);
 const open=filter!==null;
 const countries=volunteerCountries.filter(c=>fold(c).includes(fold(filter||'')));
 const rows=filter?countries:['',...countries];
 function close(){setFilter(null);setIndex(0)}
 function pick(country:string){choose(country);close();input.current?.blur()}
 useEffect(()=>{
  if(open)document.getElementById(id+'-'+index)?.scrollIntoView({block:'nearest'});
 },[open,index,id]);
 return <div className={css.country}>
  <label htmlFor={id}>Nationality</label>
  <input ref={input} id={id} role="combobox" aria-expanded={open} aria-controls={id+'-menu'} aria-autocomplete="list"
   aria-activedescendant={open&&rows[index]!==undefined?id+'-'+index:undefined}
   placeholder={open?'Search countries':'Select country'} autoComplete="off"
   value={filter??value} onFocus={()=>setFilter('')} onChange={e=>{setFilter(e.target.value);setIndex(0)}}
   onBlur={close} onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();e.currentTarget.blur()}
    if(e.key==='Enter'){e.preventDefault();if(open&&rows[index]!==undefined)pick(rows[index])}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
     e.preventDefault();if(!open)setFilter('');
     setIndex(i=>Math.max(0,Math.min(rows.length-1,i+(e.key==='ArrowDown'?1:-1))));
    }
   }}/>
  <span aria-hidden="true">▾</span>
  {open&&<div role="listbox" aria-label="Countries" id={id+'-menu'} className={css.menu} onMouseDown={e=>e.preventDefault()}>
   {rows.map((country,i)=><div id={id+'-'+i} key={country} role="option" aria-selected={value===country}
    data-focus={index===i} onClick={()=>pick(country)}>{country||'No country selected'}</div>)}
   {!rows.length&&<p>No country found</p>}
  </div>}
 </div>
}

type OptionsProps={customize?:boolean;label:string;singular:string;options:string[];selected:string[];update:(options:string[],selected:string[])=>void};
export function Choices({label,singular,options,selected,update,customize=true}:OptionsProps){
 const [edit,setEdit]=useState(false),[target,setTarget]=useState<string|null>(null),[text,setText]=useState('');
 const rows=[...new Set([...options,...selected])];
 const name=text.trim(),duplicate=rows.some(v=>v!==target&&fold(v)===fold(name));
 const start=(item:string|null)=>{setTarget(item);setText(item||'')};
 function apply(){
  if(!name||duplicate||target===null)return;
  const next=target&&options.includes(target)?options.map(o=>o===target?name:o):[...options,name];
  update(next,target?selected.map(o=>o===target?name:o):[...selected,name]);
  start(null);
 }
 return <section className={css.block} aria-label={label}>
  <div className={css.top}><h3>{label}</h3>
   {customize&&<div className={css.actions}>
    <button className="btn" type="button" disabled={target!==null} onClick={()=>start('')}>+ Add {singular}</button>
    <button className="btn" type="button" disabled={target!==null} aria-pressed={edit} onClick={()=>setEdit(!edit)}>{edit?'Done':'Edit options'}</button>
   </div>}
  </div>
  {target!==null&&<div className={css.editBox}>
   <label>{target?'Rename':'New'} {singular}
    <input autoFocus value={text} maxLength={60} onChange={e=>setText(e.target.value)}
     onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();apply()}if(e.key==='Escape')start(null)}}/>
   </label>
   <div className={css.actions}>
    <button type="button" className="btn primary" disabled={!name||duplicate} onClick={apply}>{target?'Apply':'Add'}</button>
    <button type="button" className="btn" onClick={()=>start(null)}>Cancel</button>
   </div>
   <small className={css.wide}>{duplicate?'That option already exists.':'Save the profile to update these options for the team. Other profiles keep their saved selections.'}</small>
   <input hidden name="pendingOption" value={label} readOnly/>
  </div>}
  {edit&&<small>Rename or remove options for future use. Removing an option here also deselects it on this profile.</small>}
  <div className={edit?css.editRows:css.choices}>
   {rows.map(item=>edit?<div className={css.top} key={item}><span>{item}</span>
    <div className={css.actions}>
     <button type="button" disabled={target!==null} className="btn" aria-label={'Rename '+item} onClick={()=>start(item)}>Rename</button>
     <button type="button" disabled={target!==null} className="btn" aria-label={'Remove '+item}
      onClick={()=>update(options.filter(v=>v!==item),selected.filter(v=>v!==item))}>Remove</button>
    </div></div>:<label key={item}>
     <input type="checkbox" checked={selected.includes(item)}
      onChange={e=>update(options,e.target.checked?[...selected,item]:selected.filter(v=>v!==item))}/>{item}
    </label>)}
  </div>
 </section>
}

export function Discipline<T extends DisciplineRecord>({records,note,today,update,allowDismissal=true,subject='volunteer',attachments}:{attachments?:(entry?:T)=>React.ReactNode;allowDismissal?:boolean;subject?:string;records:T[];note:DisciplineNote|null;today:string;update:(v:DisciplineNote|null)=>void}){
 return <section className={css.block} aria-label="Disciplinary process">
  <div className={css.top}><h3>Disciplinary process</h3><span className={css.private}>Private · {records.length} {records.length===1?'entry':'entries'}</span></div>
  <div className={css.actions}>{stages.filter(stage=>allowDismissal||stage!=='Dismissal').map(stage=><button type="button" key={stage} className="btn" aria-pressed={stage===note?.stage}
   onClick={()=>update({...note,stage,date:note?.date??today,notes:note?.notes??''})}>{stage}</button>)}</div>
  {!note&&attachments?.()}
  {note&&<div className={css.note}>
   <div className={css.top}><b>{note.stage}</b><button type="button" className="btn" onClick={()=>update(null)}>Cancel entry</button></div>
   <label>Entry date<input required type="date" max={today} value={note.date} onChange={e=>update({...note,date:e.target.value})}/></label>
   <label>Notes<textarea required rows={3} maxLength={4000} value={note.notes} onChange={e=>update({...note,notes:e.target.value})}/></label>
   {attachments?.()}
   <small>Save profile to add this entry with your name. {note.stage==='Dismissal'?'Use Retire '+subject+' separately to stop new shifts.':''}</small>
  </div>}
  {[...records].reverse().map((entry,i)=><article key={entry.at+i} className={css.record}>
   <div className={css.top}><b>{entry.stage}</b><small>{entry.date} · {entry.by}</small></div>
   <p>{entry.notes}</p>
   {attachments?.(entry)}
  </article>)}
 </section>
}
