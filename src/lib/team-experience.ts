/** Opt-in diagnostic durations only. Never pass records, identities, URLs or text. */
export const experienceFlows=['SHIFT','CLEANING','PHOTO','BRIEF'] as const;
export const experienceMetrics=['OPEN','SAVE','REOPEN'] as const;
export const experienceOutcomes=['PENDING','CONFIRMED','FAILED','UNCONFIRMED','UNAVAILABLE'] as const;
export type ExperienceFlow=typeof experienceFlows[number];
export type ExperienceMetric=typeof experienceMetrics[number];
export type ExperienceOutcome=typeof experienceOutcomes[number];
export type ExperienceBasis='TAP'|'NAVIGATION'|'MOUNT'|'OPERATOR_OBSERVED';
export type ExperienceDevice='UNKNOWN'|'DECLARED_PHONE'|'SYNTHETIC_MOBILE';
export type ExperienceNetwork='UNKNOWN'|'DECLARED_HOUSE_WIFI';
export type ExperienceToken={id:number;generation:number};
export type ExperienceSample={flow:ExperienceFlow;metric:ExperienceMetric;basis:ExperienceBasis;device:ExperienceDevice;network:ExperienceNetwork;outcome:ExperienceOutcome;elapsedMs:number|null;firstUnconfirmedMs:number|null;confirmation:'IMMEDIATE'|'AFTER_CHECKING'|null;foreground:boolean;restored:boolean};
type LiveSample=ExperienceSample&{id:number;started:number|null};
const bases=['TAP','NAVIGATION','MOUNT','OPERATOR_OBSERVED'],devices=['UNKNOWN','DECLARED_PHONE','SYNTHETIC_MOBILE'],networks=['UNKNOWN','DECLARED_HOUSE_WIFI'];
const MAX_MS=86_400_000;
export const MAX_EXPERIENCE_SAMPLES=100;
const oneOf=(values:readonly string[],value:unknown)=>typeof value==='string'&&values.includes(value);
const duration=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=MAX_MS;
export function experienceQuantiles(values:readonly number[]){const sorted=values.filter(duration).sort((a,b)=>a-b),n=sorted.length;return {n,medianMs:n?(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2:null,p90Ms:n?sorted[Math.ceil(n*.9)-1]:null,smallSample:n>0&&n<10};}
/** Reject untrusted diagnostic storage instead of displaying extra/private fields. */
export function readExperienceSamples(value:unknown):ExperienceSample[]|null{
 if(!Array.isArray(value)||value.length>MAX_EXPERIENCE_SAMPLES)return null;
 const keys=['flow','metric','basis','device','network','outcome','elapsedMs','firstUnconfirmedMs','confirmation','foreground','restored'];
 const result:ExperienceSample[]=[];
 for(const row of value){if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(k=>!keys.includes(k))||keys.some(k=>!(k in row))
  ||!oneOf(experienceFlows,row.flow)||!oneOf(experienceMetrics,row.metric)||!oneOf(bases,row.basis)||!oneOf(devices,row.device)||!oneOf(networks,row.network)||!oneOf(experienceOutcomes,row.outcome)
  ||row.elapsedMs!==null&&!duration(row.elapsedMs)||row.firstUnconfirmedMs!==null&&!duration(row.firstUnconfirmedMs)||![null,'IMMEDIATE','AFTER_CHECKING'].includes(row.confirmation)||typeof row.foreground!=='boolean'||typeof row.restored!=='boolean')return null;
  if(row.outcome==='CONFIRMED'&&row.confirmation===null||row.outcome!=='CONFIRMED'&&row.confirmation!==null)return null;
  result.push({...row});
 }return result;
}
export function summarizeExperience(samples:readonly ExperienceSample[]){
 const groups=new Map<string,ExperienceSample[]>();
 for(const sample of samples){const key=[sample.flow,sample.metric,sample.basis,sample.device,sample.network].join('/');groups.set(key,[...(groups.get(key)||[]),sample]);}
 return [...groups.values()].map(rows=>{const first=rows[0],valid=rows.filter(r=>r.foreground),confirmed=valid.filter(r=>r.outcome==='CONFIRMED');return {
  flow:first.flow,metric:first.metric,basis:first.basis,device:first.device,network:first.network,n:rows.length,
  outcomes:Object.fromEntries(experienceOutcomes.map(outcome=>[outcome,rows.filter(r=>r.outcome===outcome).length])),
  excludedHidden:rows.filter(r=>!r.foreground).length,restored:rows.filter(r=>r.restored).length,
  confirmed:experienceQuantiles(confirmed.flatMap(r=>r.elapsedMs===null?[]:[r.elapsedMs])),
  immediate:experienceQuantiles(confirmed.filter(r=>r.confirmation==='IMMEDIATE').flatMap(r=>r.elapsedMs===null?[]:[r.elapsedMs])),
  afterChecking:experienceQuantiles(confirmed.filter(r=>r.confirmation==='AFTER_CHECKING').flatMap(r=>r.elapsedMs===null?[]:[r.elapsedMs])),
  firstUnconfirmed:experienceQuantiles(valid.flatMap(r=>r.firstUnconfirmedMs===null?[]:[r.firstUnconfirmedMs])),
 };});
}
export function createTeamExperienceRecorder(options:{now?:()=>number;visible?:()=>boolean;measure?:(name:string,start:number,end:number)=>void;clearMeasure?:(name:string)=>void}={}){
 const clock=()=>{try{const n=(options.now||(()=>performance.now()))();return duration(n)?n:null}catch{return null}},visible=()=>{try{return (options.visible||(()=>typeof document==='undefined'||document.visibilityState==='visible'))()}catch{return false}};
 let enabled=false,device:ExperienceDevice='UNKNOWN',network:ExperienceNetwork='UNKNOWN',generation=0,next=0,version=0,dropped=0;
 let rows:LiveSample[]=[];const listeners=new Set<()=>void>();
 const names=(id:number)=>['UNCONFIRMED','CONFIRMED','FAILED','UNAVAILABLE'].map(o=>`houseos.experience.${id}.${o}`);
 const clear=(id:number)=>{for(const name of names(id))try{options.clearMeasure?.(name)}catch{/* Diagnostic only. */}};
 const emit=()=>{version++;for(const listener of listeners)try{listener()}catch{/* Do not affect work. */}};
 const snapshot=()=>({enabled,device,network,dropped,generation,samples:rows.map(({id,started,...sample})=>({...sample}))});
 const reset=()=>{for(const row of rows)clear(row.id);rows=[];next=0;dropped=0;generation++;enabled=false;emit();};
 return {
  snapshot,version:()=>version,subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener)}},
  configure(active:boolean,d:ExperienceDevice='UNKNOWN',n:ExperienceNetwork='UNKNOWN'){if(!oneOf(devices,d)||!oneOf(networks,n))return;enabled=active;device=d;network=n;emit();},
  reset,
  restore(value:unknown){const saved=readExperienceSamples(value);if(!saved)return false;reset();rows=saved.map(sample=>({...sample,id:++next,started:null,outcome:sample.outcome==='PENDING'?'UNCONFIRMED':sample.outcome,restored:true}));emit();return true;},
  begin(flow:ExperienceFlow,metric:ExperienceMetric,settings:{basis?:ExperienceBasis;startTime?:number}={}):ExperienceToken|null{
   if(!enabled||!oneOf(experienceFlows,flow)||!oneOf(experienceMetrics,metric)||!oneOf(bases,settings.basis||'TAP')||settings.basis==='OPERATOR_OBSERVED'&&metric!=='REOPEN')return null;
   const now=clock(),started=settings.startTime===undefined?now:duration(settings.startTime)&&now!==null&&settings.startTime<=now?settings.startTime:null;
   if(rows.length===MAX_EXPERIENCE_SAMPLES){clear(rows[0].id);rows.shift();dropped++;}
   const id=++next;rows.push({id,started,flow,metric,basis:settings.basis||'TAP',device,network,outcome:'PENDING',elapsedMs:null,firstUnconfirmedMs:null,confirmation:null,foreground:visible(),restored:false});emit();return {id,generation};
  },
  outcome(token:ExperienceToken|null,outcome:Exclude<ExperienceOutcome,'PENDING'>){
   if(!enabled||!token||token.generation!==generation||!oneOf(['CONFIRMED','FAILED','UNCONFIRMED','UNAVAILABLE'],outcome))return;
   const row=rows.find(r=>r.id===token.id);if(!row||row.restored||row.outcome===outcome||!['PENDING','UNCONFIRMED'].includes(row.outcome))return;
   const end=clock(),elapsed=row.started!==null&&end!==null&&duration(end-row.started)?Math.round((end-row.started)*10)/10:null;
   row.foreground=row.foreground&&visible();row.elapsedMs=elapsed;
   if(outcome==='CONFIRMED')row.confirmation=row.outcome==='UNCONFIRMED'?'AFTER_CHECKING':'IMMEDIATE';
   if(outcome==='UNCONFIRMED'&&row.firstUnconfirmedMs===null)row.firstUnconfirmedMs=elapsed;
   row.outcome=outcome;if(outcome!=='UNCONFIRMED')row.started=null;
   if(elapsed!==null&&row.foreground&&end!==null)try{options.measure?.(`houseos.experience.${row.id}.${outcome}`,end-elapsed,end)}catch{/* Performance API failure cannot change work. */}
   emit();
  },
  visibilityChanged(){if(visible())return;let changed=false;for(const row of rows)if(['PENDING','UNCONFIRMED'].includes(row.outcome)&&row.foreground){row.foreground=false;changed=true;}if(changed)emit();},
 };
}
export const teamExperience=createTeamExperienceRecorder({measure:(name,start,end)=>{if(typeof window!=='undefined')performance.measure(name,{start,end})},clearMeasure:name=>{if(typeof window!=='undefined')performance.clearMeasures(name)}});
export const beginTeamExperience=teamExperience.begin;
/** Call after the corresponding UI state has committed. Never await this hook.
 * Two frames allow the committed feedback to paint; no calls/retries or work writes. */
export function finishTeamExperienceVisible(token:ExperienceToken|null,outcome:Exclude<ExperienceOutcome,'PENDING'>){
 if(!token)return;
 if(typeof document==='undefined'||document.visibilityState!=='visible'){teamExperience.visibilityChanged();teamExperience.outcome(token,outcome);return;}
 try{requestAnimationFrame(()=>requestAnimationFrame(()=>teamExperience.outcome(token,outcome)))}catch{teamExperience.outcome(token,outcome)}
}
let pendingNavigation:{flow:ExperienceFlow;token:ExperienceToken|null}|null=null,softNavigation=false,claimedNavigation=false,restoredNavigation=false;
export function restoreTeamExperienceNavigation(enabled:boolean){pendingNavigation=null;softNavigation=false;claimedNavigation=false;restoredNavigation=enabled;}
export function experienceFlowForPath(path:string):ExperienceFlow|null{return path==='/operations/staff-overview/handover'?'SHIFT':path==='/operations/housekeeping'?'CLEANING':/^\/operations\/events\/[^/]+$/.test(path)?'BRIEF':null;}
export function captureTeamExperienceNavigation(flow:ExperienceFlow){softNavigation=true;pendingNavigation={flow,token:beginTeamExperience(flow,'OPEN',{basis:'TAP'})};}
export function beginTeamExperienceScreen(flow:ExperienceFlow){
 if(!teamExperience.snapshot().enabled)return null;
 if(pendingNavigation?.flow===flow){const token=pendingNavigation.token;pendingNavigation=null;return token;}
 if(restoredNavigation&&!softNavigation&&!claimedNavigation&&typeof window!=='undefined')try{const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;if(navigation&&experienceFlowForPath(new URL(navigation.name).pathname)===flow){claimedNavigation=true;return beginTeamExperience(flow,'OPEN',{basis:'NAVIGATION',startTime:navigation.startTime});}}catch{/* A mount is not a full navigation. */}
 return beginTeamExperience(flow,'OPEN',{basis:'MOUNT'});
}
