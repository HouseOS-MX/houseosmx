"use client";
import {currentOwnerLabel} from '@/domain/current-event-owner';
import {PlanningLinks,goToPlanningSection} from "@/components/PlanningLinks";
import {FormEvent,useEffect,useMemo,useRef,useState} from "react";
import {useStaffDraft} from "@/lib/use-staff-draft";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {ArchivedActivityNotice} from "@/components/ArchivedActivityNotice";
import {useCalendarParking} from '@/components/CalendarParking';
import {CalendarChange} from '@/components/CalendarChange';
import {CalendarTitleEditor} from "@/components/CalendarTitleEditor";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {ActivityRecurrencePanel} from "@/components/ActivityRecurrencePanel";
import {PublishedCalendarOwnerCorrection} from "@/components/PublishedCalendarOwnerCorrection";
import {calendarCanCancel,calendarTimelineClass,calendarTimelineStatus} from "@/domain/calendar-lifecycle";
import type {CalendarEvent,DemandLevel,SpecialDateKind,ToolStatus} from "@/domain/tools";
import type {RevenueSeason} from "@/domain/revenue-strategy";

const revenueSeasons:RevenueSeason[]=["LOW","MID","HIGH","SPECIAL","SUPER_SPECIAL"];
const specialKinds:SpecialDateKind[]=["HOLIDAY","CULTURAL","LOCAL_EVENT","DEMAND_PERIOD"];
const demandLevels:DemandLevel[]=["ELEVATED","HIGH","PEAK"];
const consequences=(e:CalendarEvent)=>{
 const out:string[]=[];
 if(["EVENT","ACTIVITY","SPECIAL_DATE"].includes(e.type))out.push("Schedule","Event Command","Marketing","Reports");
 if(e.type==="EVENT"||e.type==="ACTIVITY")out.push("Bar","Cleaning","Night","Finance","Readiness","Verification");
 if(e.type==="SPECIAL_DATE")out.push("Demand planning","Pricing review","Event brief");
 if(e.revenueManaged)out.push("Revenue Strategy");
 if(e.type==="MAINTENANCE")out.push("Maintenance","Living House");
 if(e.guestFacing)out.push("Guest promise");
 return Array.from(new Set(out));
};
const addDays=(date:string,days:number)=>{const parsed=new Date(`${date}T12:00:00Z`);parsed.setUTCDate(parsed.getUTCDate()+days);return parsed.toISOString().slice(0,10)};
const mondayFor=(date:string)=>{const parsed=new Date(`${date}T12:00:00Z`);const day=parsed.getUTCDay();parsed.setUTCDate(parsed.getUTCDate()-(day===0?6:day-1));return parsed.toISOString().slice(0,10)};
const mexicoCityToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const dayName=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short"}).format(new Date(`${date}T12:00:00Z`)).toUpperCase();
const dayNumber=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"short",day:"2-digit"}).format(new Date(`${date}T12:00:00Z`)).toUpperCase();
const weekLabel=(start:string)=>`${dayNumber(start)} – ${dayNumber(addDays(start,6))}`;
const occursOn=(event:CalendarEvent,date:string)=>event.date<=date&&(event.endDate||event.date)>=date;
const typeTone=(type:CalendarEvent["type"])=>type==="EVENT"?"event":type==="ACTIVITY"?"activity":type==="SPECIAL_DATE"?"special":type==="MAINTENANCE"?"maintenance":"operating";

export default function CalendarTool(){
 const query=useSearchParams();
 const {profile}=useAccessSession();
 const canAuthorStandard=Boolean(profile&&hasPermission(profile,"TOOLS")&&hasPermission(profile,"TOOLS_EVENT_BUILDER")&&hasPermission(profile,"STANDARD_EDIT"));
 const {state,sync,addCalendarEvent,updateCalendarEvent,setCalendarEventStatus,generateMarketingForEvent,refreshToolsConfirmed,readToolsConfirmed}=useToolsRuntime();
 const today=mexicoCityToday();
 const requestedDate=query.get("date")||"";
 const returnDate=/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)&&!Number.isNaN(Date.parse(`${requestedDate}T12:00:00Z`))?requestedDate:today;
 const [filter,setFilter]=useState("ALL"),[now,setNow]=useState(()=>new Date());
 const [view,setView]=useState<"WEEK"|"LIST">("WEEK");
 const [listSearch,setListSearch]=useState("");
 const [weekStart,setWeekStart]=useState(()=>mondayFor(returnDate));
 const [selectedId,setSelectedId]=useState<string|null>(null);
 const draft=useStaffDraft("calendar-create:"+returnDate);
 const formDate=draft.fields.date||returnDate;
 const setFormDate=(value:string)=>draft.change("date",value);
 const formType=(draft.fields.type||"ACTIVITY") as CalendarEvent["type"];
 const setFormType=(value:string)=>draft.change("type",value);
 const submitting=useRef(false);
 const [creating,setCreating]=useState(false),[createError,setCreateError]=useState(""),[createSuccess,setCreateSuccess]=useState("");
 const publishedActivityStandards=useMemo(()=>state.standards.filter(row=>row.area==="Activities"&&row.status==="PUBLISHED"&&row.activityDefinition).sort((a,b)=>a.title.localeCompare(b.title)),[state.standards]);
 const activityStandardId=draft.fields.standard||"";
 const setActivityStandardId=(value:string)=>draft.change("standard",value);
 const [pendingReturnedStandard,setPendingReturnedStandard]=useState(query.get("standard"));
 useEffect(()=>{
  if(pendingReturnedStandard&&publishedActivityStandards.some(row=>row.id===pendingReturnedStandard)){setActivityStandardId(pendingReturnedStandard);setPendingReturnedStandard(null);}
  else if(!activityStandardId&&publishedActivityStandards[0])setActivityStandardId(publishedActivityStandards[0].id);
 },[activityStandardId,pendingReturnedStandard,publishedActivityStandards]);
 useEffect(()=>{const timer=window.setInterval(()=>setNow(new Date()),60_000);return()=>window.clearInterval(timer)},[]);
 const parking=useCalendarParking(state.calendarEvents,sync?.revision||0,Boolean(sync?.status==='SYNCED'&&profile&&hasPermission(profile,'TOOLS_CALENDAR')&&hasPermission(profile,'EVENT_EDIT')&&hasPermission(profile,'EVENT_PUBLISH')),readToolsConfirmed);
 const displayed=view==='WEEK'?parking.preview:state.calendarEvents;
 const rows=useMemo(()=>displayed.filter(e=>!e.briefArchive&&(filter==="ALL"||e.type===filter)).sort((a,b)=>`${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`)),[displayed,filter]);
 const weekDays=useMemo(()=>Array.from({length:7},(_,index)=>addDays(weekStart,index)),[weekStart]);
 const selected=state.calendarEvents.find(event=>event.id===selectedId)??null;
 const selectedPlan=selected?state.eventPlans.find(plan=>plan.eventId===selected.id):undefined;
 const planConfirmed=sync?.status==='SYNCED';
 const planSourceStatus=(sync?.status||'UNAVAILABLE').toLowerCase();
 const selectedPlanLabel=selectedPlan?`${selectedPlan.status.replaceAll('_',' ')}${planConfirmed?'':` · retained, ${planSourceStatus}`}`:planConfirmed?'No saved plan linked':sync?.status==='LOADING'?'Loading plan':`Plan unavailable · ${planSourceStatus}`;
 const [changing,setChanging]=useState(false);
 const [feedback,setFeedback]=useState<{error?:string;event?:CalendarEvent;status?:ToolStatus}>({});
 const changeStatus=async(event:CalendarEvent,status:ToolStatus)=>{
  if(changing)return;
  setChanging(true);setFeedback({});setReceipt(undefined);
  try{await setCalendarEventStatus(event.id,status);setFeedback({event,status});}
  catch(error){setFeedback({error:error instanceof Error?error.message:'Calendar change unconfirmed. Refresh to check the saved date.'});}
  finally{setChanging(false);}
 };
 const checklistLink=(event:CalendarEvent)=>event.type==='ACTIVITY'&&event.status==='PUBLISHED'&&event.activityStandardId&&!event.recurrenceSeriesId&&!event.briefArchive&&planConfirmed&&
  profile&&hasPermission(profile,'EVENT_EDIT')&&hasPermission(profile,'EVENT_PUBLISH')&&!state.eventPlans.some(plan=>plan.eventId===event.id)
  ?<button className="btn" disabled={changing} onClick={()=>void changeStatus(event,'PUBLISHED')}>Link checklist</button>:null;
 const savedActivity=feedback.status==='PUBLISHED'&&feedback.event?.type==='ACTIVITY'&&state.eventPlans.some(plan=>plan.eventId===feedback.event?.id);
 const weekItemCount=useMemo(()=>new Set(weekDays.flatMap(date=>rows.filter(event=>occursOn(event,date)).map(event=>event.id))).size,[weekDays,rows]);
 const selectedActivityStandard=publishedActivityStandards.find(row=>row.id===activityStandardId)||null;
 const chooseDay=(date:string)=>{setFormDate(date);window.setTimeout(()=>document.getElementById("calendar-create")?.scrollIntoView({behavior:"smooth",block:"start"}),20)};
 const submit=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();if(submitting.current)return;
  const form=e.currentTarget;submitting.current=true;setCreating(true);setCreateError("");setCreateSuccess("");
  try{
   const fd=new FormData(form),type=formType,special=type==="SPECIAL_DATE",revenueManaged=special||fd.get("revenueManaged")==="on",standard=type==="ACTIVITY"?publishedActivityStandards.find(row=>row.id===activityStandardId):undefined,definition=standard?.activityDefinition;
   await addCalendarEvent({title:definition?.title||String(fd.get("title")),type,date:String(fd.get("date")),endDate:String(fd.get("endDate")||"")||undefined,start:definition?.start||String(fd.get("start")||"TBD"),end:definition?.end||String(fd.get("end")||"TBD"),location:definition?.location||String(fd.get("location")),owner:currentOwnerLabel(definition?.owner||String(fd.get("owner")),state.people),status:"DRAFT",guestFacing:type==="ACTIVITY"?true:special||fd.get("guestFacing")==="on",expectedAttendance:definition?.expectedAttendance??(Number(fd.get("attendance")||0)||undefined),promise:definition?.guestPromise||String(fd.get("promise")||"")||undefined,revenueManaged,revenueSeason:revenueManaged?String(fd.get("revenueSeason")||"SPECIAL") as RevenueSeason:undefined,specialDateKind:special?String(fd.get("specialDateKind")||"HOLIDAY") as SpecialDateKind:undefined,demandLevel:special?String(fd.get("demandLevel")||"ELEVATED") as DemandLevel:undefined,activityStandardId:standard?.id,activityStandardVersion:standard?.version},"EVT-"+draft.operationId());
   form.reset();draft.clear();setCreateSuccess("Draft saved to shared state. Find it in House Calendar.");
  }catch(error){setCreateError(error instanceof Error?error.message:"Draft was not saved. Your entries are retained.");}
  finally{submitting.current=false;setCreating(false);}
 };
 const selectedTimeline=selected?calendarTimelineStatus(selected,now):null;
 const [change,setChange]=useState<{event?:CalendarEvent;revision:number}>();
 const [receipt,setReceipt]=useState<{original?:CalendarEvent;replacement?:CalendarEvent}>();
 const canChange=Boolean(profile&&hasPermission(profile,'TOOLS_CALENDAR')&&hasPermission(profile,'EVENT_EDIT')&&hasPermission(profile,'EVENT_PUBLISH'));
 const canCreate=Boolean(profile&&hasPermission(profile,'EVENT_CREATE'));
 const ready=planConfirmed&&!changing&&!parking.active;
 const cancelButton=(event:CalendarEvent)=>event.status==='PUBLISHED'&&['ACTIVITY','EVENT'].includes(event.type)
  ?canChange&&<button className="btn" disabled={!ready} onClick={()=>{setReceipt(undefined);setChange({event,revision:sync.revision})}}>{canCreate?'Cancel or replace':'Cancel this date'}</button>
  :<button className="btn" disabled={changing} onClick={()=>void changeStatus(event,'ARCHIVED')}>Cancel</button>;
 const history=(event:CalendarEvent)=>{
  const change=event.status==='ARCHIVED'?event.cancellation:undefined;
  const previous=event.replacesId&&state.calendarEvents.find(row=>row.id===event.replacesId);
  const next=change?.replacementId&&state.calendarEvents.find(row=>row.id===change.replacementId);
  if(!change&&!previous)return null;
  return <div className="calendar-change-history">
   {previous&&<div>Replaces <b>{previous.title}</b> · {previous.date}</div>}
   {change&&<div>Cancelled by {change.by} · {change.reason} · <Link href={'/operations/events/'+encodeURIComponent(event.id)}>Original checklist</Link></div>}
   {next&&<div>Replacement · {next.status==='PUBLISHED'?<Link className="btn" href={'/operations/events/'+encodeURIComponent(next.id)}>{next.title} · {next.start}</Link>:next.title+' · '+next.status}</div>}
  </div>;
 };
 const selectedCanEdit=selectedTimeline!=="COMPLETED"&&selectedTimeline!=="CANCELLED";
 const selectedStandard=selected?.activityStandardId?state.standards.find(row=>row.id===selected.activityStandardId):null;
 const needle=listSearch.trim().toLowerCase();
 const listing=needle&&view==="LIST"?rows.filter(e=>[e.date,e.title,e.location,e.owner].some(value=>value?.toLowerCase().includes(needle))):rows;
 return <div className="page tools-page planning-tools"><PageHeader eyebrow="Tools / 02" title="House Calendar" right={<>Week for planning · List for all dates</>}/><ToolsNav/>
  <div className="tool-grid">
   <section className="card tool-full" id="calendar-board" tabIndex={-1}><div className="tool-toolbar"><div className="tool-toolbar-left"><button className={`btn ${view==="WEEK"?"dark":""}`} aria-pressed={view==="WEEK"} onClick={()=>setView("WEEK")}>Week</button><button className={`btn ${view==="LIST"?"dark":""}`} aria-pressed={view==="LIST"} disabled={parking.active} onClick={()=>setView("LIST")}>List</button><select aria-label="Calendar type" value={filter} onChange={e=>setFilter(e.target.value)}>{["ALL","SPECIAL_DATE","ACTIVITY","EVENT","OPERATING","MAINTENANCE","MARKETING","DEADLINE"].map(x=><option key={x}>{x}</option>)}</select>{view==="LIST"&&<input type="search" aria-label="Search calendar list" placeholder="Title, date, place or owner" value={listSearch} onChange={e=>setListSearch(e.target.value)}/>}</div><div className="tool-toolbar-right">{view==="WEEK"&&<><button className="btn" onClick={()=>setWeekStart(addDays(weekStart,-7))}>← Prev</button><button className="btn" onClick={()=>setWeekStart(mondayFor(today))}>This week</button><strong className="calendar-week-label">{weekLabel(weekStart)}</strong><button className="btn" onClick={()=>setWeekStart(addDays(weekStart,7))}>Next →</button></>}<span className="policy">{view==="WEEK"?`${weekItemCount} ${weekItemCount===1?"item":"items"} this week`:`${listing.length} of ${rows.length} items`}</span></div></div>
    {changing&&<p role="status">Saving calendar change…</p>}
    {feedback.error&&<p role="alert">{feedback.error}</p>}
    {feedback.event&&<p role="status">{feedback.event.title} · {feedback.event.date} · {feedback.status==='PUBLISHED'?'Published':feedback.status==='ARCHIVED'?'Cancelled':'Draft restored'}{savedActivity&&<> · <Link href={'/operations/events/'+encodeURIComponent(feedback.event.id)+'#event-execution'}>Open checklist in Event Command</Link></>}</p>}
    <PlanningLinks label="Calendar shortcuts"  links={[['calendar-create','+ New draft'],['calendar-repeat','Recurring activities'],...(view==="WEEK"&&selected?[['calendar-selected','Selected item'] as const]:[])]}/>
    {view==="WEEK"&&parking.bar}
    {canChange&&canCreate&&<button className="btn" disabled={!ready} onClick={()=>{setReceipt(undefined);setChange({revision:sync.revision});}}>Standby brief · Emergency Mexican Party</button>}
    {change&&<CalendarChange {...change} today={today} canCreate={canCreate} finish={result=>{
     setChange(undefined);if(!result)return;
     const item=result.replacement||result.original!;
     setFeedback({});setReceipt(result);setSelectedId(item.id);setView('WEEK');setFilter('ALL');setWeekStart(mondayFor(item.date));
     requestAnimationFrame(()=>goToPlanningSection('calendar-change-saved'));
    }}/>}
    {receipt&&<div className="calendar-change-history" role="status" id="calendar-change-saved" tabIndex={-1}>
     {receipt.original&&<strong>{receipt.original.title} cancelled · {receipt.original.date}. </strong>}
     {receipt.replacement&&<><strong>{receipt.replacement.title} published · {receipt.replacement.date} · {receipt.replacement.start}. </strong><Link href={'/operations/events/'+encodeURIComponent(receipt.replacement.id)}>Open new checklist in Event Command</Link></>}
     <p>Review guest messages and staffing in <Link href={'/tools/schedule?week='+mondayFor((receipt.replacement||receipt.original!).date)+'&day='+(receipt.replacement||receipt.original!).date}>Schedule</Link>. Staff hours remain unchanged.</p>
    </div>}
    {view==="WEEK"?<div className="calendar-week-shell"><div className="calendar-week-grid">{weekDays.map(date=>{const dayRows=rows.filter(event=>occursOn(event,date));const isToday=date===today;return <section className={`calendar-day ${isToday?"is-today":""}`} key={date} {...parking.destination(date)}><header><div><span>{dayName(date)}</span><b>{dayNumber(date)}</b></div><button className="calendar-add-day" onClick={()=>chooseDay(date)}>+ Add</button></header>{parking.day(date)}<div className="calendar-day-body">{dayRows.map(event=>{const timeline=calendarTimelineStatus(event,now);return <button type="button" className={`calendar-week-card ${typeTone(event.type)} ${selectedId===event.id?"selected":""}`} key={event.id} {...parking.source(event)} aria-pressed={selectedId===event.id} onClick={()=>{if(parking.active&&parking.eligible(event)){parking.pick(event.id);return;}setSelectedId(event.id);globalThis.requestAnimationFrame?.(()=>goToPlanningSection("calendar-selected"));}}><div className="calendar-week-card-top"><span>{event.type.replaceAll("_"," ")}{event.type==="ACTIVITY"&&event.activityStandardVersion?` · STD v${event.activityStandardVersion}`:""}</span><i className={calendarTimelineClass(timeline)}>{timeline.replaceAll("_"," ")}</i></div><b>{event.title}</b><small>{event.start||"TBD"}{event.end&&event.end!=="TBD"?`–${event.end}`:""}</small><p>{event.location||"Location not set"}</p><footer>{event.owner||"Owner not set"}{event.expectedAttendance?` · ${event.expectedAttendance} expected`:""}</footer></button>})}{!dayRows.length&&<button type="button" className="calendar-empty-day" onClick={()=>chooseDay(date)}><span>Nothing scheduled</span><b>+ Plan this day</b></button>}</div></section>})}</div></div>:<div className="calendar-list">{needle&&!listing.length&&<p>No matches. Clear the search or change the calendar type.</p>}{listing.map(e=>{const timeline=calendarTimelineStatus(e,now),canEdit=timeline!=="COMPLETED"&&timeline!=="CANCELLED";return <div className="calendar-row" key={e.id}><div className="calendar-date"><b>{e.date}{e.endDate&&e.endDate!==e.date?` → ${e.endDate}`:""}</b><br/>{e.start}–{e.end}</div><div><b>{e.title}</b><p>{e.location} · owner {e.owner}{e.expectedAttendance?` · ${e.expectedAttendance} expected`:""}{e.type==="ACTIVITY"&&e.activityStandardVersion?` · Activity Standard v${e.activityStandardVersion}`:""}{e.type==="SPECIAL_DATE"?` · ${e.specialDateKind?.replaceAll("_"," ")||"special date"}${e.demandLevel?` · ${e.demandLevel} demand`:""}`:""}{e.revenueManaged?` · revenue ${e.revenueSeason?.replaceAll("_"," ")||"managed"}`:""}</p><div className="tag-row">{consequences(e).map(x=><span className={`mini-tag ${["Guest promise","Revenue Strategy","Pricing review"].includes(x)?"orange":""}`} key={x}>{x}</span>)}</div>{history(e)}<ArchivedActivityNotice event={e} series={state.activityRecurrenceSeries} today={today}/></div><div><span className={`tool-status ${calendarTimelineClass(timeline)}`}>{timeline.replaceAll("_"," ")}</span>{["EVENT","SPECIAL_DATE"].includes(e.type)&&e.revenueManaged&&canEdit&&<select value={e.revenueSeason||"SPECIAL"} onChange={event=>updateCalendarEvent(e.id,{revenueSeason:event.target.value as RevenueSeason})} style={{marginTop:7,maxWidth:125}}>{revenueSeasons.map(season=><option value={season} key={season}>{season.replaceAll("_"," ")}</option>)}</select>}</div><div className="buttonrow"><CalendarTitleEditor event={e}/>{e.type==="EVENT"&&!(e.status==="ARCHIVED"&&e.cancellation)&&<Link className="btn" href={"/tools/events?event="+encodeURIComponent(e.id)}>Open Event Builder</Link>}{["EVENT","SPECIAL_DATE"].includes(e.type)&&canEdit&&<button className="btn" onClick={()=>updateCalendarEvent(e.id,{revenueManaged:!e.revenueManaged,revenueSeason:e.revenueManaged?undefined:(e.revenueSeason||"SPECIAL")})}>{e.revenueManaged?"Revenue off":"Revenue on"}</button>}{checklistLink(e)}{e.status!=="PUBLISHED"&&e.status!=="ARCHIVED"&&<button className="btn primary" disabled={changing} onClick={()=>void changeStatus(e,"PUBLISHED")}>Publish</button>}{calendarCanCancel(timeline)&&cancelButton(e)}{timeline==="CANCELLED"&&!e.cancellation?.replacementId&&<button className="btn" disabled={changing} onClick={()=>void changeStatus(e,"DRAFT")}>Restore draft</button>}{["EVENT","ACTIVITY","SPECIAL_DATE"].includes(e.type)&&timeline!=="CANCELLED"&&<button className="btn" onClick={()=>generateMarketingForEvent(e.id)}>Marketing</button>}</div></div>})}</div>}
   </section>

   {view==="WEEK"&&selected&&selectedTimeline&&<section id="calendar-selected" tabIndex={-1} className="card tool-main calendar-selected"><div className="cardhead"><h3>{selected.title}</h3><span>{selected.type.replaceAll("_"," ")} · {selected.date}{selected.endDate&&selected.endDate!==selected.date?` → ${selected.endDate}`:""}</span></div><div className="calendar-selected-grid"><div><span>Time</span><b>{selected.start}–{selected.end}</b></div><div><span>Location</span><b>{selected.location||"Not set"}</b></div><div><span>Owner</span><b>{selected.owner||"Not set"}</b></div><div><span>Status</span><b>{selectedTimeline.replaceAll("_"," ")}</b></div></div>{history(selected)}<ArchivedActivityNotice event={selected} series={state.activityRecurrenceSeries} today={today}/><CalendarTitleEditor key={selected.id} event={selected}/>{selected.type==="EVENT"&&selected.status==="PUBLISHED"&&profile&&hasPermission(profile,"EVENT_EDIT")&&hasPermission(profile,"EVENT_PUBLISH")&&<PublishedCalendarOwnerCorrection key={selected.id} eventId={selected.id} owner={selected.owner} onConfirmed={refreshToolsConfirmed}/>}{selected.type==="ACTIVITY"&&<div className="rule" style={{marginTop:10}}><strong>{selectedStandard?`STANDARDIZED ACTIVITY · ${selectedStandard.title} v${selected.activityStandardVersion||selectedStandard.version}`:"ACTIVITY STANDARD NOT LINKED"}</strong><br/><br/>{selectedStandard?"The published Activity Standard controls how this activity runs. Renaming a series only changes its calendar title.":"Open Activity + Event Builder to create or apply the governing Activity Standard."}{selected.recurrenceSeriesId&&<><br/><br/>WEEKLY SERIES · {selected.recurrenceOverride?"THIS OCCURRENCE HAS AN INDIVIDUAL OVERRIDE":"FOLLOWS THE PINNED SERIES STANDARD"}</>}</div>}<div className="tag-row">{consequences(selected).map(x=><span className={`mini-tag ${["Guest promise","Revenue Strategy","Pricing review"].includes(x)?"orange":""}`} key={x}>{x}</span>)}</div>{["EVENT","ACTIVITY","SPECIAL_DATE"].includes(selected.type)&&<p className="policy" aria-label="Saved Event Plan">Calendar entry: {selected.status.replaceAll("_"," ")} · Saved Event Plan: {selectedPlanLabel}. Calendar publication and plan publication are separate.</p>}{selected.promise&&<p className="promise-box">Guest promise · {selected.promise}</p>}<div className="buttonrow" style={{marginTop:12}}>{selected.type==="EVENT"&&!(selected.status==="ARCHIVED"&&selected.cancellation)&&<Link className="btn" href={"/tools/events?event="+encodeURIComponent(selected.id)}>Open Event Builder</Link>}{["EVENT","ACTIVITY"].includes(selected.type)&&selectedTimeline!=="CANCELLED"&&<Link className="btn primary" href={`/operations/events/${selected.id}`}>Open Event Command</Link>}{["EVENT","SPECIAL_DATE"].includes(selected.type)&&selectedCanEdit&&<button className="btn" onClick={()=>updateCalendarEvent(selected.id,{revenueManaged:!selected.revenueManaged,revenueSeason:selected.revenueManaged?undefined:(selected.revenueSeason||"SPECIAL")})}>{selected.revenueManaged?"Revenue off":"Revenue on"}</button>}{checklistLink(selected)}{selected.status!=="PUBLISHED"&&selected.status!=="ARCHIVED"&&<button className="btn primary" disabled={changing} onClick={()=>void changeStatus(selected,"PUBLISHED")}>Publish</button>}{calendarCanCancel(selectedTimeline)&&cancelButton(selected)}{selectedTimeline==="CANCELLED"&&!selected.cancellation?.replacementId&&<button className="btn" disabled={changing} onClick={()=>void changeStatus(selected,"DRAFT")}>Restore draft</button>}{["EVENT","ACTIVITY","SPECIAL_DATE"].includes(selected.type)&&selectedTimeline!=="CANCELLED"&&<button className="btn" onClick={()=>generateMarketingForEvent(selected.id)}>Marketing</button>}</div>{["EVENT","SPECIAL_DATE"].includes(selected.type)&&selected.revenueManaged&&selectedCanEdit&&<div className="field" style={{maxWidth:220,marginTop:10}}><label>Revenue season</label><select value={selected.revenueSeason||"SPECIAL"} onChange={event=>updateCalendarEvent(selected.id,{revenueSeason:event.target.value as RevenueSeason})}>{revenueSeasons.map(season=><option value={season} key={season}>{season.replaceAll("_"," ")}</option>)}</select></div>}<PlanningLinks label="Calendar navigation" links={[['calendar-board','↑ Back to week']]}/></section>}

   <section className={`card tool-side ${view==="WEEK"&&selected?"":"calendar-create-wide"}`} id="calendar-create" tabIndex={-1}><div className="cardhead"><h3>New calendar entry</h3><span>{formDate} · draft first</span></div><form aria-label="Create calendar object" onSubmit={submit}><fieldset disabled={creating} style={{border:0,padding:0,margin:0,minWidth:0}}><div className="formgrid"><div className="field"><label>Type</label><select value={formType} onChange={event=>setFormType(event.target.value as CalendarEvent["type"])}><option>ACTIVITY</option><option>EVENT</option><option>SPECIAL_DATE</option><option>OPERATING</option><option>MAINTENANCE</option><option>MARKETING</option><option>DEADLINE</option></select></div><div className="field"><label>Start date</label><input name="date" type="date" required value={formDate} onChange={event=>setFormDate(event.target.value)}/></div></div>
    {formType==="ACTIVITY"&&publishedActivityStandards.length>0&&<><div className="field"><label>Activity Standard</label><select value={activityStandardId} onChange={event=>setActivityStandardId(event.target.value)}>{publishedActivityStandards.map(row=><option value={row.id} key={row.id}>{row.activityDefinition?.title||row.title} · v{row.version}</option>)}</select></div>{selectedActivityStandard?.activityDefinition&&<div className="rule"><strong>{selectedActivityStandard.activityDefinition.title} · STANDARD v{selectedActivityStandard.version}</strong><br/><br/>{selectedActivityStandard.activityDefinition.start}–{selectedActivityStandard.activityDefinition.end} · {selectedActivityStandard.activityDefinition.location} · owner {currentOwnerLabel(selectedActivityStandard.activityDefinition.owner,state.people)}{selectedActivityStandard.activityDefinition.capacity?` · capacity ${selectedActivityStandard.activityDefinition.capacity}`:""}<br/><br/>The standard controls this occurrence. Only the date and occurrence results vary.</div>}</>}
    {formType==="ACTIVITY"&&!publishedActivityStandards.length&&<div className="rule"><strong>NO PUBLISHED ACTIVITY STANDARDS</strong><br/><br/>Publish an Activity Standard before scheduling its occurrences or recurring series.</div>}
    {formType==="ACTIVITY"&&<div className="buttonrow" style={{marginBlock:12}}>{canAuthorStandard?<Link className="btn primary" href={`/tools/events?create=activity-standard&from=calendar&date=${encodeURIComponent(formDate)}`}>+ CREATE NEW ACTIVITY STANDARD</Link>:<p className="policy">No suitable published Activity Standard? Ask an authorized manager to create one.</p>}</div>}
    {(formType!=="ACTIVITY"||!selectedActivityStandard)&&<><div className="field"><label>Title</label><input name="title" value={draft.fields.title??""} onChange={e=>draft.change("title",e.target.value)} required placeholder={formType==="EVENT"?"Friday Party · DJ / Band":"Beer Pong"}/></div><div className="field"><label>End date · optional</label><input name="endDate" value={draft.fields.endDate??""} onChange={e=>draft.change("endDate",e.target.value)} type="date"/></div><div className="formgrid"><div className="field"><label>Start</label><input name="start" value={draft.fields.start??""} onChange={e=>draft.change("start",e.target.value)} type="time"/></div><div className="field"><label>End</label><input name="end" value={draft.fields.end??""} onChange={e=>draft.change("end",e.target.value)} type="time"/></div></div><div className="field"><label>Location</label><input name="location" value={draft.fields.location??""} onChange={e=>draft.change("location",e.target.value)} required placeholder="Rooftop Bar"/></div><div className="field"><label>Owner</label><input name="owner" value={draft.fields.owner??""} onChange={e=>draft.change("owner",e.target.value)} required placeholder={formType==="ACTIVITY"?"Activities":"Management"}/></div><div className="field"><label>Expected attendance</label><input name="attendance" value={draft.fields.attendance??""} onChange={e=>draft.change("attendance",e.target.value)} type="number" min="0"/></div><div className="field"><label>Guest promise</label><textarea name="promise" value={draft.fields.promise??""} onChange={e=>draft.change("promise",e.target.value)} placeholder="Only enter a promise the house has accepted."/></div></>}
    {formType==="SPECIAL_DATE"&&<><div className="formgrid"><div className="field"><label>Special date kind</label><select name="specialDateKind" value={draft.fields.specialDateKind??"HOLIDAY"} onChange={e=>draft.change("specialDateKind",e.target.value)}>{specialKinds.map(x=><option key={x}>{x}</option>)}</select></div><div className="field"><label>Demand level</label><select name="demandLevel" value={draft.fields.demandLevel??"ELEVATED"} onChange={e=>draft.change("demandLevel",e.target.value)}>{demandLevels.map(x=><option key={x}>{x}</option>)}</select></div></div></>}
    {formType!=="ACTIVITY"&&<label style={{fontSize:9,display:"flex",gap:7,alignItems:"center",marginBottom:8}}><input name="guestFacing" checked={draft.fields.guestFacing==="true"} onChange={e=>draft.change("guestFacing",String(e.target.checked))} type="checkbox"/> Guest-facing object</label>}
    {["EVENT","SPECIAL_DATE"].includes(formType)&&<><label style={{fontSize:9,display:"flex",gap:7,alignItems:"center",marginBottom:8}}><input name="revenueManaged" checked={draft.fields.revenueManaged==="true"} onChange={e=>draft.change("revenueManaged",String(e.target.checked))} type="checkbox"/> Revenue-managed date/event</label><div className="field"><label>Revenue season</label><select name="revenueSeason" value={draft.fields.revenueSeason??"SPECIAL"} onChange={e=>draft.change("revenueSeason",e.target.value)}>{revenueSeasons.map(season=><option value={season} key={season}>{season.replaceAll("_"," ")}</option>)}</select></div></>}
    <button className="btn primary" type="submit" disabled={creating||sync?.status==="LOADING"||sync?.status==="RESTRICTED"}>{creating?"Saving draft…":`Create draft for ${dayName(formDate)}`}</button><p className="policy">Activities should come from a published Activity Standard. Events are bespoke and are planned for their specific date.</p></fieldset>{createError&&<p role="alert">{createError}</p>}{createSuccess&&<p role="status">{createSuccess}</p>}{draft.error&&<p role="alert">{draft.error}</p>}</form></section>
   <div className="tool-full planning-repeat" id="calendar-repeat" tabIndex={-1}><ActivityRecurrencePanel/></div>
   <div className="tool-full"><PlanningLinks label="Return to calendar" links={[["calendar-board","↑ Back to calendar"]]}/><details className="planning-note"><summary>Calendar lifecycle</summary><p>Draft → Published → Active → Completed. Cancelled entries remain in List. Activities follow a published standard. Events have a plan for their date.</p></details></div>
  </div>
 </div>;
}
