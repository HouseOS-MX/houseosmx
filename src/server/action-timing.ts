import {AsyncLocalStorage} from "node:async_hooks";

type Sample={duration:number;count:number};
const samples=new AsyncLocalStorage<Map<string,Sample>>();
const housekeepingActions=new AsyncLocalStorage<{action?:string}>();
export function setHousekeepingAction(action:"START"|"SUBMIT"|"VERIFY"|"REJECT"){const trace=housekeepingActions.getStore();if(trace)trace.action=action;}
/** Request-local measurements only. Never retain identifiers, payloads or credentials. */
export async function measureActionPhase<T>(name:string,run:()=>Promise<T>):Promise<T>{
 const current=samples.getStore();if(!current)return run();const start=performance.now();
 try{return await run()}finally{const previous=current.get(name)||{duration:0,count:0};current.set(name,{duration:previous.duration+performance.now()-start,count:previous.count+1})}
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
