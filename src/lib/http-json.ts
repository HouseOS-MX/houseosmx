type ErrorPayload={error?:string|{message?:string}};

export async function requireJson<T>(response:Response,fallback:string):Promise<T>{
 const text=await response.text();
 let value:unknown;
 try{value=text.trim()?JSON.parse(text):null}catch{throw new Error(fallback)}
 if(!response.ok){const error=(value&&typeof value==='object'?(value as ErrorPayload).error:undefined),message=typeof error==='string'?error:error?.message;throw new Error(message||fallback)}
 if(!value||typeof value!=='object')throw new Error(fallback);
 return value as T;
}

export async function fetchJson<T>(input:RequestInfo|URL,init:RequestInit,fallback:string,timeoutMs=12_000):Promise<T>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{return await requireJson<T>(await fetch(input,{...init,signal:controller.signal}),fallback)}
 catch(error){if(controller.signal.aborted)throw new Error(fallback);throw error}
 finally{clearTimeout(timer)}
}
