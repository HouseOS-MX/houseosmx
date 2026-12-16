"use client";

import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {pollVisibleJson} from "@/lib/poll-visible-source";
import type {SystemAuditEntry} from "@/server/audit-ledger";
import {byDay,dayLabel,initialFilters,matchingEntries,recentEntries,type Entry} from "./entries";
import s from "./audit.module.css";

type Ledger={ok:true;revision:number;updatedAt:string|null;entries:SystemAuditEntry[]};
const unique=(values:string[])=>Array.from(new Set(values));
const batch=15;

function RecordRow({item}:{item:Entry}){
  const {row}=item;
  return <li>
    <details className={s.entry}>
      <summary>
        <span className={s.time}>{item.time}</span>
        <strong>{item.actor}</strong>
        <span className={s.action}>{item.title}{item.context&&<small>{item.context}</small>}</span>
        <span className={s.area}>{item.groups.join(" · ")}</span>
        <span className={s.open} aria-hidden="true"/>
      </summary>
      <dl>
        <div><dt>Source</dt><dd>{item.kind}{row.source&&" · "+row.source}</dd></div>
        <div><dt>Recorded time</dt><dd>{row.occurredAt||("time" in row&&row.time)||"Not recorded"}</dd></div>
        {"action" in row ? <>
          <div><dt>Action</dt><dd>{row.action}</dd></div>
          <div><dt>Scope and target</dt><dd>{row.scope} · {row.target}</dd></div>
          {row.changedKeys.length>0&&<div><dt>Changed fields</dt><dd>{row.changedKeys.join(", ")}</dd></div>}
          {(row.beforeRevision!==null||row.afterRevision!==null)&&<div><dt>Revision</dt><dd>{row.beforeRevision??"—"} → {row.afterRevision??"—"}</dd></div>}
          {row.note&&<div className={s.full}><dt>Note</dt><dd>{row.note}</dd></div>}
        </> : <>
          <div><dt>Action</dt><dd>{row.type}</dd></div>
          {row.occurredAt&&row.time&&<div><dt>Original time label</dt><dd>{row.time}</dd></div>}
          <div className={s.full}><dt>Record</dt><dd>{row.record}</dd></div>
        </>}
        {item.actor!==row.actor&&row.actor&&<div><dt>Recorded actor</dt><dd>{row.actor}</dd></div>}
      </dl>
    </details>
  </li>;
}

function Day({day,items,first}:{day:string;items:Entry[];first:boolean}){
  const [limit,setLimit]=useState(batch);
  const [expanded,setExpanded]=useState<boolean>();
  const open=expanded??first;
  return <section className={s.day}>
    <h2><button type="button" aria-expanded={open} onClick={()=>setExpanded(!open)}>
      {dayLabel(day)}<span>{items.length} {items.length===1?"entry":"entries"}</span><i className={s.open} aria-hidden="true"/>
    </button></h2>
    {open&&<>
      <ul>{items.slice(0,limit).map(item=><RecordRow key={item.id} item={item}/>)}</ul>
      {items.length>limit&&<button type="button" className={s.more} onClick={()=>setLimit(n=>n+batch)}>
        Show {Math.min(batch,items.length-limit)} more · {items.length-limit} remaining
      </button>}
    </>}
  </section>;
}

export default function AuditPage(){
  const {state,sync}=useHouseRuntime();
  const [ledger,setLedger]=useState<Ledger|null>(null);
  const [failed,setFailed]=useState(false);
  const [showFilters,setShowFilters]=useState(false);
  const [filters,setFilters]=useState(initialFilters);
  useEffect(()=>pollVisibleJson<Ledger>(
    "/api/audit/ledger?limit=300",30_000,"Canonical audit ledger unavailable.",
    setLedger,message=>setFailed(Boolean(message))
  ),[]);
  const entries=useMemo(()=>recentEntries(ledger?.entries??[],state.auditTrail),[ledger,state.auditTrail]);
  const filtered=matchingEntries(entries,filters);
  const days=byDay(filtered);
  const selected=[filters.day&&dayLabel(filters.day),filters.department,filters.actor].filter(Boolean);
  const active=Object.values(filters).some(Boolean);
  const set=(field:keyof typeof filters,value:string)=>setFilters(prev=>({...prev,[field]:value}));
  const busy=(!ledger&&!failed)||sync?.status==="LOADING";
  const opsPending=sync&&sync.status!=="SYNCED"&&sync.status!=="LOADING";
  function select(field:"actor"|"day"|"department",label:string,placeholder:string,values:string[]){
    const choices=unique(values);
    if(field!=="day") choices.sort((a,b)=>a.localeCompare(b));
    if(filters[field]&&!choices.includes(filters[field])) choices.push(filters[field]);
    return <label>{label}<select value={filters[field]} onChange={e=>set(field,e.target.value)}>
      <option value="">{placeholder}</option>
      {choices.map(v=><option key={v} value={v}>{field==="day"?dayLabel(v):v}</option>)}
    </select></label>;
  }
  return <div className={s.page}>
    <header>
      <div><div className="eyebrow">System memory</div><h1>Audit trail</h1></div>
      <span>Mexico City time</span>
    </header>
    <section className={s.controls} aria-label="Filter audit trail">
      <div className={s.filters} data-expanded={showFilters}>
        <label>Search<input type="search" placeholder="Name, action or keyword" value={filters.query} onChange={e=>set("query",e.target.value)}/></label>
        <button type="button" className={s.toggle} aria-expanded={showFilters} onClick={()=>setShowFilters(!showFilters)}>
          {showFilters?"Hide filters":"Filters"}{selected.length>0&&" ("+selected.length+")"}
        </button>
        {select("day","Date","All dates",entries.map(r=>r.day))}
        {select("department","Department","All departments",entries.flatMap(r=>r.groups))}
        {select("actor","User","All users",entries.map(r=>r.actor))}
        <button type="button" className={s.clear} disabled={!active} onClick={()=>setFilters(initialFilters)}>Clear filters</button>
      </div>
      {selected.length>0&&!showFilters&&<p className={s.selected}>{selected.join(" · ")}</p>}
      <div className={s.sources} role="group" aria-label="Record source">
        {["","System log","Operations"].map(kind=><button type="button" key={kind} aria-pressed={kind===filters.kind} onClick={()=>set("kind",kind)}>
          {kind||"All"} <span>{kind==="System log"&&!ledger?(failed?"Unavailable":"…"):kind==="Operations"&&sync?.status==="LOADING"?"…":kind?entries.filter(r=>r.kind===kind).length:entries.length}</span>
        </button>)}
      </div>
    </section>
    {failed&&<p role="alert" className={s.warning}>System log unavailable.{ledger?" Showing the last loaded system records.":" System records are missing from these results."}</p>}
    {opsPending&&<p role="status" className={s.warning}>Operations · {sync.status.toLowerCase()}. Recent changes are unconfirmed.</p>}
    <div className={s.count}>
      <strong role="status">{busy?"Loading recent records…":filtered.length+" of "+entries.length+" recent entries"}</strong>
      <span>Up to 300 system entries and 100 operations records</span>
    </div>
    {days.map(([day,items],i)=><Day key={JSON.stringify(filters)+day} day={day} items={items} first={i===0}/>)}
    {!busy&&!filtered.length&&<p className={s.empty}>{failed&&!ledger&&filters.kind==="System log"?"System records unavailable.":active?"No matching entries in the loaded records.":"No recent records available."}</p>}
    <details className={s.about}>
      <summary>About these records</summary>
      <p>One action can appear in both sources. System log shows saved changes. Operations shows the team’s activity records. Filters apply to the recent entries loaded here.</p>
      <p>Department follows the recorded action and fields. General means no specific department was identified. User shows the saved name or role. Entries without a date keep their original time label.</p>
      {ledger&&<p>System log revision {ledger.revision}</p>}
    </details>
  </div>;
}
