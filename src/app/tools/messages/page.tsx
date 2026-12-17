"use client";
import {useMemo,useState} from "react";
import {PageHeader} from "@/components/Primitives";
import {ToolsNav} from "@/components/ToolsNav";
import {FrontDeskAnnouncementEditor} from "@/components/FrontDeskAnnouncementEditor";
import {useAccessSession} from "@/components/AccessGate";
import {hasPermission} from "@/config/access/permissions";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {MessageChannel} from "@/domain/tools";

export default function MessagesPage(){
  const {profile,user,verification}=useAccessSession();
  const {state,setMessageTemplateStatus}=useToolsRuntime();
  const [channel,setChannel]=useState<"ALL"|MessageChannel>("ALL");
  const [language,setLanguage]=useState<"ALL"|"EN"|"ES">("ALL");
  const [selected,setSelected]=useState(state.messageTemplates[0]?.id||"");
  const [copied,setCopied]=useState("");
  const templates=useMemo(()=>state.messageTemplates.filter(m=>(channel==="ALL"||m.channel===channel)&&(language==="ALL"||m.language===language)),[state.messageTemplates,channel,language]);
  const current=state.messageTemplates.find(m=>m.id===selected)||templates[0];
  const copy=async()=>{if(!current)return;await navigator.clipboard.writeText(current.body);setCopied(current.id);window.setTimeout(()=>setCopied(""),1400)};
  return <div className="page tools-page"><PageHeader eyebrow="Tools / 09 · communications" title="Message Library" right={<>approved language → correct trigger → logged communication<br/>WhatsApp / email sending connects here later</>}/><ToolsNav/>
    <div className="tool-grid">
      {verification==='AUTHENTICATED'&&profile&&hasPermission(profile,'HANDOVER_EDIT_OWN')&&<FrontDeskAnnouncementEditor key={user.id}/>}
      <section className="card tool-main"><div className="tool-toolbar"><div className="tool-toolbar-left"><select value={channel} onChange={e=>setChannel(e.target.value as typeof channel)}><option>ALL</option><option>WHATSAPP</option><option>EMAIL</option><option>CLOUDBEDS</option></select><select value={language} onChange={e=>setLanguage(e.target.value as typeof language)}><option>ALL</option><option>EN</option><option>ES</option></select></div><span className="tool-status published">{templates.length} templates</span></div><div className="message-list">{templates.map(m=><button key={m.id} className={`message-row ${current?.id===m.id?"active":""}`} onClick={()=>setSelected(m.id)}><div><b>{m.title}</b><p>{m.trigger}</p><div className="tag-row"><span className="mini-tag">{m.channel}</span><span className="mini-tag">{m.language}</span><span className="mini-tag">{m.category}</span>{m.requiresApproval&&<span className="mini-tag orange">approval</span>}</div></div><span className={`tool-status ${m.status.toLowerCase()}`}>{m.status}</span></button>)}</div></section>
      <section className="card tool-side sticky-tool">{current?<><div className="cardhead"><h3>Preview</h3><span>{current.audience}</span></div><div className="message-preview"><span>{current.channel} · {current.language}</span><h3>{current.title}</h3><p>{current.body}</p></div><div className="builder-section"><h4>Trigger</h4><p className="policy">{current.trigger}</p></div><div className="actions"><button className="btn primary" onClick={copy}>{copied===current.id?"Copied":"Copy message"}</button><button className="btn" onClick={()=>setMessageTemplateStatus(current.id,current.status==="PUBLISHED"?"DRAFT":"PUBLISHED")}>{current.status==="PUBLISHED"?"Return to draft":"Publish"}</button></div><p className="policy" style={{marginTop:10}}>Direct WhatsApp and email delivery is intentionally not simulated here. This library is the canonical source that the future Communications Engine will send through approved integrations.</p></>:<div className="empty-state">No template selected.</div>}</section>
      <section className="card tool-full"><div className="cardhead"><h3>Communication governance</h3><span>intake-derived operating rule</span></div><div className="consequence-grid"><div className="consequence"><span>01 · trigger</span><b>Use the message because a known operating condition occurred.</b></div><div className="consequence"><span>02 · audience</span><b>Guest, staff, department lead or management.</b></div><div className="consequence"><span>03 · channel</span><b>Cloudbeds, WhatsApp or email.</b></div><div className="consequence"><span>04 · approval</span><b>Compensation / policy-sensitive messages can require management.</b></div><div className="consequence"><span>05 · delivery</span><b>Future integration records sent / delivered / read.</b></div><div className="consequence"><span>06 · response</span><b>Replies create action instead of disappearing into chat.</b></div></div></section>
    </div>
  </div>;
}
