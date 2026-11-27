/** Run at most one scheduled read per visible screen and source. */
export function pollVisibleSource(intervalMs:number, read:(signal:AbortSignal)=>Promise<void>){
 let pending:AbortController|null=null;
 let closed=false;
 const load=async()=>{
  if(closed||pending||globalThis.document?.visibilityState==='hidden')return;
  pending=new AbortController();
  try{await read(pending.signal);}
  finally{pending=null;}
 };
 void load();
 const timer=window.setInterval(load,intervalMs);
 globalThis.document?.addEventListener?.('visibilitychange',load);
 return ()=>{
  closed=true;
  window.clearInterval(timer);
  globalThis.document?.removeEventListener?.('visibilitychange',load);
  pending?.abort();
 };
}

export function pollVisibleJson<T>(
 path:string, intervalMs:number, unavailable:string, onResult:(value:T)=>void,
 onError:(message:string)=>void, onComplete?:()=>void
){
 return pollVisibleSource(intervalMs,async signal=>{
  try{
   const response=await fetch(path,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(60_000)])});
   const payload=await response.json();
   if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||unavailable);
   if(!signal.aborted){onResult(payload as T);onError('');}
  }catch(error){
   if(!signal.aborted)onError(error instanceof Error?error.message:unavailable);
  }finally{
   if(!signal.aborted)onComplete?.();
  }
 });
}
