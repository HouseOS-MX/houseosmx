"use client";
import type {FrontDeskDailyBrief} from "@/domain/front-desk-daily-brief";
import {ActorSnapshot} from '@/components/ActorSnapshot';
import {useEffect,useState} from 'react';
import {useHouseRuntime} from '@/components/HouseRuntime';
import {composeDailyBrief,type DailyBriefOperationalView} from '@/domain/daily-brief-operational-view';
import type {PublishedDailyHouseBrief} from '@/server/published-daily-house-brief';
import styles from './DailyBriefNarrative.module.css';

const fmtDate=(date:string)=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(new Date(`${date}T12:00:00-06:00`));
const fmtPublished=(value:string)=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',hour:'numeric',minute:'2-digit'}).format(new Date(value));
function Section({title,children}:{title:string;children:React.ReactNode}){return <section className={styles.section}><h2 className={styles.sectionTitle}>{title}</h2><div className={styles.sectionBody}>{children}</div></section>;}
function BriefView({view}:{view:DailyBriefOperationalView}){return <div data-daily-brief-spoken>
 <div className={styles.intro}><p><strong>Good morning. Here is the day ahead.</strong></p><p>We should leave knowing where the pressure will appear, which opportunities matter, and what each required outcome needs from us.</p></div>
 {view.sections.map(section=><Section key={section.title} title={section.title}>{section.paragraphs.map((text,index)=><p key={index}>{text}</p>)}</Section>)}
 <Section title="What must be true by tonight"><ol>{view.successConditions.map((condition,index)=><li key={index}>{condition}</li>)}</ol>{!view.successConditions.length&&<p>The operating picture is incomplete. Confirm today's sources before agreeing success conditions.</p>}</Section>
 <Section title="Commitments"><p>These are the required outcomes with established owners and timing.</p>{view.commitments.map((item,index)=><p key={index}><strong>{item.outcome}</strong> — {item.owner} — {item.deadline}</p>)}{!view.commitments.length&&<p>No complete owner and deadline were established in this publication. Confirm them in the governing workflow; this Brief has assigned none.</p>}<p className={styles.finalQuestion}><strong>Anything that makes today's plan impossible?</strong></p><p>Raise it now with the owner and a recommendation. Keep later changes in the operating workflow so teams can act on today's reality.</p></Section>
 </div>;}

export function DailyBriefNarrative({mode='page',onClose,date:requestedDate,audience}:{mode?:'page'|'modal';onClose?:()=>void;date?:string;audience?:'front-desk'}){
 const {state}=useHouseRuntime(),date=requestedDate??state.operatingDate;
 const [brief,setBrief]=useState<PublishedDailyHouseBrief|FrontDeskDailyBrief|null>(null),[loaded,setLoaded]=useState(false),[error,setError]=useState<string|null>(null);
 const [canRepublish,setCanRepublish]=useState(false),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState<string|null>(null);
 useEffect(()=>{
  let active=true;setLoaded(false);setError(null);setFeedback(null);setCanRepublish(false);
  fetch(`/api/operations/daily-brief/published?date=${encodeURIComponent(date)}${audience?`&audience=${audience}`:""}`,{cache:'no-store'})
   .then(async response=>{const body=await response.json();if(!response.ok||body.ok!==true)throw new Error(body.error||'Daily Brief unavailable.');return body;})
   .then(body=>{if(active){setBrief(body.brief??null);setCanRepublish(body.canRepublish===true);}})
   .catch(reason=>{if(active){setBrief(null);setError(reason instanceof Error?reason.message:'Daily Brief unavailable.');}})
   .finally(()=>{if(active)setLoaded(true);});
  return()=>{active=false;};
 },[date,audience]);
 useEffect(()=>{if(mode!=="modal")return;const close=(event:KeyboardEvent)=>{if(event.key==="Escape")onClose?.()};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close)},[mode,onClose]);
 async function republish(){
  if(!brief||'audience' in brief||busy)return;setBusy(true);setError(null);setFeedback(null);
  try{
   const response=await fetch('/api/operations/daily-brief/published',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({date,expectedGeneratedAt:brief.generatedAt})});
   const body=await response.json();if(!response.ok||body.ok!==true||!body.brief)throw new Error(body.error||'Today’s Brief was not republished.');
   setBrief(body.brief);setFeedback(body.message);
  }catch(reason){setError(reason instanceof Error?reason.message:'Today’s Brief was not republished.');}finally{setBusy(false);}
 }
 const limited=brief&&'audience' in brief;
 const view=brief?(limited?brief.view:brief.operationalView??composeDailyBrief(brief)):null;
 const body=<article className={`${styles.sheet} ${mode==='modal'?styles.modalSheet:''}`}>
  <header className={styles.header}><div><div className={styles.eyebrow}>HOUSE OS · DAILY BRIEF · 07:00 OPERATING BOUNDARY</div><h1>{fmtDate(date)}</h1><div className={styles.meta}>Apapacho · one shared brief{brief?` · published ${fmtPublished(brief.generatedAt)}`:''}</div></div>{mode==='modal'&&<button type="button" className={styles.close} onClick={onClose} aria-label="Close Daily Brief">×</button>}</header>
  <div className={styles.content}>
   {canRepublish&&brief&&!limited&&<div className={styles.publication}><button type="button" onClick={()=>void republish()} disabled={busy}>{busy?'Regenerating today’s Brief…':'Regenerate and republish today’s Brief'}</button><p>Uses current sources and retains the previous edition. Operational records are not changed by publication.</p></div>}
   {feedback&&<p role="status" className={styles.feedback}>{feedback}</p>}{error&&<p role="alert" className={styles.feedback}>{error}</p>}
   {!loaded?<div className={styles.intro}><p>Opening the published Brief…</p></div>:!brief?<div className={styles.intro}><p><strong>{audience==="front-desk"?"No published Daily Brief is available for this operating date.":"Today’s 07:00 Brief has not been published yet."}</strong></p><p>The shared morning picture requires current canonical sources. Until it is published, use the live House Overview.</p></div>:view&&<>
    <BriefView view={view}/>
    <details className={styles.evidence}><summary>Brief record</summary><div><p>Shared Daily Brief for {brief.date}. Published at {fmtPublished(brief.generatedAt)} Mexico City; sources refreshed at {fmtPublished(brief.sourceSnapshotGeneratedAt)}.</p><p>{limited?"Read-only operational view of the retained publication. Refresh retrieves the same saved edition; management source records and publication history are excluded.":"Refresh retrieves this retained edition. Explicit republishing creates a new edition and keeps the previous publication below."}</p>{!('audience' in brief)&&brief.publicationHistory?.map((entry,index)=><details key={`${entry.revision}-${index}`}><summary>Previous edition · {fmtPublished(entry.brief.generatedAt)} · revision {entry.revision}</summary><p>Retained when <ActorSnapshot actor={entry.humanAttribution?.republishedBy} name={entry.republishedBy}/> republished at {fmtPublished(entry.republishedAt)}. Original source picture is preserved in the canonical Brief record.</p><BriefView view={entry.brief.operationalView??composeDailyBrief(entry.brief)}/></details>)}</div></details>
   </>}
  </div>
 </article>;
 return mode==='modal'?<div className={styles.backdrop} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose?.();}}>{body}</div>:<div className={styles.pageWrap}>{body}</div>;
}
