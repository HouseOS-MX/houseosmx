import {getSharedDocument,saveSharedDocument} from './house-store';
import {tryAcquireSharedRefreshLease,releaseSharedRefreshLease,rememberSharedRefreshCooldown} from './shared-refresh-lease';
import {withCloudbedsRequestBudget} from './cloudbeds-request';
import {LIVE_REFRESH_MS,type LiveSource} from './live-source-policy';
import type {SupportingFailureSummary} from './supporting-refresh-outcome';
import {emitDobSupportingDiagnostics} from './canonical-refresh-diagnostics';
import type {OperationalReceipt} from './scheduled-operational-status';

export const LIVE_CRITERIA_VERSION=2;
export type RefreshPhase={name:string;ok:boolean;coverage?:'PARTIAL'|'PROVISIONAL';date?:string;failureDiagnostics?:SupportingFailureSummary;receipt?:OperationalReceipt;/** Supporting financial failure remains explicit without changing core readiness. */requiredForCore?:false};
export type RefreshAttempt={criteriaVersion?:number;sourceDate?:string;interval:number;startedAt:string;completedAt:string|null;supportingCompletedAt?:string;status:'RUNNING'|'CONFIRMED'|'PARTIAL'|'FAILED';phases:RefreshPhase[]};
export type PublishRefresh=(phases:RefreshPhase[],options?:{completedCore:true})=>Promise<void>;
type Cadence={attempts:RefreshAttempt[]};
// Keep previous criteria markers intact; neither reinterpret nor migrate them.
const scopeFor=(property:string,source:LiveSource)=>`live-refresh-cadence-v2:${property}:${source}`;
const attempts=(value:unknown):RefreshAttempt[]=>Array.isArray((value as Cadence|null)?.attempts)?(value as Cadence).attempts.filter(a=>Number.isSafeInteger(a.interval)).slice(0,2):[];
export async function liveRefreshStatus(property:string,source:LiveSource){
 const document=await getSharedDocument(scopeFor(property,source));
 return{source,attempts:attempts(document?.state)};
}
export function liveCadenceReady(sources:Array<{attempts:RefreshAttempt[]}>,date:string){
 if(sources.length!==2||sources.some(s=>s.attempts.length!==2))return false;
 if(sources[0].attempts.some((a,i)=>a.interval!==sources[1].attempts[i].interval))return false;
 return sources.every(s=>s.attempts[0].interval===s.attempts[1].interval+1&&s.attempts.every(a=>a.criteriaVersion===LIVE_CRITERIA_VERSION&&a.sourceDate===date&&a.status==='CONFIRMED'&&a.phases.some(p=>p.name==='saved-core-evidence'&&p.ok&&p.date===date)&&Number.isFinite(Date.parse(a.startedAt))&&Number.isFinite(Date.parse(a.completedAt||''))&&Date.parse(a.completedAt!)>=Date.parse(a.startedAt)&&Date.parse(a.completedAt!)<=Date.now())&&Date.now()-Date.parse(s.attempts[0].completedAt!)<LIVE_REFRESH_MS);
}
/** Wall-clock slots prevent jitter from drifting the schedule. The independent
 * active lease is released after completion; a claimed failed slot cannot storm
 * providers, but it never consumes the following scheduled slot. */
export async function runLiveRefreshInterval(property:string,source:LiveSource,run:(publish:PublishRefresh)=>Promise<RefreshPhase[]>){
 const interval=Math.floor(Date.now()/LIVE_REFRESH_MS),nextAllowedAt=new Date((interval+1)*LIVE_REFRESH_MS).toISOString(),scope=scopeFor(property,source);
 let document=await getSharedDocument(scope),history=attempts(document?.state);
 const notDue=()=>({propertyId:property,source,status:'NOT_DUE' as const,nextAllowedAt,phases:[],previousStatus:history[0]?.status});
 if(history[0]?.interval>=interval)return notDue();
 // maxDuration is 240 seconds. This five-minute crash lease is ONLY an active
 // fence, never the scheduler clock. Cross-slot overlap does not claim a slot.
 const lease=await tryAcquireSharedRefreshLease(`live-active:${property}:${source}`,LIVE_REFRESH_MS);
 if(!lease.acquired)return{propertyId:property,source,status:'RUNNING' as const,nextAllowedAt,phases:[]};
 try{
  document=await getSharedDocument(scope);history=attempts(document?.state);
  if(history[0]?.interval>=interval)return notDue();
  const attempt:RefreshAttempt={criteriaVersion:LIVE_CRITERIA_VERSION,interval,startedAt:new Date().toISOString(),completedAt:null,status:'RUNNING',phases:[]};
  const claimed=await saveSharedDocument(scope,{attempts:[attempt,...history].slice(0,2)},document?.revision??0,'SYSTEM · live refresh interval');
  if(!claimed.ok)return{propertyId:property,source,status:'RUNNING' as const,nextAllowedAt,phases:[]};
  let receiptRevision=claimed.document.revision;
  // Persist completed core phases in the SAME fenced interval receipt. Optional
  // enrichment may continue, but readers need not wait for the whole job.
  const publish:PublishRefresh=async(phases,options)=>{
   const next={...attempt,phases:structuredClone(phases)};
   if(options?.completedCore){
    const core=phases.find(p=>p.name==='saved-core-evidence'&&p.ok&&p.date);
    if(!core||!phases.every(p=>p.ok))throw Error('Required refresh evidence is incomplete.');
    next.sourceDate=core.date;next.status='CONFIRMED';next.completedAt=new Date().toISOString();
   }
   const saved=await saveSharedDocument(scope,{attempts:[next,...history].slice(0,2)},receiptRevision,options?.completedCore?'SYSTEM · live refresh completion':'SYSTEM · live refresh progress');
   if(!saved.ok)throw Object.assign(Error(options?.completedCore?'Live refresh completion conflicted.':'Live refresh progress conflicted.'),{completionConflict:Boolean(options?.completedCore)});receiptRevision=saved.document.revision;Object.assign(attempt,next);
  };
  const execute=()=>run(publish);
  try{attempt.phases=await (source==='CLOUDBEDS'?withCloudbedsRequestBudget(execute,{cooldownUntil:lease.cooldownUntil,rememberCooldown:until=>rememberSharedRefreshCooldown(lease,until)}):execute());attempt.sourceDate=attempt.phases.find(p=>p.name==='saved-core-evidence'&&p.ok)?.date;attempt.status=attempt.phases.length>0&&attempt.phases.every(p=>p.ok||p.requiredForCore===false)?'CONFIRMED':'FAILED';}
  catch(error){if((error as {completionConflict?:boolean})?.completionConflict)throw error;attempt.status='FAILED';}
  if(attempt.completedAt)attempt.supportingCompletedAt=new Date().toISOString();
  else attempt.completedAt=new Date().toISOString();
  const dob=attempt.phases.find(p=>p.name==='dob-birthday');
  if(source==='CLOUDBEDS'&&dob?.failureDiagnostics)emitDobSupportingDiagnostics(attempt.interval,attempt.startedAt,dob.ok,dob.failureDiagnostics);
  const saved=await saveSharedDocument(scope,{attempts:[attempt,...history].slice(0,2)},receiptRevision,'SYSTEM · live refresh completion');
  if(!saved.ok)throw new Error('Live refresh completion conflicted.');
  return{propertyId:property,source,status:attempt.status,nextAllowedAt,phases:attempt.phases};
 }finally{await releaseSharedRefreshLease(lease);}
}
