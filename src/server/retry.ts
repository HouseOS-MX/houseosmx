export type RetryOptions={
  attempts?:number;
  baseDelayMs?:number;
  maxDelayMs?:number;
  shouldRetry?:(error:unknown,attempt:number)=>boolean;
};

const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

export function transientHttpError(error:unknown){
  if(!(error instanceof Error))return true;
  const status=(error as Error&{status?:number}).status;
  if(status===undefined)return true;
  return status===408||status===409||status===425||status===429||status>=500;
}

export async function withRetry<T>(operation:()=>Promise<T>,options:RetryOptions={}):Promise<T>{
  const attempts=Math.max(1,options.attempts??3);
  const base=Math.max(25,options.baseDelayMs??180);
  const max=Math.max(base,options.maxDelayMs??1800);
  let lastError:unknown;
  for(let attempt=1;attempt<=attempts;attempt++){
    try{return await operation();}
    catch(error){
      lastError=error;
      const retry=attempt<attempts&&(options.shouldRetry?options.shouldRetry(error,attempt):transientHttpError(error));
      if(!retry)throw error;
      const jitter=Math.floor(Math.random()*Math.max(20,base/2));
      await sleep(Math.min(max,base*2**(attempt-1))+jitter);
    }
  }
  throw lastError instanceof Error?lastError:new Error("Operation failed after retries.");
}
