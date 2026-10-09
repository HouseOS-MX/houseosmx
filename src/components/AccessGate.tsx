"use client";
import {createContext,useContext,useEffect,useRef,useState} from "react";
import type {UiRole} from "@/domain/types";
import type {AccessProfile} from "@/config/access/permissions";

export type SessionUser={id:string;userCode:string;displayName:string;role:UiRole;active:boolean;createdAt?:string};
type AccessContextValue={user:SessionUser;profile:AccessProfile|null;logout:()=>Promise<void>};
const AccessContext=createContext<AccessContextValue|null>(null);
export function useAccessSession(){const value=useContext(AccessContext);if(!value)throw new Error("useAccessSession must be used inside AccessGate");return value;}
export function AccessGate({children}:{children:React.ReactNode}){
  const [ready,setReady]=useState(false),[user,setUser]=useState<SessionUser|null>(null),[profile,setProfile]=useState<AccessProfile|null>(null),[needsBootstrap,setNeedsBootstrap]=useState(false);
  const [userCode,setUserCode]=useState(""),[name,setName]=useState(""),[pin,setPin]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const statusInFlight=useRef<Promise<void>|null>(null);
  const previouslyAuthenticated=useRef(false);
  const sessionEnded=useRef(false);
  const load=()=>{if(statusInFlight.current)return statusInFlight.current;const request=(async()=>{try{const response=await fetch("/api/auth/status",{cache:"no-store"});const data=await response.json().catch(()=>null);if(!response.ok){if(response.status===503&&data?.code==="AUTH_PROVIDER_UNAVAILABLE")throw new Error("HOUSE OS CONNECTIVITY DEGRADED · Authentication provider unavailable. Access was not granted.");throw new Error(data?.error||"House OS authentication service is unavailable.");}const revoked=previouslyAuthenticated.current&&!data.user;if(data.user)sessionEnded.current=false;else if(revoked)sessionEnded.current=true;previouslyAuthenticated.current=Boolean(data.user);setUser(data.user||null);setProfile(data.profile||null);setNeedsBootstrap(Boolean(data.needsBootstrap));setError(sessionEnded.current?"Your session has ended. Sign in again with your current code and PIN.":"");}catch(reason){setUser(null);setProfile(null);setError(reason instanceof Error?reason.message:"House OS authentication service is unavailable.");}finally{setReady(true)}})();statusInFlight.current=request;void request.finally(()=>{if(statusInFlight.current===request)statusInFlight.current=null});return request;};
  useEffect(()=>{void load();const refresh=()=>{void load()},timer=window.setInterval(refresh,30_000);window.addEventListener("focus",refresh);window.addEventListener("pageshow",refresh);return()=>{window.clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",refresh);}},[]);
  const submit=async()=>{if(pin.length!==4||busy||(!needsBootstrap&&userCode.length!==2))return;setBusy(true);setError("");const endpoint=needsBootstrap?"/api/auth/bootstrap":"/api/auth/login";const body=needsBootstrap?{displayName:name,pin}:{userCode,pin};try{const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw new Error(data.error||"Access denied.");setPin("");setUserCode("");await load();}catch(err){setPin("");setError(err instanceof Error?err.message:"Access denied.");}finally{setBusy(false)}};
  const logout=async()=>{sessionEnded.current=false;previouslyAuthenticated.current=false;await fetch("/api/auth/logout",{method:"POST"});setUser(null);setProfile(null);setPin("");setUserCode("");await load()};
  if(!ready)return null;if(user)return <AccessContext.Provider value={{user,profile,logout}}>{children}</AccessContext.Provider>;
  return <div className="access-gate">
    <section className="access-art" aria-hidden="true"><div className="access-brand"><span className="mark"/>HOUSE OS</div><div className="access-art-title"><h1>HOUSE<br/>OS</h1><p>THE OPERATING SYSTEM FOR THE HOUSE.<br/>LIVE STATE · CLEAR OWNERSHIP · VERIFIED OUTCOMES.</p></div><div className="access-art-foot"><span>APAPACHO · CDMX</span><span>SHARED OPERATIONS</span><span>L3.11</span></div></section>
    <section className="access-login-panel"><div className="access-pinbox"><div className="eyebrow">Apapacho · authenticated operating access</div><h2>{needsBootstrap?"Create the first owner.":"Enter the house."}</h2><p>{needsBootstrap?"The first owner receives User Code 01. Choose the owner name and a personal 4-digit PIN.":"Enter your 2-digit User Code and personal 4-digit PIN."}</p>
      {needsBootstrap?<div className="access-field"><label>Owner name</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Name" autoFocus/><small>USER CODE · 01</small></div>:<div className="access-field"><label>User code</label><input value={userCode} onChange={e=>setUserCode(e.target.value.replace(/\D/g,"").slice(0,2))} placeholder="00" inputMode="numeric" autoComplete="username" maxLength={2} autoFocus/><small>2 DIGITS · ASSIGNED TO YOUR PROFILE</small></div>}
      <div className="pin-display" aria-label={`${pin.length} of 4 PIN digits entered`}><div className="pin-dots">{[0,1,2,3].map(i=><span key={i} className={i<pin.length?"on":""}/>)}</div></div>
      <div className="pin-grid">{[1,2,3,4,5,6,7,8,9].map(n=><button key={n} disabled={busy} onClick={()=>pin.length<4&&setPin(pin+String(n))}>{n}</button>)}<button className="pin-clear" disabled={busy} onClick={()=>setPin("")}>CLR</button><button disabled={busy} onClick={()=>pin.length<4&&setPin(pin+"0")}>0</button><button className="pin-enter" disabled={busy||pin.length!==4||(!needsBootstrap&&userCode.length!==2)||(needsBootstrap&&!name.trim())} onClick={submit}>{busy?"…":"ENTER"}</button></div>
      <div className="access-note">USER CODE · 2 DIGITS &nbsp; / &nbsp; PIN · 4 DIGITS</div>{error&&<p className="access-error">{error}</p>}
    </div></section>
  </div>;
}
