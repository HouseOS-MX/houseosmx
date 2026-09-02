"use client";

import {ChangeEvent,FormEvent,useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {formatPersonCode,personRemovalMode} from "@/domain/people";
import type {ScheduleAssignment,ToolFunction,ToolStatus} from "@/domain/tools";

const functions:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
const views=["ROSTER","DAY TIMELINE","COVERAGE","PEOPLE","TEMPLATES"] as const;
type View=(typeof views)[number];
const statusClass=(s:ToolStatus)=>s.toLowerCase();
const pad=(n:number)=>String(n).padStart(2,"0");
const timeToHour=(t:string)=>{const m=t.match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])+Number(m[2])/60:null};
const asDate=(value:string)=>new Date(`${value}T12:00:00`);
const iso=(d:Date)=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addDays=(date:string,days:number)=>{const d=asDate(date);d.setDate(d.getDate()+days);return iso(d)};
const dayLabel=(date:string)=>asDate(date).toLocaleDateString("en-US",{weekday:"short",day:"numeric"});
const initials=(name:string)=>name.split(/\s+/).map(x=>x[0]).join("").slice(0,2).toUpperCase();

const rosterRows:Array<{key:string;label:string;fn:ToolFunction;position?:string;start?:string;end?:string;location:string;variable?:boolean}>=[
  {key:"fd-7-2",label:"FD 7–2",fn:"Front Desk",position:"Front Desk 7–2",start:"07:00",end:"14:00",location:"Reception"},
  {key:"fd-11-4",label:"FD 11–4",fn:"Front Desk",position:"Front Desk 11–4",start:"11:00",end:"16:00",location:"Reception"},
  {key:"fd-2-9",label:"FD 2–9",fn:"Front Desk",position:"Front Desk 2–9",start:"14:00",end:"21:00",location:"Reception"},
  {key:"fd-4-9",label:"FD 4–9",fn:"Front Desk",position:"Front Desk 4–9",start:"16:00",end:"21:00",location:"Reception"},
  {key:"activity",label:"Activity / lead",fn:"Activities",location:"Guest activity",variable:true},
  {key:"bar-1-6",label:"Bar 1–6",fn:"Bar",position:"Bar 1–6",start:"13:00",end:"18:00",location:"Bar"},
  {key:"bar-overlap",label:"Bar overlap",fn:"Bar",position:"Bar additional coverage",start:"16:00",end:"23:00",location:"Bar"},
  {key:"bar-6-11",label:"Bar 6–11",fn:"Bar",position:"Bar 6–11",start:"18:00",end:"23:00",location:"Bar"},
];

export default function ScheduleTool(){
  const {state,setScheduleStatus,addScheduleAssignment,updateScheduleAssignment,removeScheduleAssignment,addPerson,updatePerson,removePerson}=useToolsRuntime();
  const [view,setView]=useState<View>("ROSTER");
  const [weekStart,setWeekStart]=useState("2026-08-10");
  const [selectedDay,setSelectedDay]=useState("2026-08-14");
  const [editPerson,setEditPerson]=useState<string|null>(null);
  const [targetWeek,setTargetWeek]=useState("2026-08-17");
  const [photoError,setPhotoError]=useState("");
  const [showInactive,setShowInactive]=useState(false);

  const weekDates=useMemo(()=>Array.from({length:7},(_,i)=>addDays(weekStart,i)),[weekStart]);
  const weekAssignments=useMemo(()=>state.scheduleAssignments.filter(a=>weekDates.includes(a.date)),[state.scheduleAssignments,weekDates]);
  const dayAssignments=useMemo(()=>state.scheduleAssignments.filter(a=>a.date===selectedDay),[state.scheduleAssignments,selectedDay]);
  const activePeople=state.people.filter(p=>p.active);
  const inactivePeople=state.people.filter(p=>!p.active);
  const directoryPeople=showInactive?state.people:activePeople;
  const personFor=(assignment:ScheduleAssignment)=>state.people.find(p=>p.id===assignment.personId)||state.people.find(p=>p.name===assignment.person);
  const peopleFor=(fn:ToolFunction)=>activePeople.filter(p=>p.functions.includes(fn)||p.primaryFunction===fn);
  const rowAssignments=(row:(typeof rosterRows)[number],date:string)=>state.scheduleAssignments.filter(a=>a.date===date&&a.function===row.fn&&(row.variable||a.position===row.position));
  const required=(fn:ToolFunction,hour:number,date:string)=>{
    const friday=asDate(date).getDay()===5;
    if(fn==="Front Desk"&&hour>=7&&hour<21)return hour>=16&&hour<19?2:1;
    if(fn==="Bar"&&hour>=13&&hour<23)return friday&&hour>=18?2:1;
    if(fn==="Night"&&hour>=21)return 1;
    return 0;
  };
  const coverage=(fn:ToolFunction,hour:number,date=selectedDay)=>state.scheduleAssignments.filter(a=>a.date===date&&a.function===fn&&(()=>{const s=timeToHour(a.start),e=timeToHour(a.end);return s!==null&&e!==null&&hour>=s&&hour<e})()).length;
  const warnings=useMemo(()=>{
    return (["Front Desk","Bar"] as ToolFunction[]).flatMap(fn=>Array.from({length:16},(_,i)=>7+i)
      .filter(h=>required(fn,h,selectedDay)>coverage(fn,h,selectedDay))
      .map(h=>`${fn} · ${pad(h)}:00 · ${coverage(fn,h,selectedDay)} scheduled / ${required(fn,h,selectedDay)} reference need`));
  },[state.scheduleAssignments,selectedDay]);

  const assignPerson=(row:(typeof rosterRows)[number],date:string,personId:string)=>{
    if(!personId)return;
    const person=state.people.find(p=>p.id===personId);if(!person)return;
    const existing=rowAssignments(row,date);
    if(!row.variable&&existing.length===1){updateScheduleAssignment(existing[0].id,{person:person.name,personId:person.id});return}
    addScheduleAssignment({date,function:row.fn,position:row.variable?"Activity lead":row.position||row.label,person:person.name,personId:person.id,start:row.start||"TBD",end:row.end||"TBD",location:row.location,notes:"",status:"DRAFT"});
  };

  const submitAssignment=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const fd=new FormData(e.currentTarget);const personId=String(fd.get("personId"));const person=state.people.find(p=>p.id===personId);if(!person)return;
    addScheduleAssignment({date:String(fd.get("date")),function:String(fd.get("function")) as ToolFunction,position:String(fd.get("position")),person:person.name,personId:person.id,start:String(fd.get("start")),end:String(fd.get("end")),location:String(fd.get("location")),notes:String(fd.get("notes")||""),status:"DRAFT"});
    e.currentTarget.reset();
  };

  const submitPerson=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    const fd=new FormData(e.currentTarget);const primary=String(fd.get("primaryFunction")) as ToolFunction;
    addPerson({name:String(fd.get("name")),primaryFunction:primary,functions:[primary],phone:String(fd.get("phone")||""),email:String(fd.get("email")||""),photo:"",availability:String(fd.get("availability")||""),notes:String(fd.get("notes")||""),active:true});
    e.currentTarget.reset();
  };

  const uploadPhoto=(personId:string,e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];if(!file)return;setPhotoError("");
    if(file.size>900_000){setPhotoError("Photo is too large for the local prototype. Please use an image under 900 KB.");return}
    const reader=new FileReader();reader.onload=()=>updatePerson(personId,{photo:String(reader.result||"")});reader.readAsDataURL(file);
  };

  const copyWeek=()=>{
    const targetDates=Array.from({length:7},(_,i)=>addDays(targetWeek,i));
    weekAssignments.forEach(a=>{
      const offset=weekDates.indexOf(a.date);const targetDate=targetDates[offset];if(!targetDate)return;
      const duplicate=state.scheduleAssignments.some(x=>x.date===targetDate&&x.position===a.position&&x.person===a.person&&x.start===a.start);if(duplicate)return;
      addScheduleAssignment({date:targetDate,function:a.function,position:a.position,person:a.person,personId:a.personId,start:a.start,end:a.end,location:a.location,activityId:a.activityId,notes:a.notes,status:"DRAFT"});
    });
    setWeekStart(targetWeek);setSelectedDay(targetWeek);setView("ROSTER");
  };

  const editing=editPerson?state.people.find(p=>p.id===editPerson):undefined;
  const removalMode=editing?personRemovalMode(state,editing.id):null;
  const removeEditingPerson=()=>{
    if(!editing||!removalMode)return;
    const message=removalMode==="DELETE"
      ?`Delete ${editing.name} from the Staff Directory?\n\nThis profile has no linked operational history. User Code ${editing.userCode} will be retired and will not be reused.`
      :`Remove ${editing.name} from the active Staff Directory?\n\nHouse OS found operational history, so the record will be preserved as inactive. User Code ${editing.userCode} will remain attached to that history.`;
    if(!window.confirm(message))return;
    removePerson(editing.id);setEditPerson(null);setPhotoError("");setShowInactive(false);
  };

  return <div className="page tools-page">
    <PageHeader eyebrow="Tools / 01" title="Schedule + roster" right={<>roster → coverage → publish → communicate<br/>people, assignments and operating capacity share one source</>}/>
    <ToolsNav/>

    <section className="card tool-full schedule-control">
      <div className="tool-toolbar"><div className="tool-toolbar-left"><span className={`tool-status ${statusClass(state.scheduleStatus)}`}>{state.scheduleStatus.replaceAll("_"," ")}</span><label className="week-picker"><span>Week of</span><input type="date" value={weekStart} onChange={e=>{setWeekStart(e.target.value);setSelectedDay(e.target.value)}}/></label></div><div className="tool-toolbar-right"><button className="btn" onClick={()=>setScheduleStatus("DRAFT")}>Draft</button><button className="btn" onClick={()=>setScheduleStatus("IN_REVIEW")}>Send to review</button><button className="btn primary" onClick={()=>setScheduleStatus("PUBLISHED")}>Publish roster</button></div></div>
      <div className="schedule-view-tabs">{views.map(v=><button key={v} onClick={()=>setView(v)} className={view===v?"active":""}>{v}</button>)}</div>
    </section>

    {view==="ROSTER"&&<div className="tool-grid">
      <section className="card tool-full"><div className="cardhead"><h3>Weekly roster</h3><span>primary scheduling view · click a day to inspect timeline</span></div><div className="roster-wrap"><div className="roster-grid"><div className="roster-head role">Position</div>{weekDates.map(date=><button className="roster-head" key={date} onClick={()=>{setSelectedDay(date);setView("DAY TIMELINE")}}><b>{dayLabel(date)}</b><span>{date}</span></button>)}{rosterRows.map(row=><div key={row.key} style={{display:"contents"}}><div className="roster-role"><b>{row.label}</b><span>{row.variable?"calendar-linked":`${row.start}–${row.end}`}</span></div>{weekDates.map(date=>{const items=rowAssignments(row,date);return <div className="roster-cell" key={`${row.key}-${date}`}>{items.map(a=>{const person=personFor(a);return <div className="roster-person" key={a.id}>{person?.photo?<img src={person.photo} alt=""/>:<span className="person-mini-avatar">{initials(a.person)}</span>}<div><b>{a.person}</b>{row.variable&&<small>{a.position}</small>}{a.notes&&<small>{a.notes}</small>}</div><button title="Remove assignment" onClick={()=>removeScheduleAssignment(a.id)}>×</button></div>})}<select className="roster-add" value="" onChange={e=>assignPerson(row,date,e.target.value)}><option value="">+ assign</option>{peopleFor(row.fn).map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></div>})}</div>)}</div></div></section>
      <section className="card tool-main"><div className="cardhead"><h3>Roster health</h3><span>reference coverage rules · calibrate with real demand</span></div><div className="coverage-strip"><div className={`coverage-item ${warnings.length?"warn":""}`}><b>{warnings.length}</b><span>coverage warnings · {dayLabel(selectedDay)}</span></div><div className="coverage-item"><b>{weekAssignments.length}</b><span>assignments this week</span></div><div className="coverage-item"><b>{activePeople.length}</b><span>active people</span></div><div className={`coverage-item ${activePeople.filter(p=>p.phone).length<activePeople.length?"warn":""}`}><b>{activePeople.filter(p=>p.phone).length}/{activePeople.length}</b><span>phone numbers ready</span></div></div><p className="policy" style={{marginTop:10}}>Roster is the human scheduling interface. Coverage is the intelligence layer. Phone and contact data in People will later power WhatsApp/email delivery and acknowledgments.</p></section>
      <section className="card tool-side"><div className="cardhead"><h3>Add assignment</h3><span>creates draft</span></div><form onSubmit={submitAssignment}><div className="formgrid"><div className="field"><label>Date</label><input name="date" type="date" defaultValue={selectedDay} required/></div><div className="field"><label>Function</label><select name="function">{functions.map(x=><option key={x}>{x}</option>)}</select></div></div><div className="field"><label>Person</label><select name="personId" required defaultValue=""><option value="" disabled>Select person</option>{activePeople.map(p=><option key={p.id} value={p.id}>{p.name} · {p.primaryFunction}</option>)}</select></div><div className="field"><label>Position / assignment</label><input name="position" required placeholder="Front Desk 2–9"/></div><div className="formgrid"><div className="field"><label>Start</label><input name="start" type="time" required/></div><div className="field"><label>End</label><input name="end" type="time" required/></div></div><div className="field"><label>Location</label><input name="location" defaultValue="Apapacho" required/></div><div className="field"><label>Notes</label><textarea name="notes" placeholder="Break, activity responsibility, backup, restriction…"/></div><button className="btn primary" type="submit">Add draft assignment</button></form></section>
    </div>}

    {view==="DAY TIMELINE"&&<div className="tool-grid"><section className="card tool-full"><div className="tool-toolbar"><div className="tool-toolbar-left"><button className="btn" onClick={()=>setSelectedDay(addDays(selectedDay,-1))}>← Day</button><input type="date" value={selectedDay} onChange={e=>setSelectedDay(e.target.value)}/><button className="btn" onClick={()=>setSelectedDay(addDays(selectedDay,1))}>Day →</button></div><span className="tool-status published">{dayAssignments.length} assignments</span></div><div className="day-timeline"><div className="timeline-axis"><span/><div>{Array.from({length:17},(_,i)=>7+i).map(h=><b key={h}>{pad(h)}</b>)}</div></div>{functions.map(fn=><div className="timeline-lane" key={fn}><div className="timeline-label">{fn}</div><div className="timeline-track">{dayAssignments.filter(a=>a.function===fn).map(a=>{const start=timeToHour(a.start),end=timeToHour(a.end);if(start===null||end===null)return null;const left=Math.max(0,(start-7)/17*100),width=Math.max(2,(end-start)/17*100);return <button key={a.id} className="timeline-shift" style={{left:`${left}%`,width:`${width}%`}} title={`${a.person} · ${a.start}–${a.end}`}><b>{a.person}</b><span>{a.start}–{a.end}</span></button>})}</div></div>)}</div>{dayAssignments.some(a=>timeToHour(a.start)===null||timeToHour(a.end)===null)&&<div className="tbd-strip"><b>Time needs confirmation</b>{dayAssignments.filter(a=>timeToHour(a.start)===null||timeToHour(a.end)===null).map(a=><span key={a.id}>{a.function} · {a.person} · {a.position}</span>)}</div>}</section></div>}

    {view==="COVERAGE"&&<div className="tool-grid"><section className="card tool-full"><div className="tool-toolbar"><div className="tool-toolbar-left"><input type="date" value={selectedDay} onChange={e=>setSelectedDay(e.target.value)}/><span className="tool-status in_review">reference demand model</span></div></div><div className="coverage-table"><div className="cov-head">Function</div>{Array.from({length:16},(_,i)=>7+i).map(h=><div className="cov-head" key={h}>{pad(h)}</div>)}{(["Front Desk","Bar","Night"] as ToolFunction[]).map(fn=><div key={fn} style={{display:"contents"}}><div className="cov-label">{fn}</div>{Array.from({length:16},(_,i)=>7+i).map(h=>{const actual=coverage(fn,h),need=required(fn,h,selectedDay);const cls=need===0?"idle":actual>=need?"ok":"gap";return <div className={`cov-cell ${cls}`} key={`${fn}-${h}`}><b>{actual}</b><span>{need?`need ${need}`:"—"}</span></div>})}</div>)}</div><div className="rows" style={{marginTop:12}}>{warnings.length?warnings.map(w=><div className="row" key={w}><div><b>{w}</b><p>Coverage rule is a prototype operating threshold, not yet a payroll or legal staffing rule.</p></div><span className="mini-tag orange">attention</span></div>):<div className="row"><div><b>No gap against the current reference thresholds.</b><p>These thresholds will become occupancy-, turnover- and event-aware as we calibrate House OS with real operating data.</p></div><span className="mini-tag green">controlled</span></div>}</div></section></div>}

    {view==="PEOPLE"&&<div className="tool-grid">
      <section className="card tool-main"><div className="cardhead"><h3>Staff Directory</h3><span>{activePeople.length} active · {inactivePeople.length} inactive · User Codes are permanent</span></div>{inactivePeople.length>0&&<div className="actions" style={{marginBottom:12}}><button className="btn" type="button" onClick={()=>{setShowInactive(value=>!value);setEditPerson(null)}}>{showInactive?"Hide inactive":"Show inactive"} ({inactivePeople.length})</button></div>}<div className="people-grid">{directoryPeople.map(p=><button className={`person-card ${editPerson===p.id?"active":""}`} key={p.id} onClick={()=>{setEditPerson(p.id);setPhotoError("")}}>{p.photo?<img src={p.photo} alt=""/>:<div className="person-avatar">{initials(p.name)}</div>}<div className="person-card-body"><b>{p.userCode} · {p.name}</b><span>{p.primaryFunction}</span><small>{p.phone||"Phone not added"}</small></div><i>{p.active?"ACTIVE":"INACTIVE"}</i></button>)}</div></section>
      <section className="card tool-side"><div className="cardhead"><h3>{editing?"Edit person":"Add person"}</h3><span>roster profile</span></div>{editing?<div className="person-editor"><div className="person-photo-edit">{editing.photo?<img src={editing.photo} alt=""/>:<div className="person-avatar large">{initials(editing.name)}</div>}<label className="btn">Choose photo<input type="file" accept="image/*" onChange={e=>uploadPhoto(editing.id,e)}/></label></div>{photoError&&<p className="policy" style={{color:"var(--red)"}}>{photoError}</p>}<div className="field"><label>User code</label><input value={editing.userCode} readOnly/></div><div className="field"><label>Name</label><input value={editing.name} onChange={e=>updatePerson(editing.id,{name:e.target.value})}/></div><div className="field"><label>Phone / WhatsApp</label><input value={editing.phone} onChange={e=>updatePerson(editing.id,{phone:e.target.value})} placeholder="+52 55 …"/></div><div className="field"><label>Email</label><input value={editing.email||""} onChange={e=>updatePerson(editing.id,{email:e.target.value})} placeholder="name@example.com"/></div><div className="field"><label>Primary function</label><select value={editing.primaryFunction} onChange={e=>{const primaryFunction=e.target.value as ToolFunction;updatePerson(editing.id,{primaryFunction,functions:Array.from(new Set([primaryFunction,...editing.functions]))})}}>{functions.map(x=><option key={x}>{x}</option>)}</select></div><div className="field"><label>Can cover</label><div className="function-checks">{functions.map(fn=><label key={fn}><input type="checkbox" checked={editing.functions.includes(fn)} onChange={e=>updatePerson(editing.id,{functions:e.target.checked?Array.from(new Set([...editing.functions,fn])):editing.functions.filter(x=>x!==fn)})}/>{fn}</label>)}</div></div><div className="field"><label>Availability</label><input value={editing.availability||""} onChange={e=>updatePerson(editing.id,{availability:e.target.value})} placeholder="Mon–Fri · PM unavailable"/></div><div className="field"><label>Notes</label><textarea value={editing.notes||""} onChange={e=>updatePerson(editing.id,{notes:e.target.value})}/></div><label className="active-toggle"><input type="checkbox" checked={editing.active} onChange={e=>updatePerson(editing.id,{active:e.target.checked})}/> Active on roster</label><div style={{marginTop:14}}><button className="btn" type="button" onClick={removeEditingPerson}>{removalMode==="DELETE"?"Delete from Staff Directory":"Remove from Staff Directory"}</button><p className="policy" style={{marginTop:8}}>{removalMode==="DELETE"?`No operational history is linked to this person. Their profile will be deleted and Code ${editing.userCode} will remain retired.`:`Operational history is linked to this person. House OS will remove them from the active Staff Directory while preserving their history and Code ${editing.userCode} as inactive.`}</p></div></div>:<form onSubmit={submitPerson}><div className="field"><label>User code</label><input value={state.nextPersonCode<=99?formatPersonCode(state.nextPersonCode):"No codes available"} readOnly/></div><div className="field"><label>Name</label><input name="name" required/></div><div className="field"><label>Phone / WhatsApp</label><input name="phone" placeholder="+52 55 …"/></div><div className="field"><label>Email</label><input name="email" type="email"/></div><div className="field"><label>Primary function</label><select name="primaryFunction">{functions.map(x=><option key={x}>{x}</option>)}</select></div><div className="field"><label>Availability</label><input name="availability"/></div><div className="field"><label>Notes</label><textarea name="notes"/></div><button className="btn primary" type="submit" disabled={state.nextPersonCode>99}>Add to Staff Directory</button><p className="policy">User Code is assigned automatically in sequence and never reused. After creating a person, open their profile to add a photo and cross-function coverage.</p></form>}</section>
    </div>}

    {view==="TEMPLATES"&&<div className="tool-grid"><section className="card tool-main"><div className="cardhead"><h3>Week templates</h3><span>copy a known week → edit exceptions → review → publish</span></div><div className="template-list"><div className="template-row active"><div><b>Current reference week</b><p>{weekDates[0]} → {weekDates[6]} · {weekAssignments.length} assignments. Copying always creates a DRAFT roster.</p></div><span className="mini-tag green">source</span></div><div className="template-row"><div><b>High occupancy week</b><p>Reserved for a future demand-calibrated staffing template after we have enough real operating data.</p></div><span className="mini-tag">future</span></div><div className="template-row"><div><b>Event-heavy week</b><p>Will combine House Calendar demand with staffing requirements instead of hard-coding additional people.</p></div><span className="mini-tag">future</span></div></div></section><section className="card tool-side"><div className="cardhead"><h3>Copy roster</h3><span>creates new draft</span></div><div className="field"><label>Target week starts</label><input type="date" value={targetWeek} onChange={e=>setTargetWeek(e.target.value)}/></div><button className="btn primary" onClick={copyWeek}>Copy current week → draft</button><p className="policy">House OS copies assignments, people, times and locations. It does not automatically publish or notify anyone.</p></section></div>}
  </div>;
}
