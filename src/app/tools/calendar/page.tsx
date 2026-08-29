"use client";
import {FormEvent,useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {CalendarEvent,ToolStatus} from "@/domain/tools";

const statusClass=(s:ToolStatus)=>s.toLowerCase();
const consequences=(e:CalendarEvent)=>{
  const out:string[]=[];
  if(e.type==="EVENT"||e.type==="ACTIVITY")out.push("Schedule","Event Command","Marketing","Reports");
  if(e.type==="EVENT")out.push("Bar","Cleaning","Night","Finance");
  if(e.type==="MAINTENANCE")out.push("Maintenance","Living House");
  if(e.guestFacing)out.push("Guest promise");
  return Array.from(new Set(out));
};
export default function CalendarTool(){
 const {state,addCalendarEvent,setCalendarEventStatus,generateMarketingForEvent}=useToolsRuntime();
 const [filter,setFilter]=useState("ALL");
 const rows=useMemo(()=>state.calendarEvents.filter(e=>filter==="ALL"||e.type===filter).sort((a,b)=>`${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`)),[state.calendarEvents,filter]);
 const submit=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const fd=new FormData(e.currentTarget);addCalendarEvent({title:String(fd.get("title")),type:String(fd.get("type")) as CalendarEvent["type"],date:String(fd.get("date")),start:String(fd.get("start")||"TBD"),end:String(fd.get("end")||"TBD"),location:String(fd.get("location")),owner:String(fd.get("owner")),status:"DRAFT",guestFacing:fd.get("guestFacing")==="on",expectedAttendance:Number(fd.get("attendance")||0)||undefined,promise:String(fd.get("promise")||"")||undefined});e.currentTarget.reset()};
 return <div className="page tools-page"><PageHeader eyebrow="Tools / 02" title="House Calendar" right={<>one authoritative timeline → many operating consequences<br/>create the event once · route the consequences everywhere</>}/><ToolsNav/>
  <div className="tool-grid">
    <section className="card tool-main"><div className="tool-toolbar"><div className="tool-toolbar-left"><b style={{fontSize:11}}>House timeline</b><select value={filter} onChange={e=>setFilter(e.target.value)}><option>ALL</option><option>ACTIVITY</option><option>EVENT</option><option>OPERATING</option><option>MAINTENANCE</option><option>MARKETING</option><option>DEADLINE</option></select></div><span className="policy">{rows.length} items</span></div><div className="calendar-list">{rows.map(e=><div className="calendar-row" key={e.id}><div className="calendar-date"><b>{e.date.slice(5)}</b><br/>{e.start}–{e.end}</div><div><b>{e.title}</b><p>{e.location} · owner {e.owner}{e.expectedAttendance?` · ${e.expectedAttendance} expected`:""}</p><div className="tag-row">{consequences(e).map(x=><span className={`mini-tag ${x==="Guest promise"?"orange":""}`} key={x}>{x}</span>)}</div></div><div><span className={`tool-status ${statusClass(e.status)}`}>{e.status.replaceAll("_"," ")}</span></div><div className="buttonrow">{e.status!=="PUBLISHED"&&<button className="btn primary" onClick={()=>setCalendarEventStatus(e.id,"PUBLISHED")}>Publish</button>}{(e.type==="EVENT"||e.type==="ACTIVITY")&&<button className="btn" onClick={()=>generateMarketingForEvent(e.id)}>Marketing</button>}</div></div>)}</div></section>
    <section className="card tool-side"><div className="cardhead"><h3>Create calendar object</h3><span>draft first</span></div><form onSubmit={submit}><div className="field"><label>Title</label><input name="title" required placeholder="Karaoke"/></div><div className="formgrid"><div className="field"><label>Type</label><select name="type"><option>ACTIVITY</option><option>EVENT</option><option>OPERATING</option><option>MAINTENANCE</option><option>MARKETING</option><option>DEADLINE</option></select></div><div className="field"><label>Date</label><input name="date" type="date" required/></div></div><div className="formgrid"><div className="field"><label>Start</label><input name="start" type="time"/></div><div className="field"><label>End</label><input name="end" type="time"/></div></div><div className="field"><label>Location</label><input name="location" required placeholder="4F rooftop"/></div><div className="field"><label>Owner</label><input name="owner" required placeholder="Management"/></div><div className="field"><label>Expected attendance</label><input name="attendance" type="number" min="0"/></div><div className="field"><label>Guest promise</label><textarea name="promise" placeholder="What are we promising the guest?"/></div><label style={{fontSize:9,display:"flex",gap:7,alignItems:"center",marginBottom:12}}><input name="guestFacing" type="checkbox"/> Guest-facing object</label><button className="btn primary" type="submit">Create draft</button></form></section>
    <section className="card tool-full"><div className="cardhead"><h3>Calendar rule</h3><span>House OS architecture</span></div><div className="rule"><strong>ONE EVENT. MULTIPLE CONSEQUENCES.</strong><br/><br/>A published event should become the common source for staffing, Event Command, Bar, Cleaning, Night, Marketing, financial attribution and reporting. Duplicate event entry is an exception, not the design.</div></section>
  </div>
 </div>;
}
