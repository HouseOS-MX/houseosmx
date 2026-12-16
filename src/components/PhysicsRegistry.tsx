"use client";

import {useEffect, useRef, useState, type FormEvent} from "react";
import {
  activeEvidenceClassifications, physicsConfidenceLevels, physicsEvidenceRelations, physicsStatuses,
  type PhysicsEvidenceClassification, type PhysicsPropositionVersion, type PhysicsRegistryEntry,
} from "@/domain/house-physics";
import type {PhysicsEvidenceCandidate} from "@/domain/physics-evidence-candidate";
import {useStaffDraft} from "@/lib/use-staff-draft";
import {StaffFieldsForm} from "./StaffFieldsForm";
import styles from "@/app/operations/physics/physics.module.css";

const proposalFields = new Set(["key","domain","title","statement","intendedState","openQuestion"]);
const revisionFields = new Set(["statement","intendedState","openQuestion","status","confidence"]);
const evidenceFields = new Set(["relation","rationale"]);
type Authority = {canView:boolean; canPropose:boolean; canClassify:boolean; canGovern:boolean; canRetire:boolean};
type Registry = {data:PhysicsRegistryEntry[]; authority:Authority};
type Save = (body:Record<string,unknown>, message:string, onSaved?:()=>void)=>Promise<void>;
const relations = {SUPPORTS:"Supports", CONTRADICTS:"Contradicts", AMBIGUOUS:"Inconclusive", NOT_APPLICABLE:"Not applicable"};
const label = (value:string)=>value.charAt(0)+value.slice(1).toLowerCase().replaceAll("_"," ");
const displayTime = (value:string|null)=>value?new Date(value).toLocaleString("en-US",{
  timeZone:"America/Mexico_City", dateStyle:"medium", timeStyle:"short",
}):"Not recorded";
const endpoint = "/api/physics/registry";

async function request(path:string, options?:RequestInit) {
  const response = await fetch(path,{cache:"no-store", ...options});
  const body = await response.json();
  if (!response.ok || !body.ok) throw new Error(body.error || "Could not complete the request.");
  return body;
}

export function PhysicsRegistry(){
  const [registry,setRegistry] = useState<Registry|null>(null);
  const [selected,setSelected] = useState("");
  const [query,setQuery] = useState("");
  const [filter,setFilter] = useState("All");
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const feedback = useRef<HTMLParagraphElement>(null);
  const proposal = useRef<HTMLDivElement>(null);
  const proposalDraft = useStaffDraft("physics-proposal");
  const entries = registry?.data ?? [];
  const authority = registry?.authority;
  const awaiting = entries.filter(item=>item.versions.some(v=>v.governanceState==="DRAFT"));
  const questions = entries.filter(item=>item.current.status!=="RETIRED" && item.current.openQuestion);
  const visible = (filter==="Drafts" ? awaiting : filter==="Questions" ? questions : entries)
    .filter(({current:v})=>[v.title,v.propositionKey,v.statement,v.domain,v.openQuestion]
      .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const entry = visible.find(item=>item.propositionId===selected) ?? visible[0];

  async function load(saved=false) {
    setError("");
    setLoading(true);
    try {
      setRegistry(await request(endpoint));
    } catch (reason) {
      setRegistry(null);
      setError((saved?"Saved, but the list could not be refreshed. ":"")+
        (reason instanceof Error?reason.message:"Findings unavailable."));
    } finally { setLoading(false); }
  }
  useEffect(()=>{void load()},[]);
  useEffect(()=>{if(error || notice) feedback.current?.focus()},[error,notice,loading]);
  const save:Save = async(body,message,onSaved)=>{
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const result = await request(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
      onSaved?.();
      setQuery("");
      setFilter("All");
      setSelected(result.data?.propositionId || entry?.propositionId || "");
      setNotice(message);
      await load(true);
    } catch(reason) {
      setError(reason instanceof Error?reason.message:"Could not save this change.");
      setLoading(false);
    }
  };
  function propose(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget, data=new FormData(form);
    void save({action:"PROPOSE",propositionKey:data.get("key"),domain:data.get("domain"),title:data.get("title"),
      statement:data.get("statement"),intendedState:data.get("intendedState"),openQuestion:data.get("openQuestion"),
      sourceType:"HUMAN_PROPOSAL"},"Draft saved for owner review.",()=>{proposalDraft.clear();form.reset()});
  }
  return <div className={`page ${styles.page}`}>
    <div className="pagehead">
      <div><div className="eyebrow">House intelligence</div><h1>House Physics</h1>
        <p>What we’re learning about the house, the evidence behind it and what to check next.</p>
      </div>
      {authority?.canPropose && <button className={`btn primary ${entries.length?"":styles.jump}`} disabled={loading}
        onClick={()=>proposal.current?.querySelector("input")?.focus()}>New finding</button>}
    </div>
    {(error || notice) && <p tabIndex={-1} ref={feedback} role={error?"alert":"status"} className={error?styles.error:styles.notice}>
      {error || notice} {!registry && !loading && <button className="btn" onClick={()=>void load()}>Reload findings</button>}
    </p>}
    {loading && <p role="status">{registry?"Saving and refreshing findings…":"Loading findings…"}</p>}
    {authority && <fieldset className={styles.workspace} disabled={loading}>
      {entries.length>0 && <div className={styles.layout}>
        <aside className={styles.index} aria-label="Findings">
          <h2>Findings <span>{entries.length}</span></h2>
          <input type="search" aria-label="Search findings" placeholder="Search findings or areas" value={query} onChange={event=>setQuery(event.target.value)}/>
          <div className={styles.filters}>
            {["All","Drafts","Questions"].map(name=><button type="button" key={name} aria-pressed={name===filter} onClick={()=>setFilter(name)}>
              {name}{name==="Drafts"?" · "+awaiting.length:name==="Questions"?" · "+questions.length:""}
            </button>)}
          </div>
          <div className={styles.list}>
            {visible.map(({propositionId,current:v,versions})=><button type="button" key={propositionId}
              aria-pressed={entry?.propositionId===propositionId} onClick={()=>{setSelected(propositionId);setNotice("")}}>
              <span>{v.domain}</span><strong>{v.title}</strong>
              <small>{label(v.status)}{versions.some(item=>item.governanceState==="DRAFT")?" · Draft for review":""}</small>
            </button>)}
          </div>
        </aside>
        {entry?<Finding key={entry.propositionId} entry={entry} authority={authority} save={save}/>:
          <section className={styles.panel}><h2>No matching findings</h2><button className="btn" onClick={()=>{setQuery("");setFilter("All")}}>Show all findings</button></section>}
      </div>}
      <div className={!entries.length?styles.start:styles.new} ref={proposal}>
        {!entries.length && <section className={styles.guide}>
          <div className={styles.kicker}>No findings recorded yet</div>
          <h2>What pattern have you noticed?</h2>
          <p>Start with something the team has seen more than once. An owner reviews the draft before it’s published.</p>
          <div className={styles.example}>
            <div className={styles.kicker}>Example only · Front Desk</div>
            <h3>Room readiness on busy mornings</h3>
            <p>Rooms seem to be ready earlier when departures are recorded as guests leave.</p>
            <h4>Evidence to look for</h4>
            <p>Compare inspection times on mornings with similar numbers of departures. Look for exceptions too.</p>
            <h4>Open question</h4><p>Does the pattern hold when fewer cleaners are on shift?</p>
          </div>
          <p>Reviewers set confidence. An observed pattern alone can’t establish a cause.</p>
        </section>}
        {authority.canPropose && <StaffFieldsForm allowed={proposalFields} draft={proposalDraft} permitted className={styles.panel} onSubmit={propose}>
          <h2>New finding</h2>
          <p className={styles.note}>Save a draft first. You can link verified records after publication.</p>
          <div className={styles.formGrid}>
            <label className={styles.wide}>Title<input name="title" required/></label>
            <label>Area<input name="domain" placeholder="Front Desk" required/></label>
            <label>Unique reference<input name="key" placeholder="PHYS-FD-001" required/></label>
            <label className={styles.wide}>What have you observed?<textarea name="statement" required/></label>
            <label>Desired outcome (optional)<textarea name="intendedState"/></label>
            <label>Open question (optional)<textarea name="openQuestion"/></label>
          </div>
          <button className="btn primary">Create draft proposition</button>
        </StaffFieldsForm>}
      </div>
    </fieldset>}
  </div>;
}

function Finding({entry,authority,save}:{entry:PhysicsRegistryEntry;authority:Authority;save:Save}) {
  const {current,versions,propositionId,classifications} = entry;
  const pendingDraft = versions.find(v=>v.governanceState==="DRAFT");
  const retired = current.status==="RETIRED";
  const revision = useStaffDraft("physics-revision:"+propositionId+":"+current.version);
  const active = activeEvidenceClassifications(classifications);
  const activeIds = new Set(active.map(item=>item.id));
  const reviews = active.filter(item=>item.propositionVersion===current.version);
  const prior = new Map(reviews.map(item=>[item.evidenceId,item]));
  function revise(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    void save({action:"PROPOSE_VERSION",propositionId,title:current.title,domain:current.domain,statement:data.get("statement"),
      intendedState:data.get("intendedState"),openQuestion:data.get("openQuestion"),status:data.get("status"),
      confidence:data.get("confidence"),sourceType:"HUMAN_REVISION"},"Revision saved. The published version is still current.",revision.clear);
  }
  function publish(version:PhysicsPropositionVersion) {
    return authority.canGovern && !(version.status==="RETIRED" && version.sourceType==="LEARNING_CANDIDATE" && !authority.canRetire)
      ? <button className="btn primary" onClick={()=>void save({action:"PUBLISH",propositionId,version:version.version},
          "Version "+version.version+" published.")}>Publish version {version.version}</button>
      : <p>Awaiting owner review.</p>;
  }
  return <div className={styles.detail}>
    <section className={styles.panel}>
      <div className={styles.kicker}>{current.domain} · {label(current.governanceState)} · Version {current.version}</div>
      <h2>{current.title}</h2>
      <p className={styles.statement}>{current.statement}</p>
      <div className={styles.facts}>
        <div><h4>Status</h4>{label(current.status)}</div>
        <div><h4>Recorded confidence</h4>{label(current.confidence)}</div>
        <div><h4>Desired outcome</h4>{current.intendedState || "Not recorded"}</div>
        <div><h4>Open question</h4>{current.openQuestion || "None recorded"}</div>
      </div>
      {current.retiredReason && <p>Retired · {current.retiredReason}</p>}
      <p className={styles.note}>{current.propositionKey} · {current.createdByName} · {displayTime(current.createdAt)} CDMX</p>
      {pendingDraft && <div className={styles.draft}>
        <h3>Version {pendingDraft.version} for review</h3>
        {current.id!==pendingDraft.id && <>
          <p>Version {current.version} stays current until publication.</p>
          <VersionInfo version={pendingDraft}/>
        </>}
        {publish(pendingDraft)}
      </div>}
    </section>
    <section className={styles.panel}>
      <h3>Evidence for version {current.version}</h3>
      {reviews.length ? <>
        <div className={styles.totals}>{physicsEvidenceRelations.map(relation=><div key={relation}>
          <strong>{reviews.filter(item=>item.relation===relation).length}</strong>{relations[relation]}
        </div>)}</div>
        {reviews.map(item=><EvidenceRow key={item.id} item={item}/>)}
      </> : <p>{current.governanceState==="DRAFT"?"Evidence can be reviewed once this draft is published.":"No evidence has been reviewed for this version."}</p>}
      <p className={styles.note}>Reviews don’t change confidence automatically or prove cause and effect.</p>
      {authority.canClassify && current.governanceState==="PUBLISHED" &&
        <Candidates key={current.version} version={current} prior={prior} save={save}/>}
    </section>
    {authority.canPropose && !retired && !pendingDraft && current.governanceState==="PUBLISHED" &&
      <details className={styles.panel}>
        <summary>Propose a revision</summary>
        <StaffFieldsForm key={current.version} allowed={revisionFields} draft={revision} permitted onSubmit={revise}>
          <div className={styles.formGrid}>
            <label className={styles.wide}>Observation<textarea name="statement" defaultValue={current.statement} required/></label>
            <label>Desired outcome<textarea name="intendedState" defaultValue={current.intendedState || ""}/></label>
            <label>Open question<textarea name="openQuestion" defaultValue={current.openQuestion || ""}/></label>
            <label>Status<select name="status" defaultValue={current.status}>{physicsStatuses.filter(v=>v!=="RETIRED").map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
            <label>Confidence<select name="confidence" defaultValue={current.confidence}>{physicsConfidenceLevels.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
          </div>
          <button className="btn">Create draft version</button>
        </StaffFieldsForm>
      </details>}
    <details className={styles.panel}>
      <summary>History · {versions.length} {versions.length===1?"version":"versions"} · {classifications.length} evidence records</summary>
      <p className={styles.note}>Reference {propositionId} · Mexico City time</p>
      {[...versions].reverse().map(v=><article className={styles.row} key={v.id}>
        <h3>Version {v.version} · {label(v.governanceState)}</h3>
        <VersionInfo version={v}/>
      </article>)}
      {classifications.length>0 && <h3>All evidence reviews</h3>}
      {[...classifications].reverse().map(item=><EvidenceRow key={item.id} item={item} superseded={!activeIds.has(item.id)}/>)}
    </details>
    {authority.canRetire && current.governanceState==="PUBLISHED" && !retired && !pendingDraft &&
      <button className="btn" onClick={()=>{
        const reason=window.prompt("Why is this finding being retired?");
        if(reason) void save({action:"RETIRE",propositionId,reason},"Finding retired. Its history is preserved.");
      }}>Retire with reason</button>}
  </div>;
}

function VersionInfo({version:v}:{version:PhysicsPropositionVersion}) {
  return <>
    <p>{v.title} · {label(v.status)} · Confidence {label(v.confidence)}</p>
    <p>{v.statement}</p>
    {v.intendedState && <p>Desired outcome · {v.intendedState}</p>}
    {v.openQuestion && <p>Open question · {v.openQuestion}</p>}
    {v.retiredReason && <p>Retired · {v.retiredReason}</p>}
    <p className={styles.note}>{v.sourceType} {v.sourceRef} · Created by {v.createdByName} ({v.createdByRole}) · {displayTime(v.createdAt)}
      {v.publishedAt && <> · Published by {v.publishedByName} · {displayTime(v.publishedAt)}</>}</p>
  </>;
}

function EvidenceRow({item,superseded}:{item:PhysicsEvidenceClassification;superseded?:boolean}) {
  const observation = (item.value as {observation?:unknown}|null)?.observation;
  return <article className={styles.row}>
    <strong>{relations[item.relation]} · Version {item.propositionVersion}{superseded?" · Superseded":""}</strong>
    {typeof observation==="string" && <p>{observation}</p>}
    <p>{item.rationale}</p>
    <details className={styles.note}>
      <summary>Source and reviewer</summary>
      {item.evidenceId} · {item.sourceType} / {item.source} {item.sourceRef} · {item.sourceTruth.kind} · {item.freshness}
      <br/>Scheduled {displayTime(item.scheduledAt)} · Actual {displayTime(item.actualObservedAt)} · Classified {displayTime(item.classifiedAt)} by {item.classifiedByName}
      {item.interventionRef && <> · Intervention {item.interventionRef}</>}
    </details>
  </article>;
}

// Load operational records only when a reviewer asks for them. A failed lookup must not hide the finding.
function Candidates({version,prior,save}:{version:PhysicsPropositionVersion;prior:Map<string,PhysicsEvidenceClassification>;save:Save}) {
  const [records,setRecords]=useState<PhysicsEvidenceCandidate[]|null>(null);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [limit,setLimit]=useState(10);
  async function load() {
    setError("");
    try { setRecords((await request(endpoint+"?view=evidence-candidates")).data); }
    catch(reason){ setError(reason instanceof Error?reason.message:"Records unavailable."); }
  }
  const matches = records?.filter(r=>[r.domain,r.subject.type,r.subject.id,r.sourceRef,r.value.observation,r.value.requiredOutcome]
    .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <details className={styles.review} onToggle={event=>{if(event.currentTarget.open && !records)void load()}}>
    <summary>Review verified records</summary>
    {error?<p role="alert">{error} <button className="btn" onClick={()=>void load()}>Try again</button></p>:
      !matches?<p role="status">Loading verified records…</p>:<>
        <p>Reviewing a record leaves the original unchanged.</p>
        <input aria-label="Search verified records" type="search" placeholder="Search records" value={query} onChange={event=>{setQuery(event.target.value);setLimit(10)}}/>
        <p className={styles.note}>{matches.length} matching records</p>
        {matches.slice(0,limit).map(candidate=><CandidateRow key={candidate.evidenceId} candidate={candidate} version={version}
          prior={prior.get(candidate.evidenceId)} save={save}/>)}
        {matches.length>limit && <button className="btn" onClick={()=>setLimit(limit+10)}>Show more records</button>}
      </>}
  </details>;
}

function CandidateRow({candidate,version,prior,save}:{candidate:PhysicsEvidenceCandidate;version:PhysicsPropositionVersion;prior?:PhysicsEvidenceClassification;save:Save}) {
  const {value,evidenceId}=candidate;
  const recovery=useStaffDraft("physics-evidence:"+version.propositionId+":"+version.version+":"+evidenceId+":"+(prior?.id||"new"));
  function classify(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget,data=new FormData(form);
    void save({action:"CLASSIFY_CANDIDATE",propositionId:version.propositionId,version:version.version,evidenceId,
      relation:data.get("relation"),rationale:data.get("rationale"),supersedesClassificationId:prior?.id||null},
      "Evidence review saved.",()=>{recovery.clear();form.reset()});
  }
  return <article className={styles.row}>
    <strong>{candidate.domain} · {candidate.subject.type} {candidate.subject.id}</strong>
    <p>{String(value.observation||"Operational fact")}</p>
    <p>Required outcome · {String(value.requiredOutcome||"Not recorded")}</p>
    <p className={styles.note}>{candidate.verificationState} · {candidate.completeness} · {candidate.sourceRef}
      <br/>Observed {displayTime(candidate.observedAt)} · Verified {displayTime(candidate.actualObservedAt)} · Scheduled {displayTime(candidate.scheduledAt)}
      <br/>Standard {String((value.standard as {id?:string}|null)?.id||"source truth")} · {String(candidate.provenance.canonicalStore)}</p>
    <StaffFieldsForm draft={recovery} permitted allowed={evidenceFields} onSubmit={classify}>
      <div className={styles.formGrid}>
        <label>Interpretation<select name="relation" defaultValue={prior?.relation||"SUPPORTS"}>
          {physicsEvidenceRelations.map(v=><option key={v} value={v}>{relations[v]}</option>)}
        </select></label>
        <label>Why?<textarea name="rationale" required/></label>
      </div>
      {prior && <p>Previous review · {relations[prior.relation]}. Corrections keep the original in history.</p>}
      <button className="btn primary">{prior?"Correct classification":"Classify evidence"}</button>
    </StaffFieldsForm>
  </article>;
}
