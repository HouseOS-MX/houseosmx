import {getSharedDocument,saveSharedDocument} from './house-store';
import {tryAcquireSharedRefreshLease,releaseSharedRefreshLease} from './shared-refresh-lease';
import {LIVE_REFRESH_MS,type LiveSource} from './live-source-policy';

export type RefreshAttempt={interval:number;startedAt:string;completedAt:string|null;status:'RUNNING'|'CONFIRMED'|'PARTIAL'|'FAILED';phases:Array<{name:string;ok:boolean}>};
type Cadence={attempts:RefreshAttempt[]};
const scopeFor=(property:string,source:LiveSource)=>`live-refresh-cadence:${property}:${source}`;
const attempts=(value:unknown):RefreshAttempt[]=>Array.isArray((value as Cadence|null)?.attempts)?(value as Cadence).attempts.filter(a=>Number.isSafeInteger(a.interval)).slice(0,2):[];
export async function liveRefreshStatus(property:string,source:LiveSource){
 const document=await getSharedDocument(scopeFor(property,source));
 return{source,attempts:attempts(document?.state)};
}
/** Wall-clock slots prevent jitter from drifting the schedule. The independent
 * active lease is released after completion; a claimed failed slot cannot storm
 * providers, but it never consumes the following scheduled slot. */
export async function runLiveRefreshInterval(property:string,source:LiveSource,run:()=>Promise<Array<{name:string;ok:boolean}>>){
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
  const attempt:RefreshAttempt={interval,startedAt:new Date().toISOString(),completedAt:null,status:'RUNNING',phases:[]};
  const claimed=await saveSharedDocument(scope,{attempts:[attempt,...history].slice(0,2)},document?.revision??0,'SYSTEM · live refresh interval');
  if(!claimed.ok)return{propertyId:property,source,status:'RUNNING' as const,nextAllowedAt,phases:[]};
  try{attempt.phases=await run();attempt.status=attempt.phases.length>0&&attempt.phases.every(p=>p.ok)?'CONFIRMED':'PARTIAL';}
  catch{attempt.status='FAILED';}
  attempt.completedAt=new Date().toISOString();
  const saved=await saveSharedDocument(scope,{attempts:[attempt,...history].slice(0,2)},claimed.document.revision,'SYSTEM · live refresh completion');
  if(!saved.ok)throw new Error('Live refresh completion conflicted.');
  return{propertyId:property,source,status:attempt.status,nextAllowedAt,phases:attempt.phases};
 }finally{await releaseSharedRefreshLease(lease);}
}
