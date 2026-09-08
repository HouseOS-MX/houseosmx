import {AsyncLocalStorage} from "node:async_hooks";

type Sample={duration:number;count:number};
const samples=new AsyncLocalStorage<Map<string,Sample>>();
/** Request-local measurements only. Never retain identifiers, payloads or credentials. */
export async function measureActionPhase<T>(name:string,run:()=>Promise<T>):Promise<T>{
 const current=samples.getStore();if(!current)return run();const start=performance.now();
 try{return await run()}finally{const previous=current.get(name)||{duration:0,count:0};current.set(name,{duration:previous.duration+performance.now()-start,count:previous.count+1})}
}
export async function withActionTiming(run:()=>Promise<Response>):Promise<Response>{
 if(process.env.VERCEL_ENV!=="preview"||process.env.HOUSEOS_PREVIEW_ISOLATED!=="true"||process.env.HOUSEOS_PREVIEW_SUPABASE_REF!=="ibpervapzxpkpxhuownv")return run();
 return samples.run(new Map(),async()=>{const response=await measureActionPhase("total",run);const entries=[...samples.getStore()!];response.headers.set("Server-Timing",entries.map(([name,value])=>`${name};dur=${value.duration.toFixed(1)};desc="${value.count} calls"`).join(", "));return response;});
}
