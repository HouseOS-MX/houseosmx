"use client";
import {createContext,useContext,useEffect,useState} from "react";
import type {UiRole} from "@/domain/types";

export type SessionUser={id:string;displayName:string;role:UiRole;active:boolean;createdAt?:string};
type LoginUser={id:string;displayName:string;role:UiRole};
type AccessContextValue={user:SessionUser;logout:()=>Promise<void>};
const AccessContext=createContext<AccessContextValue|null>(null);
export function useAccessSession(){const value=useContext(AccessContext);if(!value)throw new Error("useAccessSession must be used inside AccessGate");return value;}

export function AccessGate({children}:{children:React.ReactNode}){
  const [ready,setReady]=useState(false);const [user,setUser]=useState<SessionUser|null>(null);const [users,setUsers]=useState<LoginUser[]>([]);const [needsBootstrap,setNeedsBootstrap]=useState(false);
  const [selected,setSelected]=useState("");const [name,setName]=useState("");const [pin,setPin]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(false);
  const load=async()=>{try{const response=await fetch("/api/auth/status",{cache:"no-store"});const data=await response.json();setUser(data.user||null);setUsers(data.users||[]);setNeedsBootstrap(Boolean(data.needsBootstrap));if(!selected&&data.users?.[0])setSelected(data.users[0].displayName);}catch{setError("House OS authentication service is unavailable.")}finally{setReady(true)}};
  useEffect(()=>{void load()},[]);
  const submit=async()=>{
    if(pin.length!==4||busy)return;setBusy(true);setError("");
    const endpoint=needsBootstrap?"/api/auth/bootstrap":"/api/auth/login";const body=needsBootstrap?{displayName:name,pin}:{displayName:selected,pin};
    try{const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.error||"Access denied.");setUser(data.user);setPin("");await load();}catch(err){setPin("");setError(err instanceof Error?err.message:"Access denied.");}finally{setBusy(false)}
  };
  const logout=async()=>{await fetch("/api/auth/logout",{method:"POST"});setUser(null);setPin("");await load()};
  if(!ready)return null;
  if(user)return <AccessContext.Provider value={{user,logout}}>{children}</AccessContext.Provider>;
  return <div className="access-gate">
    <section className="access-art" aria-hidden="true">
      <div className="access-brand"><span className="mark"/>HOUSE OS</div>
      <div className="access-art-title"><h1>HOUSE<br/>OS</h1><p>THE OPERATING SYSTEM FOR THE HOUSE.<br/>LIVE STATE · CLEAR OWNERSHIP · VERIFIED OUTCOMES.</p></div>
      <div className="access-art-foot"><span>APAPACHO · CDMX</span><span>SHARED OPERATIONS</span><span>L3.11</span></div>
    </section>
    <section className="access-login-panel">
      <div className="access-pinbox">
        <div className="eyebrow">Apapacho · authenticated operating access</div>
        <h2>{needsBootstrap?"Create the first manager.":"Enter the house."}</h2>
        <p>{needsBootstrap?"Create the first named House OS administrator. The personal PIN remains protected by the existing server-side authentication flow.":"Choose your name and enter your personal 4-digit PIN."}</p>
        {needsBootstrap?<div className="access-field"><label>Manager name</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Name" autoFocus/></div>:<div className="access-field"><label>Person</label><select value={selected} onChange={e=>setSelected(e.target.value)}>{users.map(row=><option key={row.id} value={row.displayName}>{row.displayName} · {row.role}</option>)}</select></div>}
        <div className="pin-display" aria-label={`${pin.length} of 4 PIN digits entered`}><div className="pin-dots">{[0,1,2,3].map(i=><span key={i} className={i<pin.length?"on":""}/>)}</div></div>
        <div className="pin-grid">{[1,2,3,4,5,6,7,8,9].map(n=><button key={n} disabled={busy} onClick={()=>pin.length<4&&setPin(pin+String(n))}>{n}</button>)}<button className="pin-clear" disabled={busy} onClick={()=>setPin("")}>CLR</button><button disabled={busy} onClick={()=>pin.length<4&&setPin(pin+"0")}>0</button><button className="pin-enter" disabled={busy||pin.length!==4||(needsBootstrap&&!name.trim())} onClick={submit}>{busy?"…":"ENTER"}</button></div>
        <div className="access-note">PERSONAL ACCESS · 4 DIGITS · HOUSE OS AUTHENTICATION</div>
        {error&&<p className="access-error">{error}</p>}
      </div>
    </section>
  </div>;
}
