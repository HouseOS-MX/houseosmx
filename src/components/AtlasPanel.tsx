"use client";

import {FormEvent,useEffect,useMemo,useRef,useState} from "react";
import {usePathname} from "next/navigation";

type Status={ok:boolean;enabled?:boolean;providerConfigured?:boolean;user?:{displayName:string;role:string};error?:string};
type Thread={id:string;title:string;updatedAt:string};
type Message={id:string;threadId:string;role:"user"|"assistant";content:string;createdAt:string};

function entityFromPath(pathname:string){const requirement=pathname.match(/\/operations\/requirements\/([^/]+)/);if(requirement)return{selectedEntityType:"REQUIREMENT",selectedEntityId:decodeURIComponent(requirement[1])};const room=pathname.match(/\/operations\/rooms\/([^/]+)/);if(room)return{selectedEntityType:"ROOM",selectedEntityId:decodeURIComponent(room[1])};return{};}

export function AtlasPanel(){
  const pathname=usePathname();
  const [status,setStatus]=useState<Status|null>(null),[open,setOpen]=useState(false),[threads,setThreads]=useState<Thread[]>([]),[threadId,setThreadId]=useState<string|undefined>(),[messages,setMessages]=useState<Message[]>([]),[draft,setDraft]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[apiKey,setApiKey]=useState(""),[setupBusy,setSetupBusy]=useState(false);
  const endRef=useRef<HTMLDivElement|null>(null);

  useEffect(()=>{let active=true;fetch("/api/atlas/status",{cache:"no-store"}).then(async response=>{if(!active)return;if(response.status===403){setStatus({ok:false});return}const body=await response.json().catch(()=>({ok:false}));if(active)setStatus(body)}).catch(()=>{if(active)setStatus({ok:false})});return()=>{active=false}},[]);
  useEffect(()=>{endRef.current?.scrollIntoView({behavior:"smooth"})},[messages,busy]);

  const context=useMemo(()=>({pathname,pageTitle:typeof document!=="undefined"?document.title:"House OS",...entityFromPath(pathname)}),[pathname]);

  async function loadThread(id:string){setError("");const response=await fetch(`/api/atlas?threadId=${encodeURIComponent(id)}`,{cache:"no-store"});const body=await response.json().catch(()=>null);if(!response.ok||!body?.ok){setError(body?.error||"Could not load Atlas conversation.");return}setThreadId(id);setMessages(body.messages||[]);}
  async function openAtlas(){setOpen(true);setError("");try{const response=await fetch("/api/atlas",{cache:"no-store"}),body=await response.json();if(!response.ok||!body.ok){setError(body.error||"Atlas unavailable.");return}setThreads(body.threads||[]);if(typeof body.providerConfigured==="boolean")setStatus(current=>current?{...current,providerConfigured:body.providerConfigured}:current);if(!threadId&&body.threads?.[0])await loadThread(body.threads[0].id);}catch{setError("Atlas unavailable.")}}
  function newChat(){setThreadId(undefined);setMessages([]);setError("");setDraft("");}
  async function connect(e:FormEvent){e.preventDefault();if(!apiKey.trim())return;setSetupBusy(true);setError("");try{const response=await fetch("/api/atlas/setup",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({apiKey})}),body=await response.json().catch(()=>null);if(!response.ok||!body?.ok)throw new Error(body?.error||"Could not connect OpenAI.");setApiKey("");setStatus(current=>current?{...current,providerConfigured:true}:current);}catch(err){setError(err instanceof Error?err.message:"Could not connect OpenAI.")}finally{setSetupBusy(false)}}
  async function send(e:FormEvent){e.preventDefault();const content=draft.trim();if(!content||busy)return;setBusy(true);setError("");setDraft("");const optimistic:Message={id:`local-${Date.now()}`,threadId:threadId||"pending",role:"user",content,createdAt:new Date().toISOString()};setMessages(current=>[...current,optimistic]);try{const response=await fetch("/api/atlas",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({threadId,message:content,context})}),body=await response.json().catch(()=>null);if(!response.ok||!body?.ok)throw new Error(body?.error||"Atlas could not answer.");const nextId=body.threadId as string;setThreadId(nextId);setMessages(current=>[...current,{...body.message,threadId:nextId}]);setThreads(current=>{const existing=current.find(row=>row.id===nextId);return existing?[{...existing,updatedAt:new Date().toISOString()},...current.filter(row=>row.id!==nextId)]:[{id:nextId,title:content.replace(/\s+/g," ").slice(0,72),updatedAt:new Date().toISOString()},...current]});}catch(err){setMessages(current=>current.filter(row=>row.id!==optimistic.id));setDraft(content);setError(err instanceof Error?err.message:"Atlas could not answer.")}finally{setBusy(false)}}

  if(!status?.ok||!status.enabled)return null;

  return <>
    <button className={`atlas-launch${open?" atlas-launch-open":""}`} onClick={()=>open?setOpen(false):void openAtlas()} aria-label="Open private Atlas"><span className="atlas-orbit"/>ATLAS<small>PRIVATE</small></button>
    {open&&<aside className="atlas-panel" aria-label="Atlas private owner intelligence">
      <header className="atlas-head"><div><span>PRIVATE OWNER INTELLIGENCE</span><h2>Atlas</h2><p>Conversation with House OS truth.</p></div><div className="atlas-head-actions"><button onClick={newChat}>New</button><button onClick={()=>setOpen(false)}>×</button></div></header>
      <div className="atlas-context"><b>{status.user?.displayName}</b><span>{pathname}</span></div>
      {!status.providerConfigured?<div className="atlas-setup"><div className="atlas-setup-mark">A</div><h3>Connect Atlas to OpenAI</h3><p>Your key is verified with OpenAI, then stored encrypted in Supabase Vault. It is never written to the repository or browser storage.</p><form onSubmit={connect}><input type="password" autoComplete="off" placeholder="sk-…" value={apiKey} onChange={e=>setApiKey(e.target.value)}/><button disabled={setupBusy}>{setupBusy?"Connecting…":"Connect privately"}</button></form>{error&&<p className="atlas-error">{error}</p>}</div>:<>
        <div className="atlas-threadbar"><select value={threadId||""} onChange={e=>e.target.value?void loadThread(e.target.value):newChat()}><option value="">New conversation</option>{threads.map(thread=><option key={thread.id} value={thread.id}>{thread.title}</option>)}</select><span>READ-ONLY HOUSE OS</span></div>
        <div className="atlas-messages">{messages.length===0&&!busy&&<div className="atlas-empty"><div className="atlas-setup-mark">A</div><h3>Ask the house.</h3><p>Atlas can inspect Requirements, Standards, rooms, guest cases, people, schedules, events, Deeper House and permanent operational history.</p><div className="atlas-prompts"><button onClick={()=>setDraft("What should I care about right now?")}>What matters now?</button><button onClick={()=>setDraft("What changed since yesterday?")}>What changed?</button><button onClick={()=>setDraft("What does House OS know that I may not have noticed?")}>What am I missing?</button></div></div>}{messages.map(message=><article key={message.id} className={`atlas-message atlas-${message.role}`}><span>{message.role==="user"?"YOU":"ATLAS"}</span><p>{message.content}</p></article>)}{busy&&<article className="atlas-message atlas-assistant atlas-thinking"><span>ATLAS</span><p>Reading House OS…</p></article>}<div ref={endRef}/></div>
        {error&&<div className="atlas-error atlas-error-bar">{error}</div>}
        <form className="atlas-compose" onSubmit={send}><textarea value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Ask Atlas about the house…" rows={3}/><div><span>Private · House OS remains system of record</span><button disabled={busy||!draft.trim()}>{busy?"Working…":"Ask Atlas"}</button></div></form>
      </>}
    </aside>}
  </>;
}
