"use client";
import {useState,type FormEvent} from 'react';

type Mode='login'|'link'|'set';
export function LoginMethodSwitch({management,busy,onSwitch}:{management:boolean;busy:boolean;onSwitch:()=>void}){
 return <div className="login-methods" role="group" aria-label="Sign-in method">
  <button type="button" aria-pressed={management} disabled={busy} onClick={management?undefined:onSwitch}>Management</button>
  <button type="button" aria-pressed={!management} disabled={busy} onClick={management?onSwitch:undefined}>Staff</button>
 </div>;
}

export function EmailLogin({token,recovery,onExit,onLogin,onConsumed,busy}:{
 token:string;recovery:boolean;onExit:()=>void;onLogin:(email:string,password:string)=>Promise<void>;onConsumed:()=>void;busy:boolean;
}){
 const [mode,setMode]=useState<Mode>(token?'set':'login');
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[repeat,setRepeat]=useState('');
 const [message,setMessage]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false);
 const pending=busy||saving;
 const change=(next:Mode)=>{
  setMode(next);setPassword('');setRepeat('');setError('');setMessage('');
  if(token)onConsumed();
 };
 async function submit(event:FormEvent){
  event.preventDefault();
  if(pending)return;
  setMessage('');setError('');
  if(mode==='set'&&(Array.from(password.trim()).length<15||password!==repeat)){
   setError('Use at least 15 characters and enter the same password twice.');return;
  }
  setSaving(true);
  try{
   if(mode==='login'){await onLogin(email,password);return;}
   const response=await fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({method:'email',action:mode,...(mode==='set'?{password,token}:{email})})});
   const data=await response.json();
   if(!response.ok||!(mode==='set'?data.saved:data.accepted))throw Error(data.error||'Try again in a moment.');
   change('login');
   setMessage(mode==='set'?'Password saved. Sign in with your email and new password.':'If your account is eligible, check your inbox for a one-time link.');
  }catch(err){setError(err instanceof Error?err.message:'Could not connect. Try again.');}
  finally{setSaving(false);}
 }
 return <form className="owner-email-login" onSubmit={submit}>
  <LoginMethodSwitch management busy={pending} onSwitch={onExit}/>
  <h2>{mode==='set'?'Choose your password':mode==='link'?'Request a link':'Sign in with email'}</h2>
  {mode==='set'?<p>Use at least 15 characters. Choose a password you do not use elsewhere.</p>:
   <div className="access-field"><label htmlFor="owner-email">Email</label><input id="owner-email" type="email" autoComplete="username" required maxLength={254} value={email} onChange={event=>setEmail(event.target.value)}/></div>}
  {mode!=='link'&&<div className="access-field"><label htmlFor="owner-password">{mode==='set'?'New password':'Password'}</label><input id="owner-password" type="password" autoComplete={mode==='set'?'new-password':'current-password'} required maxLength={256} value={password} onChange={event=>setPassword(event.target.value)}/></div>}
  {mode==='set'&&<div className="access-field"><label htmlFor="owner-repeat">Confirm password</label><input id="owner-repeat" type="password" autoComplete="new-password" required maxLength={256} value={repeat} onChange={event=>setRepeat(event.target.value)}/></div>}
  {message&&<p role="status">{message}</p>}
  {error&&<p className="access-error" role="alert">{error}</p>}
  <button type="submit" className="btn primary" disabled={pending}>{pending?'Please wait…':mode==='set'?'Save password':mode==='link'?'Send link':'Sign in'}</button>
  {recovery&&mode!=='link'&&<button type="button" className="btn" disabled={pending} onClick={()=>change('link')}>{mode==='set'?'Request a new link':'Forgot password?'}</button>}
  {mode==='link'&&<button type="button" className="btn" disabled={pending} onClick={()=>change('login')}>Back to email sign-in</button>}
 </form>;
}
