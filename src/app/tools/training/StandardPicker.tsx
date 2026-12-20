import {useState} from 'react';
import {standardChange,standardForTraining} from '@/domain/training-library';
import type {TrainingStandard} from '@/domain/tools';
import {StandardContent} from './Lesson';

export default function StandardPicker({links,available,change,ready}:{
 links:TrainingStandard[];available:TrainingStandard[];change:(links:TrainingStandard[])=>void;ready:boolean;
}){
 const [query,search]=useState('');
 const options=available.filter(s=>!links.some(l=>l.id===s.id)&&
  (s.area+' '+s.title+' v'+s.version).toLowerCase().includes(query.trim().toLowerCase()))
  .sort((a,b)=>a.area.localeCompare(b.area)||a.title.localeCompare(b.title)||b.version-a.version);
 return <section className="lesson-links">
  <strong>Linked Standards ({links.length})</strong>
  <small>Each linked version appears in the lesson. Expand a title to check its requirements.</small>
  {links.map(s=>{
   const note=ready?standardChange(s,available):'';
   const current=available.find(v=>v.id===s.id);
   return <div key={s.id}>
    <StandardContent link={s}/>
    <div className="training-actions">
     {note&&<span className="lesson-warning">{note}</span>}
     {current&&note&&JSON.stringify(standardForTraining(current))!==JSON.stringify(standardForTraining(s))&&
      <button className="btn" onClick={()=>change(links.map(l=>l.id===s.id?current:l))}>Use current version</button>}
     <button className="btn" aria-label={'Unlink '+s.title+' v'+s.version} onClick={()=>change(links.filter(l=>l.id!==s.id))}>Unlink</button>
    </div>
   </div>
  })}
  <div className="training-pair">
   <label>Find a Standard<input disabled={!ready} type="search" value={query} onChange={e=>search(e.target.value)} placeholder="Title or area"/></label>
   <label>Link published Standard<select disabled={!ready||!options.length} value="" onChange={e=>{
    const item=options.find(s=>s.id===e.target.value);if(item){change([...links,item]);search('')}
   }}>
    <option value="">{!ready?'Waiting for Standards':options.length?'Choose to add…':'No matching Standards'}</option>
    {options.map(s=><option key={s.id} value={s.id}>{s.area} · {s.title} · v{s.version}</option>)}
   </select></label>
  </div>
 </section>
}
