"use client";

import {createPortal} from "react-dom";
import {FormEvent,useEffect,useMemo,useState} from "react";
import {usePathname} from "next/navigation";
import {guestMomentKey,type GuestMomentDecision,type GuestMomentFunction,type GuestMomentRecord,type GuestMomentWork} from "@/domain/guest-moments";
import {birthdayHorizonEnd,mergeBirthdayContinuity,mergeBirthdayPlanning} from "@/lib/guest-birthday-continuity";
import {useGuestMoments} from "@/lib/use-guest-moments";
import type {TaskInstance} from "@/domain/types";
import styles from "./GuestMomentsBridge.module.css";

type BirthdayGuest={reservationID:string;guestID:string|null;guestName:string;checkIn:string|null;checkOut:string|null;birthDate?:string|null;birthdayDate:string|null;birthdayInDays:number|null;birthdayToday?:boolean};
type BirthdayPlanning={reservationID:string;partySize:number|null;travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";companionCount:number|null;formalGroupBooking:boolean;source:"CLOUDBEDS_RESERVATION"};
type GuestIntelligence={ok:true;date:string;birthdayHorizonDays?:number;birthdayHorizonEnd?:string;guests?:BirthdayGuest[];upcomingBirthdays?:BirthdayGuest[];birthdayPlanning?:Record<string,BirthdayPlanning>};
type BriefGuestSnapshot={upcomingBirthdays?:BirthdayGuest[];birthdayPlanning?:Record<string,BirthdayPlanning>};
type View="FRONT_DESK"|"BAR";
type Host={node:HTMLElement;view:View};
type DialogState={kind:"OBSERVATION"|"DECISION";guest:BirthdayGuest;view:View}|null;
type SharedEnvelope={scope:string;revision:number;state:Record<string,unknown>|null;updatedAt:string|null;updatedBy:string|null};

const dateOnly=(value:string|null|undefined)=>value?.slice(0,10)||null;
const normalize=(value:string|null|undefined)=>value?.trim().toLowerCase()||"";
const sourceFunction=(view:View):GuestMomentFunction=>view==="FRONT_DESK"?"Front Desk":"Bar";
const nowIso=()=>new Date().toISOString();
const taskRole=(fn:GuestMomentFunction):TaskInstance["role"]=>fn==="Front Desk"?"RECEPTION":fn==="Bar"?"BARTENDER":fn==="Activities"?"VOLUNTEER":"MANAGER";
const taskId=(key:string,fn:GuestMomentFunction)=>`GM-${key.replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"").slice(-42)}-${fn.replace(/[^a-z0-9]+/gi,"-").toUpperCase()}`;
const shortTime=(value:string)=>{try{return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}).format(new Date(value));}catch{return value;}};

function cardForHeading(labels:string[]){
 const headings=Array.from(document.querySelectorAll<HTMLElement>("h2,h3"));
 for(const label of labels){const heading=headings.find(node=>normalize(node.textContent)===label);const card=heading?.closest<HTMLElement>(".card");if(card)return card;}
 return null;
}

function target(pathname:string){
 if(pathname==="/operations/overview"||pathname==="/operations/briefing")return null;
 const barRoot=document.querySelector<HTMLElement>(".bar-page");
 if(barRoot){const hero=barRoot.querySelector<HTMLElement>(".bar-hero");if(hero)return{anchor:hero,view:"BAR" as const};}
 const frontDeskRoot=document.querySelector<HTMLElement>(".fd-money311,.fd-turnover311,.fd-guest-care311");
 if(frontDeskRoot){const anchor=cardForHeading(["guests in house","returning guests","upcoming birthdays"])||frontDeskRoot.closest<HTMLElement>(".card")||frontDeskRoot;if(anchor)return{anchor,view:"FRONT_DESK" as const};}
 return null;
}

function partyLabel(planning:BirthdayPlanning|undefined){
 if(!planning||planning.travelParty==="UNKNOWN")return"Cloudbeds reservation party: unknown · human verification pending";
 if(planning.travelParty==="SOLO")return"According to Cloudbeds: SOLO reservation · human verification pending";
 const size=planning.partySize??(planning.companionCount===null?null:planning.companionCount+1);
 return `According to Cloudbeds: ${planning.travelParty} reservation${size?` · ${size} guests`:""} · human verification pending`;
}

function stayLabel(guest:BirthdayGuest,date:string){
 const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut);
 if(checkIn===date)return"Birthday tomorrow · arriving today";
 if(checkIn&&checkIn<date&&(!checkOut||checkOut>=date))return"Birthday tomorrow · already in house";
 return"Birthday tomorrow · active stay";
}

function ensureRecord(current:Record<string,GuestMomentRecord>,guest:BirthdayGuest,date:string):GuestMomentRecord{
 const key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName);
 return current[key]??{key,kind:"BIRTHDAY",reservationID:guest.reservationID,guestID:guest.guestID,guestName:guest.guestName,birthdayDate:guest.birthdayDate,operatingDate:date,createdAt:nowIso(),observations:[]};
}

function taskFor(key:string,guest:BirthdayGuest,decision:GuestMomentDecision,work:GuestMomentWork,date:string):TaskInstance{
 return{
  id:taskId(key,work.function),
  title:`${guest.guestName} birthday · ${work.outcome}`,
  role:taskRole(work.function),
  desiredOutcome:work.outcome,
  acceptanceCriteria:[`Matches the approved birthday recommendation: ${decision.recommendation}`,`Ready by ${decision.readyBy}`],
  evidencePolicy:"NONE",
  verificationPolicy:"FUNCTIONAL_LEAD",
  status:"OPEN",
  owner:work.owner||work.function,
  dueAt:decision.readyBy,
  source:"GUEST",
  sourceRef:key,
  scheduledDate:date,
  function:work.function,
 };
}

async function writeHouseTasks(tasks:TaskInstance[],actor:string){
 if(!tasks.length)return[] as string[];
 const merge=(envelope:SharedEnvelope)=>{
  const base=(envelope.state&&typeof envelope.state==="object"?envelope.state:{}) as Record<string,unknown>;
  const existing=Array.isArray(base.tasks)?base.tasks as TaskInstance[]:[];
  const next=[...existing];
  for(const task of tasks){const index=next.findIndex(row=>row.id===task.id);if(index>=0){const previous=next[index];next[index]={...task,status:previous.status,evidence:previous.evidence,verifier:previous.verifier,rejectionReason:previous.rejectionReason};}else next.unshift(task);}
  const auditTrail=Array.isArray(base.auditTrail)?base.auditTrail as Record<string,unknown>[]:[];
  const audit={id:`AU-${Date.now()}-gm`,time:new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}),type:"GUEST_MOMENT_WORK",actor,record:`Birthday plan generated ${tasks.length} function task${tasks.length===1?"":"s"}`,occurredAt:nowIso(),source:"HOUSE_OS"};
  return{...base,tasks:next,auditTrail:[audit,...auditTrail].slice(0,250)};
 };
 const initial=await fetch("/api/shared/house",{cache:"no-store"});
 if(!initial.ok)throw new Error("House work queue is unavailable.");
 let envelope=await initial.json() as SharedEnvelope;
 let response=await fetch("/api/shared/house",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:merge(envelope),expectedRevision:envelope.revision})});
 if(response.status===409){const conflict=await response.json() as {current?:SharedEnvelope};if(!conflict.current)throw new Error("House work changed on another device. Try again.");envelope=conflict.current;response=await fetch("/api/shared/house",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({state:merge(envelope),expectedRevision:envelope.revision})});}
 if(!response.ok)throw new Error("Could not create departmental birthday work.");
 return tasks.map(row=>row.id);
}

export function GuestMomentsBridge(){
 const pathname=usePathname();
 const [data,setData]=useState<GuestIntelligence|null>(null);
 const [host,setHost]=useState<Host|null>(null);
 const [dialog,setDialog]=useState<DialogState>(null);
 const [actor,setActor]=useState("House team");
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const {state:momentsState,commit:commitMoments,sync}=useGuestMoments();

 useEffect(()=>{let active=true;fetch("/api/auth/access",{cache:"no-store"}).then(r=>r.json()).then(body=>{if(active&&body?.ok)setActor(body.profile?.label||body.user?.name||body.user?.email||"House team")}).catch(()=>{});return()=>{active=false};},[]);
 useEffect(()=>{let active=true;const load=async()=>{
  try{
   const response=await fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"});
   const body=await response.json() as GuestIntelligence|{ok:false};
   if(!response.ok||!body.ok)throw new Error("guest-moments");
   const live=body as GuestIntelligence;
   let prior:BriefGuestSnapshot|null=null;
   try{const snapshotResponse=await fetch(`/api/operations/daily-brief?date=${encodeURIComponent(live.date)}`,{cache:"no-store"});if(snapshotResponse.ok){const snapshotBody=await snapshotResponse.json() as {ok?:boolean;snapshot?:{data?:{guests?:BriefGuestSnapshot|null}}};prior=snapshotBody.ok?snapshotBody.snapshot?.data?.guests??null:null;}}catch{}
   const mergedBirthdays=mergeBirthdayContinuity({liveBirthdays:live.upcomingBirthdays??[],liveGuests:live.guests??[],priorBirthdays:prior?.upcomingBirthdays??[],operatingDate:live.date,horizonEnd:live.birthdayHorizonEnd??birthdayHorizonEnd(live.date,live.birthdayHorizonDays)});
   const merged:GuestIntelligence={...live,upcomingBirthdays:mergedBirthdays,birthdayPlanning:mergeBirthdayPlanning({live:live.birthdayPlanning,prior:prior?.birthdayPlanning,birthdays:mergedBirthdays})};
   if(active)setData(merged);
  }catch{if(active)setData(null);}
 };void load();const timer=window.setInterval(()=>void load(),60000);return()=>{active=false;window.clearInterval(timer);};},[]);

 const moments=useMemo(()=>{
  if(!data)return[];
  return(data.upcomingBirthdays??[]).filter(guest=>{
   if(guest.birthdayInDays!==1)return false;
   const checkIn=dateOnly(guest.checkIn),checkOut=dateOnly(guest.checkOut),today=data.date;
   return Boolean(checkIn&&checkIn<=today&&(!checkOut||checkOut>=today));
  }).sort((a,b)=>a.guestName.localeCompare(b.guestName));
 },[data]);

 useEffect(()=>{
  let frame=0;
  const remove=()=>{document.querySelector<HTMLElement>("[data-guest-moments-host]")?.remove();setHost(null);};
  if(!moments.length){remove();return;}
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const destination=target(pathname);if(!destination){remove();return;}let node=document.querySelector<HTMLElement>("[data-guest-moments-host]");const currentView=node?.dataset.guestMomentsView as View|undefined;const correctPosition=node?.nextElementSibling===destination.anchor;if(node&&(!correctPosition||currentView!==destination.view)){node.remove();node=null;}if(!node){node=document.createElement("section");node.dataset.guestMomentsHost="true";node.dataset.guestMomentsView=destination.view;node.className=`card ${styles.host}`;destination.anchor.insertAdjacentElement("beforebegin",node);}setHost({node,view:destination.view});});};
  locate();const observer=new MutationObserver(locate);observer.observe(document.body,{childList:true,subtree:true});return()=>{cancelAnimationFrame(frame);observer.disconnect();document.querySelector<HTMLElement>("[data-guest-moments-host]")?.remove();setHost(null);};
 },[moments.length,pathname]);

 const saveObservation=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(!dialog||dialog.kind!=="OBSERVATION"||!data)return;const fd=new FormData(event.currentTarget);const note=String(fd.get("note")||"").trim();setBusy(true);setError("");
  try{const guest=dialog.guest,key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName);await commitMoments(current=>{const record=ensureRecord(current,guest,data.date);return{...current,[key]:{...record,observations:[...record.observations,{id:`GMO-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,sourceFunction:sourceFunction(dialog.view),actor,createdAt:nowIso(),actualContext:String(fd.get("actualContext")||"UNCLEAR") as "ALONE"|"WITH_GROUP"|"MEETING_PEOPLE"|"UNCLEAR",socialContext:String(fd.get("socialContext")||"UNCLEAR") as "PRIVATE"|"OPEN"|"SOCIAL"|"UNCLEAR",note}]}};});setNotice("Observation added to the shared Guest Moment.");setDialog(null);}catch(e){setError(e instanceof Error?e.message:"Could not save observation.");}finally{setBusy(false);}
 };

 const saveDecision=async(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(!dialog||dialog.kind!=="DECISION"||!data)return;const fd=new FormData(event.currentTarget),guest=dialog.guest,key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName);const readyBy=String(fd.get("readyBy")||"").trim();
  const work:GuestMomentWork[]=["Front Desk","Bar","Activities","Management"].flatMap(fn=>{const outcome=String(fd.get(`work:${fn}`)||"").trim();if(!outcome)return[];return[{function:fn as GuestMomentFunction,owner:String(fd.get(`owner:${fn}`)||fn).trim()||fn,outcome}];});
  const decision:GuestMomentDecision={fact:String(fd.get("fact")||"").trim(),recommendation:String(fd.get("recommendation")||"").trim(),plan:String(fd.get("plan")||"").trim(),owner:String(fd.get("owner")||actor).trim()||actor,readyBy,decidedAt:nowIso(),decidedBy:actor,work,generatedTaskIds:[]};
  setBusy(true);setError("");
  try{
   await commitMoments(current=>{const record=ensureRecord(current,guest,data.date);return{...current,[key]:{...record,decision}};});
   const generated=await writeHouseTasks(work.map(row=>taskFor(key,guest,decision,row,data.date)),actor);
   await commitMoments(current=>{const record=ensureRecord(current,guest,data.date);return{...current,[key]:{...record,decision:{...decision,generatedTaskIds:generated}}};});
   setNotice(generated.length?`Recommendation saved. ${generated.length} departmental work item${generated.length===1?" was":"s were"} created.`:"Recommendation saved. No departmental work was created because none was needed.");setDialog(null);
  }catch(e){setError(e instanceof Error?e.message:"Could not save the birthday recommendation.");}finally{setBusy(false);}
 };

 if(!host||!moments.length)return null;
 const panel=createPortal(<>
  <div className={styles.head}><div><div className={styles.eyebrow}>Guest awareness · today</div><h3>Guest Moments</h3></div><span className={styles.count}>{moments.length} TO NOTICE TODAY · {sync.status}</span></div>
  {notice&&<div className={styles.notice}>{notice}</div>}{error&&<div className={styles.error}>{error}</div>}
  <div className={styles.list}>{moments.map(guest=>{const key=guestMomentKey(guest.reservationID,guest.guestID,guest.guestName),planning=data?.birthdayPlanning?.[key],groupContext=planning?.travelParty==="PAIR"||planning?.travelParty==="GROUP",record=momentsState[key],observations=record?.observations??[],decision=record?.decision,functionName=sourceFunction(host.view),functionWork=decision?.work.find(row=>row.function===functionName);return <article className={styles.moment} key={key}>
   <div className={styles.momentHead}><div><b>{guest.guestName}</b><span>{stayLabel(guest,data?.date||"")}</span></div><span className={styles.badge}>BIRTHDAY</span></div>
   <p className={styles.source}>{partyLabel(planning)}</p>
   {host.view==="FRONT_DESK"?<><p className={styles.guidance}>Welcome normally. Verify the real context: actually alone, with people, meeting friends here, already connecting with guests, private, open, or immediately social.</p>{groupContext&&<p className={styles.guidance}>If appropriate, discreetly speak with one person who knows the guest. Learn what they would actually enjoy before involving the rest of the group.</p>}<p className={styles.rule}>Do not promise anything. If a personalized poster may fit, get a natural photo only with the guest&apos;s knowledge and permission.</p></>:<><p className={styles.guidance}>Birthday preparation is in progress. If you naturally interact, notice what they enjoy, who they are with, whether they seem comfortable with attention, and anything useful they mention.</p><p className={styles.rule}>Do not interview. Do not promise anything. Add only what you genuinely learned.</p></>}
   {observations.length>0&&<div className={styles.observations}><b>{observations.length} shared observation{observations.length===1?"":"s"}</b>{observations.slice(-3).map(row=><p key={row.id}><span>{row.sourceFunction} · {shortTime(row.createdAt)}</span>{row.note||`${row.actualContext.replaceAll("_"," ")} · ${row.socialContext}`}</p>)}</div>}
   {decision&&<div className={styles.decision}><b>Recommendation decided</b><p><strong>FACT:</strong> {decision.fact}</p><p><strong>RECOMMENDATION:</strong> {decision.recommendation}</p><p><strong>PLAN:</strong> {decision.plan}</p><small>OWNER · {decision.owner} · READY BY · {decision.readyBy}</small>{functionWork&&<p className={styles.functionWork}><strong>Your work:</strong> {functionWork.outcome} · {functionWork.owner}</p>}</div>}
   <div className={styles.actions}><button className="btn" type="button" onClick={()=>{setNotice("");setError("");setDialog({kind:"OBSERVATION",guest,view:host.view});}}>Add observation</button>{host.view==="FRONT_DESK"&&<button className="btn primary" type="button" onClick={()=>{setNotice("");setError("");setDialog({kind:"DECISION",guest,view:host.view});}}>{decision?"Review recommendation":"Prepare recommendation"}</button>}</div>
  </article>;})}</div>
  <div className={styles.footer}><span>Observe → understand → decide → create only the work the guest actually needs</span><a href="/operations/briefing">Open Daily Brief →</a></div>
 </>,host.node);

 const modal=dialog?createPortal(<div className={styles.backdrop} onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)setDialog(null)}}><section className={styles.modal} role="dialog" aria-modal="true"><div className={styles.modalHead}><div><span>Guest Moment · {dialog.kind==="OBSERVATION"?sourceFunction(dialog.view):"evening decision"}</span><h2>{dialog.guest.guestName}</h2></div><button type="button" disabled={busy} onClick={()=>setDialog(null)}>×</button></div>{dialog.kind==="OBSERVATION"?<form onSubmit={saveObservation} className={styles.form}><p>Record what you actually learned. This is evidence for the team, not a personality label.</p><label>What did you verify?<select name="actualContext" defaultValue="UNCLEAR"><option value="UNCLEAR">Still unclear</option><option value="ALONE">Actually alone</option><option value="WITH_GROUP">With a group / companion</option><option value="MEETING_PEOPLE">Meeting or connecting with people here</option></select></label><label>Social context<select name="socialContext" defaultValue="UNCLEAR"><option value="UNCLEAR">Still unclear</option><option value="PRIVATE">Private / quiet</option><option value="OPEN">Open / engaged</option><option value="SOCIAL">Clearly social</option></select></label><label>What did you learn?<textarea name="note" rows={4} placeholder="Example: Arrived alone, joined two guests after check-in, said she loves mezcal and seems comfortable with a small social celebration."/></label><div className={styles.formActions}><button type="button" className="btn" onClick={()=>setDialog(null)}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>{busy?"Saving…":"Add observation"}</button></div></form>:<form onSubmit={saveDecision} className={styles.form}>{(()=>{const key=guestMomentKey(dialog.guest.reservationID,dialog.guest.guestID,dialog.guest.guestName),existing=momentsState[key]?.decision;return <><p>Decide only after we have enough context. The recommendation creates work; the birthday itself does not.</p><label>FACT<textarea name="fact" rows={3} required defaultValue={existing?.fact} placeholder="What did we actually observe or learn?"/></label><label>RECOMMENDATION<textarea name="recommendation" rows={3} required defaultValue={existing?.recommendation} placeholder="What kind of birthday would this guest actually enjoy?"/></label><label>PLAN<textarea name="plan" rows={3} required defaultValue={existing?.plan} placeholder="What are we doing?"/></label><div className={styles.two}><label>OWNER<input name="owner" required defaultValue={existing?.owner||actor}/></label><label>READY BY<input name="readyBy" required defaultValue={existing?.readyBy||"Tomorrow before the agreed celebration time"}/></label></div><div className={styles.workBlock}><b>Department work · leave blank if that function does not need work</b>{(["Front Desk","Bar","Activities","Management"] as GuestMomentFunction[]).map(fn=>{const current=existing?.work.find(row=>row.function===fn);return <div className={styles.workRow} key={fn}><label>{fn} · outcome<input name={`work:${fn}`} defaultValue={current?.outcome} placeholder={fn==="Front Desk"?"Poster designed and printed":fn==="Bar"?"Agreed birthday drink ready":fn==="Activities"?"Coordinate the guests she connected with":"Cake / final readiness verification"}/></label><label>Owner<input name={`owner:${fn}`} defaultValue={current?.owner||fn}/></label></div>})}</div><div className={styles.formActions}><button type="button" className="btn" onClick={()=>setDialog(null)}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>{busy?"Saving…":"Save recommendation + create work"}</button></div></>})()}</form>}</section></div>,document.body):null;
 return <>{panel}{modal}</>;
}
