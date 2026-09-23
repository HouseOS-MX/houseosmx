type ErrorPayload={error?:string|{message?:string}};

export async function requireJson<T>(response:Response,fallback:string):Promise<T>{
 const text=await response.text();
 let value:unknown;
 try{value=text.trim()?JSON.parse(text):null}catch{throw new Error(fallback)}
 if(!response.ok){const error=(value&&typeof value==='object'?(value as ErrorPayload).error:undefined),message=typeof error==='string'?error:error?.message;throw new Error(message||fallback)}
 if(!value||typeof value!=='object')throw new Error(fallback);
 return value as T;
}
