"use client";
import {IDLE_HEADER,IDLE_NOTICE,monitorIdleSession} from '@/lib/session-idle';
import {withRequestDeadline} from '@/lib/request-deadline';
import {IdleWarning} from './IdleWarning';
import {OpsSafety} from './OpsSafety';
import {GuestScreeningScope} from './GuestScreeningSlots';
import dynamic from 'next/dynamic';
const EventLeadAlerts=dynamic(()=>import('./EventLeadAlerts').then(m=>m.EventLeadAlerts),{ssr:false});
const TimeClock=dynamic(()=>import('./TimeClock'));
import {EmailLogin,LoginMethodSwitch} from "./EmailLogin";
import {createContext,useContext,useEffect,useRef,useState,useSyncExternalStore} from "react";
import type {UiRole} from "@/domain/types";
import type {AccessProfile} from "@/config/access/permissions";
import {SessionLoading} from './LoadingFeedback';
import {sessionWriteGuard,type SessionVerification} from '@/lib/session-write-guard';
import {sessionReadGuard} from '@/lib/session-read-guard';
import {announceClientSecurityChange,CLIENT_SECURITY_SIGNAL,clearClientSecurity,clientSecurityIdentity,establishClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot,pauseClientSecurity,subscribeClientSecurity} from '@/lib/client-security-context';

export type SessionUser={id:string;userCode:string;displayName:string;role:UiRole;active:boolean;createdAt?:string};
// During verification failure these are retained display/draft snapshots, not fresh authority.
type AccessContextValue={user:SessionUser;profile:AccessProfile|null;verification:SessionVerification;logout:()=>Promise<void>};
const AccessContext=createContext<AccessContextValue|null>(null);
export function useAccessSession(){const value=useContext(AccessContext);if(!value)throw new Error("useAccessSession must be used inside AccessGate");return value;}
export function AccessGate({children}:{children:React.ReactNode}){
  const security=useSyncExternalStore(subscribeClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot);
  const [ready,setReady]=useState(false),[user,setUser]=useState<SessionUser|null>(null),[profile,setProfile]=useState<AccessProfile|null>(null),[needsBootstrap,setNeedsBootstrap]=useState(false);
  const [userCode,setUserCode]=useState(""),[name,setName]=useState(""),[pin,setPin]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [emailAllowed,setEmailAllowed]=useState(false),[recovery,setRecovery]=useState(false);
  const [emailMode,setEmailMode]=useState(true),[setupToken,setSetupToken]=useState('');
  const sessionMethod=useRef<'staff'|'email'>('staff');
  const switchLogin=(email:boolean)=>{
   setEmailMode(email);setSetupToken('');setError('');setPin('');setUserCode('');
  };
  const statusInFlight=useRef<Promise<void>|null>(null);
  const previouslyAuthenticated=useRef(false);
  const sessionEnded=useRef(false);
  const [verification,setVerification]=useState<SessionVerification>('VERIFICATION_UNAVAILABLE');
  const verificationRef=useRef<SessionVerification>('VERIFICATION_UNAVAILABLE');
  const epoch=useRef(0),controller=useRef<AbortController|null>(null),authChanging=useRef(false),signedOut=useRef(false);
  const idle=useRef<ReturnType<typeof monitorIdleSession>|null>(null);
  const expiring=useRef<string|null>(null);
  const [idleSeconds,setIdleSeconds]=useState<number|null>(null);
  const [idleNotice,setIdleNotice]=useState(false);
  const stopIdle=()=>{idle.current?.stop();idle.current=null;setIdleSeconds(null);};
  const reloadAfterIdle=()=>{
   // A one-use hint for this tab's reload. Never persist credentials or a user ID.
   try{window.sessionStorage.setItem(IDLE_NOTICE,sessionMethod.current);}catch{}
   window.location.reload();
  };
  const [logoutFailed,setLogoutFailed]=useState(false);
  const verify=(next:SessionVerification)=>{if(next==='VERIFICATION_UNAVAILABLE')pauseClientSecurity();if(next==='CONFIRMED_UNAUTHENTICATED')clearClientSecurity();verificationRef.current=next;setVerification(next);};
  const invalidateCheck=()=>{epoch.current++;controller.current?.abort();statusInFlight.current=null;};
  const load=()=>{
   if(authChanging.current||signedOut.current)return Promise.resolve();
   if(statusInFlight.current)return statusInFlight.current;
   const generation=epoch.current,abort=new AbortController();controller.current=abort;
   const timer=setTimeout(()=>abort.abort(),10_000);
   const request=(async()=>{
    try{
     const response=await fetch('/api/auth/status',{cache:'no-store',signal:abort.signal});
     const data=await response.json().catch(()=>null);
     if(generation!==epoch.current)return;
     // Only this route's successful, complete JSON contract is a session verdict.
     // Infrastructure 401/403 (even JSON-looking ones) cannot revoke an editor.
     const json=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json';
     const currentUser=data?.authenticated===true&&typeof data.user?.id==='string'&&data.user.id.length>0&&data.user.active===true&&data.needsBootstrap===false;
     const profileShape=data?.profile===null||(typeof data?.profile==='object'&&data.profile!==null&&!Array.isArray(data.profile));
     const statusShape=data&&!Array.isArray(data)&&typeof data.authenticated==='boolean'&&typeof data.needsBootstrap==='boolean'&&(data.authenticated?currentUser&&profileShape:data.user===null&&data.profile===null);
     if(response.status!==200||response.redirected||!json||!statusShape)throw new Error('Verification unavailable');
     setEmailAllowed(data.emailLogin===true&&!data.needsBootstrap);
     setRecovery(data.emailRecovery===true);
     const fragment=window.location.hash||'';
     if(data.emailLogin===true&&fragment.startsWith('#owner-setup=')){
      window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search);
      if(data.authenticated)window.alert('You are already signed in. Open the password link in a private window to keep this session open.');
      else{setSetupToken(fragment.slice(13));setEmailMode(true);}
     }
     if(data.authenticated){
      // The monitor can expire immediately on wake, even before React re-renders.
      sessionMethod.current=data.loginMethod==='email'?'email':'staff';
      setEmailMode(sessionMethod.current==='email');
      setSetupToken('');
      const scope=data.user.role==='Time Clock'?null:response.headers.get(IDLE_HEADER);
      if(scope!==(idle.current?.scope??null)){
       stopIdle();
       if(scope){
        const monitor=monitorIdleSession(scope,setIdleSeconds,()=>{expiring.current=scope;void logout();});
        if(signedOut.current)return; // The stored deadline passed while this page was closed.
        idle.current=monitor;
       }
      }
      setIdleNotice(false);
      establishClientSecurity(data.user,data.profile||null);
      sessionEnded.current=false;previouslyAuthenticated.current=true;
      setUser(data.user);setProfile(data.profile||null);setNeedsBootstrap(false);setError('');verify('AUTHENTICATED');
     }else{
      stopIdle();
      if(previouslyAuthenticated.current)sessionEnded.current=true;
      previouslyAuthenticated.current=false;setUser(null);setProfile(null);setPin('');setUserCode('');
      setNeedsBootstrap(data.needsBootstrap);verify('CONFIRMED_UNAUTHENTICATED');
      setError(sessionEnded.current?'Your session has ended. Sign in again.':'');
     }
    }catch{
     if(generation!==epoch.current)return;
     // Preserve the mounted editor. Unknown verification is never a logout verdict.
     verify('VERIFICATION_UNAVAILABLE');
    }finally{clearTimeout(timer);if(generation===epoch.current)setReady(true);}
   })();
   statusInFlight.current=request;
   void request.finally(()=>{if(statusInFlight.current===request)statusInFlight.current=null;});return request;
  };
  useEffect(()=>{
   try{
    const method=window.sessionStorage.getItem(IDLE_NOTICE);
    if(method){
     window.sessionStorage.removeItem(IDLE_NOTICE);
     setIdleNotice(true);
     // Earlier versions stored "1" for the keypad.
     setEmailMode(method!=='staff'&&method!=='1');
    }
   }catch{}
   const original=globalThis.fetch;
   const guarded=sessionWriteGuard(sessionReadGuard(original.bind(globalThis),window.location.origin),()=>getClientSecuritySnapshot().phase==='PAUSED'?'VERIFICATION_UNAVAILABLE':verificationRef.current,window.location.origin);
   globalThis.fetch=guarded;
   void load();const refresh=()=>{void load()},timer=window.setInterval(refresh,30_000);
   window.addEventListener('focus',refresh);window.addEventListener('pageshow',refresh);
   const changed=(event:StorageEvent)=>{
    if(event.key===IDLE_NOTICE&&event.newValue&&event.newValue===idle.current?.scope){
     signedOut.current=true;invalidateCheck();stopIdle();clearClientSecurity();setUser(null);setProfile(null);
     reloadAfterIdle();return;
    }
    if(event.key===CLIENT_SECURITY_SIGNAL){pauseClientSecurity('security context changed in another tab',true);void load();}};
   window.addEventListener('storage',changed);
   return()=>{idle.current?.stop();idle.current=null;invalidateCheck();window.clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('pageshow',refresh);window.removeEventListener('storage',changed);if(globalThis.fetch===guarded)globalThis.fetch=original;};
  },[]);
  const submit=async(email?:string,password?:string)=>{
   if(busy||(!email&&(pin.length!==4||(!needsBootstrap&&userCode.length!==2))))return;
   setBusy(true);setError('');authChanging.current=true;invalidateCheck();pauseClientSecurity('authentication transition',true);
   const endpoint=needsBootstrap?'/api/auth/bootstrap':'/api/auth/login',body=email?{method:'email',action:'login',email,password}:needsBootstrap?{displayName:name,pin}:{userCode,pin};
   try{
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),data=await response.json();
    if(!response.ok)throw new Error(data.error||'Access denied.');
    // A login screen left open after idle sign-out may itself outlive a deployment.
    if(idleNotice){announceClientSecurityChange();window.location.reload();return;}
    setSetupToken('');signedOut.current=false;setLogoutFailed(false);setPin('');setUserCode('');authChanging.current=false;await load();announceClientSecurityChange();
   }catch(err){setPin('');if(email)throw err;setError(err instanceof Error?err.message:'Access denied.');}
   finally{authChanging.current=false;setBusy(false);}
  };
  const logout=async()=>{
   if(authChanging.current)return;
   const scope=expiring.current,activityScope=idle.current?.scope??scope;
   setLogoutFailed(false);stopIdle();
   authChanging.current=true;signedOut.current=true;invalidateCheck();clearClientSecurity();verify('VERIFICATION_UNAVAILABLE');
   sessionEnded.current=false;previouslyAuthenticated.current=false;setUser(null);setProfile(null);setPin('');setUserCode('');
   try{
    const result=await withRequestDeadline(15_000,async signal=>{
     const response=await fetch('/api/auth/logout',{method:'POST',headers:scope?{[IDLE_HEADER]:scope}:undefined,signal});
     if(!response.ok||response.redirected)throw new Error('Sign-out unavailable');
     return scope?response.json():null;
    });
    if(scope){
     if(result?.ok!==true)throw new Error('Sign-out unavailable');
     if(result.sessionChanged){window.location.reload();return;}
     try{window.localStorage.setItem(IDLE_NOTICE,scope);window.localStorage.removeItem('houseos:activity:'+scope);}catch{}
     reloadAfterIdle();return;
    }
    if(activityScope)try{window.localStorage.removeItem('houseos:activity:'+activityScope);}catch{}
    setLogoutFailed(false);verify('CONFIRMED_UNAUTHENTICATED');setError('');announceClientSecurityChange();
   }catch{setLogoutFailed(true);setError('Sign-out could not be confirmed. Access is locked. Retry sign out.');}
   finally{authChanging.current=false;setReady(true);}
  };
  const unavailable=verification==='VERIFICATION_UNAVAILABLE'||security.phase==='PAUSED';
  const protectedDataCleared=security.phase==='PAUSED'&&security.reason!=='verification unavailable';
  const warning=<section className="session-verification-warning" role="alert" aria-label="Session verification unavailable"><h2>{protectedDataCleared?"Access must be reverified":"Session verification temporarily unavailable"}</h2><p>{protectedDataCleared?"PROTECTED DATA CLEARED":"HOUSE OS CONNECTIVITY DEGRADED"}</p><p>{protectedDataCleared?'A protected read was denied. Private snapshots and open drafts were cleared. Verify your current access before continuing.':user?'Your unsaved work is kept in this tab. Work is paused; nothing can be saved until your session is verified.':'Your session could not be verified. Access has not been granted.'} Retrying automatically.</p><button className="btn primary" onClick={()=>void load()}>Retry verification</button>{user&&<button className="btn" onClick={()=>void logout()}>Sign out</button>}</section>;
  if(expiring.current)return <div className="session-verification-screen">
    <section className="session-verification-warning" role={logoutFailed?'alert':'status'}>
      <h2>{logoutFailed?'Sign-out needs a connection':'Signing out…'}</h2>
      {logoutFailed?<><p>{error}</p><button className="btn primary" onClick={()=>void logout()}>Retry sign out</button></>:<p>House OS will reload after sign-out.</p>}
    </section>
  </div>;
  if(!ready)return <SessionLoading/>;
  if(user&&String(user.role)==='Time Clock')return unavailable?<div className="session-verification-screen">{warning}</div>:<TimeClock logout={logout}/>;
  if(user)return <AccessContext.Provider key={clientSecurityIdentity(user,profile)+':'+security.resetVersion} value={{user,profile,verification:unavailable?'VERIFICATION_UNAVAILABLE':verification,logout}}>
    <GuestScreeningScope enabled={!unavailable&&verification==='AUTHENTICATED'} user={user} profile={profile} signOut={()=>void logout()}>
    <div inert={unavailable} aria-hidden={unavailable||undefined} className={unavailable?'session-work-paused':undefined}>{children}<EventLeadAlerts/></div>{unavailable&&warning}
    <OpsSafety enabled={!unavailable&&verification==='AUTHENTICATED'} signOut={()=>void logout()}/>
    {idleSeconds!==null&&<IdleWarning seconds={idleSeconds} stay={()=>idle.current?.stay()} signOut={()=>{expiring.current=idle.current?.scope??null;void logout();}}/>}
    </GuestScreeningScope>
  </AccessContext.Provider>;
  if(unavailable&&!logoutFailed)return <div className="session-verification-screen">{warning}</div>;
  return <div className="access-gate">
    <section className="access-art" aria-hidden="true"><div className="access-brand"><span className="mark"/>HOUSE OS</div><div className="access-art-title"><h1>HOUSE<br/>OS</h1><p>THE OPERATING SYSTEM FOR THE HOUSE.<br/>LIVE STATE · CLEAR OWNERSHIP · VERIFIED OUTCOMES.</p></div><div className="access-art-foot"><span>APAPACHO · CDMX</span><span>SHARED OPERATIONS</span><span>L3.11</span></div></section>
    <section className="access-login-panel"><div className="access-pinbox">
      <div className="eyebrow">{emailAllowed?'Apapacho · CDMX':'Apapacho · authenticated operating access'}</div>
      {idleNotice&&<p role="status" className="access-idle">Signed out after inactivity. House OS has reloaded. Sign in to continue.</p>}
      {emailMode&&emailAllowed&&!logoutFailed?<>{error&&<p className="access-error" role="alert">{error}</p>}
       <EmailLogin token={setupToken} recovery={recovery} onExit={()=>switchLogin(false)} onLogin={submit} onConsumed={()=>setSetupToken('')} busy={busy}/>
      </>:<>
      {emailAllowed&&!logoutFailed&&!needsBootstrap&&<LoginMethodSwitch management={false} busy={busy} onSwitch={()=>switchLogin(true)}/>}
      <h2>{needsBootstrap?"Create the first owner.":"Enter the house."}</h2>
      <p>{needsBootstrap?"The first owner receives User Code 01. Choose the owner name and a personal 4-digit PIN.":"Enter your 2-digit User Code and personal 4-digit PIN."}</p>
      {needsBootstrap?<div className="access-field"><label>Owner name</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Name" autoFocus/><small>USER CODE · 01</small></div>:<div className="access-field"><label htmlFor="staff-code">User code</label><input id="staff-code" value={userCode} onChange={e=>setUserCode(e.target.value.replace(/\D/g,"").slice(0,2))} placeholder="00" inputMode="numeric" autoComplete="username" maxLength={2} autoFocus/>{!emailAllowed&&<small>2 DIGITS · ASSIGNED TO YOUR PROFILE</small>}</div>}
      <div className="pin-display" aria-label={`${pin.length} of 4 PIN digits entered`}><div className="pin-dots">{[0,1,2,3].map(i=><span key={i} className={i<pin.length?"on":""}/>)}</div></div>
      <div className="pin-grid">{[1,2,3,4,5,6,7,8,9].map(n=><button key={n} disabled={busy} onClick={()=>pin.length<4&&setPin(pin+String(n))}>{n}</button>)}<button className="pin-clear" disabled={busy} onClick={()=>setPin("")}>CLR</button><button disabled={busy} onClick={()=>pin.length<4&&setPin(pin+"0")}>0</button><button className="pin-enter" disabled={busy||pin.length!==4||(!needsBootstrap&&userCode.length!==2)||(needsBootstrap&&!name.trim())} onClick={()=>void submit()}>{busy?"…":"ENTER"}</button></div>
      {!emailAllowed&&<div className="access-note">USER CODE · 2 DIGITS &nbsp; / &nbsp; PIN · 4 DIGITS</div>}
      {error&&<p className="access-error" role="alert">{error}</p>}
      {logoutFailed&&<button className="btn" onClick={()=>void logout()}>Retry sign out</button>}
      </>}
    </div></section>
  </div>;
}
