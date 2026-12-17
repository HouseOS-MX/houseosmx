"use client";
import {useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {FrontDeskAnnouncementEditor} from "@/components/FrontDeskAnnouncementEditor";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {messageResults} from "@/domain/directory-search";
import {goToPlanningSection} from "@/components/PlanningLinks";
import "@/components/directory-tools.css";
import type {MessageChannel} from "@/domain/tools";

export default function MessagesPage(){
  const {profile,user,verification}=useAccessSession();
  const {state,setMessageTemplateStatus}=useToolsRuntime();
  const [channel,setChannel]=useState<"ALL"|MessageChannel>("ALL");
  const [language,setLanguage]=useState<"ALL"|"EN"|"ES">("ALL");
  const [selected,setSelected]=useState(state.messageTemplates[0]?.id||"");
  const [copied,setCopied]=useState("");
  const [query,setQuery]=useState(""),[status,setStatus]=useState("ALL");
  const [copyError,setCopyError]=useState("");
  const {templates,current}=useMemo(()=>messageResults(state.messageTemplates,selected,{query,channel,language,status}),
    [state.messageTemplates,selected,query,channel,language,status]);
  const canEdit=verification==="AUTHENTICATED"&&profile&&hasPermission(profile,"HANDOVER_EDIT_OWN");
  const copy=async()=>{
    if(!current)return;
    try{
      await navigator.clipboard.writeText(current.body);
      setCopyError("");setCopied(current.id);window.setTimeout(()=>setCopied(""),1400);
    }catch{setCopyError(current.id)}
  };
  return <div className="page tools-page directory-tools">
    <PageHeader eyebrow="Messages" title="Message Library" right="Announcements and reusable templates"/><ToolsNav/>
    <div className="tool-grid">
      {canEdit&&<FrontDeskAnnouncementEditor key={user.id}/>}
      <section id="message-library" tabIndex={-1} className="card tool-main">
        <div className="cardhead"><h3>Templates</h3><span aria-live="polite">{templates.length} of {state.messageTemplates.length}</span></div>
        <div className="directory-filters">
          <label>Search templates<input type="search" placeholder="Title, trigger or text" value={query} onChange={e=>setQuery(e.target.value)}/></label>
          <label>Channel<select value={channel} onChange={e=>setChannel(e.target.value as typeof channel)}>
            <option value="ALL">All channels</option><option value="WHATSAPP">WhatsApp</option><option value="EMAIL">Email</option><option value="CLOUDBEDS">Cloudbeds</option>
          </select></label>
          <label>Language<select value={language} onChange={e=>setLanguage(e.target.value as typeof language)}>
            <option value="ALL">All languages</option><option value="EN">English</option><option value="ES">Spanish</option>
          </select></label>
          <label>Status<select value={status} onChange={e=>setStatus(e.target.value)}>
            <option value="ALL">All statuses</option><option value="PUBLISHED">Published</option><option value="DRAFT">Draft</option><option value="IN_REVIEW">In review</option><option value="ARCHIVED">Archived</option>
          </select></label>
          {(query||channel!=="ALL"||language!=="ALL"||status!=="ALL")&&<button className="btn" onClick={()=>{setQuery("");setChannel("ALL");setLanguage("ALL");setStatus("ALL")}}>Clear filters</button>}
        </div>
        {!templates.length&&<p role="status">{state.messageTemplates.length?"No matching templates. Clear filters to see all.":"No templates available."}</p>}
        <div className="message-list">{templates.map(m=><button key={m.id} aria-pressed={current?.id===m.id}
          className={current?.id===m.id?"message-row active":"message-row"}
          onClick={()=>{setSelected(m.id);if(window.matchMedia("(max-width: 1050px)").matches)requestAnimationFrame(()=>goToPlanningSection("message-preview"))}}>
          <div><b>{m.title}</b><p>{m.trigger}</p>
            <div className="tag-row"><span className="mini-tag">{m.channel}</span><span className="mini-tag">{m.language}</span><span className="mini-tag">{m.category}</span>{m.requiresApproval&&<span className="mini-tag orange">Approval required</span>}</div>
          </div><span className={"tool-status "+m.status.toLowerCase()}>{m.status.replaceAll("_"," ")}</span>
        </button>)}</div>
      </section>
      <section id="message-preview" tabIndex={-1} className="card tool-side sticky-tool">
        <div className="cardhead"><h3>Preview</h3><button className="btn back-to-list" onClick={()=>goToPlanningSection("message-library")}>Back to templates</button></div>
        {current?<><div className="message-preview"><span>{current.channel} · {current.language} · {current.status.replaceAll("_"," ")}</span>
          <h3>{current.title}</h3><p>{current.body}</p></div>
          <p><b>Audience</b> · {current.audience}</p><p><b>When to use</b> · {current.trigger}</p>
          {current.requiresApproval&&<p className="approval-note"><b>Get approval before sending.</b></p>}
          <div className="actions">
            <button className="btn primary" onClick={copy}>{copied===current.id?"Copied":"Copy message"}</button>
            {canEdit&&<button className="btn" onClick={()=>setMessageTemplateStatus(current.id,current.status==="PUBLISHED"?"DRAFT":"PUBLISHED")}>{current.status==="PUBLISHED"?"Return to draft":"Publish"}</button>}
          </div>
          {copyError===current.id&&<p role="alert">Couldn’t copy. Select the message text and copy it manually.</p>}
          <p className="policy">Copying or publishing a template does not send it. Use the channel shown above to send the message.</p>
        </>:<p>Select a template to preview it.</p>}
      </section>
      <details className="card tool-full directory-note"><summary>When to send a message</summary>
        <p>Check that the trigger applies and the audience is right. Use the approved wording for the channel. Get management approval for sensitive policies or compensation when required.</p>
        <p>Send through Cloudbeds, WhatsApp or email. Check delivery and follow up on replies in that channel. House announcements appear on Front Desk and House Overview.</p>
      </details>
    </div>
  </div>;
}
