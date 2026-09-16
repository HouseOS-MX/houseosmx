"use client";
import {useEffect,useMemo,useState} from "react";
import {Wave2EventControlsBridge} from '@/components/Wave2EventControlsBridge';
import {EventExecutionPlan} from '@/components/EventExecutionPlan';
import {executionPlanError} from '@/domain/event-execution-plan';
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {ActivityStandardDefinition,EventPerformance,EventPlan,StandardTemplateDefinition,ToolStatus} from "@/domain/tools";

const statusClass=(s:ToolStatus)=>s.toLowerCase();
const lines=(value:string)=>value.split("\n").map(x=>x.trim()).filter(Boolean);
const nullableNumber=(value:string)=>value.trim()===""?undefined:Number(value);
const activityKey=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const cloneWork=(rows:ActivityStandardDefinition["departmentWork"])=>(rows||[]).map((row,index)=>({...row,id:row.id||`activity-work-${index}`,status:"OPEN" as const}));

export default function EventBuilder(){
 const {state,saveEventPlan,saveEventPlanConfirmed,setEventPlanStatus,generateMarketingForEvent,saveStandard,setStandardStatus,cloneStandardVersion,applyActivityStandardToEvent}=useToolsRuntime();
 const eventChoices=state.calendarEvents.filter(e=>e.type==="EVENT"||e.type==="ACTIVITY"||e.type==="SPECIAL_DATE");
 const [interactive,setInteractive]=useState(false);
 useEffect(()=>setInteractive(true),[]);
 const [eventId,setEventId]=useState(eventChoices[0]?.id||"");
 const event=eventChoices.find(e=>e.id===eventId),existing=state.eventPlans.find(p=>p.eventId===eventId);
 const empty=(id:string):EventPlan=>({id:`plan-${id||"new"}`,eventId:id,status:"DRAFT",intention:"",guestPromise:eventChoices.find(e=>e.id===id)?.promise||"",dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:"",performance:{}});
 const standardsForActivity=useMemo(()=>event?.type==="ACTIVITY"?state.standards.filter(row=>row.area==="Activities"&&row.activityDefinition?.activityKey===activityKey(event.title)).sort((a,b)=>b.version-a.version):[],[event,state.standards]);
 const workingStandard=standardsForActivity.find(row=>row.status==="DRAFT"||row.status==="IN_REVIEW")||null;
 const publishedStandard=standardsForActivity.find(row=>row.status==="PUBLISHED")||null;
 const effectiveStandard=workingStandard||publishedStandard;
 const [saveError,setSaveError]=useState(''),[saveNotice,setSaveNotice]=useState(''),[saving,setSaving]=useState(false);
 const [basePlan,setBasePlan]=useState<EventPlan|undefined>(existing);
 const [draft,setDraft]=useState<EventPlan>(existing||empty(eventId));
 const [basics,setBasics]=useState(()=>({title:event?.title||"",start:event?.start||"",end:event?.end||"",location:event?.location||"",owner:event?.owner||"",expectedAttendance:event?.expectedAttendance as number|undefined,capacity:existing?.performance?.capacity,ticketPrice:existing?.performance?.ticketPrice}));
 const isActivity=event?.type==="ACTIVITY";
 const standardEditable=Boolean(isActivity&&(!publishedStandard||workingStandard));
 const definition=effectiveStandard?.activityDefinition;

 useEffect(()=>{
  if(!event)return;
  const occurrence=state.eventPlans.find(plan=>plan.eventId===event.id);setBasePlan(occurrence);setSaveNotice('');setSaveError('');
  const standard=effectiveStandard?.activityDefinition;
  if(event.type==="ACTIVITY"&&standard){
   const priorWork=occurrence?.departmentWork||[];
   const departmentWork=cloneWork(standard.departmentWork).map(row=>{const previous=priorWork.find(item=>item.department===row.department&&item.task===row.task);return previous?{...row,id:previous.id,status:previous.status}:row;});
   setDraft({id:occurrence?.id||`plan-${event.id}`,eventId:event.id,status:occurrence?.status||"DRAFT",intention:standard.intention,guestPromise:standard.guestPromise,dependencies:[...standard.dependencies],contingencies:[...standard.contingencies],contentCapture:[...standard.contentCapture],closeConditions:[...standard.closeConditions],notes:standard.notes,departmentWork,performance:{capacity:standard.capacity,ticketPrice:standard.ticketPrice,...(occurrence?.performance||{})},activityStandardId:effectiveStandard?.status==="PUBLISHED"?effectiveStandard.id:occurrence?.activityStandardId,activityStandardVersion:effectiveStandard?.status==="PUBLISHED"?effectiveStandard.version:occurrence?.activityStandardVersion});
   setBasics({title:standard.title,start:standard.start,end:standard.end,location:standard.location,owner:standard.owner,expectedAttendance:standard.expectedAttendance,capacity:standard.capacity,ticketPrice:standard.ticketPrice});
  }else{
   setDraft(occurrence||empty(event.id));
   setBasics({title:event.title,start:event.start,end:event.end,location:event.location,owner:event.owner,expectedAttendance:event.expectedAttendance,capacity:occurrence?.performance?.capacity,ticketPrice:occurrence?.performance?.ticketPrice});
  }
 // Loading is intentionally tied to selection/standard identity, not every occurrence save.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[eventId,effectiveStandard?.id]);

 useEffect(()=>{if(!eventId&&eventChoices.length)setEventId(current=>current||eventChoices[0].id)},[eventId,eventChoices]);
 const load=(id:string)=>setEventId(id);
 const saveOccurrence=async(next=draft,publishOccurrence=false)=>{if(saving)return false;setSaving(true);setSaveError('');setSaveNotice('');try{const error=executionPlanError(next);if(error)throw new Error(error);await saveEventPlanConfirmed(next,basePlan,publishOccurrence);setBasePlan(next);setDraft(next);setSaveNotice('Event plan saved to shared state. Find it again in Event Command.');return true;}catch(error){setSaveError(error instanceof Error?error.message:'Save failed. Nothing is confirmed saved.');return false;}finally{setSaving(false)}};
 const publishEventPlan=async()=>{const next={...draft,status:"PUBLISHED" as const};if(await saveOccurrence(next,true))generateMarketingForEvent(next.eventId)};
 const setPerformance=(key:keyof EventPerformance,value:string)=>setDraft(current=>({...current,performance:{...(current.performance||{}),[key]:key==="notes"?value:nullableNumber(value),recordedAt:new Date().toISOString()}}));
 const performance=draft.performance||{};
 const net=performance.eventRevenue!==undefined&&performance.commissionAmount!==undefined?performance.eventRevenue-performance.commissionAmount:undefined;
 const participation=performance.participants!==undefined&&performance.guestsInHouse!==undefined&&performance.guestsInHouse>0?100*performance.participants/performance.guestsInHouse:undefined;
 const fill=performance.participants!==undefined&&performance.capacity!==undefined&&performance.capacity>0?100*performance.participants/performance.capacity:undefined;
 const makeDefinition=():ActivityStandardDefinition=>({activityKey:activityKey(basics.title||event?.title||"activity"),title:basics.title||event?.title||"Activity",start:basics.start||"TBD",end:basics.end||"TBD",location:basics.location||event?.location||"",owner:basics.owner||event?.owner||"Activities",expectedAttendance:basics.expectedAttendance,capacity:basics.capacity,ticketPrice:basics.ticketPrice,intention:draft.intention,guestPromise:draft.guestPromise,dependencies:[...draft.dependencies],contingencies:[...draft.contingencies],contentCapture:[...draft.contentCapture],closeConditions:[...draft.closeConditions],departmentWork:(draft.departmentWork||[]).map(row=>({...row,status:"OPEN"})),notes:draft.notes});
 const createActivityStandard=()=>{
  if(!event||event.type!=="ACTIVITY")return;
  const nextVersion=Math.max(0,...standardsForActivity.map(row=>row.version))+1;
  const standard:StandardTemplateDefinition={id:`std-activity-${activityKey(event.title)}-${Date.now()}`,title:`${basics.title||event.title} Activity Standard`,area:"Activities",version:nextVersion,status:"DRAFT",owner:basics.owner||event.owner||"Activities",intent:draft.intention,criteria:[],evidence:"Occurrence execution + verification + activity results",verifier:"Management",frequency:"Every occurrence",failureResponse:"Do not vary the occurrence silently. Revise and publish a new Activity Standard before changing the operating definition.",changeNote:nextVersion===1?"Initial standardized activity definition":"Revised standardized activity definition",activityDefinition:makeDefinition()};
  saveStandard(standard);
 };
 const saveActivityStandard=()=>{if(!workingStandard)return;saveStandard({...workingStandard,title:`${basics.title||event?.title||"Activity"} Activity Standard`,owner:basics.owner||workingStandard.owner,intent:draft.intention,activityDefinition:makeDefinition()})};
 const publishActivityStandard=()=>{if(!workingStandard)return;saveActivityStandard();setStandardStatus(workingStandard.id,"PUBLISHED")};
 const applyPublishedStandard=()=>{if(!event||event.type!=="ACTIVITY"||!publishedStandard)return;applyActivityStandardToEvent(event.id,publishedStandard.id);generateMarketingForEvent(event.id)};
 const performanceFields:[keyof EventPerformance,string][]=[["spotsSold","Spots / tickets sold"],["participants","Actual participants"],["guestsInHouse","Guests in house"],["capacity","Capacity"],["ticketPrice","Price / person · MXN"],["eventRevenue","Gross revenue · MXN"],["commissionAmount","Commission · MXN"]];
 const consequenceRows=[["Schedule","Coverage and named ownership."],["Event Command","Published responsibilities, readiness and contingencies."],["Bar","Stock, payment, service and close requirements."],["Cleaning","Guest-load preparation and recovery work."],["Night","Night coverage and quiet-hours consequences."],["Marketing","Promotion, capture and promise approval."],["Finance","Revenue, commission and commercial result."],["Reports","Participation, capacity, revenue and learning record."]];
 const structuralLocked=Boolean(isActivity&&publishedStandard&&!workingStandard);
 return <div className="page tools-page"><PageHeader eyebrow="Tools / 03" title="Activity + Event Builder" right={<>same operating depth · different change authority<br/>activity = standardized · event = bespoke</>}/><ToolsNav/>
  {saveError&&<p role="alert">{saveError}</p>}{saveNotice&&<p role="status">{saveNotice}</p>}
  <div className="tool-grid">
   <section className="card tool-main"><div className="tool-toolbar"><div className="tool-toolbar-left"><select disabled={!interactive} aria-label="Event occurrence" value={eventId} onChange={e=>load(e.target.value)}>{eventChoices.map(e=><option key={e.id} value={e.id}>{e.date} · {e.title} · {e.type.replaceAll("_"," ")}</option>)}</select>{event&&<span className={`tool-status ${statusClass(draft.status)}`}>{draft.status.replaceAll("_"," ")}</span>}</div><div className="tool-toolbar-right">
    {event?.type==="EVENT"&&<><button className="btn" disabled={saving} onClick={()=>void saveOccurrence()}>Save draft</button><button className="btn" disabled={saving} onClick={()=>void saveOccurrence({...draft,status:"IN_REVIEW"})}>Send to review</button><button className="btn primary" disabled={saving} onClick={()=>void publishEventPlan()}>Publish event plan</button></>}
    {event?.type==="ACTIVITY"&&!effectiveStandard&&<button className="btn primary" onClick={createActivityStandard}>Create activity standard</button>}
    {event?.type==="ACTIVITY"&&workingStandard&&<><button className="btn" onClick={saveActivityStandard}>Save standard draft</button>{workingStandard.status==="DRAFT"&&<button className="btn" onClick={()=>{saveActivityStandard();setStandardStatus(workingStandard.id,"IN_REVIEW")}}>Send standard to review</button>}<button className="btn primary" onClick={publishActivityStandard}>Publish standard v{workingStandard.version}</button></>}
    {event?.type==="ACTIVITY"&&publishedStandard&&!workingStandard&&<><button className="btn primary" onClick={applyPublishedStandard}>Apply standard v{publishedStandard.version}</button><button className="btn" onClick={()=>cloneStandardVersion(publishedStandard.id)}>Create v{publishedStandard.version+1} revision</button></>}
    {event?.type==="SPECIAL_DATE"&&<><button className="btn" disabled={saving} onClick={()=>void saveOccurrence()}>Save plan</button><button className="btn primary" onClick={publishEventPlan}>Publish plan</button></>}
   </div></div>
    {event?<><div className="builder-section"><h4>{event.type==="ACTIVITY"?"Activity operating model":"Event object"}</h4>{event.type==="ACTIVITY"?<><div className="rule"><strong>{publishedStandard&&!workingStandard?`STANDARD-CONTROLLED · ${publishedStandard.title} v${publishedStandard.version}`:workingStandard?`STANDARD REVISION · v${workingStandard.version} ${workingStandard.status.replaceAll("_"," ")}`:"NO ACTIVITY STANDARD YET"}</strong><br/><br/>{publishedStandard&&!workingStandard?"This occurrence uses the published Activity Standard. Structural fields are locked; occurrence results remain editable. To change how the activity operates, create a new standard version.":"Define the activity once: owner, time/location, capacity, promise, preflight, departmental work, close conditions and measurement. Publish it before treating future occurrences as standardized."}</div><div className="formgrid" style={{marginTop:10}}><label><span className="eyebrow">Activity title</span><input disabled={structuralLocked} value={basics.title} onChange={e=>setBasics({...basics,title:e.target.value})}/></label><label><span className="eyebrow">Owner</span><input disabled={structuralLocked} value={basics.owner} onChange={e=>setBasics({...basics,owner:e.target.value})}/></label><label><span className="eyebrow">Start</span><input disabled={structuralLocked} type="time" value={basics.start==="TBD"?"":basics.start} onChange={e=>setBasics({...basics,start:e.target.value})}/></label><label><span className="eyebrow">End</span><input disabled={structuralLocked} type="time" value={basics.end==="TBD"?"":basics.end} onChange={e=>setBasics({...basics,end:e.target.value})}/></label><label><span className="eyebrow">Location</span><input disabled={structuralLocked} value={basics.location} onChange={e=>setBasics({...basics,location:e.target.value})}/></label><label><span className="eyebrow">Expected attendance</span><input disabled={structuralLocked} type="number" min="0" value={basics.expectedAttendance??""} onChange={e=>setBasics({...basics,expectedAttendance:nullableNumber(e.target.value)})}/></label><label><span className="eyebrow">Capacity</span><input disabled={structuralLocked} type="number" min="0" value={basics.capacity??""} onChange={e=>setBasics({...basics,capacity:nullableNumber(e.target.value)})}/></label><label><span className="eyebrow">Price / person · MXN</span><input disabled={structuralLocked} type="number" min="0" value={basics.ticketPrice??""} onChange={e=>setBasics({...basics,ticketPrice:nullableNumber(e.target.value)})}/></label></div></>:<div className="consequence-grid"><div className="consequence"><span>{event.type.replaceAll("_"," ")}</span><b>{event.title}</b></div><div className="consequence"><span>When</span><b>{event.date} · {event.start}–{event.end}</b></div><div className="consequence"><span>Where / owner</span><b>{event.location} · {event.owner}</b></div></div>}</div>
    <div className="builder-section"><h4>Intention</h4><textarea readOnly={structuralLocked} value={draft.intention} onChange={e=>setDraft({...draft,intention:e.target.value})} placeholder="Why are we doing this?"/></div>
    <div className="builder-section"><h4>Guest promise</h4><textarea readOnly={structuralLocked} value={draft.guestPromise} onChange={e=>setDraft({...draft,guestPromise:e.target.value})} placeholder="What experience are we promising?"/></div>
    <div className="builder-section"><h4>Dependencies / readiness / preflight · one per line</h4><textarea readOnly={structuralLocked} value={draft.dependencies.join("\n")} onChange={e=>setDraft({...draft,dependencies:lines(e.target.value)})}/></div>
    <div className="builder-section"><h4>Contingencies · one per line</h4><textarea readOnly={structuralLocked} value={draft.contingencies.join("\n")} onChange={e=>setDraft({...draft,contingencies:lines(e.target.value)})}/></div>
    <div className="builder-section"><h4>Content / marketing capture · one per line</h4><textarea readOnly={structuralLocked} value={draft.contentCapture.join("\n")} onChange={e=>setDraft({...draft,contentCapture:lines(e.target.value)})}/></div>
    <div className="builder-section"><h4>Return to baseline / close conditions</h4><textarea readOnly={structuralLocked} value={draft.closeConditions.join("\n")} onChange={e=>setDraft({...draft,closeConditions:lines(e.target.value)})}/></div>
    {!isActivity&&<EventExecutionPlan plan={draft} onChange={setDraft}/>}
    <div className="builder-section"><h4>Departmental responsibilities</h4><p className="policy">Both Activities and Events use the same departmental work, staffing, readiness and verification layer below. {structuralLocked?"For standardized Activities, definitions come from the published Activity Standard; only execution status changes per occurrence.":"Define the required departmental outcomes in the execution section below."}</p>{(draft.departmentWork||[]).length>0&&<div className="rows">{(draft.departmentWork||[]).map(row=><div className="row" key={row.id}><div><b>{row.department} · T-{row.daysBefore??0}</b><p>{row.task}{row.owner?` · owner ${row.owner}`:""}</p></div><span className="mini-tag">{row.status}</span></div>)}</div>}</div>
    <div className="builder-section"><h4>Occurrence results / performance</h4><p className="policy">This changes every occurrence for both Activities and Events. Missing data stays missing; House OS does not infer attendance or sales.</p><div className="formgrid">{performanceFields.map(([key,label])=><label key={key}><span className="eyebrow">{label}</span><input type="number" min="0" value={(performance[key] as number|undefined)??""} onChange={e=>setPerformance(key,e.target.value)}/></label>)}</div><p>Net after commission: {net===undefined?"Unavailable":new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"}).format(net)} · Participation: {participation===undefined?"Unavailable":`${participation.toFixed(1)}%`} · Capacity fill: {fill===undefined?"Unavailable":`${fill.toFixed(1)}%`}</p><div className="field"><label>Result notes</label><textarea value={performance.notes??""} onChange={e=>setPerformance("notes",e.target.value)} placeholder="What happened? What should we learn?"/></div><button className="btn" disabled={saving} onClick={()=>void saveOccurrence()}>Save occurrence results</button></div>
    <div className="builder-section"><h4>Notes / learning hypothesis</h4><textarea readOnly={structuralLocked} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})}/></div></>:<p className="policy">Create an Event, Activity or Special Date in House Calendar first.</p>}
   </section>
   <section className="card tool-side"><div className="cardhead"><h3>Operating consequences</h3><span>same depth</span></div><div className="rows">{consequenceRows.map(([name,note])=><div className="row" key={name}><div><b>{name}</b><p>{note}</p></div><span className="mini-tag green">linked</span></div>)}</div><div className="rule" style={{marginTop:12}}><strong>THE DIFFERENCE IS CHANGE AUTHORITY.</strong><br/><br/><b>Activity</b> → Standard → Occurrence → Execute → Results.<br/><br/><b>Event</b> → Bespoke Plan → Execute → Results.</div></section>
   <section className="card tool-full"><div className="cardhead"><h3>Execution + learning</h3><span>EVIDENCE → RESULT</span></div><div className="rule"><strong>ACTIVITIES AND EVENTS ARE BOTH OPERATIONS.</strong><br/><br/>Both receive owner, time/location, capacity, departmental responsibilities, readiness/preflight, staffing, marketing, Bar/Cleaning/Night/Finance consequences, verification and full results. A standardized Activity can change only through a deliberately published new Activity Standard version. An Event remains specific to its date.</div></section>
  </div>
  {isActivity&&<Wave2EventControlsBridge selectedEventId={eventId}/>}
 </div>;
}
