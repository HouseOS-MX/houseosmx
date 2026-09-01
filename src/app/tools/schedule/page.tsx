"use client";

import {useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {ScheduleAssignment,ToolFunction,ToolStatus} from "@/domain/tools";

const functions:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
const iso=(date:Date)=>date.toISOString().slice(0,10);
const monday=(date=new Date())=>{const copy=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),12));const day=copy.getUTCDay();copy.setUTCDate(copy.getUTCDate()-(day===0?6:day-1));return iso(copy);};
const addDays=(date:string,days:number)=>{const value=new Date(`${date}T12:00:00Z`);value.setUTCDate(value.getUTCDate()+days);return iso(value);};
const statusClass=(status:ToolStatus)=>status.toLowerCase();
const timeMinutes=(value:string)=>{const match=value.match(/^(\d{1,2}):(\d{2})$/);return match?Number(match[1])*60+Number(match[2]):null;};
const blank=(date:string):Omit<ScheduleAssignment,"id">=>({date,function:"Front Desk",position:"Shift",person:"",personId:undefined,start:"08:00",end:"16:00",location:"Apapacho",notes:"",status:"DRAFT"});

export default function SchedulePage(){
 const {state,addScheduleAssignment,updateScheduleAssignment,removeScheduleAssignment,setScheduleWeekStatus}=useToolsRuntime();
 const [weekStart,setWeekStart]=useState(()=>monday());
 const [draft,setDraft]=useState(()=>blank(monday()));
 const weekEnd=addDays(weekStart,6);
 const assignments=useMemo(()=>state.scheduleAssignments.filter(row=>row.date>=weekStart&&row.date<=weekEnd).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.function.localeCompare(b.function)),[state.scheduleAssignments,weekStart,weekEnd]);
 const publication=state.schedulePublications?.[weekStart];
 const derivedStatus:ToolStatus=publication?.status||(assignments.length&&assignments.every(row=>row.status==="PUBLISHED")?"PUBLISHED":"DRAFT");
 const peopleById=new Map(state.people.map(person=>[person.id,person]));
 const integrity=useMemo(()=>{
   const issues:string[]=[];
   for(const row of assignments){const start=timeMinutes(row.start),end=timeMinutes(row.end);if(start===null||end===null||end<=start)issues.push(`${row.date} · ${row.person||row.function}: end time must be after start time.`);if(row.person&&!row.personId)issues.push(`${row.date} · ${row.person}: assignment is not linked to a canonical Person.`);if(row.personId&&!peopleById.has(row.personId))issues.push(`${row.date} · ${row.person}: linked Person no longer exists.`);}
   const byPersonDay=new Map<string,ScheduleAssignment[]>();for(const row of assignments){if(!row.personId)continue;const key=`${row.date}:${row.personId}`;byPersonDay.set(key,[...(byPersonDay.get(key)||[]),row]);}
   for(const rows of byPersonDay.values()){for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){const a1=timeMinutes(rows[i].start),a2=timeMinutes(rows[i].end),b1=timeMinutes(rows[j].start),b2=timeMinutes(rows[j].end);if(a1!==null&&a2!==null&&b1!==null&&b2!==null&&a1<b2&&b1<a2)issues.push(`${rows[i].date} · ${rows[i].person}: overlapping assignments.`);}}
   return [...new Set(issues)];
 },[assignments,peopleById]);
 const eligible=state.people.filter(person=>person.active&&person.functions.includes(draft.function));
 const saveNew=()=>{if(!draft.personId)return;const person=state.people.find(row=>row.id===draft.personId);if(!person)return;addScheduleAssignment({...draft,person:person.name,status:"DRAFT"});setDraft(blank(draft.date));};
 const changeWeek=(days:number)=>{const next=addDays(weekStart,days);setWeekStart(next);setDraft(blank(next));};
 return <div className="page tools-page"><PageHeader eyebrow="Tools / Schedule" title="Published roster" right={<>week-level publication<br/>people → shifts → Requirements</>}/><ToolsNav/>
   <div className="tool-grid">
    <section className="card tool-full"><div className="tool-toolbar"><div className="tool-toolbar-left"><button className="btn" onClick={()=>changeWeek(-7)}>← Previous</button><button className="btn" onClick={()=>{const next=monday();setWeekStart(next);setDraft(blank(next));}}>This week</button><button className="btn" onClick={()=>changeWeek(7)}>Next →</button><b style={{fontSize:12}}>{weekStart} → {weekEnd}</b><span className={`tool-status ${statusClass(derivedStatus)}`}>{derivedStatus.replaceAll("_"," ")}</span></div><div className="tool-toolbar-right"><button className="btn" onClick={()=>setScheduleWeekStatus(weekStart,"IN_REVIEW")}>Send week to review</button><button className="btn primary" disabled={integrity.length>0||assignments.length===0} onClick={()=>setScheduleWeekStatus(weekStart,"PUBLISHED")}>Publish this week</button></div></div>
      <p className="policy"><b>Publication is scoped to this seven-day week.</b> Editing or removing an assignment in this week returns only this week to DRAFT. House OS does not publish, unpublish or rewrite other weeks.</p>
      {publication?.publishedAt&&<div className="rule"><strong>LAST PUBLISHED</strong><br/>{new Date(publication.publishedAt).toLocaleString()}{publication.publishedBy?` · ${publication.publishedBy}`:""}</div>}
    </section>

    <section className="card tool-full"><div className="cardhead"><h3>Week integrity</h3><span>{integrity.length?`${integrity.length} BLOCKER${integrity.length===1?"":"S"}`:"CLEAR"}</span></div>{integrity.length?<div className="rows">{integrity.map(issue=><div className="row" key={issue}><div><b>Cannot publish</b><p>{issue}</p></div></div>)}</div>:<p className="policy">No structural roster conflicts found. This check validates identity and time consistency only; it does <b>not</b> invent staffing minimums, coverage ratios or role requirements. Those belong in published operating policy.</p>}</section>

    <section className="card tool-full"><div className="cardhead"><h3>Add assignment</h3><span>CANONICAL PERSON REQUIRED</span></div><div className="formgrid"><label><span className="eyebrow">Date</span><input type="date" min={weekStart} max={weekEnd} value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label><label><span className="eyebrow">Function</span><select value={draft.function} onChange={e=>setDraft({...draft,function:e.target.value as ToolFunction,person:"",personId:undefined})}>{functions.map(fn=><option key={fn}>{fn}</option>)}</select></label><label><span className="eyebrow">Person</span><select value={draft.personId||""} onChange={e=>{const person=state.people.find(row=>row.id===e.target.value);setDraft({...draft,personId:person?.id,person:person?.name||""})}}><option value="">Select eligible person</option>{eligible.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label><span className="eyebrow">Position</span><input value={draft.position} onChange={e=>setDraft({...draft,position:e.target.value})}/></label><label><span className="eyebrow">Start</span><input type="time" value={draft.start} onChange={e=>setDraft({...draft,start:e.target.value})}/></label><label><span className="eyebrow">End</span><input type="time" value={draft.end} onChange={e=>setDraft({...draft,end:e.target.value})}/></label><label><span className="eyebrow">Location</span><input value={draft.location} onChange={e=>setDraft({...draft,location:e.target.value})}/></label></div><label><span className="eyebrow">Notes</span><input value={draft.notes||""} onChange={e=>setDraft({...draft,notes:e.target.value})}/></label><div className="actions"><button className="btn primary" disabled={!draft.personId} onClick={saveNew}>Add to week</button></div></section>

    <section className="card tool-full"><div className="cardhead"><h3>Assignments</h3><span>{assignments.length} THIS WEEK</span></div>{assignments.length?<div style={{overflowX:"auto"}}><table className="table"><thead><tr><th>Date</th><th>Function</th><th>Person</th><th>Position</th><th>Time</th><th>Location</th><th>Status</th><th></th></tr></thead><tbody>{assignments.map(row=>{const eligiblePeople=state.people.filter(person=>person.active&&person.functions.includes(row.function));return <tr key={row.id}><td><input type="date" min={weekStart} max={weekEnd} value={row.date} onChange={e=>updateScheduleAssignment(row.id,{date:e.target.value})}/></td><td><select value={row.function} onChange={e=>updateScheduleAssignment(row.id,{function:e.target.value as ToolFunction,person:"",personId:undefined})}>{functions.map(fn=><option key={fn}>{fn}</option>)}</select></td><td><select value={row.personId||""} onChange={e=>{const person=state.people.find(p=>p.id===e.target.value);updateScheduleAssignment(row.id,{personId:person?.id,person:person?.name||""})}}><option value="">Unassigned</option>{eligiblePeople.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></td><td><input value={row.position} onChange={e=>updateScheduleAssignment(row.id,{position:e.target.value})}/></td><td><div style={{display:"flex",gap:5}}><input type="time" value={row.start} onChange={e=>updateScheduleAssignment(row.id,{start:e.target.value})}/><input type="time" value={row.end} onChange={e=>updateScheduleAssignment(row.id,{end:e.target.value})}/></div></td><td><input value={row.location} onChange={e=>updateScheduleAssignment(row.id,{location:e.target.value})}/></td><td><span className={`tool-status ${statusClass(row.status)}`}>{row.status.replaceAll("_"," ")}</span></td><td><button className="btn" onClick={()=>removeScheduleAssignment(row.id)}>Remove</button></td></tr>})}</tbody></table></div>:<p className="policy">No assignments exist for this week.</p>}</section>

    <section className="card tool-full"><div className="rule"><strong>ROSTER POLICY RULE</strong><br/><br/>The schedule records who is actually assigned and publishes that truth by week. House OS may check structural integrity automatically. Staffing minimums, required positions, coverage windows and capacity thresholds must come from an explicitly published Standard or staffing policy—not from this page’s source code.</div></section>
   </div>
 </div>;
}
