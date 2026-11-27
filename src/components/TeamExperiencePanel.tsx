'use client';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {usePathname} from 'next/navigation';
import {useAccessSession} from './AccessGate';
import {hasPropertyAccess} from '@/config/access/permissions';
import {captureTeamExperienceNavigation,experienceFlowForPath,experienceFlows,restoreTeamExperienceNavigation,summarizeExperience,teamExperience,type ExperienceDevice,type ExperienceNetwork,type ExperienceFlow} from '@/lib/team-experience';
import {bindTeamExperienceSession,saveTeamExperienceSession,TEAM_EXPERIENCE_KEY,TEAM_EXPERIENCE_TTL_MS} from '@/lib/team-experience-session';
import styles from './TeamExperiencePanel.module.css';
const property='8335835769864192',ms=(n:number|null)=>n===null?'Unmeasured':`${Math.round(n)} ms`;
const localStore=()=>{try{return window.sessionStorage}catch{return null}};
const clearLocal=()=>{try{localStore()?.removeItem(TEAM_EXPERIENCE_KEY)}catch{}};
/** A single shared-layout mount. No requests, retries, form inspection or work writes. */
export function TeamExperiencePanel(){
 const pathname=usePathname(),{user,profile,verification}=useAccessSession();
 const [requested,setRequested]=useState(false),[ready,setReady]=useState(false),[starting,setStarting]=useState(false),[expiresAt,setExpiresAt]=useState<number|null>(null);
 const [device,setDevice]=useState<ExperienceDevice>('UNKNOWN'),[network,setNetwork]=useState<ExperienceNetwork>('UNKNOWN'),[reopenFlow,setReopenFlow]=useState<ExperienceFlow>('BRIEF');
 const [storageMessage,setStorageMessage]=useState(''),[copyMessage,setCopyMessage]=useState('');
 const binding=useRef<Awaited<ReturnType<typeof bindTeamExperienceSession>>>(null),boundContext=useRef<string|null>(null),active=useRef(false),epoch=useRef(0);
 const context=JSON.stringify([user?.id,property,profile?.properties,profile?.permissions]),currentContext=useRef(context);currentContext.current=context;
 const version=useSyncExternalStore(teamExperience.subscribe,teamExperience.version,()=>0),snapshot=teamExperience.snapshot();
 useEffect(()=>{if(new URLSearchParams(window.location.search).get('measureTeam')==='1')setRequested(true)},[pathname]);
 // Unmount means logout/context replacement, not ordinary route navigation: mount is shared.
 useEffect(()=>{if(!requested)return;return()=>{epoch.current++;active.current=false;teamExperience.reset();restoreTeamExperienceNavigation(false);clearLocal()}},[requested]);
 useEffect(()=>{
  if(!requested)return;let cancelled=false;const attempt=++epoch.current;setReady(false);
  if(verification!=='AUTHENTICATED'||!user?.id||!profile||!hasPropertyAccess(profile,property)){
   teamExperience.configure(false);
   if(verification==='AUTHENTICATED'||!user?.id){teamExperience.reset();boundContext.current=null;active.current=false;clearLocal()}
   return;
  }
  if(boundContext.current===context){teamExperience.configure(active.current,device,network);setReady(true);return;}
  teamExperience.reset();binding.current=null;const store=localStore();
  void (store?bindTeamExperienceSession(store,context):Promise.resolve(null)).then(next=>{
   if(cancelled||attempt!==epoch.current)return;binding.current=next;boundContext.current=context;
   if(next?.previous){teamExperience.restore(next.previous.samples);setDevice(next.previous.device);setNetwork(next.previous.network);restoreTeamExperienceNavigation(true);teamExperience.configure(true,next.previous.device,next.previous.network);setExpiresAt(next.expiresAt)}
   else {restoreTeamExperienceNavigation(false);setDevice('UNKNOWN');setNetwork('UNKNOWN');setExpiresAt(null)}
   active.current=Boolean(next?.previous);
   setStorageMessage(next?'Local diagnostics expire within 30 minutes.':'Tab memory only; reload retention unavailable.');setReady(true);
  });return()=>{cancelled=true};
 },[requested,context,verification]);
 useEffect(()=>{if(!requested||!ready||!snapshot.enabled)return;
  const store=localStore();if(binding.current&&store&&!saveTeamExperienceSession(store,binding.current,snapshot))setStorageMessage('Reload retention unavailable. Current tab timings remain bounded.');
 },[requested,ready,snapshot.enabled,version]);
 useEffect(()=>{if(!requested||!snapshot.enabled||expiresAt===null)return;
  const timer=setTimeout(()=>{epoch.current++;active.current=false;teamExperience.reset();restoreTeamExperienceNavigation(false);clearLocal();setCopyMessage('Measurement expired and was cleared. Start again if needed.');},Math.max(0,expiresAt-Date.now()));
  return()=>clearTimeout(timer);
 },[requested,snapshot.enabled,expiresAt]);
 useEffect(()=>{if(!requested||!snapshot.enabled)return;
  const hidden=()=>teamExperience.visibilityChanged();
  const navigate=(event:MouseEvent)=>{if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!(event.target instanceof Element))return;const anchor=event.target.closest('a[href]');if(!anchor||anchor.getAttribute('target')==='_blank'||anchor.hasAttribute('download'))return;try{const url=new URL(anchor.getAttribute('href')||'',location.href);if(url.origin!==location.origin)return;const flow=experienceFlowForPath(url.pathname);if(flow&&url.pathname!==location.pathname)captureTeamExperienceNavigation(flow)}catch{}};
  document.addEventListener('click',navigate,true);document.addEventListener('visibilitychange',hidden);return()=>{document.removeEventListener('click',navigate,true);document.removeEventListener('visibilitychange',hidden)};
 },[requested,snapshot.enabled]);
 if(!requested||verification!=='AUTHENTICATED'||!profile||!hasPropertyAccess(profile,property))return null;
 const groups=summarizeExperience(snapshot.samples),declared=snapshot.samples.filter(s=>s.device==='DECLARED_PHONE'&&s.network==='DECLARED_HOUSE_WIFI'&&s.foreground&&s.elapsedMs!==null).length;
 const stop=()=>{epoch.current++;active.current=false;setStarting(false);teamExperience.reset();restoreTeamExperienceNavigation(false);clearLocal();setCopyMessage('Local diagnostics cleared.');};
 const start=async()=>{const attempt=++epoch.current,captured=context;setStarting(true);teamExperience.reset();restoreTeamExperienceNavigation(false);clearLocal();const store=localStore(),next=store?await bindTeamExperienceSession(store,captured):null;
  if(attempt!==epoch.current||currentContext.current!==captured)return;
  binding.current=next;active.current=true;setExpiresAt(next?.expiresAt??Date.now()+TEAM_EXPERIENCE_TTL_MS);teamExperience.configure(true,device,network);setStarting(false);setCopyMessage('Recording ordinary actions; no test writes are started.');};
 const observedReopen=()=>{const token=teamExperience.begin(reopenFlow,'REOPEN',{basis:'OPERATOR_OBSERVED',startTime:NaN});teamExperience.outcome(token,'CONFIRMED');setCopyMessage('Untimed operator-observed reopen recorded separately; no automatic durability claim.');};
 return <details className={styles.panel} aria-label='Local team experience measurement'><summary>Local timing · {snapshot.enabled?'recording':'off'} · {snapshot.samples.length} samples</summary><div className={styles.body}>
  <p>Optional, this tab only. No names, record IDs, network identifiers or form contents. Nothing is sent to a server.</p>
  <label>Device evidence<select value={device} disabled={snapshot.enabled||starting} onChange={e=>setDevice(e.target.value as ExperienceDevice)}><option value='UNKNOWN'>Unverified device</option><option value='DECLARED_PHONE'>I am using a physical staff phone</option><option value='SYNTHETIC_MOBILE'>Synthetic mobile check</option></select></label>
  <label>Network evidence<select value={network} disabled={snapshot.enabled||starting} onChange={e=>setNetwork(e.target.value as ExperienceNetwork)}><option value='UNKNOWN'>Unverified network</option><option value='DECLARED_HOUSE_WIFI'>I confirm I am on house Wi-Fi</option></select></label>
  <p>{declared?`${declared} operator-declared phone / house Wi-Fi samples; not independent network verification.`:'Real staff phone / house Wi-Fi: UNMEASURED.'}</p>
  <div className={styles.actions}><button type='button' className='btn' disabled={!ready||snapshot.enabled||starting} onClick={()=>void start()}>Start local measurement</button><button type='button' className='btn' onClick={stop}>Stop and clear</button><button type='button' className='btn' onClick={()=>{try{void navigator.clipboard.writeText(JSON.stringify({qualification:'Voluntary device/network declarations; synthetic is separate. No causal or real-device claim from emulation.',groups},null,2)).then(()=>setCopyMessage('Anonymous diagnostic summary copied.')).catch(()=>setCopyMessage('Copy unavailable; read the figures here.'))}catch{setCopyMessage('Copy unavailable; read the figures here.')}}}>Copy numeric summary</button></div>
  <p>{storageMessage} {snapshot.dropped?`${snapshot.dropped} older samples were dropped at the 100-sample bound.`:''}</p>
  <p>Navigate normally, then save once. Confirmed timing ends after feedback paints. Failed / unconfirmed attempts stay separate. Canonical reopen requires a matching saved result. Mount timing excludes earlier loading; navigation/tap timing is separate. Hidden-tab timings are excluded.</p>
  <label>After actually reopening your saved result<select value={reopenFlow} onChange={e=>setReopenFlow(e.target.value as ExperienceFlow)}>{experienceFlows.map(flow=><option key={flow}>{flow}</option>)}</select></label><button type='button' className='btn' disabled={!snapshot.enabled} onClick={observedReopen}>I reopened and found my saved result</button><p>This explicit observation is untimed and separate from an automatic canonical match. If you cannot check the expected result, do not record a durability sample.</p>
  {!groups.length&&<p>No timings yet. Start, then open the shift screen or perform an ordinary permitted action.</p>}
  {groups.map((g,i)=><section key={i} className={styles.group}><b>{g.flow} · {g.metric} · {g.basis}</b><p>{g.device} · {g.network} · n={g.n}</p><p>Confirmed {g.outcomes.CONFIRMED} · Failed {g.outcomes.FAILED} · Unconfirmed {g.outcomes.UNCONFIRMED} · Unavailable {g.outcomes.UNAVAILABLE} · Pending {g.outcomes.PENDING}</p><dl><dt>Confirmed median / p90</dt><dd>{ms(g.confirmed.medianMs)} / {ms(g.confirmed.p90Ms)} · timed n={g.confirmed.n}</dd><dt>Immediate median / p90</dt><dd>{ms(g.immediate.medianMs)} / {ms(g.immediate.p90Ms)}</dd><dt>After checking median / p90</dt><dd>{ms(g.afterChecking.medianMs)} / {ms(g.afterChecking.p90Ms)}</dd></dl><p>{g.confirmed.smallSample?'Small exploratory sample; p90 is not a population guarantee. ':''}Hidden excluded {g.excludedHidden}; restored {g.restored}.</p></section>)}
  <p role='status'>{copyMessage}</p>
 </div></details>;
}
