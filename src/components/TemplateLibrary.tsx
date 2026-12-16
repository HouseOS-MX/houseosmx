"use client";
import {useState} from 'react';
import {goToPlanningSection} from './PlanningLinks';
import type {ToolStatus} from '@/domain/tools';
import './builder-workspace.css';

type Version={id:string;title:string;area:string;owner:string;changeNote:string;version:number;status:ToolStatus};
const phases:Record<ToolStatus,string>={DRAFT:'Draft',IN_REVIEW:'In review',PUBLISHED:'Published',ARCHIVED:'Archived'};

export function TemplateLibrary({rows,selected,onSelect,title}:{
  rows:Version[];selected?:string;onSelect:(id:string)=>void;title:string;
}){
  const [query,setQuery]=useState(''),[status,setStatus]=useState('');
  const words=query.trim().toLowerCase().split(/\s+/);
  const versions=rows.filter(row=>{
    if(status&&row.status!==status)return false;
    const search=[row.title,row.area,row.owner,'v'+row.version,row.changeNote].join(' ').toLowerCase();
    return words.every(word=>search.includes(word));
  });
  return <section className="card tool-side version-library" id="versions" tabIndex={-1}>
    <header><h3>{title}</h3><span aria-live="polite">{versions.length} of {rows.length} versions</span></header>
    <div className="version-filters">
      <input type="search" aria-label="Search versions" placeholder="Search title, area, owner or note" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="Version status" value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">All statuses</option>
        {Object.entries(phases).map(([key,label])=><option key={key} value={key}>{label} ({rows.filter(row=>row.status===key).length})</option>)}
      </select>
      {(query||status)&&<button type="button" className="btn" onClick={()=>{setStatus('');setQuery('')}}>Clear</button>}
    </div>
    {!versions.length&&<p role="status">{rows.length?'No matching versions. Clear the filters to see all.':'No saved versions.'}</p>}
    {versions.length>0&&selected&&!versions.some(row=>row.id===selected)&&<p className="version-note">The open version is outside these results.</p>}
    <div className="template-list">
      {versions.map(row=><button type="button" key={row.id} aria-pressed={row.id===selected}
        className={'template-row'+(row.id===selected?' active':'')}
        onClick={()=>{onSelect(row.id);requestAnimationFrame(()=>goToPlanningSection('version-editor'))}}>
        <span><b>{row.title}</b><small>v{row.version} · {row.area} · {row.owner}</small></span>
        <span className={'tool-status '+row.status.toLowerCase()}>{phases[row.status]}</span>
        {row.changeNote&&<span className="revision-preview">{row.changeNote}</span>}
      </button>)}
    </div>
  </section>;
}

export function VersionHeader({draft,selected,saving,notice,children}:{
  draft:Version;selected?:Version;saving:boolean;notice:string;children:React.ReactNode;
}){
  const changed=selected&&JSON.stringify(selected)!==JSON.stringify(draft);
  return <>
    <header className="version-head">
      <div><small>{draft.area} · v{draft.version} · {draft.owner}</small><h2>{draft.title||'Untitled'}</h2></div>
      <span className={'tool-status '+draft.status.toLowerCase()}>{phases[draft.status]}</span>
    </header>
    <div className="version-actions">{children}</div>
    {saving?<p role="status">Saving…</p>:<>
      {changed&&<p className="version-note" role="status">Unsaved changes · Saved version is {phases[selected.status].toLowerCase()}.</p>}
      {notice&&(!changed||notice!=='Saved and confirmed.')&&<p role="status">{notice}</p>}
    </>}
  </>;
}
