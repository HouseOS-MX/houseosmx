import {AsyncLocalStorage} from "node:async_hooks";

type Sample={duration:number;count:number;failures?:number};
const samples=new AsyncLocalStorage<Map<string,Sample>>();
type AuthAttempt={requestId:string;resource:string;method:string;status:number|null;upstreamRequestId?:string};
const authAttempts=new AsyncLocalStorage<AuthAttempt[]>();
const authPhases=new Set(['auth_cookies','session','session_shared_wait','authorization','auth_bootstrap','database_read','database_write','auth_provider_headers','auth_provider_body']);
/** Auth-status only: no additional provider request, shared cache or response header. */
export function measureAuthProviderPhase<T>(name:'auth_provider_headers'|'auth_provider_body',run:()=>Promise<T>):Promise<T>{
 return authAttempts.getStore()?measureActionPhase(name,run):run();
}
export function recordAuthProviderAttempt(input:AuthAttempt){
 try{
  const current=authAttempts.getStore();
  if(!current||current.length>=8||!['houseos_sessions','houseos_users','houseos_shared_documents'].includes(input.resource)||!['GET','DELETE'].includes(input.method))return;
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  if(!uuid.test(input.requestId))return;
  current.push({requestId:input.requestId,resource:input.resource,method:input.method,status:Number.isInteger(input.status)?input.status:null,...(input.upstreamRequestId&&uuid.test(input.upstreamRequestId)?{upstreamRequestId:input.upstreamRequestId}:{})});
 }catch{/* Diagnostics cannot change authentication. */}
}
/** One bounded, request-local summary. Overlapping phases are not additive wall time.
 * Omit identities, cookies/hashes, queries, URLs, response bodies and error text. */
export async function withAuthReadTiming(run:()=>Promise<Response>):Promise<Response>{
 return authAttempts.run([],()=>samples.run(new Map(),async()=>{
  const now=()=>{try{const n=performance.now();return Number.isFinite(n)?n:null}catch{return null}},start=now();let status=500;
  try{const response=await run();status=response.status;return response}finally{try{
   const end=now(),phases=Object.fromEntries([...samples.getStore()!].filter(([name])=>authPhases.has(name)).map(([name,value])=>[name,{ms:Math.round(value.duration*10)/10,calls:value.count,failures:value.failures||0}]));
   console.info(JSON.stringify({event:'auth_read_timing',status,elapsedMs:start===null||end===null?null:Math.round((end-start)*10)/10,phases,attempts:authAttempts.getStore()}));
  }catch{/* Logging/clock failures must not change the response or retry work. */}}
 }));
}
const housekeepingActions=new AsyncLocalStorage<{action?:string}>();
export function setHousekeepingAction(action:"START"|"SUBMIT"|"VERIFY"|"REJECT"){const trace=housekeepingActions.getStore();if(trace)trace.action=action;}
/** Request-local measurements only. Never retain identifiers, payloads or credentials. */
export async function measureActionPhase<T>(name:string,run:()=>Promise<T>):Promise<T>{
 const current=samples.getStore();if(!current)return run();let start:number|undefined,failed=false;
 try{start=performance.now()}catch{/* Measurement must not prevent the original operation. */}
 try{return await run()}catch(error){failed=true;throw error}finally{try{if(start!==undefined){const end=performance.now();if(Number.isFinite(start)&&Number.isFinite(end)){const previous=current.get(name)||{duration:0,count:0};current.set(name,{duration:previous.duration+end-start,count:previous.count+1,failures:(previous.failures||0)+Number(failed)})}}}catch{/* Timing failure must not replace a read/write result. */}}
}

const overviewPhases=new Set(['session','authorization','database_read','overview_auth_initial','overview_auth_frame','overview_auth_final','overview_load','overview_house','overview_tools','overview_pms','overview_canonical','overview_occupancy','overview_previous','overview_reputation','overview_signals','overview_dob','overview_staff_signals','overview_initial_join','overview_dated_work','overview_work','overview_late_checkout','overview_room_moves','overview_work_join','overview_population','overview_requirements_active','overview_requirements_lifecycle','overview_requirements_baseline','overview_requirements_current_refs','overview_requirements_links','overview_linked_fallback','overview_supporting_join','overview_core_join','overview_map','overview_map_wait']);
type FrameKind='sections'|'complete'|'error';
type OverviewTiming={frame:(kind:FrameKind)=>void;finish:(status:number,httpStatus?:number)=>void};

/** One request-local summary in the existing request log. Fixed phase names and
 * numbers only; no source values, identities, URLs, payloads or error messages.
 * Nested/parallel phase durations overlap and must never be added as wall time. */
export async function withOverviewReadTiming(run:(timing:OverviewTiming)=>Promise<Response>):Promise<Response>{
 const current=new Map<string,Sample>(),frames:Partial<Record<FrameKind,{calls:number;firstMs:number|null;lastMs:number|null}>>={};let finished=false;
 const now=()=>{try{const n=performance.now();return Number.isFinite(n)?n:null}catch{return null}},start=now();
 const elapsed=()=>{const end=now();return start===null||end===null?null:Math.round((end-start)*10)/10};
 const finish=(status:number,httpStatus=status)=>{if(finished)return;finished=true;try{
  const phases=Object.fromEntries([...current].filter(([name])=>overviewPhases.has(name)).map(([name,value])=>[name,{ms:Math.round(value.duration*10)/10,calls:value.count,failures:value.failures||0}]));
  console.info(JSON.stringify({event:'overview_read_timing',status,httpStatus,elapsedMs:elapsed(),frames,phases}));
 }catch{/* Observability cannot change authorization, response or stream completion. */}};
 const frame=(kind:FrameKind)=>{try{const ms=elapsed(),previous=frames[kind];frames[kind]={calls:(previous?.calls||0)+1,firstMs:previous?previous.firstMs:ms,lastMs:ms}}catch{/* Preserve the original frame. */}};
 return samples.run(current,async()=>{try{return await run({frame,finish})}catch(error){finish(500);throw error}});
}
export async function withActionTiming(run:()=>Promise<Response>):Promise<Response>{
 if(process.env.VERCEL_ENV!=="preview"||process.env.HOUSEOS_PREVIEW_ISOLATED!=="true"||process.env.HOUSEOS_PREVIEW_SUPABASE_REF!=="ibpervapzxpkpxhuownv")return run();
 return samples.run(new Map(),async()=>{const response=await measureActionPhase("total",run);const entries=[...samples.getStore()!];response.headers.set("Server-Timing",entries.map(([name,value])=>`${name};dur=${value.duration.toFixed(1)};desc="${value.count} calls"`).join(", "));return response;});
}

/** Housekeeping's bounded action trace is also available on Production.
 * Only phase durations/counts and response status are emitted. */
export async function withHousekeepingActionTiming(run:()=>Promise<Response>):Promise<Response>{
 return housekeepingActions.run({},()=>samples.run(new Map(),async()=>{
  let status=500;
  try{
   const response=await measureActionPhase("total",run);status=response.status;
   response.headers.set("Server-Timing",[...samples.getStore()!].map(([name,value])=>`${name};dur=${value.duration.toFixed(1)};desc="${value.count} calls"`).join(", "));
   return response;
  }finally{
   const phases=Object.fromEntries([...samples.getStore()!].map(([name,value])=>[name,{ms:Math.round(value.duration),calls:value.count}]));
   console.info(JSON.stringify({event:"housekeeping_action_timing",action:housekeepingActions.getStore()?.action,status,phases}));
  }
 }));
}
