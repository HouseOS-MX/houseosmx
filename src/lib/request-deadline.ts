// Older tablet browsers have AbortController but no AbortSignal.timeout.
// Keep the deadline active until the response body has also been read.
export async function withRequestDeadline<T>(ms:number, run:(signal:AbortSignal)=>Promise<T>):Promise<T>{
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),ms);
 try{return await run(controller.signal);}
 finally{clearTimeout(timer);}
}
